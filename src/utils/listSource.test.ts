import test from 'node:test';
import assert from 'node:assert/strict';
import { loadListSources, normalizeListSourceKind } from '../services/storage';

test('normalizeListSourceKind aceita as cinco fontes e volta para saimo no resto', () => {
  assert.equal(normalizeListSourceKind('saimo'), 'saimo');
  assert.equal(normalizeListSourceKind('stremio'), 'stremio');
  assert.equal(normalizeListSourceKind('kodi'), 'kodi');
  assert.equal(normalizeListSourceKind('xtream'), 'xtream');
  assert.equal(normalizeListSourceKind('m3u'), 'm3u');
  assert.equal(normalizeListSourceKind('XTREAM'), 'xtream');
  assert.equal(normalizeListSourceKind('  m3u  '), 'm3u');
  assert.equal(normalizeListSourceKind('outra'), 'saimo');
  assert.equal(normalizeListSourceKind(''), 'saimo');
  assert.equal(normalizeListSourceKind(undefined), 'saimo');
  assert.equal(normalizeListSourceKind(null), 'saimo');
});

test('loadListSources tem saimo como padrão e preserva xtream/m3u guardados', () => {
  const defaults = loadListSources(null);
  assert.equal(defaults.sourceKind, 'saimo');
  assert.equal(defaults.xtream, undefined);
  assert.equal(defaults.m3uUrl, undefined);
  assert.ok(defaults.channelsUrl.startsWith('https://'));
  assert.ok(defaults.vodUrl.startsWith('https://'));
});
