// ---------------------------------------------------------------------------
// SantsTV+ — acesso às fontes de catálogo (SantsTV, EmbedTV, addons)
// RECONSTRUÍDO (2026-12-08): este ficheiro veio com 0 bytes no export do
// AI Studio. O que está aqui:
//  - validateAndFetchStremioAddon / inspectKodiSourceUrl: a API exata que
//    AddonsView.tsx importa (assinaturas e retornos inferidos do uso).
//  - loadSantsTVCatalogs / fetchEmbedTvCatalogs: orquestração nova, construída
//    sobre os utils intactos (santstvParser, iptvFallback, embedtv, epg).
//    Os nomes exatos dos ficheiros de shard VOD SantsTV não constam do
//    export; o carregamento tenta vários candidatos e tolera falhas —
//    ver comentários em fetchSantsTVVod.
//  - Zero addons pré-instalados: os addons só entram via manifesto
//    Stremio / Kodi adicionado pelo utilizador.
// ---------------------------------------------------------------------------

import type {
  CatalogMap,
  CatalogSection,
  ChannelDBRecord,
  EPGProgram,
  KodiAddonConfig,
  ListSourcesConfig,
  MediaItem,
  SantsTVEpisode,
  StremioAddonConfig,
  StreamSource,
} from '../types/media';
import {
  buildKodiAddonFromRepoEntry,
  isValidPublicHttpUrl,
  normalizeStremioManifestUrl,
  parseKodiXml,
  parseM3UPlaylist,
  parseStremioManifest,
} from '../utils/addonManager';
import { buildEmbedStreamSources, mapEmbedTVChannelsResponse, mapEmbedTVEventsResponse } from '../utils/embedtv';
import { normalizeChannelName, parseEPGJSON } from '../utils/epg';
import { getFallbackChannels, getFallbackEvents, buildFallbackEPGMap } from '../utils/iptvFallback';
import { buildRankedSources } from '../utils/catalog';
import type { RawStremioStream } from '../utils/catalog';
import {
  DEFAULT_SANTSTV_CHANNELS_URL,
  DEFAULT_SANTSTV_VOD_URL,
  extractSeriesTmdbId,
  normalizeSantsTVBaseUrl,
  parseSantsTVCategoriasTxt,
  parseSantsTVChannelsTxt,
  parseSantsTVFilmesShard,
  parseSantsTVIndiceTxt,
  parseSantsTVSeriesEpisodes,
  parseSantsTVSeriesShard,
  rankSantsTVSources,
  santstvShardLetterForTitle,
  slugifyName,
  type SantsTVIndice,
} from '../utils/santstvParser';
import { nixplayMovieUrl, nixplaySeriesUrl, probeNixplayUrl } from '../utils/nixplay';
import { buildProxyUrl, proxySourceUrl } from '../utils/streamProxy';
import { filterSourcesByServers, isItemBlockedByAddonServer } from '../utils/servers';

const FETCH_TIMEOUT_MS = 12000;

/**
 * Balde de cache de 5 min nos endereços do catálogo (igual a `arquivo()`
 * do Saimo: `?v=<balde de 5 min>`): sem ele, o navegador/CDN pode servir
 * um `catalogo.txt`/`indice.txt` antigo e os tokens do catálogo — que
 * rodam ao longo do dia — chegam já expirados ao player.
 */
function cacheBusted(url: string): string {
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}v=${Math.floor(Date.now() / 300000)}`;
}

export async function fetchText(url: string, timeoutMs = FETCH_TIMEOUT_MS): Promise<string> {
  const controller = new AbortController();
  const timeout = globalThis.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status} em ${url}`);
    return await res.text();
  } finally {
    globalThis.clearTimeout(timeout);
  }
}

export async function fetchJson(url: string, timeoutMs = FETCH_TIMEOUT_MS): Promise<unknown> {
  const text = await fetchText(url, timeoutMs);
  return JSON.parse(text);
}

/**
 * JSON de um addon Stremio: tenta direto primeiro e, se falhar, repete
 * pelo proxy do próprio site (/api/proxy). Alguns hosts de addon são
 * bloqueados por Cloudflare/WAF no acesso direto do navegador (403),
 * mas respondem pelo proxy do servidor — sem este fallback o addon
 * nunca carrega. Direto primeiro mantém os addons que já funcionam
 * rápidos; o proxy só entra quando o direto falha. Se os dois
 * falharem, o erro do direto é o que sobe (é o erro real do addon).
 */
export async function fetchStremioJson(url: string, timeoutMs = FETCH_TIMEOUT_MS): Promise<unknown> {
  try {
    return await fetchJson(url, timeoutMs);
  } catch (directErr) {
    try {
      return await fetchJson(buildProxyUrl(url), timeoutMs);
    } catch {
      throw directErr;
    }
  }
}

/** Tipo Stremio do item: 'tv' para canais ao vivo, 'series', senão 'movie'. */
export function stremioTypeForItem(item: { _srcType?: string | null }): 'movie' | 'series' | 'tv' {
  if (item._srcType === 'series') return 'series';
  if (item._srcType === 'tv') return 'tv';
  return 'movie';
}

