import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildProxyUrl,
  extractProxiedUrl,
  isBlockedPlaceholderUrl,
  isHttpUrl,
  needsProxy,
  needsProxyForSource,
  proxySourceUrl,
  proxyStreamUrl,
  rewriteM3U8Playlist,
  rewritePlaylistLine,
  validateProxyReferer,
  validateProxyUserAgent,
} from './streamProxy';

test('needsProxy / isHttpUrl distinguem http de https', () => {
  assert.equal(needsProxy('http://exemplo.test/live.m3u8'), true);
  assert.equal(needsProxy('https://exemplo.test/live.m3u8'), false);
  assert.equal(needsProxy(''), false);
  assert.equal(isHttpUrl('http://a.test/x'), true);
  assert.equal(isHttpUrl('https://a.test/x'), false);
});

test('buildProxyUrl / extractProxiedUrl fazem round-trip', () => {
  const proxied = buildProxyUrl('http://exemplo.test/live.m3u8');
  assert.equal(proxied, '/api/proxy?url=http%3A%2F%2Fexemplo.test%2Flive.m3u8');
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

test('needsProxyForSource: https protegida vai ao proxy, https simples não', () => {
  assert.equal(
    needsProxyForSource({ url: 'https://cdn.test/x.m3u8', referer: 'https://redeflixapi.my/' }),
    true
  );
  assert.equal(
    needsProxyForSource({ url: 'https://cdn.test/x.m3u8', userAgent: 'Mozilla/5.0' }),
    true
  );
  assert.equal(needsProxyForSource({ url: 'https://cdn.test/x.m3u8' }), false);
  assert.equal(needsProxyForSource({ url: 'http://cdn.test/x.m3u8' }), true);
  assert.equal(
    needsProxyForSource({ url: 'https://cdn.test/x.m3u8', referer: 'javascript:alert(1)' }),
    false
  );
  assert.equal(needsProxyForSource(null), false);
});

test('proxySourceUrl leva https protegida ao proxy com ref/ua e deixa https simples direta', () => {
  assert.equal(
    proxySourceUrl({
      url: 'https://redeflixapi.my/canal-live/x/pl/x.m3u8?e=1',
      referer: 'https://redeflixapi.my/',
      userAgent: 'Mozilla/5.0',
    }),
    '/api/proxy?url=https%3A%2F%2Fredeflixapi.my%2Fcanal-live%2Fx%2Fpl%2Fx.m3u8%3Fe%3D1&ref=https%3A%2F%2Fredeflixapi.my%2F&ua=Mozilla%2F5.0'
  );
  assert.equal(
    proxySourceUrl({ url: 'https://cdn.test/x.m3u8' }),
    'https://cdn.test/x.m3u8'
  );
  assert.equal(
    proxySourceUrl({ url: 'http://cdn.test/x.m3u8', referer: 'https://origem.test/' }),
    '/api/proxy?url=http%3A%2F%2Fcdn.test%2Fx.m3u8&ref=https%3A%2F%2Forigem.test%2F'
  );
  // http sem cabeçalhos vai ao proxy sem ref/ua; https protegida só com
  // referer vai ao proxy só com ref.
  assert.equal(
    proxySourceUrl({ url: 'http://cdn.test/x.m3u8' }),
    '/api/proxy?url=http%3A%2F%2Fcdn.test%2Fx.m3u8'
  );
  assert.equal(
    proxySourceUrl({
      url: 'https://redeflixapi.my/canal-live/x/pl/x.m3u8',
      referer: 'https://redeflixapi.my/',
    }),
    '/api/proxy?url=https%3A%2F%2Fredeflixapi.my%2Fcanal-live%2Fx%2Fpl%2Fx.m3u8&ref=https%3A%2F%2Fredeflixapi.my%2F'
  );
  assert.equal(proxySourceUrl({ url: '' }), '');
});

test('validateProxyReferer / validateProxyUserAgent rejeitam valores perigosos', () => {
  assert.equal(validateProxyReferer('https://redeflixapi.my/'), 'https://redeflixapi.my/');
  assert.equal(validateProxyReferer('http://127.0.0.1/'), null);
  assert.equal(validateProxyReferer('http://169.254.1.1/'), null);
  assert.equal(validateProxyReferer('javascript:alert(1)'), null);
  assert.equal(validateProxyReferer(''), null);
  assert.equal(validateProxyReferer('x'.repeat(600)), null);
  assert.equal(validateProxyUserAgent('Mozilla/5.0 (Windows NT 10.0)'), 'Mozilla/5.0 (Windows NT 10.0)');
  assert.equal(validateProxyUserAgent('Mozilla/5.0\r\nReferer: evil'), null);
  assert.equal(validateProxyUserAgent('x'.repeat(300)), null);
  assert.equal(validateProxyUserAgent(''), null);
});

test('rewriteM3U8Playlist com headers reescreve também segmentos https com ref/ua', () => {
  const playlist = [
    '#EXTM3U',
    '#EXTINF:10,',
    'seg0.ts',
    '#EXTINF:10,',
    'https://cdn.test/seg1.ts',
    '#EXT-X-KEY:METHOD=AES-128,URI="key.bin"',
  ].join('\n');
  const headers = { referer: 'https://redeflixapi.my/', userAgent: 'Mozilla/5.0' };
  const out = rewriteM3U8Playlist(playlist, 'https://redeflixapi.my/hls/lista.m3u8', '', headers);
  const lines = out.split('\n');
  assert.ok(lines[2].startsWith('/api/proxy?url=https%3A%2F%2Fredeflixapi.my%2Fhls%2Fseg0.ts'));
  assert.ok(lines[2].includes('&ref=https%3A%2F%2Fredeflixapi.my%2F'));
  assert.ok(lines[4].startsWith('/api/proxy?url=https%3A%2F%2Fcdn.test%2Fseg1.ts'));
  assert.ok(lines[5].includes('/api/proxy?url=https%3A%2F%2Fredeflixapi.my%2Fhls%2Fkey.bin'));
  // Sem headers, o comportamento atual não muda: https fica direta.
  const plain = rewriteM3U8Playlist(playlist, 'https://redeflixapi.my/hls/lista.m3u8');
  assert.equal(plain.split('\n')[4], 'https://cdn.test/seg1.ts');
});

test('rewritePlaylistLine preserva diretivas sem URI', () => {
  assert.equal(
    rewritePlaylistLine('#EXTINF:10,', 'http://a.test/l.m3u8'),
    '#EXTINF:10,'
  );
});

test('isBlockedPlaceholderUrl deteta bloqueado.mp4 direto, via proxy e com query', () => {
  assert.equal(
    isBlockedPlaceholderUrl('https://blue-dawn-7934.oo44yryo0fjv.workers.dev/bloqueado.mp4'),
    true
  );
  assert.equal(
    isBlockedPlaceholderUrl('https://outro.test/x/bloqueado.mp4?token=abc'),
    true
  );
  assert.equal(isBlockedPlaceholderUrl('https://outro.test/BLOQUEADO.MP4'), true);
  assert.equal(
    isBlockedPlaceholderUrl(
      '/api/proxy?url=https%3A%2F%2Foutro.test%2Fbloqueado.mp4'
    ),
    true
  );
  assert.equal(isBlockedPlaceholderUrl('https://cdn.test/filme.mp4'), false);
  assert.equal(isBlockedPlaceholderUrl('https://cdn.test/bloqueado.mp4.outro'), false);
  assert.equal(isBlockedPlaceholderUrl('https://cdn.test/lista.m3u8'), false);
  assert.equal(isBlockedPlaceholderUrl(''), false);
  assert.equal(isBlockedPlaceholderUrl(null), false);
});

test('isBlockedPlaceholderUrl: destino tokenizado *.workers.dev/t/ é bloqueio, seja qual for o host (o host roda)', () => {
  // Ficheiro gigante de engodo servido a UAs de navegador — nunca o filme.
  assert.equal(
    isBlockedPlaceholderUrl(
      'https://blue-dawn-7934.oo44yryo0fjv.workers.dev/t/1796847538.9b71cdbe/u/Teste-Completo.24Horas-U8Up/e1.abc123'
    ),
    true
  );
  assert.equal(
    isBlockedPlaceholderUrl('https://blue-dawn-7934.oo44yryo0fjv.workers.dev/t/123'),
    true
  );
  // O host rodou (lively-moon-...): o padrão é o caminho /t/, não o nome.
  assert.equal(
    isBlockedPlaceholderUrl(
      'https://lively-moon-4c4c.dasdqw3r4t56u65yerwewd.workers.dev/t/1796851340.abc/u/LinhaZed099183u/e1.xyz'
    ),
    true
  );
  assert.equal(
    isBlockedPlaceholderUrl('https://outro-qualquer.workers.dev/t/123/filme.mp4'),
    true
  );
  assert.equal(
    isBlockedPlaceholderUrl('https://outro-qualquer.workers.dev/bloqueado.mp4'),
    true
  );
  // Token gasto: o fornecedor redireciona para manutencao.mp4.
  assert.equal(
    isBlockedPlaceholderUrl('https://lively-moon-4c4c.dasdqw3r4t56u65yerwewd.workers.dev/manutencao.mp4'),
    true
  );
  // Mas um workers.dev fora de /t/ e sem nome de bloqueio não é bloqueio.
  assert.equal(
    isBlockedPlaceholderUrl('https://outro-qualquer.workers.dev/video/filme.mp4'),
    false
  );
});

// Regressão 1.3.0: o preflight foi removido (o proxy já rejeita fontes
// bloqueadas com 502 e o <video> dispara onError) — mas o filtro de
// placeholder nunca pode tocar numa fonte boa: nem nixplay nem z.newlive,
// diretos ou via proxy, são bloqueio.
