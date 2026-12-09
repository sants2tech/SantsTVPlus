import test from 'node:test';
import assert from 'node:assert/strict';
import type { MediaItem } from '../types/media';
import {
  deriveServers,
  filterSourcesByServers,
  friendlyServerKey,
  isServerEnabled,
  loadDisabledServers,
  saveDisabledServers,
  serverKeyForSource,
  serverKeyForUrl,
} from './servers';

test('serverKeyForUrl deriva a chave do servidor a partir da URL', () => {
  assert.equal(serverKeyForUrl('https://live.lixe.net/hls/g3/x/index.m3u8'), 'lixe.net');
  assert.equal(serverKeyForUrl('https://hls.redecanaisby.cv:8443/live/x/live.m3u8'), 'redecanaisby.cv');
  assert.equal(
    serverKeyForUrl('https://0ab775c56bd60f6f9839112b4e65837a.sv-nl-07-cloudfront-net.lat/x.m3u8'),
    'cloudfront'
  );
  assert.equal(serverKeyForUrl('https://dfr80qz435crc.cloudfront.net/x.m3u8'), 'cloudfront');
  assert.equal(serverKeyForUrl('https://eitvplay.appmembers.com.br/x.m3u8'), 'appmembers.com.br');
  assert.equal(serverKeyForUrl('https://video41.mais.uol.com.br/x.m3u8'), 'uol.com.br');
  assert.equal(serverKeyForUrl('https://video49.mais.uol.com.br/x.m3u8'), 'uol.com.br');
  assert.equal(serverKeyForUrl('https://grupoa.satlabscloud.com.br/x.m3u8'), 'satlabscloud.com.br');
  assert.equal(serverKeyForUrl('http://186.219.52.187:8080/x.m3u8'), '186.219.52.187');
  assert.equal(serverKeyForUrl('https://WWW.LIVE.LIXE.NET/x.m3u8'), 'lixe.net');
  assert.equal(serverKeyForUrl('/relativo/x.m3u8'), null);
  assert.equal(serverKeyForUrl(''), null);
  assert.equal(serverKeyForUrl(null), null);
});

test('friendlyServerKey agrupa subdomínios do mesmo serviço', () => {
  assert.equal(friendlyServerKey('live.lixe.net'), 'lixe.net');
  assert.equal(friendlyServerKey('6836041ea1117.streamlock.net'), 'streamlock.net');
  assert.equal(friendlyServerKey('amg01391-x.playouts.now.amagi.tv'), 'amagi.tv');
  assert.equal(friendlyServerKey('otte.live.fly.ww.aiv-cdn.net'), 'aiv-cdn.net');
});

test('serverKeyForSource desembrulha URLs do proxy', () => {
  assert.equal(
    serverKeyForSource({ url: '/api/proxy?url=https%3A%2F%2Flive.lixe.net%2Fhls%2Fx%2Findex.m3u8' }),
    'lixe.net'
  );
  assert.equal(
    serverKeyForSource({
      url: '/api/proxy?url=https%3A%2F%2Fhls.redecanaisby.cv%3A8443%2Flive%2Fx&ref=https%3A%2F%2Fredeflixapi.my%2F',
    }),
    'redecanaisby.cv'
  );
});

test('deriveServers conta canais e fontes por servidor e ordena', () => {
  const items: MediaItem[] = [
    {
      id: '1',
      santstv_sources: [
        { url: 'https://live.lixe.net/hls/a/index.m3u8', kind: 'video' },
        { url: 'https://hls.redecanaisby.cv:8443/live/b/live.m3u8', kind: 'video' },
      ],
    },
    {
      id: '2',
      santstv_sources: [{ url: 'https://live.lixe.net/hls/c/index.m3u8', kind: 'video' }],
    },
    {
      id: '3',
      stream_url: 'https://eitvplay.appmembers.com.br/d.m3u8',
    },
    {
      id: '4',
      santstv_sources: [{ url: 'https://embed.exemplo.test/pagina', kind: 'embed' }],
    },
  ];
  const servers = deriveServers(items);
  assert.equal(servers.length, 3);
  assert.equal(servers[0].key, 'lixe.net');
  assert.equal(servers[0].channels, 2);
  assert.equal(servers[0].sources, 2);
  assert.equal(servers[0].host, 'live.lixe.net');
  assert.deepEqual(
    servers.map((s) => s.key),
    ['lixe.net', 'appmembers.com.br', 'redecanaisby.cv']
  );
});

test('filterSourcesByServers tira só os servidores desligados', () => {
  const sources = [
    { url: 'https://live.lixe.net/hls/a/index.m3u8', kind: 'video' as const },
    { url: 'https://hls.redecanaisby.cv:8443/live/b/live.m3u8', kind: 'video' as const },
    { url: 'https://embed.exemplo.test/pagina', kind: 'embed' as const },
    { url: '/relativo/x.m3u8', kind: 'video' as const },
  ];
  const disabled = new Set(['lixe.net']);
  const kept = filterSourcesByServers(sources, disabled);
  assert.equal(kept.length, 3);
  assert.equal(kept[0].url, 'https://hls.redecanaisby.cv:8443/live/b/live.m3u8');
  // Sem nada desligado, nada é filtrado.
  assert.equal(filterSourcesByServers(sources, new Set()).length, 4);
  assert.equal(filterSourcesByServers(sources, undefined).length, 4);
  // URLs já proxied são filtradas pelo servidor real.
  const proxied = filterSourcesByServers(
    [{ url: '/api/proxy?url=https%3A%2F%2Flive.lixe.net%2Fhls%2Fa%2Findex.m3u8', kind: 'video' as const }],
    disabled
  );
  assert.equal(proxied.length, 0);
});

test('isServerEnabled: novo servidor fica ligado por omissão', () => {
  const disabled = new Set(['lixe.net']);
  assert.equal(isServerEnabled('lixe.net', disabled), false);
  assert.equal(isServerEnabled('redecanaisby.cv', disabled), true);
  assert.equal(isServerEnabled('servidor-novo.qualquer', disabled), true);
  assert.equal(isServerEnabled('lixe.net', new Set()), true);
});

test('load/save dos servidores desligados faz round-trip', () => {
  const g = globalThis as unknown as Record<string, unknown>;
  const prev = g.localStorage;
  const backing = new Map<string, string>();
  g.localStorage = {
    getItem: (k: string) => backing.get(k) ?? null,
    setItem: (k: string, v: string) => void backing.set(k, v),
    removeItem: (k: string) => void backing.delete(k),
  };
  try {
    assert.deepEqual([...loadDisabledServers()], []);
    saveDisabledServers(new Set(['lixe.net', 'cloudfront']));
    assert.deepEqual([...loadDisabledServers()].sort(), ['cloudfront', 'lixe.net']);
    saveDisabledServers(new Set());
    assert.deepEqual([...loadDisabledServers()], []);
  } finally {
    if (prev === undefined) delete g.localStorage;
    else g.localStorage = prev;
  }
});
