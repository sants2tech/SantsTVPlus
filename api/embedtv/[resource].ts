// SantsTV+ — proxy EmbedTV (função serverless Vercel)
// Espelha as rotas /api/embedtv/* do server.ts (dev local): canais,
// eventos e epg_all do embedtv.cc, com cache curta por instância.
const EMBEDTV_UPSTREAMS: Record<string, { url: string; ttlMs: number }> = {
  channels: { url: 'https://embedtv.cc/api/channels', ttlMs: 120_000 },
  events: { url: 'https://embedtv.cc/api/events', ttlMs: 60_000 },
  epg_all: { url: 'https://embedtv.cc/api/epg_all', ttlMs: 600_000 },
};

const cache = new Map<string, { data: unknown; fetchedAt: number }>();

export default async function handler(req: any, res: any): Promise<void> {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept');
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  const resource = String(req.query?.resource || '').trim();
  const cfg = EMBEDTV_UPSTREAMS[resource];
  if (!cfg) {
    res.status(404).json({ error: 'Recurso não encontrado.' });
    return;
  }
  const cached = cache.get(resource);
  if (cached && Date.now() - cached.fetchedAt < cfg.ttlMs) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json(cached.data);
    return;
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3500);
  try {
    const upstream = await fetch(cfg.url, {
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Accept: 'application/json, text/plain, */*',
        Referer: 'https://embedtv.cc/',
      },
    });
    if (!upstream.ok) throw new Error(`HTTP ${upstream.status}`);
    const data = JSON.parse(await upstream.text());
    cache.set(resource, { data, fetchedAt: Date.now() });
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json(data);
  } catch (err) {
    if (cached) {
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json(cached.data);
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({
      __upstreamUnavailable: true,
      error: err instanceof Error ? err.message : 'Falha ao consultar canais ao vivo',
    });
  } finally {
    clearTimeout(timeout);
  }
}
