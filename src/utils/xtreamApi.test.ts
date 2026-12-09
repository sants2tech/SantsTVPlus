import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isXtreamConfigured,
  mapXtreamCategories,
  mapXtreamLiveStreams,
  mapXtreamSeries,
  mapXtreamSeriesInfo,
  mapXtreamVodStreams,
  normalizeXtreamHost,
  xtreamEpisodeStreamUrl,
  xtreamLiveStreamUrl,
  xtreamMovieStreamUrl,
  xtreamPlayerApiUrl,
} from '../services/xtreamApi';
import type { XtreamConfig } from '../types/media';

const CFG: XtreamConfig = { host: 'http://painel.exemplo.com:8080', username: 'user1', password: 'pass1' };

test('normalizeXtreamHost tira barras e assume http quando não há esquema', () => {
  assert.equal(normalizeXtreamHost('painel.exemplo.com:8080/'), 'http://painel.exemplo.com:8080');
  assert.equal(normalizeXtreamHost('https://painel.exemplo.com/'), 'https://painel.exemplo.com');
  assert.equal(normalizeXtreamHost('http://painel.exemplo.com:8080'), 'http://painel.exemplo.com:8080');
  assert.equal(normalizeXtreamHost(''), '');
  assert.equal(normalizeXtreamHost('ftp://painel.exemplo.com'), '');
});

test('xtreamPlayerApiUrl monta a player API com credenciais e ação', () => {
  const url = xtreamPlayerApiUrl(CFG, 'get_live_streams');
  assert.equal(
    url,
    'http://painel.exemplo.com:8080/player_api.php?username=user1&password=pass1&action=get_live_streams'
  );
  const withExtra = xtreamPlayerApiUrl(CFG, 'get_series_info', { series_id: 42 });
  assert.ok(withExtra.includes('series_id=42'));
});

test('URLs de stream seguem o formato padrão do Xtream', () => {
  assert.equal(
    xtreamLiveStreamUrl(CFG, 123),
    'http://painel.exemplo.com:8080/live/user1/pass1/123.m3u8'
  );
  assert.equal(
    xtreamMovieStreamUrl(CFG, 456, 'mkv'),
    'http://painel.exemplo.com:8080/movie/user1/pass1/456.mkv'
  );
  assert.equal(
    xtreamMovieStreamUrl(CFG, 456),
    'http://painel.exemplo.com:8080/movie/user1/pass1/456.mp4'
  );
  assert.equal(
    xtreamEpisodeStreamUrl(CFG, 789, 'mp4'),
    'http://painel.exemplo.com:8080/series/user1/pass1/789.mp4'
  );
});

test('isXtreamConfigured exige host, usuário e senha', () => {
  assert.equal(isXtreamConfigured(CFG), true);
  assert.equal(isXtreamConfigured({ host: '', username: 'u', password: 'p' }), false);
  assert.equal(isXtreamConfigured({ host: 'http://x.com', username: '', password: 'p' }), false);
  assert.equal(isXtreamConfigured(null), false);
});

const LIVE_SAMPLE = [
  {
    num: 1,
    name: 'Globo SP',
    stream_type: 'live',
    stream_id: 101,
    stream_icon: 'https://exemplo.com/globo.png',
    epg_channel_id: 'globo.sp',
    added: '1700000000',
    category_id: '1',
    custom_sid: '',
    tv_archive: 0,
    direct_source: '',
    tv_archive_duration: 0,
  },
  { stream_id: 102, name: '', category_id: '1' },
  { stream_id: '', name: 'Sem ID', category_id: '1' },
];

const VOD_SAMPLE = [
  {
    num: 1,
    name: 'M3GAN',
    stream_type: 'movie',
    stream_id: 201,
    stream_icon: 'https://exemplo.com/m3gan.png',
    rating: 6.5,
    added: '1700000000',
    category_id: '5',
    container_extension: 'mp4',
    custom_sid: '',
    direct_source: '',
  },
];

