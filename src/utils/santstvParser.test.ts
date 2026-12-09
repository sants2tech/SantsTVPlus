import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SANTSTV_CHANNELS_URL,
  DEFAULT_SANTSTV_VOD_URL,
  normalizeSantsTVBaseUrl,
  parseSantsTVCategoriasTxt,
  parseSantsTVChannelsTxt,
  parseSantsTVFilmesShard,
  parseSantsTVIndiceTxt,
  parseSantsTVSeriesEpisodes,
  parseSantsTVSeriesShard,
  resolveSantsTVStreamToken,
} from './santstvParser';

test('normalizeSantsTVBaseUrl normalizes trailing slashes and preserves .txt files', () => {
  assert.equal(normalizeSantsTVBaseUrl('', DEFAULT_SANTSTV_CHANNELS_URL), DEFAULT_SANTSTV_CHANNELS_URL);
  assert.equal(
    normalizeSantsTVBaseUrl('https://canais-saimo.pages.dev', DEFAULT_SANTSTV_CHANNELS_URL),
    'https://canais-saimo.pages.dev/'
  );
  assert.equal(
    normalizeSantsTVBaseUrl('https://filmes-saimo.pages.dev/custom.txt', DEFAULT_SANTSTV_VOD_URL),
    'https://filmes-saimo.pages.dev/custom.txt'
  );
  assert.equal(normalizeSantsTVBaseUrl('javascript:alert(1)', DEFAULT_SANTSTV_VOD_URL), DEFAULT_SANTSTV_VOD_URL);
});

test('parseSantsTVChannelsTxt parses channels, skips dead error.txt sources, and ranks open HTTPS sources first', () => {
  const sample = `
# comentário ignorado
canal: ESPN
categoria: Esportes
logo: https://img.test/espn.png
fonte: https://cdn-protected.test/live.m3u8
qualidade: FHD
referer: https://cdn-protected.test/
agente: CustomAgent/1.0
fonte: https://live.lixe.net/hls/espn/index.m3u8
qualidade: HD
fonte: https://dead.cdn/stream/error.txt
qualidade: HD

canal: Globo SP
logo: https://img.test/globo.png
fonte: https://live.lixe.net/hls/globo/index.m3u8
`;
  const result = parseSantsTVChannelsTxt(sample);
  assert.equal(result.items.length, 2);
  assert.equal(result.categories.length, 2);

  const espn = result.items[0];
  assert.equal(espn.name, 'ESPN');
  assert.equal(espn.category_name, 'Esportes');
  assert.equal(espn.santstv_sources?.length, 2);
  // Open HTTPS source without referer must rank first
  assert.equal(espn.santstv_sources?.[0].url, 'https://live.lixe.net/hls/espn/index.m3u8');
  assert.equal(espn.santstv_sources?.[1].referer, 'https://cdn-protected.test/');

  const globo = result.items[1];
  assert.equal(globo.name, 'Globo SP');
  assert.equal(globo.category_name, 'Abertos');
  assert.equal(globo.epg_slug, 'globo-sp');
});

test('parseSantsTVIndiceTxt filters desativado.invalid bases and parses letter shards', () => {
  const sample = `
base: 0 http://desativado.invalid/up.kiwi/movie/123/
base: 18 https://nixplay.lat/movie/santstv-vods/221097/
base: 19 https://nixplay.lat/series/santstv-vods/221097/
#\t518\t160\t0
A\t5457\t1873\t2
`;
  const parsed = parseSantsTVIndiceTxt(sample);
  assert.equal(parsed.baseMap.has('0'), false);
  assert.equal(parsed.baseMap.get('18'), 'https://nixplay.lat/movie/santstv-vods/221097/');
  assert.equal(parsed.shards.length, 2);
  assert.deepEqual(parsed.shards[0], { letter: '#', movieCount: 518, seriesCount: 160, partCount: 0 });
  assert.deepEqual(parsed.shards[1], { letter: 'A', movieCount: 5457, seriesCount: 1873, partCount: 2 });
});

