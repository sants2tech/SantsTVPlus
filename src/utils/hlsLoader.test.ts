// Carregador HLS com correção da pasta dos segmentos (igual ao do
// Saimo-Site): a playlist dos Telecine chega num caminho, mas o `url=`
// diz que os segmentos vivem noutra pasta — pedir ao lado da playlist
// devolve 521/404.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixNestedPath } from './hlsLoader';

test('fixNestedPath: segmento relativo vai para a pasta do url=', () => {
  const manifest =
    'https://proxy.exemplo.com/tos-abc123/proxy.m3u8?url=https%3A%2F%2Forigem.exemplo.com%2Fdocs%2Ftelecinepipoca%2F__index.m3u8';
  const request = 'https://proxy.exemplo.com/tos-abc123/seg-0001.ts';
  assert.equal(
    fixNestedPath(manifest, request),
    'https://proxy.exemplo.com/docs/telecinepipoca/seg-0001.ts'
  );
});

test('fixNestedPath: sem url= não mexe em nada (caso lixe g3/g8)', () => {
  const manifest = 'https://live.lixe.net/hls/g3/Dragon%20Ball%20TV/index.m3u8';
  const request = 'https://live.lixe.net/hls/g3/Dragon%20Ball%20TV/c97d6736_159170.ts';
  assert.equal(fixNestedPath(manifest, request), request);
});

test('fixNestedPath: a própria playlist nunca é reescrita', () => {
  const manifest =
    'https://proxy.exemplo.com/tos-abc123/proxy.m3u8?url=https%3A%2F%2Forigem.exemplo.com%2Fdocs%2Ftelecinepipoca%2F__index.m3u8';
  assert.equal(fixNestedPath(manifest, manifest), manifest);
});

test('fixNestedPath: host ou protocolo diferente não mexe', () => {
  const manifest = 'https://proxy.exemplo.com/tos-abc123/proxy.m3u8?url=https%3A%2F%2Forigem.exemplo.com%2Fdocs%2Ftelecinepipoca%2F__index.m3u8';
  assert.equal(
    fixNestedPath(manifest, 'https://outro.exemplo.com/tos-abc123/seg-0001.ts'),
    'https://outro.exemplo.com/tos-abc123/seg-0001.ts'
  );
  assert.equal(
    fixNestedPath(manifest, 'http://proxy.exemplo.com/tos-abc123/seg-0001.ts'),
    'http://proxy.exemplo.com/tos-abc123/seg-0001.ts'
  );
});

test('fixNestedPath: url= inválido ou URL inválida devolve o pedido', () => {
  const manifest = 'https://proxy.exemplo.com/tos-abc123/proxy.m3u8?url=%ZZ';
  const request = 'https://proxy.exemplo.com/tos-abc123/seg-0001.ts';
  assert.equal(fixNestedPath(manifest, request), request);
  assert.equal(fixNestedPath('não-é-url', request), request);
});

test('fixNestedPath: conserva query e hash do segmento', () => {
  const manifest =
    'https://proxy.exemplo.com/tos-abc123/proxy.m3u8?url=https%3A%2F%2Forigem.exemplo.com%2Fdocs%2Ftelecinepipoca%2F__index.m3u8';
  const request = 'https://proxy.exemplo.com/tos-abc123/seg-0001.ts?token=abc#x';
  assert.equal(
    fixNestedPath(manifest, request),
    'https://proxy.exemplo.com/docs/telecinepipoca/seg-0001.ts?token=abc#x'
  );
});
