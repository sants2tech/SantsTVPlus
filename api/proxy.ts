// SantsTV+ — proxy http -> https (função serverless Vercel)
// Espelha a rota /api/proxy do server.ts (dev local). O servidor resolve
// o DNS e reescreve os segmentos de playlists M3U8 para URLs https do
// próprio proxy, para que vídeo http toque dentro da página https.
// Sem ecrã de DNS 1.1.1.1, sem "página separada".
//
// NOTA: esta função é autocontida de propósito — NÃO importar de ../src.
// A Vercel compila api/*.ts para ESM e o import sem extensão de
// '../src/utils/streamProxy' falhava no runtime com
// ERR_MODULE_NOT_FOUND (verificado nos logs: /api/proxy 500).
// A lógica de reescrita abaixo é a mesma de src/utils/streamProxy.ts.

const PROXY_PATH = '/api/proxy';

function proxyStreamUrl(rawUrl: string, base = ''): string {
  const url = String(rawUrl || '').trim();
  if (!url) return url;
  try {
    if (new URL(url).protocol !== 'http:') return url;
  } catch {
    return url;
  }
  const origin = String(base || '').replace(/\/+$/, '');
  return `${origin}${PROXY_PATH}?url=${encodeURIComponent(url)}`;
}

function rewritePlaylistLine(line: string, playlistUrl: string, base = ''): string {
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
      return `${keyMatch[1]}${proxyStreamUrl(resolved, base)}${keyMatch[3]}`;
    }
    return line;
  }
  let resolved = trimmed;
  try {
    resolved = new URL(trimmed, playlistUrl).toString();
  } catch {
    // mantém o valor original
  }
  return proxyStreamUrl(resolved, base);
}

function rewriteM3U8Playlist(playlistText: string, playlistUrl: string, base = ''): string {
  return String(playlistText || '')
    .split(/\r?\n/)
    .map((line) => rewritePlaylistLine(line, playlistUrl, base))
    .join('\n');
}

const PRIVATE_HOST_REGEX =
  /^(localhost|0\.0\.0\.0|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+|169\.254\.\d+\.\d+|::1|\[::1\]|.*\.local)$/i;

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

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const upstream = await fetch(rawUrl, {
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Accept: '*/*',
        ...(req.headers?.range ? { Range: String(req.headers.range) } : {}),
      },
    });
    if (!upstream.ok) {
      res.status(502).json({ error: `Fonte respondeu HTTP ${upstream.status}.` });
      return;
    }
    const contentType = upstream.headers.get('content-type') || '';
    const isPlaylist =
      /\.m3u8(\?|$)/i.test(rawUrl) ||
      /mpegurl|application\/x-mpegurl|application\/vnd\.apple\.mpegurl/i.test(contentType);
    res.setHeader('Cache-Control', 'no-store');
    if (isPlaylist) {
      const text = await upstream.text();
      res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
      res.status(200).send(rewriteM3U8Playlist(text, rawUrl, originOf(req)));
      return;
    }
    if (contentType) res.setHeader('Content-Type', contentType);
    const length = upstream.headers.get('content-length');
    if (length) res.setHeader('Content-Length', length);
    const buf = Buffer.from(await upstream.arrayBuffer());
    res.status(upstream.status === 206 ? 206 : 200).send(buf);
  } catch {
    res.status(502).json({ error: 'A fonte não respondeu através do proxy.' });
  } finally {
    clearTimeout(timeout);
  }
}
