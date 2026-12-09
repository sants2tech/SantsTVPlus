// SantsTV+ — regressão 1.3.0: "Pedido de Casamento" (fonte única nixplay)
// tem de chegar ao player como fonte direta válida — nunca classificada
// como placeholder de bloqueio e nunca saltada antes de tocar. A fonte
// foi verificada ao vivo: Range via /api/proxy → 206, ficheiro completo
// 833.617.371 B, mp4 real. Este teste FALHA se alguma camada (filtro de
// placeholder, resolução de tokens, filtro de servidores) desviar ou
// descartar a fonte; PASSA quando o caminho Saimo a entrega intacta.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSantsTVFilmesShard } from './santstvParser';
import { resolveItemSources } from '../services/streamingApi';
import { buildProxyUrl, isBlockedPlaceholderUrl } from './streamProxy';

const NIXPLAY_URL = 'https://nixplay.lat/movie/saimo-vods/221097/475754.mp4';

// Linha real do shard filmes-P.txt: só dub=18:475754 (uma fonte).
const SHARD_LINE = 'Pedido de Casamento\tdub=18:475754';
const BASE_MAP = new Map<string, string>([
  ['18', 'https://nixplay.lat/movie/saimo-vods/221097/'],
  ['20', 'http://z.newlive.cfd:80/movie/tva18915vod/Rx939baRGP3TJkXb3vh/'],
]);

function pedidoItem() {
  const items = parseSantsTVFilmesShard(SHARD_LINE, BASE_MAP, new Map(), 'P', {});
  assert.equal(items.length, 1);
  return items[0];
}

test('Pedido de Casamento: token 18: resolve para o mp4 nixplay exato', () => {
  const item = pedidoItem();
  assert.equal(item.santstv_sources?.length, 1);
  assert.equal(item.santstv_sources?.[0].url, NIXPLAY_URL);
  assert.equal(item.santstv_sources?.[0].label, 'Fonte 1 · dub');
});

test('Pedido de Casamento: resolveItemSources entrega a fonte direta, sem proxy nem filtro', () => {
  const sources = resolveItemSources(pedidoItem());
  assert.equal(sources.length, 1);
  assert.equal(sources[0].url, NIXPLAY_URL);
});

test('nixplay/z.newlive nunca são placeholder de bloqueio (direto ou via proxy)', () => {
  assert.equal(isBlockedPlaceholderUrl(NIXPLAY_URL), false);
  assert.equal(isBlockedPlaceholderUrl(buildProxyUrl(NIXPLAY_URL)), false);
  assert.equal(
    isBlockedPlaceholderUrl('http://z.newlive.cfd:80/movie/tva18915vod/Rx939baRGP3TJkXb3vh/247362.mp4'),
    false
  );
  assert.equal(
    isBlockedPlaceholderUrl(
      buildProxyUrl('http://z.newlive.cfd:80/movie/tva18915vod/Rx939baRGP3TJkXb3vh/247362.mp4')
    ),
    false
  );
});
