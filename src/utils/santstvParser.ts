// ---------------------------------------------------------------------------
// SantsTV+ — parser dos formatos SantsTV (canais-santstv / filmes-santstv)
// RECONSTRUÍDO (2026-12-08): este ficheiro veio com 0 bytes no export do
// AI Studio. A API exata é a especificada pelo teste intacto
// src/utils/santstvParser.test.ts — todos os testes desse ficheiro passam.
// Formatos:
//  - canais: blocos `canal: / categoria: / logo: / fonte: / qualidade: /
//    nome: / referer: / agente: / chave:`; linhas em branco e comentários
//    são ignorados e NÃO terminam um bloco (o catalogo.txt real tem
//    linhas em branco dentro dos blocos).
//  - VOD: `indice.txt` (bases + shards por letra), `categorias.txt`
//    (f|s \t título \t tag), shards de filmes/séries por letra.
// ---------------------------------------------------------------------------

import type { Category, MediaItem, SantsTVEpisode, StreamSource } from '../types/media';

export const DEFAULT_SANTSTV_CHANNELS_URL = 'https://canais-saimo.pages.dev/';
export const DEFAULT_SANTSTV_VOD_URL = 'https://filmes-saimo.pages.dev/';

export function slugifyName(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Normaliza uma base SantsTV: só http(s) é aceite; um ficheiro .txt é
 * preservado tal como está; qualquer outro caminho ganha '/' no fim.
 */
export function normalizeSantsTVBaseUrl(input: string, fallback: string): string {
  const trimmed = String(input || '').trim();
  if (!trimmed) return fallback;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return fallback;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return fallback;
  const path = parsed.pathname || '';
  if (/\.txt$/i.test(path)) return parsed.toString();
  if (path.endsWith('/')) return parsed.toString();
  parsed.pathname = `${path}/`;
  return parsed.toString();
}

/** Ordena fontes: https primeiro, sem referer antes das protegidas. */
export function rankSantsTVSources(sources: StreamSource[]): StreamSource[] {
  return sources
    .map((s, i) => ({ s, i }))
    .sort((a, b) => {
      const aHttps = a.s.url.toLowerCase().startsWith('https:') ? 0 : 1;
      const bHttps = b.s.url.toLowerCase().startsWith('https:') ? 0 : 1;
      if (aHttps !== bHttps) return aHttps - bHttps;
      const aRef = a.s.referer ? 1 : 0;
      const bRef = b.s.referer ? 1 : 0;
      if (aRef !== bRef) return aRef - bRef;
      return a.i - b.i;
    })
    .map(({ s }) => s);
}

function isDeadSourceUrl(url: string): boolean {
  return /(^|\/)error\.txt(\?|$)/i.test(url) || /desativado\.invalid/i.test(url);
}

export function parseSantsTVChannelsTxt(text: string): {
  items: MediaItem[];
  categories: Category[];
} {
  const items: MediaItem[] = [];
  const categories: Category[] = [];
  const categoryByName = new Map<string, Category>();

  const categoryFor = (name: string): Category => {
    const existing = categoryByName.get(name);
    if (existing) return existing;
    const cat: Category = {
      category_id: slugifyName(name) || 'outros',
      category_name: name,
      parent_id: 0,
    };
    categoryByName.set(name, cat);
    categories.push(cat);
    return cat;
  };

  let current: {
    name: string;
    categoryName: string;
    logo: string;
    sources: StreamSource[];
  } | null = null;
  let pendingSource: StreamSource | null = null;

  const flush = () => {
    if (!current || !current.name) {
      current = null;
      pendingSource = null;
      return;
    }
    const sources = rankSantsTVSources(current.sources);
    if (!sources.length) {
      current = null;
      pendingSource = null;
      return;
    }
    const category = categoryFor(current.categoryName || 'Abertos');
    const slug = slugifyName(current.name);
    const item: MediaItem = {
      id: `santstv:${slug}`,
      stream_id: `santstv:${slug}`,
      name: current.name,
      stream_icon: current.logo || '',
      stream_type: 'live',
      stream_url: sources[0].url,
      embed_players: sources.map((s) => s.url),
      category_id: category.category_id,
      category_ids: [String(category.category_id)],
      category_name: category.category_name,
      epg_slug: slug,
      santstv_sources: sources,
      _view: 'canais',
    };
    items.push(item);
    current = null;
    pendingSource = null;
  };

  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    // Linhas em branco e comentários são ignorados — NÃO terminam o bloco:
    // o catalogo.txt real tem linhas em branco dentro do bloco (logo: /
    // fonte:). Só um novo `canal:` (ou o fim do ficheiro) fecha o canal.
    if (!line || line.startsWith('#')) continue;
    const match = line.match(/^([a-zA-Z]+):\s*(.*)$/);
    if (!match) continue;
    const key = match[1].toLowerCase();
    const value = match[2].trim();
    if (key === 'canal') {
      flush();
      current = { name: value, categoryName: 'Abertos', logo: '', sources: [] };
      pendingSource = null;
      continue;
    }
    if (!current) continue;
    if (key === 'categoria') {
      current.categoryName = value || 'Abertos';
    } else if (key === 'logo') {
      current.logo = value;
    } else if (key === 'fonte') {
      if (!value || isDeadSourceUrl(value)) {
        // Fonte morta: descarta também qualidade/referer/agente seguintes.
        pendingSource = null;
        continue;
      }
      const source: StreamSource = { url: value, kind: 'video' };
      current.sources.push(source);
      pendingSource = source;
    } else if (key === 'qualidade') {
      if (pendingSource) pendingSource.quality = value;
    } else if (key === 'nome') {
      if (pendingSource) pendingSource.label = value;
    } else if (key === 'referer') {
      if (pendingSource) pendingSource.referer = value;
    } else if (key === 'agente') {
      if (pendingSource) pendingSource.userAgent = value;
    } else if (key === 'chave') {
      if (pendingSource) pendingSource.clearKey = value;
    }
  }
  flush();

  // Rótulos legíveis para as fontes (depois da ordenação final).
  // Um `nome:` explícito da lista é preservado.
  for (const item of items) {
    (item.santstv_sources || []).forEach((s, i) => {
      if (!s.label) {
        s.label = s.quality ? `Fonte ${i + 1} · ${s.quality}` : `Fonte ${i + 1}`;
      }
    });
  }

  return { items, categories };
}

