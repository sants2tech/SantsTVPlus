import test from 'node:test';
import assert from 'node:assert/strict';
import { parseM3uList } from './m3uParser';

const SAMPLE_M3U = `#EXTM3U
#EXTINF:-1 tvg-id="globo.sp" tvg-name="Globo SP" tvg-logo="https://exemplo.com/globo.png" group-title="Abertos",Globo SP
https://exemplo.com/globo.m3u8
#EXTINF:-1 tvg-id="sbt" tvg-logo="https://exemplo.com/sbt.png" group-title="Abertos",SBT
#EXTVLCOPT:http-user-agent=Mozilla/5.0
http://exemplo.com/sbt/index.m3u8
#EXTINF:-1 group-title="Filmes",Cine Max
https://exemplo.com/cinemax.mp4
#EXTINF:-1 tvg-id="sem-url" group-title="Abertos",Canal Sem URL
#EXTINF:-1 group-title="Esportes",ESPN
https://exemplo.com/espn.m3u8
linha-sem-url
#EXTINF:-1,Sem Grupo
https://exemplo.com/semgrupo.m3u8
`;

test('parseM3uList lê canais, logos, grupos e tvg-id', () => {
  const { channels, categories } = parseM3uList(SAMPLE_M3U);
  assert.equal(channels.length, 5);
  assert.equal(channels[0].name, 'Globo SP');
  assert.equal(channels[0].stream_icon, 'https://exemplo.com/globo.png');
  assert.equal(channels[0].epg_slug, 'globo.sp');
  assert.equal(channels[0].category_name, 'Abertos');
  assert.equal(channels[0].stream_url, 'https://exemplo.com/globo.m3u8');
  assert.equal(channels[0].santstv_sources?.[0].url, 'https://exemplo.com/globo.m3u8');
  // #EXTVLCOPT não descarta o EXTINF pendente; http passa tal como está
  // (o proxy trata-o na reprodução).
  assert.equal(channels[1].name, 'SBT');
  assert.equal(channels[1].stream_url, 'http://exemplo.com/sbt/index.m3u8');
  // Entrada sem URL é descartada; a seguinte continua a valer.
  assert.equal(channels[2].name, 'Cine Max');
  assert.equal(channels[2].category_name, 'Filmes');
  assert.equal(channels[3].name, 'ESPN');
  assert.equal(channels[4].name, 'Sem Grupo');
  assert.equal(channels[4].category_name, 'Lista M3U');
  assert.deepEqual(
    categories.map((c) => c.category_name).sort(),
    ['Abertos', 'Esportes', 'Filmes', 'Lista M3U']
  );
});

test('parseM3uList ignora linhas sem URL e devolve vazio para texto sem canais', () => {
  assert.deepEqual(parseM3uList('').channels, []);
  assert.deepEqual(parseM3uList('#EXTM3U\n#EXTINF:-1,Só nome\n').channels, []);
  const noMeta = parseM3uList('https://exemplo.com/direto.m3u8\n');
  assert.equal(noMeta.channels.length, 1);
  assert.equal(noMeta.channels[0].name, 'Canal 1');
});

test('parseM3uList usa tvg-name quando o nome depois da vírgula está vazio', () => {
  const { channels } = parseM3uList(
    '#EXTM3U\n#EXTINF:-1 tvg-name="Canal Pelo Tvg",\nhttps://exemplo.com/x.m3u8\n'
  );
  assert.equal(channels[0].name, 'Canal Pelo Tvg');
});
