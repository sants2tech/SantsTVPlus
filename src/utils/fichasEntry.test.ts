// SantsTV+ — entrada do fichas.txt (id do TMDB + pôster) por título
import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchFichasEntry, fetchTmdbIdFromFichas } from '../services/streamingApi';

const FICHAS = [
  '# Ficha de cada título: id do TMDB, pôster e gêneros.',
  'capa: https://image.tmdb.org/t/p/w342',
  '# tipo\ttítulo\tid\tpôster\tgêneros',
  'f\tMatrix\t603\t/abc123.jpg\tAção,Ficção científica',
  'f\tMatrix (1999)\t603\t/abc123.jpg\tAção',
  's\tBreaking Bad\t1396\t/bb456.jpg\tDrama,Crime',
  'f\tFilme Sem Poster\t777\t\tDrama',
  'f\tMIB Homens de Preto I\t608\t/mib.jpg\tComédia',
].join('\n');

function installFichasFetch() {
  const originalFetch = globalThis.fetch;
  (globalThis as unknown as { fetch: unknown }).fetch = async (url: unknown) => {
    if (String(url).includes('fichas.txt')) {
      return { ok: true, text: async () => FICHAS };
    }
    throw new Error(`fetch inesperado em ${String(url)}`);
  };
  return () => {
    globalThis.fetch = originalFetch;
  };
}

// Base falsa por teste (o cache do fichas é por base).
const BASE = 'https://fichas-test-4.invalid/';

test('fetchFichasEntry devolve id + pôster completo (base da linha capa:)', async () => {
  const restore = installFichasFetch();
  try {
    const entry = await fetchFichasEntry(BASE, 'Matrix', '1999');
    assert.equal(entry?.id, '603');
    assert.equal(entry?.poster, 'https://image.tmdb.org/t/p/w342/abc123.jpg');
    const serie = await fetchFichasEntry(BASE, 'Breaking Bad', '2008');
    assert.equal(serie?.id, '1396');
    assert.equal(serie?.poster, 'https://image.tmdb.org/t/p/w342/bb456.jpg');
  } finally {
    restore();
  }
});

test('fetchFichasEntry: título sem pôster devolve poster null (não inventa)', async () => {
  const restore = installFichasFetch();
  try {
    const entry = await fetchFichasEntry(BASE, 'Filme Sem Poster', '');
    assert.equal(entry?.id, '777');
    assert.equal(entry?.poster, null);
  } finally {
    restore();
  }
});

test('fetchFichasEntry: título fora do fichas devolve null', async () => {
  const restore = installFichasFetch();
  try {
    assert.equal(await fetchFichasEntry(BASE, 'Título Que Não Existe Xyz', '2099'), null);
  } finally {
    restore();
  }
});

test('fetchFichasEntry: ano entre parênteses no título é ignorado no casamento', async () => {
  const restore = installFichasFetch();
  try {
    // A linha "Matrix (1999)" casa com o pedido "Matrix" sem ano.
    const entry = await fetchFichasEntry(BASE, 'Matrix', '');
    assert.equal(entry?.id, '603');
  } finally {
    restore();
  }
});

test('fetchTmdbIdFromFichas continua a devolver só o id', async () => {
  const restore = installFichasFetch();
  try {
    assert.equal(await fetchTmdbIdFromFichas(BASE, 'MIB Homens de Preto I', ''), '608');
    assert.equal(await fetchTmdbIdFromFichas(BASE, 'Título Que Não Existe Xyz', ''), null);
  } finally {
    restore();
  }
});
