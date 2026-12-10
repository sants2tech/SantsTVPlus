// SantsTV+ — streams Stremio com cabeçalhos do addon (ex.: Fenix TV):
// `behaviorHints.proxyHeaders.request` (Referer + User-Agent) tem de
// chegar à fonte e ao /api/proxy, sem embrulhar a URL duas vezes.
// Formato real observado ao vivo (hosts e tokens trocados por fictícios).
import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveStremioSources } from '../services/streamingApi';
import { extractStremioProxyHeaders } from './catalog';
import { buildProxyUrl, extractProxiedUrl, proxySourceUrl } from './streamProxy';

const FENIX_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const FENIX_REFERER = 'https://redeflixapi.example.test/';

// Fixture no formato real do /stream do Fenix TV: Malfoy "Conexão
// Direta" (redecanaisby, com cabeçalhos, notWebReady) e "Pelo Servidor"
// (hubfenixflix, sem cabeçalhos, web-ready).
const fenixStreams = [
  {
    url: 'https://hls.redecanaisby.example.test:8443/live/agro-canal/live.m3u8',
    name: 'Malfoy',
    title: 'Conexão Direta',
    behaviorHints: {
      notWebReady: true,
      proxyHeaders: {
        request: {
          'User-Agent': FENIX_UA,
          Referer: FENIX_REFERER,
          Origin: 'https://redeflixapi.example.test/',
        },
      },
    },
  },
  {
    url: 'https://hubfenixflix.example.test/proxy/hls/token123.m3u8',
    name: 'Malfoy',
    title: 'Pelo Servidor',
    behaviorHints: { notWebReady: false },
  },
];

test('resolveStremioSources: stream com proxyHeaders ganha referer + userAgent exatos', () => {
  const sources = resolveStremioSources(fenixStreams);
  const protected_ = sources.find((s) => s.url.includes('redecanaisby'));
  assert.ok(protected_);
  assert.equal(protected_.referer, FENIX_REFERER);
  assert.equal(protected_.userAgent, FENIX_UA);
  assert.equal(protected_.kind, 'video');
  // A URL continua crua: quem aplica o proxy é o player, uma só vez.
  assert.ok(!protected_.url.includes('/api/proxy'));
});

test('resolveStremioSources + proxySourceUrl: fonte protegida vira UMA URL de proxy com ref/ua', () => {
  const sources = resolveStremioSources(fenixStreams);
  const protected_ = sources.find((s) => s.url.includes('redecanaisby'));
  assert.ok(protected_);
  const playUrl = proxySourceUrl(protected_);
  assert.equal(playUrl.match(/\/api\/proxy/g)?.length, 1);
  const parsed = new URL(playUrl, 'https://santstv-plus.vercel.app');
  assert.equal(parsed.searchParams.get('url'), protected_.url);
  assert.equal(parsed.searchParams.get('ref'), FENIX_REFERER);
  assert.equal(parsed.searchParams.get('ua'), FENIX_UA);
  assert.equal(extractProxiedUrl(playUrl), protected_.url);
});

test('resolveStremioSources: stream sem cabeçalhos fica direto, sem referer', () => {
  const sources = resolveStremioSources(fenixStreams);
  const plain = sources.find((s) => s.url.includes('hubfenixflix'));
  assert.ok(plain);
  assert.equal(plain.referer, undefined);
  assert.equal(plain.userAgent, undefined);
  assert.equal(proxySourceUrl(plain), plain.url);
});

test('ranking inalterado: stream web-ready primeiro, mesmo com cabeçalhos no outro', () => {
  const sources = resolveStremioSources(fenixStreams);
  // notWebReady (+2) perde para o m3u8 web-ready, como antes.
  assert.ok(sources[0].url.includes('hubfenixflix'));
  assert.ok(sources[1].url.includes('redecanaisby'));
});

test('sem proxy duplo: proxySourceUrl aplicado duas vezes devolve a mesma URL', () => {
  const sources = resolveStremioSources(fenixStreams);
  const protected_ = sources.find((s) => s.url.includes('redecanaisby'));
  assert.ok(protected_);
  const once = proxySourceUrl(protected_);
  const twice = proxySourceUrl({ url: once });
  assert.equal(twice, once);
  assert.equal(extractProxiedUrl(twice), protected_.url);
  // buildProxyUrl direto sobre uma URL já do proxy embrulharia de novo:
  // o player nunca o faz (viaProxy só corre para fontes diretas).
  assert.notEqual(buildProxyUrl(once), once);
});

test('extractStremioProxyHeaders: ignora Origin e o resto; nomes sem maiúsculas; referer inválido cai', () => {
  const headers = extractStremioProxyHeaders({
    url: 'https://x.test/live.m3u8',
    behaviorHints: {
      proxyHeaders: {
        request: {
          'user-agent': FENIX_UA,
          REFERER: FENIX_REFERER,
          Origin: 'https://redeflixapi.example.test/',
          'X-Custom': 'nunca',
        },
      },
    },
  });
  assert.deepEqual(headers, { referer: FENIX_REFERER, userAgent: FENIX_UA });

  assert.deepEqual(
    extractStremioProxyHeaders({
      url: 'https://x.test/live.m3u8',
      behaviorHints: { proxyHeaders: { request: { Referer: 'http://192.168.1.1/x' } } },
    }),
    {}
  );
  assert.deepEqual(
    extractStremioProxyHeaders({
      url: 'https://x.test/live.m3u8',
      behaviorHints: { proxyHeaders: 'não-um-objeto' as unknown as { request: Record<string, unknown> } },
    }),
    {}
  );
  assert.deepEqual(extractStremioProxyHeaders({ url: 'https://x.test/live.m3u8' }), {});
});

test('stream http com cabeçalhos passa pelo proxy com ref/ua', () => {
  const [source] = resolveStremioSources([
    {
      url: 'http://cdn.example.test/live.m3u8',
      behaviorHints: { proxyHeaders: { request: { Referer: FENIX_REFERER } } },
    },
  ]);
  assert.equal(source.referer, FENIX_REFERER);
  const playUrl = proxySourceUrl(source);
  assert.ok(playUrl.startsWith('/api/proxy?url='));
  assert.equal(new URL(playUrl, 'https://santstv-plus.vercel.app').searchParams.get('ref'), FENIX_REFERER);
});