export interface SantsTVShardInfo {
  letter: string;
  movieCount: number;
  seriesCount: number;
  partCount: number;
}

export interface SantsTVIndice {
  baseMap: Map<string, string>;
  shards: SantsTVShardInfo[];
}

export function parseSantsTVIndiceTxt(text: string): SantsTVIndice {
  const baseMap = new Map<string, string>();
  const shards: SantsTVShardInfo[] = [];
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const baseMatch = line.match(/^base:\s*(\S+)\s+(\S+)\s*$/i);
    if (baseMatch) {
      const [, id, url] = baseMatch;
      if (/desativado\.invalid/i.test(url)) continue;
      baseMap.set(id, url);
      continue;
    }
    // Uma linha de shard tem 4 colunas separadas por tab; a letra pode
    // ser '#' — por isso o teste de shard vem antes do descarte de
    // comentários (que são linhas '#' sem colunas numéricas).
    const parts = line.split('\t');
    if (parts.length >= 4 && /^\d+$/.test(parts[1].trim())) {
      shards.push({
        letter: parts[0].trim(),
        movieCount: Number.parseInt(parts[1], 10) || 0,
        seriesCount: Number.parseInt(parts[2], 10) || 0,
        partCount: Number.parseInt(parts[3], 10) || 0,
      });
    }
  }
  return { baseMap, shards };
}

