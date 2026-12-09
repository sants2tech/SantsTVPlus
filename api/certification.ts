// SantsTV+ — /api/certification (função serverless Vercel)
// Classificação indicativa de um título:
//   GET /api/certification?kind=movie|tv&tmdbId=<id>
// -> { certification: "L"|"10"|"12"|"14"|"16"|"18"|null }
//
// Fonte: TMDB release_dates (filmes) / content_ratings (séries).
// Preferência: Brasil (BR) primeiro; sem classificação BR, usa a dos
// EUA (US); sem nenhuma, null — nunca se inventa uma classificação.
// A classificação é cara de obter em lista (1 pedido por título), por
// isso o cliente só a pede para o título aberto no detalhe (lazy).
// Cache em memória 24 h. Sem TMDB_API_KEY: certification null.
//
// NOTA: função autocontida de propósito — NÃO importar de ../src.
// A Vercel compila api/*.ts para ESM e imports sem extensão de '../src'
// falhavam no runtime com ERR_MODULE_NOT_FOUND (verificado na 1.0.1).

type CertKind = 'movie' | 'tv';

/**
 * Escolhe a classificação: prefere BR, senão US, senão null.
 * `entries` são pares [país, classificação] na ordem devolvida pelo TMDB.
 */
export function pickCertification(entries: Array<[string, string]>): string | null {
  const clean = (v: string): string => String(v || '').trim();
  for (const [country, cert] of entries || []) {
    if (String(country || '').toUpperCase() === 'BR' && clean(cert)) return clean(cert);
  }
  for (const [country, cert] of entries || []) {
    if (String(country || '').toUpperCase() === 'US' && clean(cert)) return clean(cert);
  }
  return null;
}

function fetchWithTimeout(url: string, ms = 8000): Promise<Response> {
  return fetch(url, {
    signal: AbortSignal.timeout(ms),
    headers: { Accept: 'application/json' },
  });
}

async function fetchMovieCertification(tmdbId: number, apiKey: string): Promise<string | null> {
  const params = new URLSearchParams({ api_key: apiKey });
  const res = await fetchWithTimeout(
    `https://api.themoviedb.org/3/movie/${tmdbId}/release_dates?${params.toString()}`
  );
  if (!res.ok) return null;
  const data = (await res.json()) as {
    results?: Array<{
      iso_3166_1?: string;
      release_dates?: Array<{ certification?: string }>;
    }>;
  };
  const entries: Array<[string, string]> = [];
  for (const r of data.results || []) {
    const certs = (r.release_dates || [])
      .map((d) => String(d.certification || '').trim())
      .filter(Boolean);
    if (certs.length) entries.push([String(r.iso_3166_1 || ''), certs[0]]);
  }
  return pickCertification(entries);
}

async function fetchTvCertification(tmdbId: number, apiKey: string): Promise<string | null> {
  const params = new URLSearchParams({ api_key: apiKey });
  const res = await fetchWithTimeout(
    `https://api.themoviedb.org/3/tv/${tmdbId}/content_ratings?${params.toString()}`
  );
  if (!res.ok) return null;
  const data = (await res.json()) as {
    results?: Array<{ iso_3166_1?: string; rating?: string }>;
  };
  const entries: Array<[string, string]> = (data.results || [])
    .map((r) => [String(r.iso_3166_1 || ''), String(r.rating || '').trim()] as [string, string])
    .filter(([, rating]) => !!rating);
  return pickCertification(entries);
}

interface CertCacheEntry {
  at: number;
  certification: string | null;
}

const CERT_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 1000;
const cache = new Map<string, CertCacheEntry>();

export default async function handler(req: any, res: any): Promise<void> {
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  const kind: CertKind = req.query?.kind === 'tv' ? 'tv' : 'movie';
  const tmdbId = Number.parseInt(String(req.query?.tmdbId || ''), 10);
  if (!Number.isFinite(tmdbId) || tmdbId <= 0) {
    res.status(400).json({ certification: null, error: 'Falta o tmdbId.' });
    return;
  }

  const cacheKey = `${kind}|${tmdbId}`;
  const hit = cache.get(cacheKey);
  if (hit && Date.now() - hit.at < CERT_TTL_MS) {
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.status(200).json({ certification: hit.certification });
    return;
  }

  const apiKey = String(process.env.TMDB_API_KEY || '').trim();
  let certification: string | null = null;
  if (apiKey) {
    try {
      certification =
        kind === 'tv'
          ? await fetchTvCertification(tmdbId, apiKey)
          : await fetchMovieCertification(tmdbId, apiKey);
    } catch {
      certification = null;
    }
  }

  if (cache.size >= MAX_CACHE_ENTRIES) {
    const first = cache.keys().next();
    if (!first.done) cache.delete(first.value);
  }
  cache.set(cacheKey, { at: Date.now(), certification });
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.status(200).json({ certification });
}
