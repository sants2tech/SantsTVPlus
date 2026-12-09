// SantsTV+ — proxy http -> https (função serverless Vercel)
// Espelha a rota /api/proxy do server.ts (dev local). O servidor resolve
// o DNS e reescreve os segmentos de playlists M3U8 para URLs https do
// próprio proxy, para que vídeo http toque dentro da página https.
// Sem ecrã de DNS 1.1.1.1, sem "página separada".
//
// 2026-12-09 — fontes https PROTEGIDAS (com `referer:` / `agente:` no
// catálogo, ex.: CH 330 ESTADIO TNT SPORT 02 PPV, redeflixapi) também
// passam pelo proxy: o cliente pede
//   /api/proxy?url=<fonte>&ref=<referer>&ua=<user-agent>
// e o proxy repassa esses cabeçalhos ao buscar playlist, segmentos e
// chaves. `ref`/`ua` são validados aqui (URL http(s) pública; UA curto
// sem CR/LF) — valores inválidos são ignorados, nunca 400; não se aceita
// nenhum outro cabeçalho do cliente (sem SSRF/injeção de header).
//
// NOTA: esta função é autocontida de propósito — NÃO importar de ../src.
// A Vercel compila api/*.ts para ESM e o import sem extensão de
// '../src/utils/streamProxy' falhava no runtime com
// ERR_MODULE_NOT_FOUND (verificado nos logs: /api/proxy 500).
// A lógica de reescrita abaixo é a mesma de src/utils/streamProxy.ts.

const PROXY_PATH = '/api/proxy';

const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const MAX_REFERER_LENGTH = 512;
const MAX_USER_AGENT_LENGTH = 256;

const PRIVATE_HOST_REGEX =
  /^(localhost|0\.0\.0\.0|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+|169\.254\.\d+\.\d+|::1|\[::1\]|.*\.local)$/i;

interface SourceHeaders {
  referer?: string | null;
  userAgent?: string | null;
}

