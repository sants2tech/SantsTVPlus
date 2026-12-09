// SantsTV+ — /api/poster com procura direta por id do TMDB
import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../../api/poster';

interface MockRes {
  statusCode: number;
  body: unknown;
  headers: Record<string, string>;
  status(code: number): MockRes;
  json(obj: unknown): MockRes;
  setHeader(k: string, v: string): void;
  end(): MockRes;
}

function mockRes(): MockRes {
  const res = {
    statusCode: 0,
    body: null,
    headers: {},
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(obj: unknown) {
      res.body = obj;
      return res;
    },
    setHeader(k: string, v: string) {
      res.headers[k] = v;
    },
    end() {
      return res;
    },
  } as MockRes;
  return res;
}

function installTmdbFetch() {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  (globalThis as unknown as { fetch: unknown }).fetch = async (url: unknown) => {
    calls++;
    const u = String(url);
    if (u.includes('/tv/1396?')) {
      return {
        ok: true,
        json: async () => ({
          id: 1396,
          name: 'Breaking Bad',
          first_air_date: '2008-01-20',
          poster_path: '/bb-poster.jpg',
          genres: [
            { id: 18, name: 'Drama' },
            { id: 80, name: 'Crime' },
          ],
          vote_average: 8.96,
          overview: 'Ao saber que tem câncer, um professor passa a fabricar metanfetamina.',
        }),
      };
    }
    if (u.includes('/movie/777001?')) {
      // Sem poster_path: a sinopse continua a valer.
      return {
        ok: true,
        json: async () => ({
          id: 777001,
          title: 'Filme Sem Poster',
          release_date: '2020-05-01',
          poster_path: null,
          genres: [{ id: 18, name: 'Drama' }],
          vote_average: 7.1,
          overview: 'Uma sinopse sem poster.',
        }),
      };
    }
    if (u.includes('/movie/999999?')) {
      return { ok: false, status: 404, json: async () => ({}) };
    }
    throw new Error(`fetch inesperado em ${u}`);
  };
  return {
    calls: () => calls,
    restore: () => {
      globalThis.fetch = originalFetch;
    },
  };
}

test('/api/poster?tmdbId= devolve poster + sinopse + géneros sem pesquisa por título', async () => {
  const mock = installTmdbFetch();
  const prevKey = process.env.TMDB_API_KEY;
  process.env.TMDB_API_KEY = 'chave-de-teste';
  try {
    const res = mockRes();
    await handler({ method: 'GET', query: { tmdbId: '1396', kind: 'tv' } }, res);
    assert.equal(res.statusCode, 200);
    const body = res.body as Record<string, unknown>;
    assert.equal(body.poster, 'https://image.tmdb.org/t/p/w500/bb-poster.jpg');
    assert.equal(body.source, 'tmdb');
    assert.equal(body.tmdbId, 1396);
    assert.equal(
      body.overview,
      'Ao saber que tem câncer, um professor passa a fabricar metanfetamina.'
    );
    assert.deepEqual(body.genres, ['Drama', 'Crime']);
    assert.equal(body.voteAverage, 8.96);
    assert.equal(mock.calls(), 1);
    // Segunda chamada: vem da cache do servidor, sem novo fetch.
    const res2 = mockRes();
    await handler({ method: 'GET', query: { tmdbId: '1396', kind: 'tv' } }, res2);
    assert.equal(res2.statusCode, 200);
    assert.equal(mock.calls(), 1);
  } finally {
    mock.restore();
    if (prevKey === undefined) delete process.env.TMDB_API_KEY;
    else process.env.TMDB_API_KEY = prevKey;
  }
});

test('/api/poster?tmdbId= sem poster devolve a sinopse na mesma (poster null)', async () => {
  const mock = installTmdbFetch();
  const prevKey = process.env.TMDB_API_KEY;
  process.env.TMDB_API_KEY = 'chave-de-teste';
  try {
    const res = mockRes();
    await handler({ method: 'GET', query: { tmdbId: '777001', kind: 'movie' } }, res);
    assert.equal(res.statusCode, 200);
    const body = res.body as Record<string, unknown>;
    assert.equal(body.poster, null);
    assert.equal(body.overview, 'Uma sinopse sem poster.');
    assert.equal(body.tmdbId, 777001);
  } finally {
    mock.restore();
    if (prevKey === undefined) delete process.env.TMDB_API_KEY;
    else process.env.TMDB_API_KEY = prevKey;
  }
});

test('/api/poster?tmdbId= inexistente devolve poster null sem rebentar', async () => {
  const mock = installTmdbFetch();
  const prevKey = process.env.TMDB_API_KEY;
  process.env.TMDB_API_KEY = 'chave-de-teste';
  try {
    const res = mockRes();
    await handler({ method: 'GET', query: { tmdbId: '999999', kind: 'movie' } }, res);
    assert.equal(res.statusCode, 200);
    const body = res.body as Record<string, unknown>;
    assert.equal(body.poster, null);
  } finally {
    mock.restore();
    if (prevKey === undefined) delete process.env.TMDB_API_KEY;
    else process.env.TMDB_API_KEY = prevKey;
  }
});

test('/api/poster sem título nem tmdbId devolve 400', async () => {
  const mock = installTmdbFetch();
  try {
    const res = mockRes();
    await handler({ method: 'GET', query: {} }, res);
    assert.equal(res.statusCode, 400);
    assert.equal(mock.calls(), 0);
  } finally {
    mock.restore();
  }
});