/**
 * Expande um token `id:caminho` com a base do indice. Insere `.mp4`
 * antes de uma query string quando o caminho ainda não tem extensão.
 */
export function resolveSantsTVStreamToken(
  token: string,
  baseMap: Map<string, string>
): string | null {
  const raw = String(token || '').trim();
  const sep = raw.indexOf(':');
  if (sep <= 0) return null;
  const base = baseMap.get(raw.slice(0, sep));
  if (!base) return null;
  const rest = raw.slice(sep + 1);
  if (!rest) return null;
  const q = rest.indexOf('?');
  const path = q >= 0 ? rest.slice(0, q) : rest;
  const query = q >= 0 ? rest.slice(q) : '';
  const withExt = /\.mp4$/i.test(path) ? path : `${path}.mp4`;
  const baseUrl = base.endsWith('/') ? base : `${base}/`;
  return `${baseUrl}${withExt}${query}`;
}

const TAG_DISPLAY: Record<string, string> = {
  kids: 'Kids',
  dorama: 'Doramas',
  anime: 'Animes',
  infantil: 'Infantil',
  desenho: 'Desenhos',
  acao: 'Ação',
  ação: 'Ação',
  aventura: 'Aventura',
  comedia: 'Comédias',
  comédia: 'Comédias',
  drama: 'Dramas',
  terror: 'Terror',
  suspense: 'Suspense',
  romance: 'Romance',
  ficcao: 'Ficção',
  ficção: 'Ficção',
  documentario: 'Documentários',
  documentário: 'Documentários',
  esporte: 'Esportes',
  musical: 'Musicais',
  guerra: 'Guerra',
  crime: 'Crime',
  fantasia: 'Fantasia',
  familia: 'Família',
  família: 'Família',
};

function displayTag(tag: string): string {
  const key = String(tag || '').trim().toLowerCase();
  if (TAG_DISPLAY[key]) return TAG_DISPLAY[key];
  return key ? key.charAt(0).toUpperCase() + key.slice(1) : key;
}

export function parseSantsTVCategoriasTxt(text: string): {
  movieTags: Map<string, string[]>;
  seriesTags: Map<string, string[]>;
} {
  const movieTags = new Map<string, string[]>();
  const seriesTags = new Map<string, string[]>();
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const parts = line.split('\t');
    if (parts.length < 3) continue;
    const kind = parts[0].trim().toLowerCase();
    const title = parts[1].trim().toLowerCase();
    const tag = displayTag(parts[2]);
    if (!title || !tag) continue;
    const map = kind === 's' ? seriesTags : movieTags;
    const list = map.get(title) || [];
    if (!list.includes(tag)) list.push(tag);
    map.set(title, list);
  }
  return { movieTags, seriesTags };
}

function splitTitleYear(raw: string): { name: string; year: string } {
  const match = raw.trim().match(/^(.*?)\s*\((\d{4})\)\s*$/);
  if (match) return { name: match[1].trim(), year: match[2] };
  return { name: raw.trim(), year: '' };
}

