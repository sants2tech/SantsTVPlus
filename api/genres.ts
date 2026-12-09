// SantsTV+ — /api/genres (função serverless Vercel)
// Lista de géneros TMDB em português:
//   GET /api/genres?kind=movie|tv
// -> { genres: [{ id, name }], error? }
//
// Sem TMDB_API_KEY: devolve genres: [] com error (nunca crash).
//
// NOTA: função autocontida de propósito — NÃO importar de ../src.
// A Vercel compila api/*.ts para ESM e imports sem extensão de '../src'
// falhavam no runtime com ERR_MODULE_NOT_FOUND (verificado na 1.0.1).

type GenreKind = 'movie' | 'tv';

interface GenreCacheEntry {
  at: number;
  list: Array<{ id: number; name: string }>;
}

const GENRE_TTL_MS = 24 * 60 * 60 * 1000;
const cache = new Map<GenreKind, GenreCacheEntry>();

export default async function handler(req: any, res: any): Promise<void> {
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  const kind: GenreKind = req.query?.kind === 'tv' ? 'tv' : 'movie';
  const hit = cache.get(kind);
  if (hit && Date.now() - hit.at < GENRE_TTL_MS) {
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.status(200).json({ genres: hit.list });
    return;
  }

  const apiKey = String(process.env.TMDB_API_KEY || '').trim();
  if (!apiKey) {
    res.status(200).json({ genres: [], error: 'TMDB_API_KEY não configurada.' });
    return;
  }

  try {
    const type = kind === 'tv' ? 'tv' : 'movie';
    const params = new URLSearchParams({ api_key: apiKey, language: 'pt-BR' });
    const upstream = await fetch(`https://api.themoviedb.org/3/genre/${type}/list?${params.toString()}`, {
      signal: AbortSignal.timeout(8000),
      headers: { Accept: 'application/json' },
    });
    if (!upstream.ok) {
      res.status(200).json({ genres: [], error: `TMDB respondeu HTTP ${upstream.status}.` });
      return;
    }
    const data = (await upstream.json()) as {
      genres?: Array<{ id?: number; name?: string }>;
    };
    const list = (data.genres || [])
      .filter((g) => typeof g.id === 'number' && typeof g.name === 'string')
      .map((g) => ({ id: g.id as number, name: g.name as string }));
    cache.set(kind, { at: Date.now(), list });
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.status(200).json({ genres: list });
  } catch {
    res.status(200).json({ genres: [], error: 'O TMDB não respondeu.' });
  }
}
