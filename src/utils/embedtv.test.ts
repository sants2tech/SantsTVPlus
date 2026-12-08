import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildEmbedStreamSources,
  extractCleanEmbedHlsUrl,
  mapEmbedTVChannelsResponse,
  mapEmbedTVEventsResponse,
} from './embedtv';
import { itemCategoryBlocked, itemMatchesCategory } from './catalog';
import type { CatalogMap } from '../types/media';

test('mapEmbedTVChannelsResponse skips category 0, maps multi-category channels, and dedupes IDs', () => {
  const mapped = mapEmbedTVChannelsResponse({
    categories: [
      { id: 0, name: 'Todos' },
      { id: 1, name: 'Esportes' },
      { id: 2, name: 'Infantil' },
    ],
    channels: [
      {
        id: 'sportv',
        name: 'SporTV',
        image: 'https://cdn.embedtv.cc/sportv.png',
        preview: 'https://cdn.embedtv.cc/prev.png',
        categories: [0, 1],
        url: 'https://abc123.embedtv.cc/sportv',
      },
      {
        id: 'sportv',
        name: 'SporTV Duplicado',
        categories: [1],
        url: 'https://abc123.embedtv.cc/sportv-dup',
      },
      {
        id: 'gloob',
        name: 'Gloob',
        categories: [2, 1],
        url: 'https://abc123.embedtv.cc/gloob',
      },
      {
        id: 'sem-url',
        name: 'Canal Sem URL',
        categories: [1],
        url: '',
      },
    ],
  });

  assert.deepEqual(
    mapped.categories.map((c) => [c.category_id, c.category_name]),
    [
      ['1', 'Esportes'],
      ['2', 'Infantil'],
    ]
  );

  assert.equal(mapped.items.length, 2);
  assert.equal(mapped.items[0].stream_id, 'sportv');
  assert.deepEqual(mapped.items[0].category_ids, ['1']);
  assert.equal(mapped.items[0].stream_url, 'https://abc123.embedtv.cc/sportv');

  assert.equal(mapped.items[1].stream_id, 'gloob');
  assert.deepEqual(mapped.items[1].category_ids, ['2', '1']);
  assert.equal(itemMatchesCategory(mapped.items[1], '1'), true);
  assert.equal(itemMatchesCategory(mapped.items[1], '2'), true);
  assert.equal(itemMatchesCategory(mapped.items[1], '9'), false);
});

test('mapEmbedTVEventsResponse dedupes players and preserves league and team metadata', () => {
  const events = mapEmbedTVEventsResponse([
    {
      id: 42,
      title: 'Flamengo x Palmeiras',
      league: { name: 'Brasileirão', image: 'https://cdn.embedtv.cc/br.png' },
      teams: {
        home: { name: 'Flamengo', image: 'https://cdn.embedtv.cc/fla.png' },
        away: { name: 'Palmeiras', image: 'https://cdn.embedtv.cc/pal.png' },
      },
      time_start: '2026-11-19T20:00:00-03:00',
      time_end: '2026-11-19T22:00:00-03:00',
      players: [
        'https://abc.embedtv.cc/premiere',
        'https://abc.embedtv.cc/premiere',
        'https://abc.embedtv.cc/sportv',
      ],
    },
    {
      id: 99,
      title: 'Sem player válido',
      players: [''],
    },
  ]);

  assert.equal(events.length, 1);
  assert.equal(events[0].stream_id, 'event:42');
  assert.equal(events[0].name, 'Flamengo x Palmeiras');
  assert.deepEqual(events[0].embed_players, [
    'https://abc.embedtv.cc/premiere',
    'https://abc.embedtv.cc/sportv',
  ]);
  assert.equal(events[0].event_meta?.league, 'Brasileirão');
});

test('buildEmbedStreamSources assigns embed vs video kind cleanly', () => {
  const sources = buildEmbedStreamSources({
    stream_id: 'ev1',
    stream_url: 'https://abc.embedtv.cc/premiere',
    embed_players: [
      'https://abc.embedtv.cc/premiere',
      'https://cdn.example/live.m3u8',
    ],
  });

  assert.equal(sources.length, 2);
  assert.equal(sources[0].kind, 'embed');
  assert.equal(sources[0].label, 'Player 1 · KamuflaTV+');
  assert.equal(sources[1].kind, 'video');
  assert.equal(sources[1].label, 'Player 2 · KamuflaTV+');
});

test('itemCategoryBlocked detects blocked secondary categories on multi-category channels', () => {
  const catalogs: CatalogMap = {
    canais: {
      categories: [
        { category_id: '1', category_name: 'Esportes' },
        { category_id: '8', category_name: 'Adultos +18' },
      ],
      items: [],
      loaded: true,
      error: null,
    },
    filmes: { categories: [], items: [], loaded: true, error: null },
    series: { categories: [], items: [], loaded: true, error: null },
    kids: { categories: [], items: [], loaded: true, error: null },
  };

  const ch = {
    stream_id: 'mix',
    name: 'Mix TV',
    category_id: '1',
    category_ids: ['1', '8'],
  };

  assert.equal(itemCategoryBlocked(ch, 'canais', catalogs, {}), true);
  assert.equal(itemCategoryBlocked(ch, 'canais', catalogs, { 'canais:8': false }), false);
});

test('extractCleanEmbedHlsUrl extracts real m3u8 streams and ignores placeholder test/ad URLs', () => {
  assert.equal(
    extractCleanEmbedHlsUrl(
      '<script>const src = "https://cph-p2p-msl.akamaized.net/hls/live/2000341/test/master.m3u8";</script>'
    ),
    null
  );
  assert.equal(
    extractCleanEmbedHlsUrl(
      '<script>const src = "https:\\/\\/cdn.realstream.tv\\/live\\/globo\\/index.m3u8?token=abc";</script>'
    ),
    'https://cdn.realstream.tv/live/globo/index.m3u8?token=abc'
  );
});
