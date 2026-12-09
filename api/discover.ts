// SantsTV+ — /api/discover (função serverless Vercel)
// Descoberta TMDB para as abas Filmes/Séries:
//   GET /api/discover?kind=movie|tv&genre=<idTMDB>&page=<n>
//   GET /api/discover?kind=movie|tv&window=8m&page=<n>
// -> { results: [...], page, totalPages, totalResults, error? }
//
// Cada item: { tmdbId, title, year, releaseDate, poster, genreIds,
//   genres (nomes em pt-BR), voteAverage, overview }.
//
// Regras:
//  - Só devolve títulos do TMDB; o cliente cruza com o catálogo local e
//    só mostra os que existem localmente (são os únicos com stream).
//  - window=8m: lançamentos dos últimos 8 meses, do mais recente para o
//    mais antigo (primary_release_date / first_air_date desc).
//  - genre: os mais populares desse género (popularity desc).
//  - language=pt-BR, region=BR: nomes dos géneros e títulos em português.
//  - Sem TMDB_API_KEY: devolve results: [] com error (nunca crash).
//  - Cache em memória: descoberta 1 h, lista de géneros 24 h.
//
// NOTA: função autocontida de propósito — NÃO importar de ../src.
// A Vercel compila api/*.ts para ESM e imports sem extensão de '../src'
// falhavam no runtime com ERR_MODULE_NOT_FOUND (verificado na 1.0.1).

export type DiscoverKind = 'movie' | 'tv';

export interface TmdbDiscoverItem {
  tmdbId: number;
  title: string;
  year: string;
  releaseDate: string;
  poster: string;
  genreIds: number[];
  genres: string[];
  voteAverage: number;
  overview: string;
}

const TMDB_BASE = 'https://api.themoviedb.org/3';

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/**
 * Janela dos últimos 8 meses: { gte, lte } em AAAA-MM-DD (UTC).
 * Ex.: hoje 2026-12-09 -> gte 2026-04-09, lte 2026-12-09.
 */
export function releasesWindow8Months(now: Date = new Date()): { gte: string; lte: string } {
  const end = new Date(now);
  end.setUTCHours(0, 0, 0, 0);
  const start = new Date(end);
  start.setUTCMonth(start.getUTCMonth() - 8);
  return { gte: isoDate(start), lte: isoDate(end) };
}

function fetchWithTimeout(url: string, ms = 8000): Promise<Response> {
  return fetch(url, {
    signal: AbortSignal.timeout(ms),
    headers: { Accept: 'application/json' },
  });
}

interface GenreCacheEntry {
  at: number;
  names: Map<number, string>;
  list: Array<{ id: number; name: string }>;
}

const GENRE_TTL_MS = 24 * 60 * 60 * 1000;
const genreCache = new Map<DiscoverKind, GenreCacheEntry>();

/** Lista de géneros TMDB em pt-BR (em cache 24 h). */
export async function tmdbGenreList(
  kind: DiscoverKind,
  apiKey: string
): Promise<Array<{ id: number; name: string }>> {
  const hit = genreCache.get(kind);
  if (hit && Date.now() - hit.at < GENRE_TTL_MS) return hit.list;
  const type = kind === 'tv' ? 'tv' : 'movie';
  const params = new URLSearchParams({ api_key: apiKey, language: 'pt-BR' });
  const res = await fetchWithTimeout(`${TMDB_BASE}/genre/${type}/list?${params.toString()}`);
  if (!res.ok) return [];
  const data = (await res.json()) as {
    genres?: Array<{ id?: number; name?: string }>;
  };
  const list = (data.genres || [])
    .filter((g) => typeof g.id === 'number' && typeof g.name === 'string')
    .map((g) => ({ id: g.id as number, name: g.name as string }));
  const names = new Map(list.map((g) => [g.id, g.name]));
  genreCache.set(kind, { at: Date.now(), names, list });
  return list;
}

async function tmdbGenreNames(kind: DiscoverKind, apiKey: string): Promise<Map<number, string>> {
  const hit = genreCache.get(kind);
  if (hit && Date.now() - hit.at < GENRE_TTL_MS) return hit.names;
  await tmdbGenreList(kind, apiKey);
  return genreCache.get(kind)?.names || new Map();
}