/** URL /stream/{type}/{id}.json de um item Stremio (ids com ':' vão crus, como no Stremio). */
export function stremioStreamUrl(
  baseUrl: string,
  type: 'movie' | 'series' | 'tv',
  id: string
): string {
  return `${String(baseUrl || '').replace(/\/+$/, '')}/stream/${type}/${id}.json`;
}

/**
 * Um meta de catálogo Stremio → MediaItem. Catálogos `tv` viram canais
 * ao vivo (`_view: 'canais'`, `_srcType: 'tv'`), com categoria própria
 * do catálogo (para a guia filtrar por "Fenix TV", "Eventos Ao Vivo",
 * ...); `movie`/`series` mantêm o comportamento de sempre. Sem id ou
 * nome, devolve null.
 */
export function mapStremioCatalogMetaToItem(
  addon: { id: string; name: string },
  cat: { type: string; id: string; name?: string },
  meta: Record<string, unknown>
): import('../types/media').MediaItem | null {
  const id = String(meta.id || '');
  const name = String(meta.name || '');
  if (!id || !name) return null;
  const poster = typeof meta.poster === 'string' ? meta.poster : '';
  const isTv = cat.type === 'tv';
  return {
    id: `stremio:${addon.id}:${id}`,
    stream_id: `stremio:${addon.id}:${id}`,
    name,
    cover: poster,
    stream_icon: poster,
    year: typeof meta.year === 'number' ? String(meta.year) : undefined,
    genre: Array.isArray(meta.genres) ? (meta.genres as string[]).join(', ') : undefined,
    description: typeof meta.description === 'string' ? meta.description : undefined,
    addon_id: addon.id,
    addon_name: addon.name,
    _view: cat.type === 'movie' ? 'filmes' : cat.type === 'series' ? 'series' : 'canais',
    _srcType: cat.type === 'movie' ? 'movie' : cat.type === 'series' ? 'series' : 'tv',
    _srcId: id,
    ...(isTv
      ? {
          category_id: `stremio:${addon.id}:${cat.id}`,
          category_name: cat.name || addon.name,
        }
      : {}),
  };
}

