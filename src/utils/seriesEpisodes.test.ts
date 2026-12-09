// SantsTV+ — episódios de séries a partir do ficheiro de episódios
// `series-<letra>-<pedaço>.txt` (o bug: o detalhe lia `series-<letra>.txt`,
// o índice sem blocos `@`, e devolvia sempre {}) + fallback NixPlay por
// id do TMDB. Fixtures copiadas dos ficheiros reais do catálogo.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  fetchNixplayMovieFallback,
  fetchSantsTVSeriesEpisodesFor,
} from '../services/streamingApi';
import type { MediaItem } from '../types/media';

const INDICE = [
  'base: 18 https://nixplay.lat/movie/saimo-vods/221097/',
  'base: 19 https://nixplay.lat/series/saimo-vods/221097/',
  'base: 20 http://z.newlive.cfd:80/movie/tva18915vod/Rx939baRGP3TJkXb3vh/',
  'base: 21 http://z.newlive.cfd:80/series/tva18915vod/Rx939baRGP3TJkXb3vh/',
  'M\t2047\t1013\t0',
].join('\n');

// Linhas reais de series-M-0.txt (ficheiro de episódios, pedaço 0).
const PART_M0 = [
  '@M - À Caça de um Assassino',
  '1\t1\tdub\t19:83047/1/1,http://encontreaquix.org:80/series/3llohwk4g9/kwf099q30o/2939884.mp4,http://dbonline.tech-cdn.top:80/series/ke-vin-0928392083/PZjF6XATTZ/213371.mp4,21:10226',
  '1\t2\tdub\t19:83047/1/2,http://encontreaquix.org:80/series/3llohwk4g9/kwf099q30o/2939885.mp4,http://dbonline.tech-cdn.top:80/series/ke-vin-0928392083/PZjF6XATTZ/213372.mp4,21:10227',
  '1\t3\tdub\t19:83047/1/3,http://encontreaquix.org:80/series/3llohwk4g9/kwf099q30o/2939886.mp4,http://dbonline.tech-cdn.top:80/series/ke-vin-0928392083/PZjF6XATTZ/213373.mp4,21:10228',
  '@Mistérios sem Solução [105177]',
  '1\t1\tdub\t19:105177/1/1',
  '1\t2\tdub\t19:105177/1/2',
].join('\n');

// Episódio que no ficheiro só tem fontes http bloqueadas.
const PART_HTTP_ONLY = [
  '@Série Só Http',
  '2\t5\tdub\thttp://encontreaquix.org:80/series/x/y/1.mp4,http://dbonline.tech-cdn.top:80/series/x/y/2.mp4',
].join('\n');

const FICHAS = [
  '# tipo\ttítulo\tid\tpôster\tgêneros',
  'f\tPedido de Casamento\t475754\t/aX6bgSHU3EuSUz7FNrSpg0N6Xib.jpg\tRomance,TV',
  's\tM - À Caça de um Assassino\t83047\t/pIhwIWsEwGZ574vrVKWQ7HYakZ4.jpg\t',
  's\tSérie Só Http\t777001\t/x.jpg\t',
  's\tBreaking Bad\t1396\t/hGwm9Cj3CdbJIqQWNExQqiYmCd4.jpg\tDrama,Crime',
].join('\n');

function mockFetchFor(routes: Record<string, string | { status: number; contentType: string }>) {
  const originalFetch = globalThis.fetch;
  (globalThis as any).fetch = async (url: unknown, _init?: unknown) => {
    const u = String(url);
    for (const [key, value] of Object.entries(routes)) {
      if (!u.includes(key)) continue;
      if (typeof value === 'string') {
        return {
          ok: true,
          status: 200,
          url: u,
          headers: { get: () => 'text/plain' },
          text: async () => value,
        };
      }
      return {
        ok: value.status >= 200 && value.status < 300,
        status: value.status,
        url: u,
        headers: { get: (n: string) => (n.toLowerCase() === 'content-type' ? value.contentType : null) },
        text: async () => '',
      };
    }
    return { ok: false, status: 404, url: u, headers: { get: () => null }, text: async () => '' };
  };
  return () => {
    globalThis.fetch = originalFetch;
  };
}

