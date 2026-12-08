// SantsTV+ — resolução de embed EmbedTV para HLS (função serverless Vercel)
// Espelha /api/embedtv/resolve do server.ts (dev local).
import { extractCleanEmbedHlsUrl } from '../../src/utils/embedtv';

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
