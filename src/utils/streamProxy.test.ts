import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildProxyUrl,
  extractProxiedUrl,
  isHttpUrl,
  isProxyUrl,
  needsProxy,
  proxyStreamUrl,
  rewriteM3U8Playlist,
  rewritePlaylistLine,
} from './streamProxy';

test('needsProxy / isHttpUrl distinguem http de https', () => {
  assert.equal(needsProxy('http://exemplo.test/live.m3u8'), true);
  assert.equal(needsProxy('https://exemplo.test/live.m3u8'), false);
  assert.equal(needsProxy(''), false);
  assert.equal(isHttpUrl('http://a.test/x'), true);
  assert.equal(isHttpUrl('https://a.test/x'), false);
});

test('buildProxyUrl / isProxyUrl / extractProxiedUrl fazem round-trip', () => {
  const proxied = buildProxyUrl('http://exemplo.test/live.m3u8');
  assert.equal(proxied, '/api/proxy?url=http%3A%2F%2Fexemplo.test%2Flive.m3u8');
  assert.equal(isProxyUrl(proxied), true);
  assert.equal(isProxyUrl('https://exemplo.test/live.m3u8'), false);
  assert.equal(extractProxiedUrl(proxied), 'http://exemplo.test/live.m3u8');
  assert.equal(extractProxiedUrl('https://exemplo.test/x'), null);
});

test('proxyStreamUrl deixa https direto e manda http para o proxy', () => {
  assert.equal(proxyStreamUrl('https://a.test/x.m3u8'), 'https://a.test/x.m3u8');
  assert.equal(
    proxyStreamUrl('http://a.test/x.m3u8'),
    '/api/proxy?url=http%3A%2F%2Fa.test%2Fx.m3u8'
  );
  assert.equal(proxyStreamUrl(''), '');
});

test('rewriteM3U8Playlist reescreve segmentos http/relativos e preserva https', () => {
  const playlist = [
    '#EXTM3U',
    '#EXT-X-VERSION:3',
    '#EXT-X-TARGETDURATION:10',
    '#EXTINF:10,',
    'seg0.ts',
    '#EXTINF:10,',
    'http://cdn.test/seg1.ts',
    '#EXTINF:10,',
    'https://cdn.test/seg2.ts',
    '#EXT-X-KEY:METHOD=AES-128,URI="key.bin"',
    '#EXT-X-ENDLIST',
  ].join('\n');
  const out = rewriteM3U8Playlist(playlist, 'http://origem.test/hls/lista.m3u8');
  const lines = out.split('\n');
  assert.equal(lines[0], '#EXTM3U');
  assert.equal(
    lines[4],
    '/api/proxy?url=http%3A%2F%2Forigem.test%2Fhls%2Fseg0.ts'
  );
  assert.equal(lines[6], '/api/proxy?url=http%3A%2F%2Fcdn.test%2Fseg1.ts');
  assert.equal(lines[8], 'https://cdn.test/seg2.ts');
  assert.ok(lines[9].includes('/api/proxy?url=http%3A%2F%2Forigem.test%2Fhls%2Fkey.bin'));
});

test('rewritePlaylistLine preserva diretivas sem URI', () => {
  assert.equal(
    rewritePlaylistLine('#EXTINF:10,', 'http://a.test/l.m3u8'),
    '#EXTINF:10,'
  );
});