const serieItem = (over: Partial<MediaItem> = {}): MediaItem => ({
  id: 'santstv-serie:m-a-caca-de-um-assassino-sempano-p0',
  stream_id: 'santstv-serie:m-a-caca-de-um-assassino-sempano-p0',
  name: 'M - À Caça de um Assassino',
  year: '',
  stream_type: 'series',
  santstv_part: 0,
  ...over,
});

test('fetchSantsTVSeriesEpisodesFor lê o ficheiro de episódios do pedaço (não o índice)', async () => {
  const restore = mockFetchFor({
    'indice.txt': INDICE,
    'series-M-0.txt': PART_M0,
    'fichas.txt': FICHAS,
  });
  try {
    const eps = await fetchSantsTVSeriesEpisodesFor(
      serieItem(),
      'https://vod1.test/'
    );
    assert.equal(Object.keys(eps).length, 1);
    assert.equal(eps['1'].length, 3);
    assert.equal(eps['1'][0].episode, '1');
    // HTTPS (NixPlay) primeiro, depois as http.
    assert.equal(
      eps['1'][0].sources?.[0].url,
      'https://nixplay.lat/series/saimo-vods/221097/83047/1/1.mp4'
    );
    assert.equal(eps['1'][0].sources?.length, 4);
    assert.equal(eps['1'][2].episode, '3');
  } finally {
    restore();
  }
});

test('fetchSantsTVSeriesEpisodesFor: episódio só-http ganha a URL NixPlay por TMDB', async () => {
  const restore = mockFetchFor({
    'indice.txt': INDICE,
    'series-S-0.txt': PART_HTTP_ONLY,
    'fichas.txt': FICHAS,
  });
  try {
    const eps = await fetchSantsTVSeriesEpisodesFor(
      serieItem({ name: 'Série Só Http', santstv_part: 0 }),
      'https://vod2.test/'
    );
    assert.equal(eps['2'].length, 1);
    const urls = (eps['2'][0].sources || []).map((s) => s.url);
    // A determinística do NixPlay (id 777001 do fichas.txt) entra
    // primeiro, antes das http bloqueadas.
    assert.equal(urls[0], 'https://nixplay.lat/series/saimo-vods/221097/777001/2/5.mp4');
    assert.equal(urls.length, 3);
  } finally {
    restore();
  }
});

test('fetchSantsTVSeriesEpisodesFor: cabeçalho com [id] casa pelo título e dá o TMDB', async () => {
  const restore = mockFetchFor({
    'indice.txt': INDICE,
    'series-M-6.txt': PART_M0,
    'fichas.txt': FICHAS,
  });
  try {
    const eps = await fetchSantsTVSeriesEpisodesFor(
      serieItem({ name: 'Mistérios sem Solução', santstv_part: 6 }),
      'https://vod3.test/'
    );
    assert.equal(eps['1'].length, 2);
    assert.equal(
      eps['1'][0].sources?.[0].url,
      'https://nixplay.lat/series/saimo-vods/221097/105177/1/1.mp4'
    );
  } finally {
    restore();
  }
});

const movieItem = (over: Partial<MediaItem> = {}): MediaItem => ({
  id: 'santstv-filme:pedido-de-casamento-475754',
  stream_id: 'santstv-filme:pedido-de-casamento-475754',
  name: 'Pedido de Casamento',
  year: '',
  stream_type: 'movie',
  santstv_sources: [
    { url: 'http://encontreaquix.org:80/movie/x/y/1.mp4', kind: 'video', language: 'dub' },
  ],
  ...over,
});

test('fetchNixplayMovieFallback: filme só-http ganha a URL NixPlay por TMDB (sonda OK)', async () => {
  const restore = mockFetchFor({
    'fichas.txt': FICHAS,
    'nixplay.lat/movie/saimo-vods/221097/475754.mp4': {
      status: 206,
      contentType: 'video/mp4',
    },
  });
  try {
    const sources = await fetchNixplayMovieFallback('https://vod4.test/', movieItem());
    assert.equal(sources.length, 1);
    assert.equal(sources[0].url, 'https://nixplay.lat/movie/saimo-vods/221097/475754.mp4');
  } finally {
    restore();
  }
});

