// SantsTV+ — fallback Stremio por título: casamento por título normalizado
// (+ano) nos itens já carregados, e episódios via /meta do addon.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  fetchStremioMetaEpisodes,
  findStremioTitleMatch,
} from '../services/streamingApi';
import type { MediaItem } from '../types/media';

const stremioItem = (over: Partial<MediaItem> = {}): MediaItem => ({
  id: 'stremio:cinemeta:tt123',
  name: 'M3GAN',
  year: '2023',
  addon_id: 'cinemeta',
  _srcType: 'movie',
  _srcId: 'tt123',
  ...over,
});

test('findStremioTitleMatch casa título + ano, sem acentos nem maiúsculas', () => {
  const items = [stremioItem(), stremioItem({ id: 'x', name: 'Outro Filme', year: '2020' })];
  assert.equal(findStremioTitleMatch(items, 'M3GAN', '2023')?.id, 'stremio:cinemeta:tt123');
  assert.equal(findStremioTitleMatch(items, 'm3gan', '2023')?.id, 'stremio:cinemeta:tt123');
  assert.equal(findStremioTitleMatch(items, 'M3gan', undefined)?.id, 'stremio:cinemeta:tt123');
  // Ano diferente não casa.
  assert.equal(findStremioTitleMatch(items, 'M3GAN', '2025'), null);
  // Sem título não casa.
  assert.equal(findStremioTitleMatch(items, '', '2023'), null);
});

test('findStremioTitleMatch ignora itens sem addon_id e títulos diferentes', () => {
  const items: MediaItem[] = [
    { id: 'santstv-filme:m3gan-2023', name: 'M3GAN', year: '2023' },
    stremioItem({ name: 'M3GAN 2.0', year: '2025' }),
  ];
  assert.equal(findStremioTitleMatch(items, 'M3GAN', '2023'), null);
  assert.equal(
    findStremioTitleMatch(items, 'M3GAN 2.0', '2025')?.id,
    'stremio:cinemeta:tt123'
  );
});

test('fetchStremioMetaEpisodes agrupa por temporada e ordena episódios', async () => {
  const originalFetch = globalThis.fetch;
  (globalThis as any).fetch = async (url: unknown) => {
    assert.ok(String(url).includes('/meta/series/tt456.json'), String(url));
    return {
      ok: true,
      text: async () =>
        JSON.stringify({
          meta: {
            videos: [
              { id: 'tt456:2:1', season: 2, episode: 1 },
              { id: 'tt456:1:2', season: 1, episode: 2 },
              { id: 'tt456:1:1', season: 1, episode: 1 },
              { id: 'sem-id' },
              { id: 'tt456:1:3' },
            ],
          },
        }),
    };
  };
  try {
    const eps = await fetchStremioMetaEpisodes('https://v3-cinemeta.strem.io', 'cinemeta', 'tt456');
    assert.deepEqual(Object.keys(eps).sort(), ['1', '2']);
    assert.deepEqual(
      eps['1'].map((e) => e.episode),
      ['1', '2', '3']
    );
    assert.equal(eps['1'][0].stremioStreamId, 'tt456:1:1');
    assert.equal(eps['1'][0].addonId, 'cinemeta');
    assert.deepEqual(
      eps['2'].map((e) => e.episode),
      ['1']
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('fetchStremioMetaEpisodes sem vídeos devolve {}', async () => {
  const originalFetch = globalThis.fetch;
  (globalThis as any).fetch = async () => ({
    ok: true,
    text: async () => JSON.stringify({ meta: { videos: [] } }),
  });
  try {
    assert.deepEqual(
      await fetchStremioMetaEpisodes('https://v3-cinemeta.strem.io', 'cinemeta', 'tt999'),
      {}
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
