// SantsTV+ — resolução de embed EmbedTV para HLS (função serverless Vercel)
// Espelha /api/embedtv/resolve do server.ts (dev local).
//
// NOTA: função autocontida de propósito — NÃO importar de ../../src.
// A Vercel compila api/*.ts para ESM e o import sem extensão falhava
// no runtime com ERR_MODULE_NOT_FOUND (/api/embedtv/resolve 500).
// A extração abaixo é a mesma de src/utils/embedtv.ts.

function extractCleanEmbedHlsUrl(html: string): string | null {
  if (!html || typeof html !== 'string') return null;
  const patterns = [
    /\bconst\s+src\s*=\s*["'](https?:[^"']+\.m3u8[^"']*)["']/i,
    /\bsource\s*:\s*["'](https?:[^"']+\.m3u8[^"']*)["']/i,
    /["'](https?:\\?\/\\?\/[^"']+\.m3u8[^"']*)["']/i,
  ];
  for (const re of patterns) {
    const match = html.match(re);
    if (!match?.[1]) continue;
    const candidate = match[1].replace(/\\\//g, '/').trim();
    if (!/^https?:\/\//i.test(candidate)) continue;
    if (/\/hls\/live\/2000341\/test\/master\.m3u8/i.test(candidate)) continue;
    if (/servetraff|doubleclick|googlesyndication/i.test(candidate)) continue;
    return candidate;
  }
  return null;
}

export default async function handler(req: any, res: any): Promise<void> {
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  const rawUrl = String(req.query?.url || '').trim();
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    res.status(400).json({ hlsUrl: null, error: 'URL inválida.' });
    return;
  }
  const host = parsed.hostname.toLowerCase();
  if (parsed.protocol !== 'https:' || (host !== 'embedtv.cc' && !host.endsWith('.embedtv.cc'))) {
    res.status(400).json({ hlsUrl: null, error: 'Domínio não permitido.' });
    return;
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const upstream = await fetch(parsed.toString(), {
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'pt-BR,pt;q=0.9',
        Referer: 'https://embedtv.cc/',
      },
    });
    if (!upstream.ok) {
      res.status(200).json({ hlsUrl: null });
      return;
    }
    const hlsUrl = extractCleanEmbedHlsUrl(await upstream.text());
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ hlsUrl: hlsUrl || null });
  } catch {
    res.status(200).json({ hlsUrl: null });
  } finally {
    clearTimeout(timeout);
  }
}