test('fetchNixplayMovieFallback: sem TMDB no fichas, não inventa fonte', async () => {
  const restore = mockFetchFor({
    'fichas.txt': FICHAS,
    'nixplay.lat/movie/saimo-vods/221097/475754.mp4': {
      status: 206,
      contentType: 'video/mp4',
    },
  });
  try {
    const sources = await fetchNixplayMovieFallback(
      'https://vod5.test/',
      movieItem({ name: 'Filme Que Não Existe', santstv_sources: [] })
    );
    assert.equal(sources.length, 0);
  } finally {
    restore();
  }
});

test('fetchNixplayMovieFallback: sonda diz que não existe em dub nem leg → vazio', async () => {
  const restore = mockFetchFor({
    'fichas.txt': FICHAS,
    'nixplay.lat/movie/saimo-vods/221097/475754.mp4': {
      status: 200,
      contentType: 'text/html; charset=utf-8',
    },
  });
  try {
    const sources = await fetchNixplayMovieFallback('https://vod6.test/', movieItem());
    assert.equal(sources.length, 0);
  } finally {
    restore();
  }
});

// --- Carga rápida de episódios (regressão do atraso de ~8 s) ---------------
// Antes, a lista só aparecia depois de indice → episódios → fichas.txt
// (3,3 MB) em sequência. Agora o fichas só é consultado quando algum
// episódio precisa mesmo dele, e o indice fica em memória por base.
function mockFetchCounting(routes: Record<string, string>) {
  const requested: string[] = [];
  const originalFetch = globalThis.fetch;
  (globalThis as any).fetch = async (url: unknown, _init?: unknown) => {
    const u = String(url);
    requested.push(u);
    for (const [key, value] of Object.entries(routes)) {
      if (!u.includes(key)) continue;
      return {
        ok: true,
        status: 200,
        url: u,
        headers: { get: () => 'text/plain' },
        text: async () => value,
      };
    }
    return { ok: false, status: 404, url: u, headers: { get: () => null }, text: async () => '' };
  };
  return {
    requested,
    restore: () => {
      globalThis.fetch = originalFetch;
    },
  };
}

test('fetchSantsTVSeriesEpisodesFor: episódios já com https NÃO esperam pelo fichas.txt', async () => {
  const { requested, restore } = mockFetchCounting({
    'indice.txt': INDICE,
    'series-M-0.txt': PART_M0,
    'fichas.txt': FICHAS,
  });
  try {
    const eps = await fetchSantsTVSeriesEpisodesFor(serieItem(), 'https://vod7.test/');
    assert.equal(eps['1'].length, 3);
    // Todos os episódios já trazem token 19: (https): o fichas.txt, de
    // 3,3 MB, nunca chega a ser pedido — era ele que atrasava a lista.
    assert.equal(
      requested.some((u) => u.includes('fichas.txt')),
      false
    );
    assert.equal(requested.some((u) => u.includes('series-M-0.txt')), true);
  } finally {
    restore();
  }
});

test('fetchSantsTVSeriesEpisodesFor: o indice fica em memória — segunda série não o volta a buscar', async () => {
  const { requested, restore } = mockFetchCounting({
    'indice.txt': INDICE,
    'series-M-0.txt': PART_M0,
    'fichas.txt': FICHAS,
  });
  try {
    await fetchSantsTVSeriesEpisodesFor(serieItem(), 'https://vod8.test/');
    await fetchSantsTVSeriesEpisodesFor(serieItem(), 'https://vod8.test/');
    assert.equal(requested.filter((u) => u.includes('indice.txt')).length, 1);
    assert.equal(requested.filter((u) => u.includes('series-M-0.txt')).length, 2);
  } finally {
    restore();
  }
});

