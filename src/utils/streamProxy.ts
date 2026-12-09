// ---------------------------------------------------------------------------
// SantsTV+ — ajudante de proxy http -> https (lado do cliente)
// RECONSTRUÍDO (2026-12-08): não havia nenhum chamador intacto nem teste
// para este módulo (ficheiros com 0 bytes no export). API desenhada aqui
// e documentada; o servidor correspondente é /api/proxy (ver api/proxy.ts
// e server.ts). Regra: uma página https nunca pede vídeo http diretamente
// — o URL http é reescrito para o proxy do próprio servidor, que resolve
// o DNS no lado do servidor e reescreve os segmentos da playlist para
// URLs https do proxy. Não existe ecrã de DNS 1.1.1.1 nem ecrã de
// "página separada" para vídeo http.
//
// 2026-12-09 — fontes https PROTEGIDAS (com `referer:` / `agente:` no
// catálogo, ex.: CH 330 ESTADIO TNT SPORT 02 PPV, redeflixapi) também
// passam pelo proxy: o navegador não envia Referer próprio ao CDN, por
// isso o proxy repassa o Referer/User-Agent da fonte ao buscar playlist,
// segmentos e chaves. Fontes https sem referer/agente continuam diretas,
// como antes. Os valores de `ref`/`ua` viajam na query do proxy e são
// validados no servidor (api/proxy.ts) — nunca headers arbitrários.
// ---------------------------------------------------------------------------

export const PROXY_PATH = '/api/proxy';

/** Cabeçalhos de uma fonte protegida, declarados no catálogo. */
export interface SourceHeaders {
  referer?: string | null;
  userAgent?: string | null;
}

const MAX_REFERER_LENGTH = 512;
const MAX_USER_AGENT_LENGTH = 256;

const PRIVATE_HOST_REGEX =
  /^(localhost|0\.0\.0\.0|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+|169\.254\.\d+\.\d+|::1|\[::1\]|.*\.local)$/i;

/**
 * Valida um Referer vindo do catálogo: tem de ser URL http(s) pública.
 * Devolve a URL normalizada ou null (inválido → ignora-se, sem falhar).
 */
