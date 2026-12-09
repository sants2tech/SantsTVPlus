import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { extractCleanEmbedHlsUrl } from './src/utils/embedtv';
import {
  isBlockedPlaceholderUrl,
  rewriteM3U8Playlist,
  validateProxyReferer,
  validateProxyUserAgent,
} from './src/utils/streamProxy';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const EMBEDTV_UPSTREAMS: Record<string, { url: string; ttlMs: number }> = {
  channels: { url: 'https://embedtv.cc/api/channels', ttlMs: 120_000 },
  events: { url: 'https://embedtv.cc/api/events', ttlMs: 60_000 },
  epg_all: { url: 'https://embedtv.cc/api/epg_all', ttlMs: 600_000 },
};

const upstreamCache = new Map<string, { data: unknown; fetchedAt: number }>();
const upstreamFailures = new Map<string, { error: string; failedAt: number }>();

/**
 * Transmite o corpo do upstream para `res` aos poucos, com timeout de
 * inatividade (20 s sem dados → aborta). Espelho de pumpStream em
 * api/proxy.ts: um mp4 sem Range carregado inteiro em memória abortava
 * aos 15 s com 502 e deixava o vídeo preso em "A ligar…".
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

async function fetchUpstreamJson(key: string): Promise<unknown> {
  const cfg = EMBEDTV_UPSTREAMS[key];
  if (!cfg) {
    throw new Error(`Endpoint desconhecido: ${key}`);
  }

  const cached = upstreamCache.get(key);
  if (cached && Date.now() - cached.fetchedAt < cfg.ttlMs) {
    return cached.data;
  }

  const failed = upstreamFailures.get(key);
  if (failed && Date.now() - failed.failedAt < 60_000) {
    throw new Error(failed.error);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3_500);
  try {
    const res = await fetch(cfg.url, {
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Accept: 'application/json, text/plain, */*',
        Referer: 'https://embedtv.cc/',
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const text = await res.text();
    const data = JSON.parse(text);
    upstreamCache.set(key, { data, fetchedAt: Date.now() });
    upstreamFailures.delete(key);
    return data;
  } catch (err) {
    if (cached) {
      return cached.data;
    }
    const msg = err instanceof Error ? err.message : 'Falha upstream';
    upstreamFailures.set(key, { error: msg, failedAt: Date.now() });
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT) || 3000;
  const distDir = path.resolve(__dirname, 'dist');
  const distIndex = path.join(distDir, 'index.html');
  const isProd =
    process.env.NODE_ENV === 'production' ||
    (process.env.npm_lifecycle_event === 'start' && fs.existsSync(distIndex));

  // Proxy http -> https (dev local; na Vercel é api/proxy.ts). O servidor
  // resolve o DNS e reescreve os segmentos da playlist para o próprio proxy.
  app.get('/api/proxy', async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    const rawUrl = String(req.query.url || '').trim();
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      res.status(400).json({ error: 'URL inválida.' });
      return;
    }
    if (
      (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
      /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.)/i.test(parsed.hostname)
    ) {
      res.status(400).json({ error: 'URL não permitida.' });
      return;
    }
    // Cabeçalhos da fonte (fonte https protegida), validados — inválidos
    // são ignorados, como na função serverless (api/proxy.ts).
    const referer = validateProxyReferer(req.query.ref);
    const userAgent = validateProxyUserAgent(req.query.ua);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const upstream = await fetch(rawUrl, {
        signal: controller.signal,
        headers: {
          'User-Agent':
            userAgent ||
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Accept: '*/*',
          ...(referer ? { Referer: referer } : {}),
          // Sem isto o dev local devolvia o mp4 inteiro (200) a um
          // pedido Range do <video>; na Vercel (api/proxy.ts) o Range
          // já é encaminhado e a resposta é 206.
          ...(req.headers.range ? { Range: String(req.headers.range) } : {}),
        },
      });
      if (!upstream.ok) {
        res.status(502).json({ error: `Fonte respondeu HTTP ${upstream.status}.` });
        return;
      }
      // O fetch segue redirecionamentos: reescrever a playlist contra a
      // URL FINAL (upstream.url), não contra a pedida — ver api/proxy.ts.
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
        const origin = `${req.protocol}://${req.get('host')}`;
        res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
        res
          .status(200)
          .send(rewriteM3U8Playlist(text, finalUrl, origin, { referer, userAgent }));
        return;
      }
      if (contentType) res.setHeader('Content-Type', contentType);
      const length = upstream.headers.get('content-length');
      if (length) res.setHeader('Content-Length', length);
      const contentRange = upstream.headers.get('content-range');
      if (contentRange) res.setHeader('Content-Range', contentRange);
      const acceptRanges = upstream.headers.get('accept-ranges');
      if (acceptRanges) res.setHeader('Accept-Ranges', acceptRanges);
      // Não-playlist (ex.: mp4 de VOD): transmitir aos poucos em vez de
      // carregar o ficheiro inteiro em memória (ver api/proxy.ts). O
      // timeout de 15 s só protegia a chegada dos cabeçalhos.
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
  });

  // Posters (dev local; na Vercel é api/poster.ts). Delega para o mesmo
  // handler da função serverless, para o comportamento ser idêntico.
  app.get('/api/poster', async (req, res) => {
    try {
      const { default: posterHandler } = await import('./api/poster.ts');
      await posterHandler(req, res);
    } catch {
      res.status(502).json({ poster: null, source: null });
    }
  });

  // Descoberta TMDB e géneros (dev local; na Vercel são api/discover.ts
  // e api/genres.ts). Mesmo padrão de delegação do /api/poster.
  app.get('/api/discover', async (req, res) => {
    try {
      const { default: discoverHandler } = await import('./api/discover.ts');
      await discoverHandler(req, res);
    } catch {
      res.status(200).json({ results: [], page: 1, totalPages: 0, totalResults: 0 });
    }
  });

  app.get('/api/genres', async (req, res) => {
    try {
      const { default: genresHandler } = await import('./api/genres.ts');
      await genresHandler(req, res);
    } catch {
      res.status(200).json({ genres: [] });
    }
  });

  app.get('/api/certification', async (req, res) => {
    try {
      const { default: certificationHandler } = await import('./api/certification.ts');
      await certificationHandler(req, res);
    } catch {
      res.status(200).json({ certification: null });
    }
  });

  app.options('/api/embedtv/:resource', (_req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept');
    res.status(204).end();
  });

  app.get('/api/embedtv/resolve', async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    const rawUrl = String(req.query.url || '').trim();
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      res.status(400).json({ hlsUrl: null, error: 'URL inválida.' });
      return;
    }
    const host = parsed.hostname.toLowerCase();
    if (
      parsed.protocol !== 'https:' ||
      (host !== 'embedtv.cc' && !host.endsWith('.embedtv.cc'))
    ) {
      res.status(400).json({ hlsUrl: null, error: 'Domínio não permitido.' });
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8_000);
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
      const html = await upstream.text();
      const hlsUrl = extractCleanEmbedHlsUrl(html);
      res.setHeader('Cache-Control', 'no-store');
      res.json({ hlsUrl: hlsUrl || null });
    } catch {
      res.status(200).json({ hlsUrl: null });
    } finally {
      clearTimeout(timeout);
    }
  });

  app.get('/api/embedtv/:resource', async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    const resource = String(req.params.resource || '').trim();
    if (!Object.prototype.hasOwnProperty.call(EMBEDTV_UPSTREAMS, resource)) {
      res.status(404).json({ error: 'Recurso não encontrado.' });
      return;
    }
    try {
      const data = await fetchUpstreamJson(resource);
      res.setHeader('Cache-Control', 'no-store');
      res.json(data);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha ao consultar canais ao vivo';
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({ __upstreamUnavailable: true, error: msg });
    }
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir, { index: false }));
    app.get('*', (_req, res) => {
      res.sendFile(distIndex);
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`SantsTV server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start SantsTV server:', err);
  process.exit(1);
});