// --- Regressão do shard `#`: séries sem letra inicial ----------------------
// `(Des)encanto` vive em `series-#.txt` (linha real: `(Des)encanto\t2018
// \t0\t50`) e os episódios vivem em `series-#-0.txt`. O código antigo
// calculava a letra a partir do primeiro carácter cru (`(`) e pedia
// `series-%28-0.txt` (404) — por isso TODAS as séries do shard `#`
// (`#Amor`, `(fdp)`, `.hack`, `100 Code`, …) mostravam "Nenhum episódio
// encontrado". Fixture real de series-#-0.txt (linhas 17–20).
const PART_HASH_0 = [
  '@(Des)encanto\t2018',
  '1\t1\tdub\t19:73021/1/1,http://dbonline.tech-cdn.top:80/series/ke-vin-0928392083/PZjF6XATTZ/131202.mp4',
  '1\t2\tdub\t19:73021/1/2,http://dbonline.tech-cdn.top:80/series/ke-vin-0928392083/PZjF6XATTZ/131203.mp4',
  '1\t3\tdub\t19:73021/1/3,http://dbonline.tech-cdn.top:80/series/ke-vin-0928392083/PZjF6XATTZ/131204.mp4',
].join('\n');

const desencantoItem = (over: Partial<MediaItem> = {}): MediaItem => ({
  id: 'santstv-serie:des-encanto-2018-p0',
  stream_id: 'santstv-serie:des-encanto-2018-p0',
  name: '(Des)encanto',
  year: '2018',
  stream_type: 'series',
  santstv_part: 0,
  ...over,
});

test('fetchSantsTVSeriesEpisodesFor: (Des)encanto resolve episódios no shard # (letra calculada)', async () => {
  const { requested, restore } = mockFetchCounting({
    'indice.txt': INDICE,
    'series-%23-0.txt': PART_HASH_0,
    'fichas.txt': FICHAS,
  });
  try {
    // Sem `santstv_shard` guardada: a letra vem da regra do catálogo.
    const eps = await fetchSantsTVSeriesEpisodesFor(desencantoItem(), 'https://vod9.test/');
    assert.equal(
      requested.some((u) => u.includes('series-%23-0.txt')),
      true
    );
    assert.equal(
      requested.some((u) => u.includes('series-%28-0.txt')),
      false
    );
    assert.equal(Object.keys(eps).length, 1);
    assert.equal(eps['1'].length, 3);
    assert.equal(eps['1'][0].episode, '1');
    assert.equal(
      eps['1'][0].sources?.[0].url,
      'https://nixplay.lat/series/saimo-vods/221097/73021/1/1.mp4'
    );
  } finally {
    restore();
  }
});

test('fetchSantsTVSeriesEpisodesFor: (Des)encanto resolve episódios no shard # (letra guardada no item)', async () => {
  const { requested, restore } = mockFetchCounting({
    'indice.txt': INDICE,
    'series-%23-0.txt': PART_HASH_0,
    'fichas.txt': FICHAS,
  });
  try {
    const eps = await fetchSantsTVSeriesEpisodesFor(
      desencantoItem({ santstv_shard: '#' }),
      'https://vod10.test/'
    );
    assert.equal(requested.some((u) => u.includes('series-%23-0.txt')), true);
    assert.equal(eps['1'].length, 3);
    assert.equal(eps['1'][2].episode, '3');
  } finally {
    restore();
  }
});

// Fatia real de series-B-4.txt: Breaking Bad continua a resolver (letra B, pedaço 4).
const PART_B4 = [
  '@Breaking Bad\t2008',
  '1\t1\tdub\t19:1396/1/1',
  '1\t2\tdub\t19:1396/1/2',
].join('\n');

test('fetchSantsTVSeriesEpisodesFor: Breaking Bad resolve episódios no shard B, pedaço 4', async () => {
  const restore = mockFetchFor({
    'indice.txt': INDICE,
    'series-B-4.txt': PART_B4,
    'fichas.txt': FICHAS,
  });
  try {
    const eps = await fetchSantsTVSeriesEpisodesFor(
      serieItem({ name: 'Breaking Bad', year: '2008', santstv_part: 4, santstv_shard: 'B' }),
      'https://vod11.test/'
    );
    assert.equal(eps['1'].length, 2);
    assert.equal(
      eps['1'][0].sources?.[0].url,
      'https://nixplay.lat/series/saimo-vods/221097/1396/1/1.mp4'
    );
  } finally {
    restore();
  }
});