test('resolveSantsTVStreamToken expands base tokens and appends .mp4 before query strings', () => {
  const baseMap = new Map<string, string>([
    ['18', 'https://nixplay.lat/movie/santstv-vods/221097/'],
  ]);
  assert.equal(
    resolveSantsTVStreamToken('18:228194', baseMap),
    'https://nixplay.lat/movie/santstv-vods/221097/228194.mp4'
  );
  assert.equal(
    resolveSantsTVStreamToken('18:727012.mp4?lang=leg', baseMap),
    'https://nixplay.lat/movie/santstv-vods/221097/727012.mp4?lang=leg'
  );
  assert.equal(
    resolveSantsTVStreamToken('18:999?lang=leg', baseMap),
    'https://nixplay.lat/movie/santstv-vods/221097/999.mp4?lang=leg'
  );
  assert.equal(resolveSantsTVStreamToken('0:123', baseMap), null);
});

test('parseSantsTVCategoriasTxt, parseSantsTVFilmesShard, parseSantsTVSeriesShard, and parseSantsTVSeriesEpisodes work end-to-end', () => {
  const cats = parseSantsTVCategoriasTxt(`
f\t100% Lobo (2020)\tkids
s\tA Academia\tdorama
`);
  assert.deepEqual(cats.movieTags.get('100% lobo (2020)'), ['Kids']);
  assert.deepEqual(cats.seriesTags.get('a academia'), ['Doramas']);

  const baseMap = new Map<string, string>([
    ['18', 'https://nixplay.lat/movie/santstv-vods/221097/'],
    ['19', 'https://nixplay.lat/series/santstv-vods/221097/'],
  ]);
  const catIds = { Kids: 'cat-kids', Doramas: 'cat-doramas', 'Letra A': 'cat-a', 'Todos SantsTV': 'cat-all' };

  const movies = parseSantsTVFilmesShard(
    `100% Lobo (2020)\tdub=http://legacy.test:80/1.mp4,18:228194\tleg=18:727012.mp4?lang=leg\n`,
    baseMap,
    cats.movieTags,
    'A',
    catIds
  );
  assert.equal(movies.length, 1);
  assert.equal(movies[0].name, '100% Lobo');
  assert.equal(movies[0].year, '2020');
  assert.deepEqual(movies[0].category_ids, ['cat-kids', 'cat-a']);
  // HTTPS nixplay ranks ahead of http://legacy.test
  assert.equal(movies[0].santstv_sources?.[0].url, 'https://nixplay.lat/movie/santstv-vods/221097/228194.mp4');
  assert.equal(movies[0].santstv_sources?.[1].language, 'leg');

  const series = parseSantsTVSeriesShard(
    `A Academia\t\t0\t8\nA Academia\t2024\t0\t8\n`,
    cats.seriesTags,
    'A',
    catIds
  );
  assert.equal(series.length, 2);
  assert.equal(series[0].santstv_part, 0);
  assert.equal(series[1].year, '2024');

  const epShard = `
@A Academia
1\t1\tdub\t19:250713/1/1,http://legacy.test/ep1.mp4
1\t1\tleg\t19:250713/1/1?lang=leg
@A Academia\t2024
1\t1\tdub\t19:999999/1/1
`;
  const epsNoYear = parseSantsTVSeriesEpisodes(epShard, 'A Academia', '', baseMap);
  assert.equal(epsNoYear['1'].length, 1);
  assert.equal(epsNoYear['1'][0].sources?.[0].url, 'https://nixplay.lat/series/santstv-vods/221097/250713/1/1.mp4');
  assert.equal(epsNoYear['1'][0].sources?.length, 3);

  const eps2024 = parseSantsTVSeriesEpisodes(epShard, 'A Academia', '2024', baseMap);
  assert.equal(eps2024['1'][0].sources?.[0].url, 'https://nixplay.lat/series/santstv-vods/221097/999999/1/1.mp4');
});
