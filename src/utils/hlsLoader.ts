// ---------------------------------------------------------------------------
// SantsTV+ — carregador do hls.js que corrige a pasta dos segmentos.
// Igual a `hlsLoader.ts` do Saimo-Site (src/utils/hlsLoader.ts +
// `fixNestedPath` em src/utils/streamUrl.ts): quando a playlist é tocada
// direto — sem passar pelo proxy — quem monta o endereço de cada segmento
// é o hls.js, e ele segue a regra do HLS: segmento ao lado da playlist.
// Os canais servidos por proxy de terceiros guardam os segmentos na pasta
// indicada pelo parâmetro `url=` da playlist, e o endereço pela regra
// devolve 521/404. Este carregador aplica a mesma correção do Saimo antes
// de cada pedido sair. (A correção do redirecionamento g3→g8 do lixe vive
// no proxy, que reescreve contra a URL final; o carregador aqui só trata
// o caso `url=`.)
// ---------------------------------------------------------------------------

import Hls, { type HlsConfig, type LoaderContext } from 'hls.js';

/**
 * Corrige segmentos relativos de playlists cuja pasta real vem no
 * parâmetro `url=`: a playlist dos Telecine chega em
 * `/tos-.../proxy.m3u8`, mas o `url=https://origem/docs/telecinepipoca/__index.m3u8`
 * diz que os segmentos vivem em `/docs/telecinepipoca/`. Pedir o segmento
 * ao lado da playlist devolve 521; pedir na pasta do `url=` devolve o vídeo.
 */
export function fixNestedPath(manifestUrl: string, requestUrl: string): string {
  let manifest: URL;
  let request: URL;
  try {
    manifest = new URL(manifestUrl);
    request = new URL(requestUrl);
  } catch {
    return requestUrl;
  }

  // A própria playlist conserva a query assinada; só filhos relativos mudam.
  if (request.pathname === manifest.pathname) return requestUrl;
  if (manifest.protocol !== request.protocol || manifest.host !== request.host) return requestUrl;

  // `url=` carrega um endereço inteiro com query própria, então o valor
  // bruto é fatiado na mão: URLSearchParams cortaria no primeiro `&` do
  // endereço aninhado.
  const rawQuery = manifest.search.replace(/^\?/, '');
  const nestedValue = rawQuery
    .split('&')
    .find((part) => part.startsWith('url='))
    ?.slice('url='.length);
  if (!nestedValue) return requestUrl;

  let nestedPath: string;
  try {
    nestedPath = new URL(decodeURIComponent(nestedValue)).pathname;
  } catch {
    return requestUrl;
  }

  const manifestDir = manifest.pathname.slice(0, manifest.pathname.lastIndexOf('/') + 1);
  const nestedDir = nestedPath.slice(0, nestedPath.lastIndexOf('/') + 1);
  if (!manifestDir || !nestedDir) return requestUrl;
  if (!request.pathname.startsWith(manifestDir)) return requestUrl;

  const corrected = nestedDir + request.pathname.slice(manifestDir.length);
  return `${request.protocol}//${request.host}${corrected}${request.search}${request.hash}`;
}

/**
 * Carregador do hls.js com a correção da pasta dos segmentos para
 * reproduções diretas (sem proxy). Para reproduções pelo proxy usa-se o
 * carregador padrão: o proxy já reescreve os segmentos contra a URL
 * final do upstream.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function makeNestedPathLoader(manifestUrl: string): HlsConfig['loader'] {
  // O tipo público do hls.js descreve o carregador como interface, não
  // como classe, então herdar dele exige apresentá-lo como construtor.
  const Base: new (config: HlsConfig) => any = Hls.DefaultConfig.loader as any;

  class NestedPathLoader extends Base {
    load(context: LoaderContext, config: unknown, callbacks: unknown): void {
      context.url = fixNestedPath(manifestUrl, context.url);
      super.load(context, config, callbacks);
    }
  }

  return NestedPathLoader as unknown as HlsConfig['loader'];
}
