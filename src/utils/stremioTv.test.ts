// SantsTV+ — addons Stremio de TV ao vivo (ex.: Fenix TV): catálogos
// `tv` viram canais, e os fetches do addon caem para o /api/proxy
// quando o acesso direto é bloqueado (Cloudflare 403).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  fetchStremioJson,
  fetchStremioMetaEpisodes,
  mapStremioCatalogMetaToItem,
  stremioStreamUrl,
  stremioTypeForItem,
} from '../services/streamingApi';

// Fixture com o formato real do manifesto Fenix TV (ao vivo, via proxy).
const fenixAddon = { id: 'com.fenixflix.beta', name: 'Fenix TV' };
const fenixCatalog = { type: 'tv', id: 'tv_fenix', name: 'Fenix TV' };
const fenixEventos = { type: 'tv', id: 'tv_eventos', name: 'Eventos Ao Vivo' };
const bandMeta = {
  id: 'tv:fenix:band',
  name: 'Band',
  poster: 'https://wsrv.nl/?url=https%3A%2F%2Fexample.test%2Fband.png',
};

test('mapStremioCatalogMetaToItem: meta tv vira canal ao vivo com categoria do catálogo', () => {
  const item = mapStremioCatalogMetaToItem(fenixAddon, fenixCatalog, bandMeta);
  assert.ok(item);
  assert.equal(item.id, 'stremio:com.fenixflix.beta:tv:fenix:band');
  assert.equal(item.name, 'Band');
  assert.equal(item._view, 'canais');
  assert.equal(item._srcType, 'tv');
  assert.equal(item._srcId, 'tv:fenix:band');
  assert.equal(item.addon_id, 'com.fenixflix.beta');
  assert.equal(item.addon_name, 'Fenix TV');
  assert.equal(item.cover, bandMeta.poster);
  assert.equal(item.stream_icon, bandMeta.poster);
  assert.equal(item.category_id, 'stremio:com.fenixflix.beta:tv_fenix');
  assert.equal(item.category_name, 'Fenix TV');

  const evento = mapStremioCatalogMetaToItem(fenixAddon, fenixEventos, {
    id: 'tv:event:milan_x_sunderland',
    name: 'AC Milan x Sunderland',
  });
  assert.ok(evento);
  assert.equal(evento._view, 'canais');
  assert.equal(evento._srcType, 'tv');
  assert.equal(evento.category_id, 'stremio:com.fenixflix.beta:tv_eventos');
  assert.equal(evento.category_name, 'Eventos Ao Vivo');
});

test('mapStremioCatalogMetaToItem: movie/series mantêm o comportamento, sem id/nome devolve null', () => {
  const movie = mapStremioCatalogMetaToItem(
    { id: 'cinemeta', name: 'Cinemeta' },
    { type: 'movie', id: 'movie', name: 'Filmes' },
    { id: 'tt123', name: 'M3GAN', year: 2023 }
  );
  assert.ok(movie);
  assert.equal(movie._view, 'filmes');
  assert.equal(movie._srcType, 'movie');
  assert.equal(movie.category_id, undefined);

  const series = mapStremioCatalogMetaToItem(
    { id: 'cinemeta', name: 'Cinemeta' },
    { type: 'series', id: 'series', name: 'Séries' },
    { id: 'tt456', name: 'Breaking Bad' }
  );
  assert.ok(series);
  assert.equal(series._view, 'series');
  assert.equal(series._srcType, 'series');

  assert.equal(mapStremioCatalogMetaToItem(fenixAddon, fenixCatalog, { name: 'Sem id' }), null);
  assert.equal(mapStremioCatalogMetaToItem(fenixAddon, fenixCatalog, { id: 'x' }), null);
});

test('stremioTypeForItem + stremioStreamUrl: item tv resolve /stream/tv/<id>.json', () => {
  assert.equal(stremioTypeForItem({ _srcType: 'tv' }), 'tv');
  assert.equal(stremioTypeForItem({ _srcType: 'series' }), 'series');
  assert.equal(stremioTypeForItem({ _srcType: 'movie' }), 'movie');
  assert.equal(stremioTypeForItem({}), 'movie');
  assert.equal(
    stremioStreamUrl('https://fenixtv.example.test/abc', 'tv', 'tv:fenix:band'),
    'https://fenixtv.example.test/abc/stream/tv/tv:fenix:band.json'
  );
  assert.equal(
    stremioStreamUrl('https://x.test/', 'series', 'tt456:1:1'),
    'https://x.test/stream/series/tt456:1:1.json'
  );
});

test('fetchStremioJson: direto OK não toca no proxy', async () => {
  const originalFetch = globalThis.fetch;
  const seen: string[] = [];
  (globalThis as any).fetch = async (url: unknown) => {
    seen.push(String(url));
    return { ok: true, text: async () => JSON.stringify({ ok: true }) };
  };
  try {
    const data = await fetchStremioJson('https://fenixtv.example.test/abc/manifest.json');
    assert.deepEqual(data, { ok: true });
    assert.equal(seen.length, 1);
    assert.ok(!seen[0].includes('/api/proxy'));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('fetchStremioJson: direto 403 cai para o /api/proxy e devolve o JSON de lá', async () => {
  const originalFetch = globalThis.fetch;
  const seen: string[] = [];
  (globalThis as any).fetch = async (url: unknown) => {
    seen.push(String(url));
    if (String(url).includes('/api/proxy?url=')) {
      return {
        ok: true,
        text: async () =>
          JSON.stringify({ id: 'com.fenixflix.beta', name: 'Fenix TV', types: ['tv'] }),
      };
    }
    return { ok: false, status: 403, text: async () => 'Your request was blocked' };
  };
  try {
    const data = (await fetchStremioJson('https://fenixtv.example.test/abc/manifest.json')) as {
      id: string;
    };
    assert.equal(data.id, 'com.fenixflix.beta');
    assert.equal(seen.length, 2);
    assert.ok(seen[1].startsWith('/api/proxy?url='));
    assert.ok(seen[1].includes(encodeURIComponent('https://fenixtv.example.test/abc/manifest.json')));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('fetchStremioJson: direto e proxy falham, sobe o erro do direto', async () => {
  const originalFetch = globalThis.fetch;
  (globalThis as any).fetch = async (url: unknown) => {
    if (String(url).includes('/api/proxy?url=')) {
      return { ok: false, status: 502, text: async () => 'bad gateway' };
    }
    return { ok: false, status: 403, text: async () => 'Your request was blocked' };
  };
  try {
    await assert.rejects(fetchStremioJson('https://fenixtv.example.test/abc/manifest.json'), /403/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('fetchStremioMetaEpisodes: /meta direto 403 cai para o proxy', async () => {
  const originalFetch = globalThis.fetch;
  const seen: string[] = [];
  (globalThis as any).fetch = async (url: unknown) => {
    seen.push(String(url));
    if (String(url).includes('/api/proxy?url=')) {
      return {
        ok: true,
        text: async () =>
          JSON.stringify({ meta: { videos: [{ id: 'tt456:1:1', season: 1, episode: 1 }] } }),
      };
    }
    return { ok: false, status: 403, text: async () => 'Your request was blocked' };
  };
  try {
    const eps = await fetchStremioMetaEpisodes('https://fenixtv.example.test/abc', 'cinemeta', 'tt456');
    assert.equal(eps['1']?.length, 1);
    assert.equal(eps['1'][0].stremioStreamId, 'tt456:1:1');
    assert.ok(seen.some((u) => u.includes('/api/proxy?url=')));
  } finally {
    globalThis.fetch = originalFetch;
  }
});