/** Referer válido: URL http(s) pública. Inválido → null (ignora-se). */
function validateProxyReferer(value: unknown): string | null {
  const raw = String(value ?? '').trim();
  if (!raw || raw.length > MAX_REFERER_LENGTH) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (PRIVATE_HOST_REGEX.test(parsed.hostname.toLowerCase())) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

/** User-Agent válido: curto, só ASCII imprimível (sem CR/LF). */
function validateProxyUserAgent(value: unknown): string | null {
  const raw = String(value ?? '').trim();
  if (!raw || raw.length > MAX_USER_AGENT_LENGTH) return null;
  if (/[^\x20-\x7E]/.test(raw)) return null;
  return raw;
}

function proxyStreamUrl(rawUrl: string, base = '', headers?: SourceHeaders): string {
  const url = String(rawUrl || '').trim();
  if (!url) return url;
  try {
    if (new URL(url).protocol !== 'http:') return url;
  } catch {
    return url;
  }
  const origin = String(base || '').replace(/\/+$/, '');
  let out = `${origin}${PROXY_PATH}?url=${encodeURIComponent(url)}`;
  const ref = validateProxyReferer(headers?.referer);
  const ua = validateProxyUserAgent(headers?.userAgent);
  if (ref) out += `&ref=${encodeURIComponent(ref)}`;
  if (ua) out += `&ua=${encodeURIComponent(ua)}`;
  return out;
}

/**
 * Com `headers` de fonte protegida, qualquer URL http/https absoluta
 * passa pelo proxy com referer/agente; sem eles, só http (atual).
 */
function proxyResolvedUrl(resolved: string, base: string, headers?: SourceHeaders): string {
  if (
    headers &&
    (validateProxyReferer(headers.referer) || validateProxyUserAgent(headers.userAgent))
  ) {
    try {
      const protocol = new URL(resolved).protocol;
      if (protocol === 'http:' || protocol === 'https:') {
        const origin = String(base || '').replace(/\/+$/, '');
        let out = `${origin}${PROXY_PATH}?url=${encodeURIComponent(resolved)}`;
        const ref = validateProxyReferer(headers.referer);
        const ua = validateProxyUserAgent(headers.userAgent);
        if (ref) out += `&ref=${encodeURIComponent(ref)}`;
        if (ua) out += `&ua=${encodeURIComponent(ua)}`;
        return out;
      }
    } catch {
      // cai no comportamento atual abaixo
    }
  }
  return proxyStreamUrl(resolved, base);
}

function rewritePlaylistLine(
  line: string,
  playlistUrl: string,
  base = '',
  headers?: SourceHeaders
): string {
  const trimmed = String(line || '').trim();
  if (!trimmed || trimmed.startsWith('#')) {
    const keyMatch = trimmed.match(/^(#EXT-X-KEY:[^]*?URI=")([^"]+)(".*)$/);
    if (keyMatch) {
      let resolved = keyMatch[2];
      try {
        resolved = new URL(keyMatch[2], playlistUrl).toString();
      } catch {
        // mantém o valor original
      }
      return `${keyMatch[1]}${proxyResolvedUrl(resolved, base, headers)}${keyMatch[3]}`;
    }
    return line;
  }
  let resolved = trimmed;
  try {
    resolved = new URL(trimmed, playlistUrl).toString();
  } catch {
    // mantém o valor original
  }
  return proxyResolvedUrl(resolved, base, headers);
}

function rewriteM3U8Playlist(
  playlistText: string,
  playlistUrl: string,
  base = '',
  headers?: SourceHeaders
): string {
  return String(playlistText || '')
    .split(/\r?\n/)
    .map((line) => rewritePlaylistLine(line, playlistUrl, base, headers))
    .join('\n');
}

function isAllowedTarget(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    return !PRIVATE_HOST_REGEX.test(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function originOf(req: any): string {
  const proto = req.headers?.['x-forwarded-proto'] || 'https';
  const host = req.headers?.['x-forwarded-host'] || req.headers?.host || '';
  return host ? `${proto}://${host}` : '';
}

/**
 * Placeholder de "bloqueado" do fornecedor de VOD: os mp4 http da lista
 * (encontreaquix.org / dbonline.tech-cdn.top) redirecionam todos para um
 * host workers.dev do fornecedor. A UAs não-navegador ele serve o ficheiro
 * `bloqueado.mp4` (~99 KB); a UAs de navegador (a do proxy e a do <video>)
 * serve um ficheiro gigante de engodo em
 * `/t/<token>/u/Teste-Completo.24Horas-U8Up/...` — tamanho diferente a cada
 * pedido, sem moov útil, nunca o filme pedido — ou redireciona para
 * `manutencao.mp4` quando o token já foi gasto. O host RODA (observado:
 * `blue-dawn-7934...`, depois `lively-moon-4c4c...`, e o próprio Saimo tem
 * outro, `dark-glade-b156...`, já desatualizado no `resolve-vod` dele),
 * por isso a regra NÃO é o nome do host: é o padrão do destino
 * tokenizado (`*.workers.dev` + caminho `/t/`) e os nomes de ficheiro de
 * bloqueio. Nenhum filme real verificado veio de um URL
 * `*.workers.dev/t/...` — os reais vêm do NixPlay (R2) e do z.newlive.
 * Deteta-se pela URL FINAL (depois dos redirecionamentos, em
 * upstream.url) e responde-se 502, para o player tratar a fonte como
 * falhada e passar à próxima.
 */
function isBlockedPlaceholderUrl(raw: string): boolean {
  try {
    const parsed = new URL(String(raw || '').trim());
    const host = parsed.hostname.toLowerCase();
    const path = parsed.pathname;
    if (/(^|\/)bloqueado\.mp4$/i.test(path)) return true;
    if (/(^|\/)manutencao\.mp4$/i.test(path)) return true;
    if (host.endsWith('.workers.dev') && /^\/t\//i.test(path)) return true;
    return false;
  } catch {
    return /(^|\/)(bloqueado|manutencao)\.mp4(\?|$)/i.test(String(raw || ''));
  }
}

/**
 * Transmite o corpo do upstream para `res` aos poucos, com timeout de
 * inatividade (20 s sem dados → aborta). Sem isto, um mp4 sem Range era
 * carregado inteiro em memória (GBs) e abortava aos 15 s com 502 — o
 * vídeo ficava preso em "A ligar…". Cada pedido (cada Range) continua a
 * ser uma invocação curta; os dados chegam ao navegador à medida que
 * chegam do upstream, por isso a reprodução pode começar logo.
 */
async function pumpStream(
  body: ReadableStream<Uint8Array>,
  write: (chunk: Buffer) => void,
  controller: AbortController
): Promise<void> {
  const reader = body.getReader();
  try {
    for (;;) {
      const readPromise = reader.read();
      const timeoutPromise = new Promise<never>((_, reject) => {
        const timer = setTimeout(() => {
          controller.abort();
          reject(new Error('stream inativo'));
        }, 20000);
        // A leitura ganhar ou perder a corrida limpa sempre o timer; a
        // rejeição da leitura pendente já está observada pela corrida.
        readPromise.then(
          () => clearTimeout(timer),
          () => clearTimeout(timer)
        );
      });
      const result = await Promise.race([readPromise, timeoutPromise]);
      if (result.done) return;
      if (result.value) write(Buffer.from(result.value));
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // Já libertado.
    }
  }
}

export default async function handler(req: any, res: any): Promise<void> {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept, Range');
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  const rawUrl = String(req.query?.url || '').trim();
  if (!rawUrl || !isAllowedTarget(rawUrl)) {
    res.status(400).json({ error: 'URL inválida ou não permitida.' });
    return;
  }
  // Cabeçalhos da fonte, validados — inválidos são ignorados (fallback
  // para o comportamento atual), nunca 400.
  const referer = validateProxyReferer(req.query?.ref);
  const userAgent = validateProxyUserAgent(req.query?.ua);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const upstream = await fetch(rawUrl, {
      signal: controller.signal,
      headers: {
        'User-Agent': userAgent || DEFAULT_USER_AGENT,
        Accept: '*/*',
        ...(referer ? { Referer: referer } : {}),
        ...(req.headers?.range ? { Range: String(req.headers.range) } : {}),
      },
    });
    if (!upstream.ok) {
      res.status(502).json({ error: `Fonte respondeu HTTP ${upstream.status}.` });
      return;
    }
    // O fetch segue redirecionamentos: a playlist tem de ser reescrita
    // contra a URL FINAL (upstream.url), não contra a pedida. Ex.:
    // live.lixe.net /hls/g3/... responde 302 para /hls/g8/... e a
    // playlist g8 usa segmentos relativos — resolvê-los contra g3 dá 404.
    const finalUrl = upstream.url || rawUrl;
    // Placeholder de bloqueio do fornecedor: nunca se transmite o
    // `bloqueado.mp4` como se fosse o vídeo — 502, para o player
    // passar à próxima fonte (ou mostrar o cartão de erro).
    if (isBlockedPlaceholderUrl(finalUrl) || isBlockedPlaceholderUrl(rawUrl)) {
      res.status(502).json({ error: 'Fonte bloqueada pelo fornecedor.' });
      return;
    }
    const contentType = upstream.headers.get('content-type') || '';
    const isPlaylist =
      /\.m3u8(\?|$)/i.test(finalUrl) ||
      /mpegurl|application\/x-mpegurl|application\/vnd\.apple\.mpegurl/i.test(contentType);
    res.setHeader('Cache-Control', 'no-store');
    if (isPlaylist) {
      const text = await upstream.text();
      res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
      res
        .status(200)
        .send(rewriteM3U8Playlist(text, finalUrl, originOf(req), { referer, userAgent }));
      return;
    }
    if (contentType) res.setHeader('Content-Type', contentType);
    const length = upstream.headers.get('content-length');
    if (length) res.setHeader('Content-Length', length);
    const contentRange = upstream.headers.get('content-range');
    if (contentRange) res.setHeader('Content-Range', contentRange);
    const acceptRanges = upstream.headers.get('accept-ranges');
    if (acceptRanges) res.setHeader('Accept-Ranges', acceptRanges);
    // Não-playlist (ex.: mp4 de VOD): transmitir o corpo aos poucos em
    // vez de o carregar todo em memória. O timeout de 15 s só protegia
    // a chegada dos cabeçalhos — limpa-se antes de transmitir, senão
    // cortava o stream a meio; a inatividade é vigiada pelo pumpStream.
    res.status(upstream.status === 206 ? 206 : 200);
    clearTimeout(timeout);
    if (!upstream.body) {
      res.end();
      return;
    }
    try {
      await pumpStream(upstream.body, (chunk) => res.write(chunk), controller);
      res.end();
    } catch {
      try {
        res.end();
      } catch {
        // Resposta já fechada.
      }
    }
  } catch {
    // Se o stream já começou, os cabeçalhos já foram enviados: não se
    // pode responder 502 em JSON — fecha-se só a resposta.
    if (!res.headersSent) {
      res.status(502).json({ error: 'A fonte não respondeu através do proxy.' });
    } else {
      try {
        res.end();
      } catch {
        // Resposta já fechada.
      }
    }
  } finally {
    clearTimeout(timeout);
  }
}
