import test from 'node:test';
import assert from 'node:assert/strict';
import {
  dailyHighlights,
  formatPlaybackTime,
  isAdultCategory,
  isKidsCategoryName,
  rankStreamSources,
  visibleItems,
} from './catalog';
import type { CatalogMap } from '../types/media';

test('isKidsCategoryName detects kids and anime categories', () => {
  assert.equal(isKidsCategoryName('Filmes | Infantil'), true);
  assert.equal(isKidsCategoryName('Animação e Família'), true);
  assert.equal(isKidsCategoryName('Crunchyroll'), true);
  assert.equal(isKidsCategoryName('Terror'), false);
});

test('isAdultCategory and visibleItems filter adult categories and blocked items', () => {
  assert.equal(isAdultCategory({ category_id: '99', category_name: 'Adultos +18 XXX' }), true);
  assert.equal(isAdultCategory({ category_id: '10', category_name: 'Ação' }), false);

  const catalogs: CatalogMap = {
    canais: { categories: [], items: [], loaded: true, error: null },
    filmes: {
      categories: [
        { category_id: '1', category_name: 'Ação' },
        { category_id: '2', category_name: 'Adulto +18' },
      ],
      items: [],
      loaded: true,
      error: null,
    },
    series: { categories: [], items: [], loaded: true, error: null },
    kids: { categories: [], items: [], loaded: true, error: null },
  };

  const items = [
    { stream_id: 'a', name: 'Filme Normal', category_id: '1' },
    { stream_id: 'b', name: 'Filme Restrito', category_id: '2' },
    { stream_id: 'c', name: 'Filme Bloqueado', category_id: '1' },
  ];

  const out = visibleItems(items, 'filmes', catalogs, {}, new Set(['filmes:c']));
  assert.deepEqual(
    out.map((i) => i.stream_id),
    ['a']
  );

  // Unlocking category '2' via parental prefs makes 'b' visible
  const unlocked = visibleItems(items, 'filmes', catalogs, { 'filmes:2': false }, new Set(['filmes:c']));
  assert.deepEqual(
    unlocked.map((i) => i.stream_id),
    ['a', 'b']
  );
});

test('rankStreamSources prioritizes m3u8 over mp4 and ts', () => {
  const ranked = rankStreamSources([
    { url: 'https://cdn.example/live.ts', name: 'TS' },
    { url: 'https://cdn.example/video.mp4', name: 'MP4' },
    { url: 'https://cdn.example/stream.m3u8', name: 'HLS' },
  ]);
  assert.equal(ranked[0].name, 'HLS');
  assert.equal(ranked[1].name, 'MP4');
  assert.equal(ranked[2].name, 'TS');
});

test('dailyHighlights returns deterministic highlights per dayKey', () => {
  const filmes = Array.from({ length: 12 }, (_, i) => ({ stream_id: `m${i}`, name: `Filme ${i}` }));
  const series = Array.from({ length: 12 }, (_, i) => ({ series_id: `s${i}`, name: `Série ${i}` }));
  const day1a = dailyHighlights(filmes, series, '2026-11-19');
  const day1b = dailyHighlights(filmes, series, '2026-11-19');
  const day2 = dailyHighlights(filmes, series, '2026-11-20');

  assert.equal(day1a.length, 8);
  assert.deepEqual(day1a, day1b);
  assert.notDeepEqual(day1a, day2);
});

test('formatPlaybackTime formats mm:ss and hh:mm:ss', () => {
  assert.equal(formatPlaybackTime(65), '01:05');
  assert.equal(formatPlaybackTime(3665), '1:01:05');
  assert.equal(formatPlaybackTime(NaN), '00:00');
});
