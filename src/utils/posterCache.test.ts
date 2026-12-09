import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizePosterTitle,
  pickPosterCandidate,
  posterTitleScore,
  posterYearOf,
} from '../../api/poster';
import {
  fetchEnrichmentMeta,
  fetchPosterMeta,
  fetchPosterMetaById,
  getCachedMeta,
  getCachedPoster,
  normalizePosterKeyTitle,
  posterCacheKey,
  posterKindFor,
  registerFichasPosterResolver,
} from './posterCache';
import type { MediaItem } from '../types/media';

test('normalizePosterTitle tira acentos e normaliza o título', () => {
  assert.equal(normalizePosterTitle('A Origem'), 'origem');
  assert.equal(normalizePosterTitle('  Matrix: Reloaded! (1999) '), 'matrix reloaded 1999');
  assert.equal(normalizePosterTitle('The Matrix'), 'matrix');
  assert.equal(normalizePosterTitle('São Paulo'), 'sao paulo');
});

test('posterTitleScore: igual=1, parcial alto, diferente baixo', () => {
  assert.equal(posterTitleScore('Matrix', 'Matrix'), 1);
  assert.ok(posterTitleScore('A Origem', 'Origem') >= 0.6);
  assert.ok(posterTitleScore('Breaking Bad', 'Breaking Dad') < 0.6);
  assert.equal(posterTitleScore('Matrix', 'Titanic'), 0);
});

test('posterYearOf extrai o ano de datas ISO', () => {
  assert.equal(posterYearOf('1999-03-31'), '1999');
  assert.equal(posterYearOf('2008-01-20'), '2008');
  assert.equal(posterYearOf(''), '');
  assert.equal(posterYearOf(undefined), '');
});

test('pickPosterCandidate escolhe o melhor casamento e rejeita ano diferente', () => {
  const candidates = [
    { title: 'The Matrix', year: '1999', poster: 'https://img/a.jpg' },
    { title: 'The Matrix Reloaded', year: '2003', poster: 'https://img/b.jpg' },
    { title: 'Titanic', year: '1997', poster: 'https://img/c.jpg' },
  ];
  assert.equal(pickPosterCandidate(candidates, 'Matrix', '1999')?.poster, 'https://img/a.jpg');
  // Ano diferente do pedido: nenhum casamento, mesmo com título parecido.
  assert.equal(pickPosterCandidate(candidates, 'Matrix', '2003')?.poster, 'https://img/b.jpg');
  assert.equal(pickPosterCandidate(candidates, 'Matrix', '1997'), null);
  // Título sem relação: null, nunca um poster errado.
  assert.equal(pickPosterCandidate(candidates, 'Avatar', '2009'), null);
  assert.equal(pickPosterCandidate([], 'Matrix', '1999'), null);
});

test('posterCacheKey normaliza título+ano+tipo', () => {
  assert.equal(posterCacheKey('A Origem', '2010', 'movie'), 'movie|a origem|2010');
  assert.equal(posterCacheKey('A Origem', 2010, 'movie'), 'movie|a origem|2010');
  assert.equal(posterCacheKey('Breaking Bad', '2008', 'tv'), 'tv|breaking bad|2008');
  assert.equal(normalizePosterKeyTitle('São Paulo'), 'sao paulo');
});

test('posterKindFor usa a vista do item (séries -> tv)', () => {
  const serie: MediaItem = { name: 'X', _view: 'series' };
  const filme: MediaItem = { name: 'Y', _view: 'filmes' };
  const semVista: MediaItem = { name: 'Z' };
  assert.equal(posterKindFor(serie, 'filmes'), 'tv');
  assert.equal(posterKindFor(filme, 'series'), 'movie');
  assert.equal(posterKindFor(semVista, 'series'), 'tv');
});

test('getCachedPoster devolve null sem nada em cache', () => {
  assert.equal(getCachedPoster('Filme Que Não Existe Xyz', '2099', 'movie'), null);
});