function resolveTokenOrUrl(token: string, baseMap: Map<string, string>): string | null {
  const value = String(token || '').trim();
  if (!value) return null;
  if (/^https?:\/\//i.test(value)) return value;
  if (/^\d+:/.test(value)) return resolveSantsTVStreamToken(value, baseMap);
  return null;
}

function categoryIdsFor(
  tags: string[] | undefined,
  letter: string,
  catIds: Record<string, string>
): string[] {
  const ids: string[] = [];
  for (const tag of tags || []) {
    const id = catIds[tag];
    if (id && !ids.includes(id)) ids.push(id);
  }
  const letterId = catIds[`Letra ${letter}`];
  if (letterId && !ids.includes(letterId)) ids.push(letterId);
  return ids;
}

/**
 * Letra do shard do catálogo a que um título pertence — a mesma regra
 * do `indice.txt`: a primeira letra do título, sem acentos (É→E,
 * Á→A), em maiúsculas; quando o título não começa por letra
 * (ex.: `(Des)encanto`, `#Amor`, `.hack`, `100 Code`, `07 Ghost`),
 * o catálogo mete-o no shard `#`. Verificado nos ficheiros reais:
 * `series-#.txt` não tem nenhuma linha a começar por letra (nem
 * acentuada) e `series-E.txt` traz 16 títulos a começar por É/È/Ê.
 * O código antigo usava o primeiro carácter cru (`(` → `%28`) e pedia
 * `series-%28-0.txt` (404) para `(Des)encanto`, por isso nenhuma série
 * do shard `#` mostrava episódios.
 */
export function santstvShardLetterForTitle(name: string): string {
  const first = String(name || '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .charAt(0)
    .toUpperCase();
  return /^[A-Z]$/.test(first) ? first : '#';
}

export function parseSantsTVFilmesShard(
  text: string,
  baseMap: Map<string, string>,
  movieTags: Map<string, string[]>,
  letter: string,
  catIds: Record<string, string>
): MediaItem[] {
  const items: MediaItem[] = [];
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const cols = line.split('\t');
    if (cols.length < 2) continue;
    const rawTitle = cols[0].trim();
    const { name, year } = splitTitleYear(rawTitle);
    if (!name) continue;
    const sources: StreamSource[] = [];
    for (const col of cols.slice(1)) {
      const trimmed = col.trim();
      if (!trimmed) continue;
      const eq = trimmed.indexOf('=');
      const language = eq > 0 ? trimmed.slice(0, eq).trim() : undefined;
      const tokenList = (eq > 0 ? trimmed.slice(eq + 1) : trimmed)
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      for (const token of tokenList) {
        const url = resolveTokenOrUrl(token, baseMap);
        if (!url) continue;
        sources.push({ url, kind: 'video', language });
      }
    }
    const ranked = rankSantsTVSources(sources);
    if (!ranked.length) continue;
    ranked.forEach((s, i) => {
      s.label = s.language ? `Fonte ${i + 1} · ${s.language}` : `Fonte ${i + 1}`;
    });
    const tags =
      movieTags.get(rawTitle.toLowerCase()) || movieTags.get(name.toLowerCase());
    const categoryIds = categoryIdsFor(tags, letter, catIds);
    const slug = slugifyName(name);
    items.push({
      id: `santstv-filme:${slug}-${year || 'x'}`,
      stream_id: `santstv-filme:${slug}-${year || 'x'}`,
      name,
      year: year || undefined,
      stream_type: 'movie',
      stream_url: ranked[0].url,
      category_ids: categoryIds,
      category_id: categoryIds[0],
      category_name: tags?.[0] || 'Filmes',
      santstv_sources: ranked,
      santstv_shard: letter,
      _view: 'filmes',
    });
  }
  return items;
}

export function parseSantsTVSeriesShard(
  text: string,
  seriesTags: Map<string, string[]>,
  letter: string,
  catIds: Record<string, string>
): MediaItem[] {
  const items: MediaItem[] = [];
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const cols = line.split('\t');
    const name = (cols[0] || '').trim();
    if (!name) continue;
    const year = (cols[1] || '').trim();
    const part = Number.parseInt((cols[2] || '0').trim(), 10) || 0;
    const tags = seriesTags.get(name.toLowerCase());
    const categoryIds = categoryIdsFor(tags, letter, catIds);
    const slug = slugifyName(name);
    items.push({
      id: `santstv-serie:${slug}-${year || 'sempano'}-p${part}`,
      stream_id: `santstv-serie:${slug}-${year || 'sempano'}-p${part}`,
      series_id: `santstv-serie:${slug}-${year || 'sempano'}-p${part}`,
      name,
      year: year || undefined,
      stream_type: 'series',
      category_ids: categoryIds,
      category_id: categoryIds[0],
      category_name: tags?.[0] || 'Séries',
      santstv_part: part,
      santstv_shard: letter,
      _view: 'series',
    });
  }
  return items;
}

