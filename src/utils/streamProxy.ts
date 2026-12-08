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
// ---------------------------------------------------------------------------

export const PROXY_PATH = '/api/proxy';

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

/** Constrói a URL do proxy para uma URL de origem. `base` é a origem do site. */
export function buildProxyUrl(rawUrl: string, base = ''): string {
  const origin = String(base || '').replace(/\/+$/, '');
  return `${origin}${PROXY_PATH}?url=${encodeURIComponent(String(rawUrl || '').trim())}`;
}

/**
 * Devolve a URL a usar no <video>: http passa pelo proxy, https fica
 * como está. URLs relativas ficam como estão (resolvem no próprio site).
 */
export function proxyStreamUrl(rawUrl: string | null | undefined, base = ''): string {
  const url = String(rawUrl || '').trim();
  if (!url) return url;
  return needsProxy(url) ? buildProxyUrl(url, base) : url;
}

/**
 * Reescreve uma linha de playlist M3U8: segmentos/keys relativos passam
 * a absolutos através do proxy quando apontam para http; URLs https
 * absolutas ficam diretas.
 */
export function rewritePlaylistLine(
  line: string,
  playlistUrl: string,
  base = ''
): string {
  const trimmed = String(line || '').trim();
  if (!trimmed || trimmed.startsWith('#')) {
    // Reescreve URIs dentro de diretivas, ex.: #EXT-X-KEY:URI="..."
    const keyMatch = trimmed.match(/^(#EXT-X-KEY:[^]*?URI=")([^"]+)(".*)$/);
    if (keyMatch) {
      const resolved = resolveAgainst(trimmed, keyMatch[2], playlistUrl);
      return `${keyMatch[1]}${proxyStreamUrl(resolved, base)}${keyMatch[3]}`;
    }
    return line;
  }
  const resolved = resolveAgainst(line, trimmed, playlistUrl);
  return proxyStreamUrl(resolved, base);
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
  base = ''
): string {
  return String(playlistText || '')
    .split(/\r?\n/)
    .map((line) => rewritePlaylistLine(line, playlistUrl, base))
    .join('\n');
}