// --- Sinopse por id do TMDB e pôster do fichas.txt (1.4.0) ------------------

test('fetchPosterMetaById pede a meta direta por id (sem pesquisa por título)', async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  let seenUrl = '';
  (globalThis as unknown as { fetch: unknown }).fetch = async (url: unknown) => {
    calls++;
    seenUrl = String(url);
    return {
      ok: true,
      json: async () => ({
        poster: 'https://image.tmdb.org/t/p/w500/byid-1396.jpg',
        source: 'tmdb',
        tmdbId: 1396,
        voteAverage: 8.96,
        releaseDate: '2008-01-20',
        genres: ['Drama', 'Crime'],
        overview: 'Sinopse direta por id.',
      }),
    };
  };
  try {
    const meta = await fetchPosterMetaById(1396, 'tv', 'Breaking Bad Teste Id', '2008');
    assert.equal(meta?.poster, 'https://image.tmdb.org/t/p/w500/byid-1396.jpg');
    assert.equal(meta?.overview, 'Sinopse direta por id.');
    assert.equal(meta?.tmdbId, 1396);
    assert.ok(seenUrl.includes('tmdbId=1396'), `URL pedida: ${seenUrl}`);
    // Segunda chamada: vem da cache, sem novo fetch.
    await fetchPosterMetaById(1396, 'tv', 'Breaking Bad Teste Id', '2008');
    assert.equal(calls, 1);
    // A meta ficou também sob a chave do título (os cartões aproveitam-na).
    assert.equal(
      getCachedMeta('Breaking Bad Teste Id', '2008', 'tv')?.overview,
      'Sinopse direta por id.'
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('fetchPosterMeta guarda a meta quando há sinopse mas não há poster', async () => {
  const originalFetch = globalThis.fetch;
  (globalThis as unknown as { fetch: unknown }).fetch = async () => ({
    ok: true,
    json: async () => ({
      poster: null,
      source: 'tmdb',
      tmdbId: 424242,
      voteAverage: 7,
      releaseDate: '2021-01-01',
      genres: ['Drama'],
      overview: 'Sinopse sem poster.',
    }),
  });
  try {
    const meta = await fetchPosterMeta('Filme Sem Poster Sinopse Xyz', '2021', 'movie');
    // Antes, sem poster a meta era descartada e a sinopse perdia-se.
    assert.equal(meta?.poster, null);
    assert.equal(meta?.overview, 'Sinopse sem poster.');
    assert.equal(meta?.tmdbId, 424242);
    assert.equal(
      getCachedMeta('Filme Sem Poster Sinopse Xyz', '2021', 'movie')?.overview,
      'Sinopse sem poster.'
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('fetchEnrichmentMeta usa o fichas primeiro e não chama o /api/poster', async () => {
  const originalFetch = globalThis.fetch;
  let apiCalls = 0;
  (globalThis as unknown as { fetch: unknown }).fetch = async () => {
    apiCalls++;
    return { ok: true, json: async () => ({ poster: null, source: null }) };
  };
  registerFichasPosterResolver(async (title: string) => {
    if (title === 'Filme Do Fichas Xyz') {
      return { poster: 'https://image.tmdb.org/t/p/w342/fichas-abc.jpg', tmdbId: 555 };
    }
    return null;
  });
  try {
    const meta = await fetchEnrichmentMeta('Filme Do Fichas Xyz', '2019', 'movie');
    assert.equal(meta?.poster, 'https://image.tmdb.org/t/p/w342/fichas-abc.jpg');
    assert.equal(meta?.tmdbId, 555);
    assert.equal(apiCalls, 0);
    // Sem fichas, cai no /api/poster (que aqui devolve nada).
    const miss = await fetchEnrichmentMeta('Filme Fora Do Fichas Xyz', '2019', 'movie');
    assert.equal(miss, null);
    assert.equal(apiCalls, 1);
  } finally {
    globalThis.fetch = originalFetch;
    registerFichasPosterResolver(null);
  }
});
