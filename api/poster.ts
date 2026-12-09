// SantsTV+ — /api/poster (função serverless Vercel)
// Devolve o poster de um filme/série: GET /api/poster?title=...&year=...&kind=movie|tv
// -> { poster: <url https da imagem> | null, source: 'tmdb'|'itunes'|'tvmaze'|null }
//
// Os shards VOD do catálogo só trazem título + tokens de stream — nenhum
// poster. Esta função procura o poster em serviços externos, sem nunca
// devolver o poster de um título diferente (casamento por título + ano).
//
// Ordem de procura:
//   (a) TMDB (search/movie ou search/tv, language=pt-BR) — só quando a
//       variável de ambiente TMDB_API_KEY está definida (não está hoje);
//       sem chave, este passo é saltado sem erro.
//   (b) Filmes: iTunes Search API (sem chave, country=BR, lang=pt_br).
//   (c) Séries: TVMaze (sem chave).
// Sem casamento, devolve poster: null — o cliente mantém o cartão de título.
//
// NOTA: esta função é autocontida de propósito — NÃO importar de ../src.
// A Vercel compila api/*.ts para ESM e imports sem extensão de '../src'
// falhavam no runtime com ERR_MODULE_NOT_FOUND (verificado na 1.0.1).
// Os ajudantes de casamento (normalizePosterTitle / posterTitleScore /
// pickPosterCandidate) são exportados só para os testes os poderem usar.

type PosterKind = 'movie' | 'tv';

export interface PosterCandidate {
  title: string;
  year?: string;
  poster: string;
}

/** Artigos/preposições ignorados na comparação de títulos. */
const POSTER_STOPWORDS = new Set([
  'the', 'a', 'an', 'o', 'os', 'as', 'de', 'do', 'da', 'dos', 'das', 'e', 'em',
  'um', 'uma', 'uns', 'umas', 'el', 'la', 'los', 'las', 'del', 'en', 'y', 'le',
  'les', 'des', 'du',
]);

/**
 * Normaliza um título para comparação: sem acentos, minúsculas, só
 * [a-z0-9 ] e sem artigos/preposições (para 'The Matrix' casar com
 * 'Matrix' e 'A Origem' casar com 'Origem').
 */
export function normalizePosterTitle(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((token) => token && !POSTER_STOPWORDS.has(token))
    .join(' ')
    .trim();
}

function titleTokens(normalized: string): string[] {
  return normalized.split(' ').filter(Boolean);
}

/**
 * Semelhança entre dois títulos (coeficiente de Dice sobre tokens, 0..1).
 * Ex.: 'matrix' vs 'matrix' = 1; 'the matrix' vs 'matrix' = 1;
 * 'breaking bad' vs 'breaking dad' = 0.5 (rejeitado pelo limiar 0.6).
 */
export function posterTitleScore(a: string, b: string): number {
  const setA = new Set(titleTokens(normalizePosterTitle(a)));
  const setB = new Set(titleTokens(normalizePosterTitle(b)));
  if (!setA.size || !setB.size) return 0;
  let inter = 0;
  for (const token of setA) if (setB.has(token)) inter++;
  return (2 * inter) / (setA.size + setB.size);
}

/** Extrai o ano (AAAA) do início de uma data ISO (release_date/premiered). */
export function posterYearOf(dateStr?: string | null): string {
  const m = String(dateStr || '').match(/^(\d{4})/);
  return m ? m[1] : '';
}

/**
 * Escolhe o melhor candidato: título tem de casar (>= 0.6) e, quando o
 * título pedido e o candidato têm ano, o ano tem de ser igual. Devolve
 * null quando nada casa — nunca devolver um poster errado.
 */
export function pickPosterCandidate<T extends PosterCandidate>(
  candidates: T[],
  wantedTitle: string,
  wantedYear?: string
): T | null {
  let best: T | null = null;
  let bestScore = 0;
  for (const candidate of candidates || []) {
    if (!candidate || !candidate.poster || !candidate.title) continue;
    const score = posterTitleScore(wantedTitle, candidate.title);
    if (score < 0.6) continue;
    const candidateYear = candidate.year || '';
    if (wantedYear && candidateYear && candidateYear !== wantedYear) continue;
    if (score > bestScore) {
      best = candidate;
      bestScore = score;
    }
  }
  return best;
}

function fetchWithTimeout(url: string, ms = 8000): Promise<Response> {
  return fetch(url, {
    signal: AbortSignal.timeout(ms),
    headers: { Accept: 'application/json' },
  });
}

