import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SANTSTV_CHANNELS_URL,
  DEFAULT_SANTSTV_VOD_URL,
  extractSeriesTmdbId,
  normalizeSantsTVBaseUrl,
  parseSantsTVCategoriasTxt,
  parseSantsTVChannelsTxt,
  parseSantsTVFilmesShard,
  parseSantsTVIndiceTxt,
  parseSantsTVSeriesEpisodes,
  parseSantsTVSeriesShard,
  resolveSantsTVStreamToken,
  santstvShardLetterForTitle,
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

test('santstvShardLetterForTitle segue o bucketing do catálogo (letra sem acento ou #)', () => {
  // Regra verificada nos ficheiros reais: o shard `#` não tem nenhuma
  // linha a começar por letra (nem acentuada) e `series-E.txt` traz 16
  // títulos a começar por É/È/Ê. O bug antigo usava o primeiro carácter
  // cru e pedia `series-%28-0.txt` (404) para `(Des)encanto`.
  assert.equal(santstvShardLetterForTitle('(Des)encanto'), '#');
  assert.equal(santstvShardLetterForTitle('#Amor'), '#');
  assert.equal(santstvShardLetterForTitle('(fdp)'), '#');
  assert.equal(santstvShardLetterForTitle('.hack'), '#');
  assert.equal(santstvShardLetterForTitle('100 Code'), '#');
  assert.equal(santstvShardLetterForTitle('07 Ghost'), '#');
  assert.equal(santstvShardLetterForTitle('1 Contra Todos'), '#');
  assert.equal(santstvShardLetterForTitle('Breaking Bad'), 'B');
  assert.equal(santstvShardLetterForTitle('É Amor ou Falsidade'), 'E');
  assert.equal(santstvShardLetterForTitle('Águia de Fogo'), 'A');
  assert.equal(santstvShardLetterForTitle('  M - À Caça de um Assassino'), 'M');
  assert.equal(santstvShardLetterForTitle(''), '#');
  assert.equal(santstvShardLetterForTitle('   '), '#');
});

test('parseSantsTVSeriesShard e parseSantsTVFilmesShard guardam a letra do shard no item', () => {
  const baseMap = new Map<string, string>([['19', 'https://nixplay.lat/series/saimo-vods/221097/']]);
  const catIds = { 'Letra #': 'cat-hash', 'Letra A': 'cat-a' };
  // Linha real de series-#.txt.
  const series = parseSantsTVSeriesShard('(Des)encanto\t2018\t0\t50\n', new Map(), '#', catIds);
  assert.equal(series.length, 1);
  assert.equal(series[0].name, '(Des)encanto');
  assert.equal(series[0].santstv_part, 0);
  assert.equal(series[0].santstv_shard, '#');
  const movies = parseSantsTVFilmesShard(
    '(Des)encontro Perfeito (2015)\tdub=18:332340\n',
    new Map([['18', 'https://nixplay.lat/movie/saimo-vods/221097/']]),
    new Map(),
    '#',
    catIds
  );
  assert.equal(movies.length, 1);
  assert.equal(movies[0].santstv_shard, '#');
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

test('parseSantsTVSeriesEpisodes: fixture real do ficheiro de episódios + cabeçalho com [id] do TMDB', () => {
  const baseMap = new Map<string, string>([
    ['19', 'https://nixplay.lat/series/saimo-vods/221097/'],
    ['21', 'http://z.newlive.cfd:80/series/tva18915vod/Rx939baRGP3TJkXb3vh/'],
  ]);
  // Linhas reais de series-M-0.txt (pedaço 0 das séries em M).
  const partM0 = [
    '@M - À Caça de um Assassino',
    '1\t1\tdub\t19:83047/1/1,http://encontreaquix.org:80/series/3llohwk4g9/kwf099q30o/2939884.mp4,http://dbonline.tech-cdn.top:80/series/ke-vin-0928392083/PZjF6XATTZ/213371.mp4,21:10226',
    '1\t2\tdub\t19:83047/1/2,http://encontreaquix.org:80/series/3llohwk4g9/kwf099q30o/2939885.mp4,http://dbonline.tech-cdn.top:80/series/ke-vin-0928392083/PZjF6XATTZ/213372.mp4,21:10227',
    '@Mistérios sem Solução [105177]',
    '1\t1\tdub\t19:105177/1/1',
    '1\t2\tdub\t19:105177/1/2',
  ].join('\n');
  const eps = parseSantsTVSeriesEpisodes(partM0, 'M - À Caça de um Assassino', '', baseMap);
  assert.equal(eps['1'].length, 2);
  assert.equal(
    eps['1'][0].sources?.[0].url,
    'https://nixplay.lat/series/saimo-vods/221097/83047/1/1.mp4'
  );
  assert.equal(eps['1'][0].sources?.length, 4);
  // O cabeçalho com [id] casa pelo título (o id não faz parte do nome).
  const epsMisterios = parseSantsTVSeriesEpisodes(partM0, 'Mistérios sem Solução', '', baseMap);
  assert.equal(epsMisterios['1'].length, 2);
  assert.equal(
    epsMisterios['1'][1].sources?.[0].url,
    'https://nixplay.lat/series/saimo-vods/221097/105177/1/2.mp4'
  );
  assert.equal(extractSeriesTmdbId(partM0, 'Mistérios sem Solução', ''), '105177');
  assert.equal(extractSeriesTmdbId(partM0, 'M - À Caça de um Assassino', ''), null);
});