const SERIES_SAMPLE = [
  {
    num: 1,
    name: 'Breaking Bad',
    series_id: 301,
    cover: 'https://exemplo.com/bb.png',
    plot: 'Um professor...',
    cast: 'Bryan Cranston',
    director: '',
    genre: 'Drama',
    releaseDate: '2008-01-20',
    last_modified: '1700000000',
    rating: 9.5,
    rating_5based: 4.8,
    backdrop_path: [],
    youtube_trailer: '',
    episode_run_time: '47',
    category_id: '9',
  },
];

const SERIES_INFO_SAMPLE = {
  seasons: [
    { season_number: 1, name: 'Temporada 1', episode_count: 2 },
    { season_number: 2, name: 'Temporada 2', episode_count: 1 },
  ],
  info: { name: 'Breaking Bad' },
  episodes: {
    '1': [
      { id: 1001, episode_num: 1, title: 'Piloto', container_extension: 'mp4' },
      { id: 1002, episode_num: 2, title: "O gato no saco", container_extension: 'mp4' },
    ],
    '2': [{ id: 1003, episode_num: 1, title: 'Sete e trinta e sete', container_extension: 'mkv' }],
  },
};

test('mapXtreamLiveStreams mapeia canais com URL, logo e epg_slug; ignora inválidos', () => {
  const items = mapXtreamLiveStreams(CFG, LIVE_SAMPLE, new Map([['1', 'Abertos']]));
  assert.equal(items.length, 1);
  assert.equal(items[0].name, 'Globo SP');
  assert.equal(items[0].stream_url, 'http://painel.exemplo.com:8080/live/user1/pass1/101.m3u8');
  assert.equal(items[0].santstv_sources?.[0].url, items[0].stream_url);
  assert.equal(items[0].stream_icon, 'https://exemplo.com/globo.png');
  assert.equal(items[0].epg_slug, 'globo.sp');
  assert.equal(items[0].category_name, 'Abertos');
  assert.equal(items[0]._view, 'canais');
  assert.equal(items[0]._srcId, '101');
});

test('mapXtreamVodStreams mapeia filmes com extensão do container', () => {
  const items = mapXtreamVodStreams(CFG, VOD_SAMPLE, new Map([['5', 'Filmes']]));
  assert.equal(items.length, 1);
  assert.equal(items[0].name, 'M3GAN');
  assert.equal(items[0].stream_url, 'http://painel.exemplo.com:8080/movie/user1/pass1/201.mp4');
  assert.equal(items[0].rating, '6.5');
  assert.equal(items[0]._view, 'filmes');
});

test('mapXtreamSeries mapeia séries com capa e metadados', () => {
  const items = mapXtreamSeries(SERIES_SAMPLE, new Map([['9', 'Séries']]));
  assert.equal(items.length, 1);
  assert.equal(items[0].name, 'Breaking Bad');
  assert.equal(items[0].cover, 'https://exemplo.com/bb.png');
  assert.equal(items[0]._srcId, '301');
  assert.equal(items[0]._view, 'series');
});

test('mapXtreamSeriesInfo mapeia episódios por temporada com URLs de série', () => {
  const eps = mapXtreamSeriesInfo(CFG, SERIES_INFO_SAMPLE);
  assert.deepEqual(Object.keys(eps).sort(), ['1', '2']);
  assert.equal(eps['1'].length, 2);
  assert.equal(eps['1'][0].episode, '1');
  assert.equal(
    eps['1'][0].sources?.[0].url,
    'http://painel.exemplo.com:8080/series/user1/pass1/1001.mp4'
  );
  assert.equal(eps['2'][0].sources?.[0].url, 'http://painel.exemplo.com:8080/series/user1/pass1/1003.mkv');
  assert.equal(eps['2'][0].season, '2');
});

test('mapXtreamCategories ignora categorias sem id/nome e repetições', () => {
  const cats = mapXtreamCategories(
    [
      { category_id: '1', category_name: 'Abertos', parent_id: 0 },
      { category_id: '1', category_name: 'Abertos', parent_id: 0 },
      { category_id: '', category_name: 'Sem ID', parent_id: 0 },
      { category_id: '2', category_name: '', parent_id: 0 },
    ],
    'xtream-live'
  );
  assert.equal(cats.length, 1);
  assert.equal(cats[0].category_id, 'xtream-live-1');
});
