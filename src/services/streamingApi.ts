// ---------------------------------------------------------------------------
// SantsTV+ — acesso às fontes de catálogo (Saimo, EmbedTV, addons)
// RECONSTRUÍDO (2026-12-08): este ficheiro veio com 0 bytes no export do
// AI Studio. O que está aqui:
//  - validateAndFetchStremioAddon / inspectKodiSourceUrl: a API exata que
//    AddonsView.tsx importa (assinaturas e retornos inferidos do uso).
//  - loadSaimoCatalogs / fetchEmbedTvCatalogs: orquestração nova, construída
//    sobre os utils intactos (saimoParser, iptvFallback, embedtv, epg).
//    Os nomes exatos dos ficheiros de shard VOD Saimo não constam do
//    export; o carregamento tenta vários candidatos e tolera falhas —
//    ver comentários em fetchSaimoVod.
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
  SaimoEpisode,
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
import {
  DEFAULT_SAIMO_CHANNELS_URL,
  DEFAULT_SAIMO_VOD_URL,
  normalizeSaimoBaseUrl,
  parseSaimoCategoriasTxt,
  parseSaimoChannelsTxt,
  parseSaimoFilmesShard,
  parseSaimoIndiceTxt,
  parseSaimoSeriesEpisodes,
  parseSaimoSeriesShard,
  slugifyName,
} from '../utils/saimoParser';
import { proxyStreamUrl } from '../utils/streamProxy';

const FETCH_TIMEOUT_MS = 12000;