async function fetchTmdbPoster(
  title: string,
  year: string,
  kind: PosterKind,
  apiKey: string
): Promise<PosterCandidate | null> {
  const type = kind === 'tv' ? 'tv' : 'movie';
  const params = new URLSearchParams({
    api_key: apiKey,
    language: 'pt-BR',
    query: title,
  });
  if (year) {
    if (kind === 'tv') params.set('first_air_date_year', year);
    else params.set('year', year);
  }
  const res = await fetchWithTimeout(
    `https://api.themoviedb.org/3/search/${type}?${params.toString()}`
  );
  if (!res.ok) return null;
  const data = (await res.json()) as {
    results?: Array<{
      title?: string;
      name?: string;
      release_date?: string;
      first_air_date?: string;
      poster_path?: string | null;
    }>;
  };
  const candidates: PosterCandidate[] = (data.results || [])
    .slice(0, 5)
    .map((r) => ({
      title: r.title || r.name || '',
      year: posterYearOf(r.release_date || r.first_air_date),
      poster: r.poster_path ? `https://image.tmdb.org/t/p/w500${r.poster_path}` : '',
    }))
    .filter((c) => c.title && c.poster);
  return pickPosterCandidate(candidates, title, year);
}

async function fetchItunesPoster(title: string, year: string): Promise<PosterCandidate | null> {
  const params = new URLSearchParams({
    term: title,
    country: 'BR',
    lang: 'pt_br',
    media: 'movie',
    entity: 'movie',
    limit: '5',
  });
  const res = await fetchWithTimeout(`https://itunes.apple.com/search?${params.toString()}`);
  if (!res.ok) return null;
  const data = (await res.json()) as {
    results?: Array<{ trackName?: string; releaseDate?: string; artworkUrl100?: string }>;
  };
  const candidates: PosterCandidate[] = (data.results || [])
    .map((r) => ({
      title: r.trackName || '',
      year: posterYearOf(r.releaseDate),
      poster: r.artworkUrl100
        ? String(r.artworkUrl100).replace('100x100bb', '600x600bb')
        : '',
    }))
    .filter((c) => c.title && c.poster);
  return pickPosterCandidate(candidates, title, year);
}

async function fetchTvmazePoster(title: string, year: string): Promise<PosterCandidate | null> {
  const res = await fetchWithTimeout(
    `https://api.tvmaze.com/search/shows?q=${encodeURIComponent(title)}`
  );
  if (!res.ok) return null;
  const data = (await res.json()) as Array<{
    show?: {
      name?: string;
      premiered?: string | null;
      image?: { medium?: string; original?: string } | null;
    };
  }>;
  const candidates: PosterCandidate[] = (data || [])
    .map((r) => ({
      title: r.show?.name || '',
      year: posterYearOf(r.show?.premiered),
      poster: r.show?.image?.original || r.show?.image?.medium || '',
    }))
    .filter((c) => c.title && c.poster);
  return pickPosterCandidate(candidates, title, year);
}

interface PosterCacheEntry {
  poster: string | null;
  source: string | null;
  at: number;
}

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 1000;
const cache = new Map<string, PosterCacheEntry>();

export default async function handler(req: any, res: any): Promise<void> {
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  const title = String(req.query?.title || '').trim().slice(0, 200);
  const yearRaw = String(req.query?.year || '').trim();
  const year = /^\d{4}$/.test(yearRaw) ? yearRaw : '';
  const kind: PosterKind = req.query?.kind === 'tv' ? 'tv' : 'movie';
  if (!title) {
    res.status(400).json({ poster: null, source: null, error: 'Falta o título.' });
    return;
  }

  const cacheKey = `${kind}|${normalizePosterTitle(title)}|${year}`;
  const hit = cache.get(cacheKey);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.status(200).json({ poster: hit.poster, source: hit.source });
    return;
  }

  let found: PosterCandidate | null = null;
  let source: string | null = null;
  const tmdbKey = String(process.env.TMDB_API_KEY || '').trim();
  if (tmdbKey) {
    try {
      found = await fetchTmdbPoster(title, year, kind, tmdbKey);
      if (found) source = 'tmdb';
    } catch {
      found = null;
    }
  }
  if (!found && kind === 'movie') {
    try {
      found = await fetchItunesPoster(title, year);
      if (found) source = 'itunes';
    } catch {
      found = null;
    }
  }
  if (!found && kind === 'tv') {
    try {
      found = await fetchTvmazePoster(title, year);
      if (found) source = 'tvmaze';
    } catch {
      found = null;
    }
  }

  const poster = found ? found.poster : null;
  if (cache.size >= MAX_CACHE_ENTRIES) {
    const first = cache.keys().next();
    if (!first.done) cache.delete(first.value);
  }
  cache.set(cacheKey, { poster, source, at: Date.now() });
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.status(200).json({ poster, source });
}