/** Converte um resultado bruto do TMDB para o formato do cliente. */
export function mapDiscoverItem(
  raw: {
    id?: number;
    title?: string;
    name?: string;
    release_date?: string;
    first_air_date?: string;
    poster_path?: string | null;
    genre_ids?: number[];
    vote_average?: number;
    overview?: string;
  },
  genreNames: Map<number, string>
): TmdbDiscoverItem | null {
  const tmdbId = typeof raw.id === 'number' ? raw.id : 0;
  const title = String(raw.title || raw.name || '').trim();
  if (!tmdbId || !title) return null;
  const releaseDate = String(raw.release_date || raw.first_air_date || '');
  const year = /^(\d{4})/.test(releaseDate) ? releaseDate.slice(0, 4) : '';
  const genreIds = Array.isArray(raw.genre_ids)
    ? raw.genre_ids.filter((g): g is number => typeof g === 'number')
    : [];
  return {
    tmdbId,
    title,
    year,
    releaseDate,
    poster: raw.poster_path ? `https://image.tmdb.org/t/p/w500${raw.poster_path}` : '',
    genreIds,
    genres: genreIds.map((id) => genreNames.get(id)).filter((n): n is string => !!n),
    voteAverage: typeof raw.vote_average === 'number' ? raw.vote_average : 0,
    overview: String(raw.overview || ''),
  };
}

interface DiscoverCacheEntry {
  at: number;
  body: unknown;
}

const DISCOVER_TTL_MS = 60 * 60 * 1000;
const MAX_DISCOVER_ENTRIES = 200;
const discoverCache = new Map<string, DiscoverCacheEntry>();

export default async function handler(req: any, res: any): Promise<void> {
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  const kind: DiscoverKind = req.query?.kind === 'tv' ? 'tv' : 'movie';
  const genreRaw = String(req.query?.genre || '').trim();
  const genreId = /^\d+$/.test(genreRaw) ? Number(genreRaw) : 0;
  const pageRaw = Number.parseInt(String(req.query?.page || '1'), 10);
  const page = Number.isFinite(pageRaw) && pageRaw >= 1 && pageRaw <= 500 ? pageRaw : 1;
  const window8m = String(req.query?.window || '').trim() === '8m';

  const apiKey = String(process.env.TMDB_API_KEY || '').trim();
  if (!apiKey) {
    res.status(200).json({
      results: [],
      page,
      totalPages: 0,
      totalResults: 0,
      error: 'TMDB_API_KEY não configurada.',
    });
    return;
  }

  const type = kind === 'tv' ? 'tv' : 'movie';
  const params = new URLSearchParams({
    api_key: apiKey,
    language: 'pt-BR',
    region: 'BR',
    include_adult: 'false',
    page: String(page),
  });
  if (window8m) {
    const { gte, lte } = releasesWindow8Months();
    const dateField = kind === 'tv' ? 'first_air_date' : 'primary_release_date';
    params.set(`${dateField}.gte`, gte);
    params.set(`${dateField}.lte`, lte);
    params.set('sort_by', `${dateField}.desc`);
  } else if (genreId) {
    params.set('with_genres', String(genreId));
    params.set('sort_by', 'popularity.desc');
  } else {
    params.set('sort_by', 'popularity.desc');
  }

  const cacheKey = `${kind}|${genreId}|${window8m ? '8m' : ''}|${page}`;
  const hit = discoverCache.get(cacheKey);
  if (hit && Date.now() - hit.at < DISCOVER_TTL_MS) {
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.status(200).json(hit.body);
    return;
  }

  try {
    const [discoverRes, genreNames] = await Promise.all([
      fetchWithTimeout(`${TMDB_BASE}/discover/${type}?${params.toString()}`),
      tmdbGenreNames(kind, apiKey),
    ]);
    if (!discoverRes.ok) {
      res.status(200).json({
        results: [],
        page,
        totalPages: 0,
        totalResults: 0,
        error: `TMDB respondeu HTTP ${discoverRes.status}.`,
      });
      return;
    }
    const data = (await discoverRes.json()) as {
      results?: Array<Parameters<typeof mapDiscoverItem>[0]>;
      page?: number;
      total_pages?: number;
      total_results?: number;
    };
    const results = (data.results || [])
      .map((r) => mapDiscoverItem(r, genreNames))
      .filter((r): r is TmdbDiscoverItem => r !== null);
    const body = {
      results,
      page: typeof data.page === 'number' ? data.page : page,
      totalPages: typeof data.total_pages === 'number' ? data.total_pages : 0,
      totalResults: typeof data.total_results === 'number' ? data.total_results : 0,
    };
    if (discoverCache.size >= MAX_DISCOVER_ENTRIES) {
      const first = discoverCache.keys().next();
      if (!first.done) discoverCache.delete(first.value);
    }
    discoverCache.set(cacheKey, { at: Date.now(), body });
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.status(200).json(body);
  } catch {
    res.status(200).json({
      results: [],
      page,
      totalPages: 0,
      totalResults: 0,
      error: 'O TMDB não respondeu.',
    });
  }
}