export async function fetchText(url: string, timeoutMs = FETCH_TIMEOUT_MS): Promise<string> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status} em ${url}`);
    return await res.text();
  } finally {
    window.clearTimeout(timeout);
  }
}

export async function fetchJson(url: string, timeoutMs = FETCH_TIMEOUT_MS): Promise<unknown> {
  const text = await fetchText(url, timeoutMs);
  return JSON.parse(text);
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
  const data = await fetchJson(manifestUrl);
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
// Saimo — canais
// ---------------------------------------------------------------------------

export interface SaimoChannelsResult {
  items: MediaItem[];
  categories: import('../types/media').Category[];
  sourceUrl: string | null;
  errors: string[];
}

export async function fetchSaimoChannels(
  channelsUrl: string
): Promise<SaimoChannelsResult> {
  const base = normalizeSaimoBaseUrl(channelsUrl, DEFAULT_SAIMO_CHANNELS_URL);
  const candidates = /\.txt$/i.test(base)
    ? [base]
    : [`${base}catalogo.txt`, `${base}canais.txt`, base];
  const errors: string[] = [];
  const items: MediaItem[] = [];
  const catById = new Map<string, import('../types/media').Category>();
  let sourceUrl: string | null = null;
  for (const url of candidates) {
    try {
      const text = await fetchText(url);
      const parsed = parseSaimoChannelsTxt(text);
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

export async function fetchSaimoEpg(channelsUrl: string): Promise<Record<string, EPGProgram[]>> {
  const base = normalizeSaimoBaseUrl(channelsUrl, DEFAULT_SAIMO_CHANNELS_URL);
  const candidates = [`${base}epg.json`, `${base}guia.txt`];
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
// Saimo — VOD (filmes/séries por shards de letra)
// ---------------------------------------------------------------------------

export interface SaimoVodResult {
  movies: MediaItem[];
  series: MediaItem[];
  categories: import('../types/media').Category[];
  errors: string[];
}

function buildCatIds(tags: string[]): Record<string, string> {
  const catIds: Record<string, string> = { 'Todos Saimo': 'cat-all' };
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
    `${base}${kind}-${safeLetter}.txt`,
    `${base}${kind}/${safeLetter}.txt`,
    `${base}${safeLetter}-${kind}.txt`,
    `${base}${safeLetter}.txt`,
  ];
  const hit = await firstOk(candidates);
  return hit ? hit.text : null;
}

export async function fetchSaimoVod(vodUrl: string): Promise<SaimoVodResult> {
  const base = normalizeSaimoBaseUrl(vodUrl, DEFAULT_SAIMO_VOD_URL);
  const errors: string[] = [];
  const movies: MediaItem[] = [];
  const series: MediaItem[] = [];
  const catById = new Map<string, import('../types/media').Category>();

  const indiceHit = await firstOk([`${base}indice.txt`, `${base}index.txt`]);
  if (!indiceHit) {
    return { movies, series, categories: [], errors: ['indice.txt do VOD não encontrado'] };
  }
  const indice = parseSaimoIndiceTxt(indiceHit.text);

  let movieTags = new Map<string, string[]>();
  let seriesTags = new Map<string, string[]>();
  try {
    const catsText = await fetchText(`${base}categorias.txt`);
    const cats = parseSaimoCategoriasTxt(catsText);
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
        movies.push(...parseSaimoFilmesShard(filmesText, indice.baseMap, movieTags, shard.letter, catIds));
      }
      const seriesText = await fetchShardText(base, shard.letter, 'series');
      if (seriesText) {
        series.push(...parseSaimoSeriesShard(seriesText, seriesTags, shard.letter, catIds));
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

/** Episódios de uma série Saimo (carregados a pedido no detalhe). */
export async function fetchSaimoSeriesEpisodesFor(
  item: MediaItem,
  vodUrl: string
): Promise<Record<string, SaimoEpisode[]>> {
  const base = normalizeSaimoBaseUrl(vodUrl, DEFAULT_SAIMO_VOD_URL);
  const indiceHit = await firstOk([`${base}indice.txt`, `${base}index.txt`]);
  if (!indiceHit) return {};
  const indice = parseSaimoIndiceTxt(indiceHit.text);
  const name = item.name || item.title || '';
  const letter = (name.trim().charAt(0) || '#').toUpperCase();
  const shardText = await fetchShardText(base, letter, 'series');
  if (!shardText) return {};
  return parseSaimoSeriesEpisodes(shardText, name, String(item.year || ''), indice.baseMap);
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
// Catálogo completo (Saimo + EmbedTV + fallback local)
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

export async function loadSaimoCatalogs(
  listSources: ListSourcesConfig
): Promise<LoadedCatalogs> {
  const errors: string[] = [];
  const loadedFrom: string[] = [];

  const [saimoChannels, saimoVod, saimoEpg, embedTv] = await Promise.all([
    fetchSaimoChannels(listSources.channelsUrl).catch((e) => {
      errors.push(e instanceof Error ? e.message : String(e));
      return { items: [], categories: [], sourceUrl: null, errors: [] as string[] };
    }),
    fetchSaimoVod(listSources.vodUrl).catch((e) => {
      errors.push(e instanceof Error ? e.message : String(e));
      return { movies: [], series: [], categories: [], errors: [] as string[] };
    }),
    fetchSaimoEpg(listSources.channelsUrl).catch(() => ({} as Record<string, EPGProgram[]>)),
    fetchEmbedTvCatalogs().catch((e) => {
      errors.push(e instanceof Error ? e.message : String(e));
      return { channels: [], events: [], epg: {}, errors: [] as string[] };
    }),
  ]);

  if (saimoChannels.items.length) loadedFrom.push('Saimo (canais)');
  if (saimoVod.movies.length || saimoVod.series.length) loadedFrom.push('Saimo (VOD)');
  if (embedTv.channels.length) loadedFrom.push('EmbedTV');

  const channels = mergeChannels(saimoChannels.items, embedTv.channels);
  const channelCategories = [
    ...saimoChannels.categories,
    ...embedTv.channels
      .map((c) => c.category_name)
      .filter((n, i, a): n is string => Boolean(n) && a.indexOf(n) === i)
      .filter((n) => !saimoChannels.categories.some((c) => c.category_name === n))
      .map((n) => ({ category_id: slugifyName(n), category_name: n, parent_id: 0 })),
  ];

  const epgMap: Record<string, EPGProgram[]> = { ...buildFallbackEPGMap(), ...saimoEpg, ...embedTv.epg };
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
  if (fallbackUsed) loadedFrom.push('fallback local (Saimo/EmbedTV sem resposta)');

  const catalogs: CatalogMap = {
    canais: {
      categories: finalCategories,
      items: finalChannels,
      loaded: true,
      error: fallbackUsed ? 'Listas remotas sem resposta; a usar canais de reserva.' : null,
    },
    filmes: {
      categories: saimoVod.categories,
      items: saimoVod.movies,
      loaded: true,
      error: saimoVod.movies.length ? null : 'Nenhum filme carregado do VOD Saimo.',
    },
    series: {
      categories: saimoVod.categories,
      items: saimoVod.series,
      loaded: true,
      error: saimoVod.series.length ? null : 'Nenhuma série carregada do VOD Saimo.',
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

/** Fontes ordenadas para o player; URLs http são reescritas para /api/proxy. */
export function resolveItemSources(item: MediaItem | null | undefined): StreamSource[] {
  if (!item) return [];
  let sources: StreamSource[] = [];
  if (Array.isArray(item.saimo_sources) && item.saimo_sources.length) {
    sources = item.saimo_sources.map((s, i) => ({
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
  return sources.map((s) => ({
    ...s,
    url: proxyStreamUrl(s.url),
  }));
}

/** Fontes de um stream Stremio (addon), ordenadas e com http via proxy. */
export function resolveStremioSources(
  streams: Array<{ url?: string; name?: string; title?: string; description?: string; behaviorHints?: { notWebReady?: boolean } }>
): StreamSource[] {
  return buildRankedSources(streams).map((s) => ({
    ...s,
    url: proxyStreamUrl(s.url),
    kind: 'video' as const,
  }));
}