/** Primeiro URL da lista que responde 200; devolve null se nenhum responder. */
async function firstOk(candidates: string[]): Promise<{ url: string; text: string } | null> {
  for (const url of candidates) {
    try {
      const text = await fetchText(url);
      if (text.trim()) return { url, text };
    } catch {
      // tenta o próximo candidato
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Addons (API usada por AddonsView.tsx)
// ---------------------------------------------------------------------------

export async function validateAndFetchStremioAddon(
  rawUrl: string
): Promise<StremioAddonConfig> {
  const { manifestUrl } = normalizeStremioManifestUrl(rawUrl);
  const data = await fetchStremioJson(manifestUrl);
  const parsed = parseStremioManifest(data, manifestUrl);
  return { ...parsed, enabled: true, addedAt: Date.now() };
}

export type KodiInspectionResult =
  | { kind: 'repository'; sourceUrl: string; entries: import('../types/media').KodiRepoAddonEntry[] }
  | { kind: 'single'; addon: KodiAddonConfig };

export async function inspectKodiSourceUrl(
  kodiUrlInput: string
): Promise<KodiInspectionResult> {
  const raw = String(kodiUrlInput || '').trim();
  if (!raw) throw new Error('Informe a URL da fonte Kodi.');
  const url = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  if (!isValidPublicHttpUrl(url)) {
    throw new Error('URL inválida ou endereço privado não permitido.');
  }
  const text = await fetchText(url);
  if (/^\s*#EXTM3U/i.test(text) || /\.m3u8?(\?|$)/i.test(url)) {
    const parsed = parseM3UPlaylist(text, 'Lista Kodi (M3U)', `kodi-m3u-${slugifyName(url)}`);
    const channelsCount = parsed.channels.length + parsed.movies.length;
    return {
      kind: 'single',
      addon: {
        id: `kodi-m3u-${slugifyName(url)}`,
        name: 'Lista Kodi (M3U)',
        version: '1.0.0',
        providerName: 'Lista M3U',
        summary: `${channelsCount} entradas na lista.`,
        sourceKind: 'm3u',
        sourceUrl: url,
        embeddedPlaylist: text,
        extensionPoints: ['xbmc.pvrclient', 'iptv.m3u'],
        channelsCount,
        enabled: true,
        addedAt: Date.now(),
      },
    };
  }
  const parsed = parseKodiXml(text);
  if (parsed.kind === 'repository') {
    return { kind: 'repository', sourceUrl: url, entries: parsed.addons };
  }
  return { kind: 'single', addon: buildKodiAddonFromRepoEntry(parsed.addons[0], url) };
}

// ---------------------------------------------------------------------------
// SantsTV — canais
// ---------------------------------------------------------------------------

export interface SantsTVChannelsResult {
  items: MediaItem[];
  categories: import('../types/media').Category[];
  sourceUrl: string | null;
  errors: string[];
}

export async function fetchSantsTVChannels(
  channelsUrl: string
): Promise<SantsTVChannelsResult> {
  const base = normalizeSantsTVBaseUrl(channelsUrl, DEFAULT_SANTSTV_CHANNELS_URL);
  const candidates = /\.txt$/i.test(base)
    ? [cacheBusted(base)]
    : [cacheBusted(`${base}catalogo.txt`), cacheBusted(`${base}canais.txt`), base];
  const errors: string[] = [];
  const items: MediaItem[] = [];
  const catById = new Map<string, import('../types/media').Category>();
  let sourceUrl: string | null = null;
  for (const url of candidates) {
    try {
      const text = await fetchText(url);
      const parsed = parseSantsTVChannelsTxt(text);
      if (!parsed.items.length) continue;
      sourceUrl = url;
      for (const item of parsed.items) {
        const key = normalizeChannelName(item.name);
        if (key && !items.some((i) => normalizeChannelName(i.name) === key)) {
          items.push(item);
        }
      }
      for (const cat of parsed.categories) {
        if (!catById.has(String(cat.category_id))) catById.set(String(cat.category_id), cat);
      }
      break;
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }
  return { items, categories: [...catById.values()], sourceUrl, errors };
}

export async function fetchSantsTVEpg(channelsUrl: string): Promise<Record<string, EPGProgram[]>> {
  const base = normalizeSantsTVBaseUrl(channelsUrl, DEFAULT_SANTSTV_CHANNELS_URL);
  const candidates = [cacheBusted(`${base}epg.json`), cacheBusted(`${base}guia.txt`)];
  for (const url of candidates) {
    try {
      const data = await fetchJson(url);
      const parsed = parseEPGJSON(data);
      if (Object.keys(parsed).length) return parsed;
    } catch {
      // tenta o próximo candidato
    }
  }
  return {};
}

// ---------------------------------------------------------------------------
// SantsTV — VOD (filmes/séries por shards de letra)
// ---------------------------------------------------------------------------

export interface SantsTVVodResult {
  movies: MediaItem[];
  series: MediaItem[];
  categories: import('../types/media').Category[];
  errors: string[];
}

function buildCatIds(tags: string[]): Record<string, string> {
  const catIds: Record<string, string> = { 'Todos SantsTV': 'cat-all' };
  for (const tag of tags) {
    catIds[tag] = `cat-${slugifyName(tag)}`;
  }
  return catIds;
}

async function fetchShardText(
  base: string,
  letter: string,
  kind: 'filmes' | 'series'
): Promise<string | null> {
  // O export não regista o nome exato dos ficheiros de shard; tenta os
  // padrões mais prováveis e desiste em silêncio se nenhum existir.
  const safeLetter = letter === '#' ? '%23' : encodeURIComponent(letter);
  const candidates = [
    cacheBusted(`${base}${kind}-${safeLetter}.txt`),
    cacheBusted(`${base}${kind}/${safeLetter}.txt`),
    cacheBusted(`${base}${safeLetter}-${kind}.txt`),
    cacheBusted(`${base}${safeLetter}.txt`),
  ];
  const hit = await firstOk(candidates);
  return hit ? hit.text : null;
}

export async function fetchSantsTVVod(vodUrl: string): Promise<SantsTVVodResult> {
  const base = normalizeSantsTVBaseUrl(vodUrl, DEFAULT_SANTSTV_VOD_URL);
  const errors: string[] = [];
  const movies: MediaItem[] = [];
  const series: MediaItem[] = [];
  const catById = new Map<string, import('../types/media').Category>();

  const indiceHit = await firstOk([cacheBusted(`${base}indice.txt`), cacheBusted(`${base}index.txt`)]);
  if (!indiceHit) {
    return { movies, series, categories: [], errors: ['indice.txt do VOD não encontrado'] };
  }
  const indice = parseSantsTVIndiceTxt(indiceHit.text);

  let movieTags = new Map<string, string[]>();
  let seriesTags = new Map<string, string[]>();
  try {
    const catsText = await fetchText(cacheBusted(`${base}categorias.txt`));
    const cats = parseSantsTVCategoriasTxt(catsText);
    movieTags = cats.movieTags;
    seriesTags = cats.seriesTags;
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
  }

  const allTags = new Set<string>();
  movieTags.forEach((tags) => tags.forEach((t) => allTags.add(t)));
  seriesTags.forEach((tags) => tags.forEach((t) => allTags.add(t)));
  const catIds = buildCatIds([...allTags]);
  for (const [name, id] of Object.entries(catIds)) {
    catById.set(id, { category_id: id, category_name: name, parent_id: 0 });
  }
  // Categorias por letra (usadas pelos shards).
  const letters = indice.shards.map((s) => s.letter);
  for (const letter of letters) {
    const letterId = `cat-letra-${slugifyName(letter) || 'x'}`;
    catIds[`Letra ${letter}`] = letterId;
    catById.set(letterId, {
      category_id: letterId,
      category_name: `Letra ${letter}`,
      parent_id: 0,
    });
  }

  // Carrega os shards em paralelo, com concorrência limitada.
  const jobs: Array<() => Promise<void>> = [];
  for (const shard of indice.shards) {
    jobs.push(async () => {
      const filmesText = await fetchShardText(base, shard.letter, 'filmes');
      if (filmesText) {
        movies.push(...parseSantsTVFilmesShard(filmesText, indice.baseMap, movieTags, shard.letter, catIds));
      }
      const seriesText = await fetchShardText(base, shard.letter, 'series');
      if (seriesText) {
        series.push(...parseSantsTVSeriesShard(seriesText, seriesTags, shard.letter, catIds));
      }
    });
  }
  const CONCURRENCY = 6;
  for (let i = 0; i < jobs.length; i += CONCURRENCY) {
    await Promise.all(jobs.slice(i, i + CONCURRENCY).map((j) => j().catch(() => undefined)));
  }

  const movieCats = new Map<string, import('../types/media').Category>();
  const seriesCats = new Map<string, import('../types/media').Category>();
  for (const m of movies) {
    (m.category_ids || []).forEach((id) => {
      const cat = catById.get(String(id));
      if (cat) movieCats.set(String(id), cat);
    });
  }
  for (const s of series) {
    (s.category_ids || []).forEach((id) => {
      const cat = catById.get(String(id));
      if (cat) seriesCats.set(String(id), cat);
    });
  }
  void seriesCats;
  return {
    movies,
    series,
    categories: [...catById.values()],
    errors,
  };
}

/** Episódios de uma série SantsTV (carregados a pedido no detalhe).
 *
 * Rápido por desenho: o `indice.txt` (só com as bases de tokens) fica
 * em memória por base — não se volta a buscar em cada série — e o
 * ficheiro de episódios é pedido em paralelo com ele. O `fichas.txt`
 * (3,3 MB, 40 mil linhas) NÃO bloqueia a lista: só é consultado quando
 * algum episódio não tem nenhuma fonte https — ou seja, quando o id do
 * TMDB é mesmo preciso para lhe dar a URL NixPlay determinística. Uma
 * série como Breaking Bad, cujos episódios já trazem tokens `19:` (https),
 * nunca espera pelo fichas: a lista aparece assim que o ficheiro de
 * episódios chega (~1 s), em vez dos ~8 s da carga sequencial anterior
 * (indice → episódios → fichas).
 */
const indiceCache = new Map<string, Promise<SantsTVIndice | null>>();

async function fetchCachedIndice(base: string): Promise<SantsTVIndice | null> {
  let cached = indiceCache.get(base);
  if (!cached) {
    cached = (async () => {
      const hit = await firstOk([cacheBusted(`${base}indice.txt`), cacheBusted(`${base}index.txt`)]);
      if (!hit) return null;
      return parseSantsTVIndiceTxt(hit.text);
    })();
    indiceCache.set(base, cached);
  }
  return cached;
}

export async function fetchSantsTVSeriesEpisodesFor(
  item: MediaItem,
  vodUrl: string
): Promise<Record<string, SantsTVEpisode[]>> {
  const base = normalizeSantsTVBaseUrl(vodUrl, DEFAULT_SANTSTV_VOD_URL);
  const name = item.name || item.title || '';
  // A letra do shard é a do catálogo: o item já a traz guardada
  // (`santstv_shard`, vinda do shard onde foi lido); sem ela, calcula-se
  // a partir do título com a mesma regra do catálogo — primeira letra
  // sem acento (É→E) ou '#' quando o título não começa por letra.
  // O código antigo usava o primeiro carácter cru (`(` → `%28`) e pedia
  // `series-%28-0.txt` (404) para `(Des)encanto`, por isso nenhuma série
  // do shard `#` mostrava episódios.
  const stored = (item.santstv_shard || '').trim().toUpperCase();
  const letter =
    stored === '#' || /^[A-Z]$/.test(stored)
      ? stored
      : santstvShardLetterForTitle(name);
  // Os episódios NÃO vivem em `series-<letra>.txt` (esse ficheiro só
  // traz título, ano, pedaço e contagem de episódios): vivem no ficheiro
  // de episódios `series-<letra>-<pedaço>.txt`, com blocos `@Título` e
  // linhas `temporada \t episódio \t versão \t urls` — igual a
  // `episodios()` do vodService do Saimo. O pedaço vem da coluna 3 do
  // índice (`santstv_part`, já guardado pelo parser da série).
  const part = Number(item.santstv_part) || 0;
  const [indice, partText] = await Promise.all([
    fetchCachedIndice(base),
    fetchSeriesPartText(base, letter, part),
  ]);
  if (!indice || !partText) return {};
  const eps = parseSantsTVSeriesEpisodes(partText, name, String(item.year || ''), indice.baseMap);
  if (!Object.keys(eps).length) return {};
  // Fonte NixPlay determinística por id do TMDB (prioridade #1 do
  // `/api/stream` do Saimo): episódios que no ficheiro só têm fontes
  // http bloqueadas ganham a URL `nixplay.lat/series/.../<id>/<t>/<e>`.
  // O id vem do cabeçalho `@Título [id]` ou do item — e só quando
  // nenhum dos dois o traz E algum episódio precisa dele é que o
  // `fichas.txt` (3,3 MB) é consultado; nunca bloqueia a lista.
  const needsNixplay = Object.values(eps).some((seasonEps) =>
    seasonEps.some((ep) => !(ep.sources || []).some((s) => /^https:/i.test(s.url)))
  );
  if (!needsNixplay) return eps;
  const tmdbId =
    (item._tmdbId ? String(item._tmdbId) : '') ||
    extractSeriesTmdbId(partText, name, String(item.year || '')) ||
    (await fetchTmdbIdFromFichas(base, name, String(item.year || '')).catch(() => null));
  if (tmdbId) {
    for (const seasonEps of Object.values(eps)) {
      for (const ep of seasonEps) {
        const nixUrl = nixplaySeriesUrl(tmdbId, ep.season, ep.episode, 'dub');
        const hasHttps = (ep.sources || []).some((s) => /^https:/i.test(s.url));
        const hasNix = (ep.sources || []).some((s) => s.url === nixUrl);
        if (!hasNix && !hasHttps) {
          ep.sources = rankSantsTVSources([
            ...(ep.sources || []),
            { url: nixUrl, kind: 'video' as const },
          ]);
        }
      }
    }
  }
  return eps;
}

/** Texto do ficheiro de episódios `series-<letra>-<pedaço>.txt`. */
async function fetchSeriesPartText(
  base: string,
  letter: string,
  part: number
): Promise<string | null> {
  const safeLetter = letter === '#' ? '%23' : encodeURIComponent(letter);
  const hit = await firstOk([cacheBusted(`${base}series-${safeLetter}-${part}.txt`)]);
  return hit ? hit.text : null;
}

/**
 * Entrada do `fichas.txt` do catálogo (linhas `f|s \t título \t id
 * \t pôster \t gêneros`), igual a `buscarNoCatalogo` do Saimo: o título
 * é normalizado (sem acentos, só alfanuméricos) e o ano entre
 * parênteses no título é ignorado no casamento. O ficheiro é lido uma
 * vez por base e fica em memória. O pôster é um caminho TMDB
 * (`/abc.jpg`); a base vem da linha `capa:` do próprio ficheiro
 * (`https://image.tmdb.org/t/p/w342`).
 */
export interface FichasEntry {
  id: string;
  year: string;
  /** Caminho do pôster TMDB (`/abc.jpg`) ou '' quando não há. */
  posterPath: string;
}

interface FichasData {
  map: Map<string, FichasEntry[]>;
  posterBase: string;
}

const DEFAULT_FICHAS_POSTER_BASE = 'https://image.tmdb.org/t/p/w342';

const fichasCache = new Map<string, Promise<FichasData | null>>();

function normalizeFichasTitle(title: string): string {
  return String(title || '')
    .replace(/\s*\(\d{4}\)\s*$/, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function fichasYear(title: string): string {
  return String(title || '').match(/\((\d{4})\)\s*$/)?.[1] || '';
}

async function loadFichas(base: string): Promise<FichasData | null> {
  let cached = fichasCache.get(base);
  if (!cached) {
    cached = (async () => {
      try {
        const text = await fetchText(cacheBusted(`${base}fichas.txt`));
        const map = new Map<string, FichasEntry[]>();
        let posterBase = DEFAULT_FICHAS_POSTER_BASE;
        for (const line of text.split('\n')) {
          if (line.startsWith('capa:')) {
            const b = line.slice('capa:'.length).trim().replace(/\/+$/, '');
            if (/^https:\/\//i.test(b)) posterBase = b;
            continue;
          }
          const p = line.split('\t');
          if (p.length < 3) continue;
          const kind = (p[0] || '').trim();
          if (kind !== 'f' && kind !== 's') continue;
          const t = (p[1] || '').trim();
          const id = (p[2] || '').trim();
          if (!t || !/^\d+$/.test(id)) continue;
          const key = normalizeFichasTitle(t);
          if (!key) continue;
          const list = map.get(key) || [];
          list.push({ id, year: fichasYear(t), posterPath: (p[3] || '').trim() });
          map.set(key, list);
        }
        return { map, posterBase };
      } catch {
        return null;
      }
    })();
    fichasCache.set(base, cached);
  }
  return cached;
}

function pickFichasEntry(
  data: FichasData,
  title: string,
  year?: string | number | null
): FichasEntry | null {
  const candidates = data.map.get(normalizeFichasTitle(title)) || [];
  if (!candidates.length) return null;
  const wantedYear = String(year || '').trim();
  return (
    candidates.find((c) => wantedYear && c.year === wantedYear) || candidates[0]
  );
}

/** Id do TMDB de um título no `fichas.txt` do catálogo. */
export async function fetchTmdbIdFromFichas(
  vodBase: string,
  title: string,
  year?: string | number | null
): Promise<string | null> {
  const base = normalizeSantsTVBaseUrl(vodBase, DEFAULT_SANTSTV_VOD_URL);
  const data = await loadFichas(base);
  if (!data) return null;
  return pickFichasEntry(data, title, year)?.id || null;
}

/**
 * Entrada completa do `fichas.txt` para um título: id do TMDB e pôster
 * (URL completa `https://image.tmdb.org/t/p/w342/...` ou null quando o
 * catálogo não traz pôster). É a fonte de capas mais barata que existe
 * para os títulos Saimo — local, sem gastar o limite do TMDB — e cobre
 * ~90% dos títulos amostrados (o resto cai no /api/poster).
 */
export async function fetchFichasEntry(
  vodBase: string,
  title: string,
  year?: string | number | null
): Promise<{ id: string; year: string; poster: string | null } | null> {
  const base = normalizeSantsTVBaseUrl(vodBase, DEFAULT_SANTSTV_VOD_URL);
  const data = await loadFichas(base);
  if (!data) return null;
  const entry = pickFichasEntry(data, title, year);
  if (!entry) return null;
  const path = entry.posterPath;
  return {
    id: entry.id,
    year: entry.year,
    poster: path ? `${data.posterBase}${path.startsWith('/') ? path : `/${path}`}` : null,
  };
}

/**
 * Fonte NixPlay determinística de um filme por id do TMDB (prioridade #1
 * do `/api/stream` do Saimo): tenta a versão preferida do item e, se a
 * sonda disser que não existe, a outra versão. A sonda falha aberta
 * (sem rede, a URL é entregue e o player decide). Devolve no máximo
 * uma fonte; vazio quando não há id do TMDB ou nenhuma versão existe.
 */
export async function fetchNixplayMovieFallback(
  vodBase: string,
  item: MediaItem
): Promise<StreamSource[]> {
  const tmdbId =
    (item._tmdbId ? String(item._tmdbId) : '') ||
    (await fetchTmdbIdFromFichas(
      vodBase,
      item.name || item.title || '',
      String(item.year || '')
    ).catch(() => null));
  if (!tmdbId || !/^\d+$/.test(tmdbId)) return [];
  const langs = (item.santstv_sources || []).map((s) => (s.language || '').toLowerCase());
  const preferred = langs.length > 0 && langs.every((l) => l === 'leg') ? 'leg' : 'dub';
  const versions: Array<'dub' | 'leg'> = preferred === 'leg' ? ['leg', 'dub'] : ['dub', 'leg'];
  for (const version of versions) {
    const url = nixplayMovieUrl(tmdbId, version);
    if ((item.santstv_sources || []).some((s) => s.url === url)) continue;
    const exists = await probeNixplayUrl(url);
    if (exists) {
      return [{ url, kind: 'video' as const, label: 'Fonte 1', language: version }];
    }
  }
  return [];
}

// ---------------------------------------------------------------------------
// EmbedTV (via /api/embedtv do servidor local ou das funções Vercel)
// ---------------------------------------------------------------------------

export interface EmbedTvResult {
  channels: MediaItem[];
  events: MediaItem[];
  epg: Record<string, EPGProgram[]>;
  errors: string[];
}

declare global {
  interface Window {
    __KAMUFLA_EMBEDTV_FALLBACK__?: { channels?: unknown; events?: unknown };
  }
}

export async function fetchEmbedTvCatalogs(): Promise<EmbedTvResult> {
  const errors: string[] = [];
  let channels: MediaItem[] = [];
  let events: MediaItem[] = [];
  let epg: Record<string, EPGProgram[]> = {};

  const fallback = typeof window !== 'undefined' ? window.__KAMUFLA_EMBEDTV_FALLBACK__ : undefined;
  try {
    const data = fallback?.channels ?? (await fetchJson('/api/embedtv/channels'));
    if (data && typeof data === 'object' && '__upstreamUnavailable' in (data as Record<string, unknown>)) {
      throw new Error(String((data as Record<string, unknown>).error || 'EmbedTV indisponível'));
    }
    const mapped = mapEmbedTVChannelsResponse(data);
    channels = mapped.items;
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
  }
  try {
    const data = fallback?.events ?? (await fetchJson('/api/embedtv/events'));
    if (data && typeof data === 'object' && '__upstreamUnavailable' in (data as Record<string, unknown>)) {
      throw new Error(String((data as Record<string, unknown>).error || 'EmbedTV indisponível'));
    }
    events = mapEmbedTVEventsResponse(data);
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
  }
  try {
    const data = await fetchJson('/api/embedtv/epg_all');
    if (data && typeof data === 'object' && '__upstreamUnavailable' in (data as Record<string, unknown>)) {
      throw new Error(String((data as Record<string, unknown>).error || 'EmbedTV indisponível'));
    }
    epg = parseEPGJSON(data);
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
  }
  return { channels, events, epg, errors };
}

// ---------------------------------------------------------------------------
// Catálogo completo (SantsTV + EmbedTV + fallback local)
// ---------------------------------------------------------------------------

export interface LoadedCatalogs {
  catalogs: CatalogMap;
  epgMap: Record<string, EPGProgram[]>;
  channelDB: Map<string, ChannelDBRecord>;
  events: MediaItem[];
  errors: string[];
  loadedFrom: string[];
}

function emptySection(): CatalogSection {
  return { categories: [], items: [], loaded: false, error: null };
}

/**
 * Catálogos vazios (nada carregado): usado quando a fonte da lista ativa
 * não é a SantsTV e não há conteúdo de addons — o utilizador escolheu
 * outra fonte, por isso o fallback local da SantsTV NÃO se aplica aqui
 * (nunca misturar a lista Saimo quando o utilizador escolheu outra).
 */
export function emptyLoadedCatalogs(): LoadedCatalogs {
  return {
    catalogs: {
      canais: { categories: [], items: [], loaded: true, error: null },
      filmes: { categories: [], items: [], loaded: true, error: null },
      series: { categories: [], items: [], loaded: true, error: null },
      kids: { categories: [], items: [], loaded: true, error: null },
    },
    epgMap: {},
    channelDB: new Map(),
    events: [],
    errors: [],
    loadedFrom: [],
  };
}

function mergeChannels(primary: MediaItem[], extra: MediaItem[]): MediaItem[] {
  const seen = new Set(primary.map((i) => normalizeChannelName(i.name)));
  const out = [...primary];
  for (const item of extra) {
    const key = normalizeChannelName(item.name);
    if (key && !seen.has(key)) {
      seen.add(key);
      out.push(item);
    }
  }
  return out;
}

export async function loadSantsTVCatalogs(
  listSources: ListSourcesConfig
): Promise<LoadedCatalogs> {
  const errors: string[] = [];
  const loadedFrom: string[] = [];

  const [santstvChannels, santstvVod, santstvEpg, embedTv] = await Promise.all([
    fetchSantsTVChannels(listSources.channelsUrl).catch((e) => {
      errors.push(e instanceof Error ? e.message : String(e));
      return { items: [], categories: [], sourceUrl: null, errors: [] as string[] };
    }),
    fetchSantsTVVod(listSources.vodUrl).catch((e) => {
      errors.push(e instanceof Error ? e.message : String(e));
      return { movies: [], series: [], categories: [], errors: [] as string[] };
    }),
    fetchSantsTVEpg(listSources.channelsUrl).catch(() => ({} as Record<string, EPGProgram[]>)),
    fetchEmbedTvCatalogs().catch((e) => {
      errors.push(e instanceof Error ? e.message : String(e));
      return { channels: [], events: [], epg: {}, errors: [] as string[] };
    }),
  ]);

  if (santstvChannels.items.length) loadedFrom.push('SantsTV (canais)');
  if (santstvVod.movies.length || santstvVod.series.length) loadedFrom.push('SantsTV (VOD)');
  if (embedTv.channels.length) loadedFrom.push('EmbedTV');

  const channels = mergeChannels(santstvChannels.items, embedTv.channels);
  const channelCategories = [
    ...santstvChannels.categories,
    ...embedTv.channels
      .map((c) => c.category_name)
      .filter((n, i, a): n is string => Boolean(n) && a.indexOf(n) === i)
      .filter((n) => !santstvChannels.categories.some((c) => c.category_name === n))
      .map((n) => ({ category_id: slugifyName(n), category_name: n, parent_id: 0 })),
  ];

  const epgMap: Record<string, EPGProgram[]> = { ...buildFallbackEPGMap(), ...santstvEpg, ...embedTv.epg };
  const channelDB = new Map<string, ChannelDBRecord>();
  for (const ch of channels) {
    const id = String(ch.stream_id || ch.id || slugifyName(ch.name || ''));
    channelDB.set(id, {
      id,
      name: ch.name || ch.title || '',
      epg_id: ch.epg_slug,
      aliases: ch.name ? [ch.name] : [],
    });
  }

  const fallbackUsed = !channels.length;
  const finalChannels = fallbackUsed ? getFallbackChannels().items : channels;
  const finalCategories = fallbackUsed ? getFallbackChannels().categories : channelCategories;
  if (fallbackUsed) loadedFrom.push('fallback local (SantsTV/EmbedTV sem resposta)');

  const catalogs: CatalogMap = {
    canais: {
      categories: finalCategories,
      items: finalChannels,
      loaded: true,
      error: fallbackUsed ? 'Listas remotas sem resposta; a usar canais de reserva.' : null,
    },
    filmes: {
      categories: santstvVod.categories,
      items: santstvVod.movies,
      loaded: true,
      error: santstvVod.movies.length ? null : 'Nenhum filme carregado do VOD SantsTV.',
    },
    series: {
      categories: santstvVod.categories,
      items: santstvVod.series,
      loaded: true,
      error: santstvVod.series.length ? null : 'Nenhuma série carregada do VOD SantsTV.',
    },
    kids: { categories: [], items: [], loaded: true, error: null },
  };

  return {
    catalogs,
    epgMap,
    channelDB,
    events: embedTv.events.length ? embedTv.events : getFallbackEvents(),
    errors,
    loadedFrom,
  };
}

// ---------------------------------------------------------------------------
// Fontes de reprodução de um item (http passa sempre pelo proxy)
// ---------------------------------------------------------------------------

/**
 * Fontes ordenadas para o player; URLs http são reescritas para
 * /api/proxy — e fontes https protegidas (com referer/agente) também,
 * com os cabeçalhos da fonte (proxySourceUrl).
 *
 * `disabledServers` (opcional) é o ÚNICO ponto onde a escolha de
 * servidores de Configurações › Servidores é aplicada: só as fontes
 * dos servidores ativos chegam ao player (canais, filmes e séries;
 * o MiniLivePlayer usa esta mesma função). Fontes de embed e fontes
 * sem servidor atribuível não são filtradas. Sem o parâmetro, nada é
 * filtrado (comportamento anterior).
 */
export function resolveItemSources(
  item: MediaItem | null | undefined,
  disabledServers?: ReadonlySet<string>
): StreamSource[] {
  if (!item) return [];
  // Item de addon desligado como servidor (chave `stremio:<id>` ou
  // `kodi:<id>`): sem fontes — o PlayerModal mostra a mensagem de
  // servidor desligado em vez de tela preta ou "A ligar…" eterno.
  if (isItemBlockedByAddonServer(item, disabledServers)) return [];
  let sources: StreamSource[] = [];
  if (Array.isArray(item.santstv_sources) && item.santstv_sources.length) {
    sources = item.santstv_sources.map((s, i) => ({
      ...s,
      label: s.label || `Fonte ${i + 1}`,
      kind: 'video' as const,
    }));
  } else if (item.embed_players?.length || item.stream_url) {
    sources = buildEmbedStreamSources(item);
  }
  if (!sources.length && item.stream_url) {
    sources = [{ url: item.stream_url, kind: 'video', label: 'Fonte 1' }];
  }
  sources = filterSourcesByServers(sources, disabledServers);
  return sources.map((s) => ({
    ...s,
    url: proxySourceUrl(s),
  }));
}

/**
 * Fontes de um stream Stremio (addon), ordenadas, com a URL crua e os
 * cabeçalhos do addon (`behaviorHints.proxyHeaders.request`: Referer e
 * User-Agent validados). O player aplica o proxy UMA vez
 * (`proxySourceUrl`): fonte protegida passa pelo /api/proxy com os
 * cabeçalhos, http passa pelo proxy sem eles, https simples fica direta.
 * NÃO pré-proxiar aqui — uma URL já do proxy voltaria a ser embrulhada.
 */
export function resolveStremioSources(streams: RawStremioStream[]): StreamSource[] {
  return buildRankedSources(streams).map((s) => ({
    ...s,
    kind: 'video' as const,
  }));
}

/**
 * Encontra, nos itens já carregados, o item de um addon Stremio com o
 * mesmo título (+ano quando os dois lados o têm). Título normalizado
 * (minúsculas, sem acentos) — nunca inventa um título: sem casamento
 * exato, devolve null e quem chamou mostra a mensagem honesta.
 */
export function findStremioTitleMatch(
  items: MediaItem[],
  name: string,
  year?: string | number | null
): MediaItem | null {
  const wantedSlug = slugifyName(name);
  if (!wantedSlug) return null;
  const wantedYear = String(year || '').trim();
  for (const item of items || []) {
    if (!item?.addon_id) continue;
    if (slugifyName(item.name || item.title || '') !== wantedSlug) continue;
    const itemYear = String(item.year || '').trim();
    if (wantedYear && itemYear && wantedYear !== itemYear) continue;
    return item;
  }
  return null;
}

/**
 * Episódios de uma série Stremio a partir do /meta do addon. Cada
 * episódio ganha `stremioStreamId` (`<id>:<temporada>:<episódio>`) e
 * `addonId`: os streams resolvem-se na hora de tocar, como os filmes
 * Stremio. Sem vídeos no meta, devolve {} — nunca inventa episódios.
 */
export async function fetchStremioMetaEpisodes(
  addonBaseUrl: string,
  addonId: string,
  seriesId: string
): Promise<Record<string, SantsTVEpisode[]>> {
  const data = (await fetchStremioJson(
    `${String(addonBaseUrl || '').replace(/\/+$/, '')}/meta/series/${encodeURIComponent(seriesId)}.json`,
    10000
  )) as {
    meta?: {
      videos?: Array<{ id?: string; season?: number; episode?: number }>;
    };
  };
  const videos = Array.isArray(data?.meta?.videos) ? data.meta.videos : [];
  const bySeason = new Map<string, SantsTVEpisode[]>();
  for (const video of videos) {
    const id = String(video.id || '').trim();
    const parts = id.split(':');
    const seasonNum =
      typeof video.season === 'number'
        ? video.season
        : Number.parseInt(parts[1] || '', 10);
    const epNum =
      typeof video.episode === 'number'
        ? video.episode
        : Number.parseInt(parts[2] || '', 10);
    if (!id || !Number.isFinite(seasonNum) || !Number.isFinite(epNum)) continue;
    const season = String(seasonNum);
    const list = bySeason.get(season) || [];
    list.push({
      season,
      episode: String(epNum),
      stremioStreamId: id,
      addonId,
    });
    bySeason.set(season, list);
  }
  const out: Record<string, SantsTVEpisode[]> = {};
  for (const [season, eps] of bySeason) {
    out[season] = eps.sort((a, b) => Number(a.episode) - Number(b.episode));
  }
  return out;
}