export function validateProxyReferer(value: unknown): string | null {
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

/**
 * Valida um User-Agent vindo do catálogo: texto curto, só ASCII
 * imprimível (sem CR/LF — sem injeção de cabeçalho). Devolve-o ou null.
 */
export function validateProxyUserAgent(value: unknown): string | null {
  const raw = String(value ?? '').trim();
  if (!raw || raw.length > MAX_USER_AGENT_LENGTH) return null;
  if (/[^\x20-\x7E]/.test(raw)) return null;
  return raw;
}

export function isHttpUrl(raw: string | null | undefined): boolean {
  try {
    return new URL(String(raw || '').trim()).protocol === 'http:';
  } catch {
    return false;
  }
}

export function isHttpsUrl(raw: string | null | undefined): boolean {
  try {
    return new URL(String(raw || '').trim()).protocol === 'https:';
  } catch {
    return false;
  }
}

/** Verdadeiro quando a URL precisa de passar pelo proxy (http simples). */
export function needsProxy(raw: string | null | undefined): boolean {
  return isHttpUrl(raw);
}

/**
 * Verdadeiro quando a FONTE precisa de passar pelo proxy: http, ou
 * https protegida (com referer/agente válidos no catálogo). https sem
 * referer/agente continua direta.
 */
export function needsProxyForSource(
  source: { url?: string | null; referer?: string; userAgent?: string } | null | undefined
): boolean {
  const url = String(source?.url || '').trim();
  if (!url) return false;
  if (isHttpUrl(url)) return true;
  if (!isHttpsUrl(url)) return false;
  return Boolean(
    validateProxyReferer(source?.referer) || validateProxyUserAgent(source?.userAgent)
  );
}

export function isProxyUrl(raw: string | null | undefined): boolean {
  try {
    const parsed = new URL(String(raw || '').trim(), 'http://proxy.local');
    return parsed.pathname === PROXY_PATH && parsed.searchParams.has('url');
  } catch {
    return false;
  }
}

/** Extrai a URL original de uma URL do proxy; devolve null se não for proxy. */
export function extractProxiedUrl(raw: string | null | undefined): string | null {
  try {
    const parsed = new URL(String(raw || '').trim(), 'http://proxy.local');
    if (parsed.pathname !== PROXY_PATH) return null;
    return parsed.searchParams.get('url');
  } catch {
    return null;
  }
}

/**
 * Verdadeiro quando a URL aponta para o placeholder de "bloqueado" do
 * fornecedor de VOD: os mp4 http da lista redirecionam todos para o
 * host workers.dev do fornecedor. A UAs não-navegador ele serve o
 * ficheiro `bloqueado.mp4` (~99 KB); a UAs de navegador (a do proxy e
 * a do <video>) serve um ficheiro gigante de engodo em
 * `/t/<token>/u/Teste-Completo.24Horas-U8Up/...` — tamanho diferente
 * a cada pedido, sem moov útil, nunca o filme pedido. Por isso, nesse
 * host QUALQUER caminho é bloqueio; fora dele, só `/bloqueado.mp4`.
 * Uma URL do proxy é testada pela URL original dentro dela.
 */
const BLOCKED_PLACEHOLDER_HOST = 'blue-dawn-7934.oo44yryo0fjv.workers.dev';

export function isBlockedPlaceholderUrl(rawUrl: string | null | undefined): boolean {
  const raw = String(rawUrl || '').trim();
  if (!raw) return false;
  const target = extractProxiedUrl(raw) || raw;
  try {
    const parsed = new URL(target);
    if (parsed.hostname.toLowerCase() === BLOCKED_PLACEHOLDER_HOST) return true;
    return /(^|\/)bloqueado\.mp4$/i.test(parsed.pathname);
  } catch {
    return /(^|\/)bloqueado\.mp4(\?|$)/i.test(target);
  }
}

/**
 * Despista o placeholder sem tocar no vídeo: pede 1 byte ao proxy
 * (Range bytes=0-0). O proxy deteta o `bloqueado.mp4` na URL final e
 * responde 502 com erro de bloqueio — nesse caso devolve true. Qualquer
 * outro resultado (206, outro 502, timeout, erro de rede) devolve false:
 * fail-open, o vídeo toca normalmente e o erro normal decide.
 */
export async function probeProxyBlocked(playUrl: string, timeoutMs = 8000): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const controller = new AbortController();
  timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(playUrl, {
      headers: { Range: 'bytes=0-0' },
      signal: controller.signal,
    });
    if (res.status !== 502) return false;
    const data: unknown = await res.json().catch(() => null);
    const msg = String((data as { error?: unknown } | null)?.error || '');
    return /bloquead/i.test(msg);
  } catch {
    return false;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/**
 * Constrói a URL do proxy para uma URL de origem. `base` é a origem do
 * site. `headers` (opcional) viaja como `ref`/`ua` na query — só valores
 * validados; inválidos são descartados.
 */
export function buildProxyUrl(rawUrl: string, base = '', headers?: SourceHeaders): string {
  const origin = String(base || '').replace(/\/+$/, '');
  let out = `${origin}${PROXY_PATH}?url=${encodeURIComponent(String(rawUrl || '').trim())}`;
  const ref = validateProxyReferer(headers?.referer);
  const ua = validateProxyUserAgent(headers?.userAgent);
  if (ref) out += `&ref=${encodeURIComponent(ref)}`;
  if (ua) out += `&ua=${encodeURIComponent(ua)}`;
  return out;
}

/**
 * Devolve a URL a usar no <video> para uma FONTE: http passa pelo proxy,
 * https protegida passa pelo proxy com referer/agente, https simples fica
 * como está. URLs relativas ficam como estão (resolvem no próprio site).
 */
export function proxySourceUrl(
  source: { url?: string | null; referer?: string; userAgent?: string } | null | undefined,
  base = ''
): string {
  const url = String(source?.url || '').trim();
  if (!url) return url;
  if (!needsProxyForSource(source)) return url;
  return buildProxyUrl(url, base, {
    referer: source?.referer,
    userAgent: source?.userAgent,
  });
}

/**
 * Devolve a URL a usar no <video>: http passa pelo proxy, https fica
 * como está. URLs relativas ficam como estão (resolvem no próprio site).
 * Para fontes com referer/agente, usar proxySourceUrl(source) em vez
 * desta função.
 */
export function proxyStreamUrl(rawUrl: string | null | undefined, base = ''): string {
  const url = String(rawUrl || '').trim();
  if (!url) return url;
  return needsProxy(url) ? buildProxyUrl(url, base) : url;
}

/**
 * Reescreve uma URL já resolvida para o proxy: com `headers`, qualquer
 * URL http/https absoluta passa pelo proxy com referer/agente; sem eles,
 * só http (comportamento atual).
 */
function proxyResolvedUrl(resolved: string, base: string, headers?: SourceHeaders): string {
  if (headers && (validateProxyReferer(headers.referer) || validateProxyUserAgent(headers.userAgent))) {
    try {
      const protocol = new URL(resolved).protocol;
      if (protocol === 'http:' || protocol === 'https:') {
        return buildProxyUrl(resolved, base, headers);
      }
    } catch {
      // cai no comportamento atual abaixo
    }
  }
  return proxyStreamUrl(resolved, base);
}

/**
 * Reescreve uma linha de playlist M3U8: segmentos/keys relativos passam
 * a absolutos através do proxy quando apontam para http; URLs https
 * absolutas ficam diretas — exceto quando `headers` é passado (playlist
 * de fonte protegida): aí também as https passam pelo proxy, com os
 * cabeçalhos da fonte, para os segmentos/chaves chegarem ao CDN.
 */
export function rewritePlaylistLine(
  line: string,
  playlistUrl: string,
  base = '',
  headers?: SourceHeaders
): string {
  const trimmed = String(line || '').trim();
  if (!trimmed || trimmed.startsWith('#')) {
    // Reescreve URIs dentro de diretivas, ex.: #EXT-X-KEY:URI="..."
    const keyMatch = trimmed.match(/^(#EXT-X-KEY:[^]*?URI=")([^"]+)(".*)$/);
    if (keyMatch) {
      const resolved = resolveAgainst(trimmed, keyMatch[2], playlistUrl);
      return `${keyMatch[1]}${proxyResolvedUrl(resolved, base, headers)}${keyMatch[3]}`;
    }
    return line;
  }
  const resolved = resolveAgainst(line, trimmed, playlistUrl);
  return proxyResolvedUrl(resolved, base, headers);
}

function resolveAgainst(_line: string, target: string, playlistUrl: string): string {
  try {
    return new URL(target, playlistUrl).toString();
  } catch {
    return target;
  }
}

/** Reescreve todas as linhas de uma playlist M3U8 para URLs via proxy. */
export function rewriteM3U8Playlist(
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