/** Tira o id do TMDB entre colchetes do fim do título do cabeçalho. */
export function stripSeriesHeaderTmdbId(rawName: string): string {
  return String(rawName || '').replace(/\s*\[\d+\]\s*$/, '').trim();
}

/**
 * Id do TMDB do cabeçalho `@Título [id]` do ficheiro de episódios da
 * série (ou null, quando o cabeçalho não traz o id). É o mesmo id que o
 * Saimo usa para a URL determinística do NixPlay de cada episódio.
 */
export function extractSeriesTmdbId(
  partText: string,
  seriesName: string,
  year: string
): string | null {
  const wantedName = String(seriesName || '').trim().toLowerCase();
  const wantedYear = String(year || '').trim();
  for (const rawLine of String(partText || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line.startsWith('@')) continue;
    const header = line.slice(1).split('\t');
    const rawName = (header[0] || '').trim();
    const match = /\s*\[(\d+)\]\s*$/.exec(rawName);
    if (!match) continue;
    const headerName = stripSeriesHeaderTmdbId(rawName).toLowerCase();
    const headerYear = (header[1] || '').trim();
    if (
      headerName === wantedName &&
      (wantedYear ? headerYear === wantedYear : !headerYear)
    ) {
      return match[1];
    }
  }
  return null;
}

export function parseSantsTVSeriesEpisodes(
  shardText: string,
  seriesName: string,
  year: string,
  baseMap: Map<string, string>
): Record<string, SantsTVEpisode[]> {
  const wantedName = String(seriesName || '').trim().toLowerCase();
  const wantedYear = String(year || '').trim();
  const bySeason = new Map<string, Map<string, SantsTVEpisode>>();

  let inSection = false;
  for (const rawLine of String(shardText || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('@')) {
      const header = line.slice(1).split('\t');
      // O cabeçalho pode trazer o id do TMDB entre colchetes
      // ("@Mistérios sem Solução [105177]") ou o ano por tabulador
      // ("@Mob Psycho 100\t2016"): nenhum dos dois faz parte do título.
      const headerName = stripSeriesHeaderTmdbId((header[0] || '').trim()).toLowerCase();
      const headerYear = (header[1] || '').trim();
      inSection =
        headerName === wantedName &&
        (wantedYear ? headerYear === wantedYear : !headerYear);
      continue;
    }
    if (!inSection || line.startsWith('#')) continue;
    const cols = line.split('\t');
    if (cols.length < 4) continue;
    const season = cols[0].trim();
    const episode = cols[1].trim();
    const language = cols[2].trim() || undefined;
    const tokens = cols[3].split(',').map((t) => t.trim()).filter(Boolean);
    const sources: StreamSource[] = [];
    for (const token of tokens) {
      const url = resolveTokenOrUrl(token, baseMap);
      if (!url) continue;
      sources.push({ url, kind: 'video', language });
    }
    if (!sources.length) continue;
    let seasonMap = bySeason.get(season);
    if (!seasonMap) {
      seasonMap = new Map<string, SantsTVEpisode>();
      bySeason.set(season, seasonMap);
    }
    const existing = seasonMap.get(episode);
    if (existing) {
      existing.sources = rankSantsTVSources([...(existing.sources || []), ...sources]);
    } else {
      seasonMap.set(episode, {
        season,
        episode,
        sources: rankSantsTVSources(sources),
      });
    }
  }

  const out: Record<string, SantsTVEpisode[]> = {};
  for (const [season, eps] of bySeason) {
    out[season] = [...eps.values()].sort(
      (a, b) => (Number.parseInt(a.episode, 10) || 0) - (Number.parseInt(b.episode, 10) || 0)
    );
  }
  return out;
}
