import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFallbackEPGMap,
  classifySportModality,
  computeEpgWindow,
  getFallbackChannels,
  getFallbackEvents,
  simplifyCategoryLabel,
} from './iptvFallback';

test('computeEpgWindow aligns to 30-minute boundary and returns expected slot count', () => {
  const now = Date.UTC(2026, 11, 8, 20, 17, 45);
  const win = computeEpgWindow(now, 0, 2, 30);
  assert.equal(win.slots.length, 4);
  assert.equal(win.endMs - win.startMs, 2 * 3600 * 1000);
  assert.equal(win.slots[0].timestampMs % (30 * 60 * 1000), 0);
});

test('classifySportModality routes football, ufc, basketball, tennis, f1, and volleyball', () => {
  assert.equal(
    classifySportModality({ name: 'Flamengo x Palmeiras', category_name: 'Brasileirão' }),
    'Futebol'
  );
  assert.equal(
    classifySportModality({ name: 'UFC Fight Night', category_name: 'MMA' }),
    'UFC'
  );
  assert.equal(
    classifySportModality({ name: 'Celtics x Lakers', category_name: 'NBA' }),
    'Basquete'
  );
  assert.equal(
    classifySportModality({ name: 'Alcaraz x Sinner', category_name: 'ATP Tênis' }),
    'Tênis'
  );
  assert.equal(
    classifySportModality({ name: 'GP de São Paulo', category_name: 'Fórmula 1' }),
    'Fórmula 1'
  );
  assert.equal(
    classifySportModality({ name: 'Brasil x Itália', category_name: 'Superliga Vôlei' }),
    'Vôlei'
  );
});

test('simplifyCategoryLabel strips Filmes | and Séries | prefixes cleanly', () => {
  assert.equal(simplifyCategoryLabel('Filmes | Ação'), 'Ação');
  assert.equal(simplifyCategoryLabel('Séries | Ficção Científica'), 'Ficção Científica');
  assert.equal(simplifyCategoryLabel('Documentários'), 'Documentários');
});

test('fallback IPTV channels, events, and EPG map build valid live data around current time', () => {
  const now = Date.UTC(2026, 11, 8, 20, 10, 0);
  const { categories, items } = getFallbackChannels();
  assert.ok(categories.length >= 6);
  assert.ok(items.length >= 10);
  assert.equal(items[0].channel_number, 1);

  const events = getFallbackEvents(now);
  assert.ok(events.length >= 6);

  const epg = buildFallbackEPGMap(now);
  const globoPrograms = epg['id:globo-hd'];
  assert.ok(Array.isArray(globoPrograms) && globoPrograms.length >= 6);
});
