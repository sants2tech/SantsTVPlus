// SantsTV+ — teste do handler /api/proxy com redirecionamento.
// O fetch segue 302: a playlist tem de ser reescrita contra a URL FINAL
// (upstream.url), não contra a pedida — ex.: live.lixe.net /hls/g3/...
// redireciona para /hls/g8/... e a playlist g8 usa segmentos relativos.
import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../../api/proxy';

function mockRes() {
  const calls: {
    status: number;
    body: unknown;
    contentType?: string;
    ended: boolean;
    chunks: Buffer[];
  } = {
    status: 0,
    body: undefined,
    ended: false,
    chunks: [],
  };
  const res: any = {
    headers: {} as Record<string, string>,
    headersSent: false,
    setHeader(name: string, value: string) {
      res.headers[name.toLowerCase()] = value;
      if (name.toLowerCase() === 'content-type') calls.contentType = value;
    },
    status(code: number) {
      calls.status = code;
      return res;
    },
    json(body: unknown) {
      calls.body = body;
      return res;
    },
    send(body: unknown) {
      calls.body = body;
      return res;
    },
    write(chunk: unknown) {
      calls.chunks.push(Buffer.from(chunk as Uint8Array));
      return true;
    },
    end() {
      calls.ended = true;
      return res;
    },
  };
  return { res, calls };
}

const PLAYLIST_G8 = [
  '#EXTM3U',
  '#EXT-X-VERSION:3',
  '#EXTINF:10,',
  'seg0.ts',
  '#EXTINF:10,',
  'seg1.ts',
  '#EXT-X-KEY:METHOD=AES-128,URI="key.bin"',
  '#EXT-X-ENDLIST',
].join('\n');

test('proxy reescreve a playlist contra a URL final após 302 (g3 -> g8)', async () => {
  const originalFetch = globalThis.fetch;
  const seen: Array<{ url: unknown; init: unknown }> = [];
  (globalThis as any).fetch = async (url: unknown, init: unknown) => {
    seen.push({ url, init });
    return {
      ok: true,
      status: 200,
      // O fetch seguiu o 302: a URL final é a g8, não a g3 pedida.
      url: 'https://cdn.test/hls/g8/lista.m3u8',
      headers: {
        get: (name: string) =>
          name.toLowerCase() === 'content-type'
            ? 'application/vnd.apple.mpegurl'
            : null,
      },
      text: async () => PLAYLIST_G8,
      arrayBuffer: async () => new ArrayBuffer(0),
    };
  };
  try {
    const { res, calls } = mockRes();
    await handler(
      {
        method: 'GET',
        query: { url: 'https://origem.test/hls/g3/lista.m3u8' },
        headers: {},
      },
      res
    );
    assert.equal(calls.status, 200);
    const body = String(calls.body);
    // Segmentos resolvidos contra a g8 (final), nunca contra a g3 (pedida).
    // Sem ref/ua, segmentos https ficam diretos — o que importa é a base.
    assert.ok(body.includes('https://cdn.test/hls/g8/seg0.ts'), body);
    assert.ok(body.includes('https://cdn.test/hls/g8/seg1.ts'), body);
    assert.ok(body.includes('https://cdn.test/hls/g8/key.bin'), body);
    assert.ok(!body.includes('/g3/'), body);

    // Com ref/ua (fonte protegida), os mesmos segmentos passam pelo
    // proxy com os cabeçalhos — e continuam resolvidos contra a g8.
    const second = mockRes();
    await handler(
      {
        method: 'GET',
        query: {
          url: 'https://origem.test/hls/g3/lista.m3u8',
          ref: 'https://origem.test/',
          ua: 'Mozilla/5.0',
        },
        headers: {},
      },
      second.res
    );
    assert.equal(second.calls.status, 200);
    const body2 = String(second.calls.body);
    assert.ok(
      body2.includes('/api/proxy?url=https%3A%2F%2Fcdn.test%2Fhls%2Fg8%2Fseg0.ts'),
      body2
    );
    assert.ok(body2.includes('&ref=https%3A%2F%2Forigem.test%2F'), body2);
    assert.ok(!body2.includes('%2Fg3%2F'), body2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('proxy repassa ref/ua ao upstream e aos segmentos reescritos', async () => {
  const originalFetch = globalThis.fetch;
  let fetchInit: any = null;
  (globalThis as any).fetch = async (_url: unknown, init: unknown) => {
    fetchInit = init;
    return {
      ok: true,
      status: 200,
      url: 'https://cdn.test/hls/lista.m3u8',
      headers: {
        get: (name: string) =>
          name.toLowerCase() === 'content-type'
            ? 'application/vnd.apple.mpegurl'
            : null,
      },
      text: async () => PLAYLIST_G8,
      arrayBuffer: async () => new ArrayBuffer(0),
    };
  };
  try {
    const { res, calls } = mockRes();
    await handler(
      {
        method: 'GET',
        query: {
          url: 'https://redeflixapi.my/canal-live/x/pl/x.m3u8',
          ref: 'https://redeflixapi.my/',
          ua: 'Mozilla/5.0',
        },
        headers: {},
      },
      res
    );
    assert.equal(calls.status, 200);
    assert.equal(fetchInit?.headers?.Referer, 'https://redeflixapi.my/');
    assert.equal(fetchInit?.headers?.['User-Agent'], 'Mozilla/5.0');
    const body = String(calls.body);
    assert.ok(body.includes('&ref=https%3A%2F%2Fredeflixapi.my%2F'), body);
    assert.ok(body.includes('&ua=Mozilla%2F5.0'), body);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('proxy passa segmento (não-playlist) sem reescrever', async () => {
  const originalFetch = globalThis.fetch;
  (globalThis as any).fetch = async () => ({
    ok: true,
    status: 200,
    url: 'https://cdn.test/hls/g8/seg0.ts',
    headers: {
      get: (name: string) =>
        name.toLowerCase() === 'content-type'
          ? 'video/MP2T'
          : name.toLowerCase() === 'content-length'
            ? '4'
            : null,
    },
    text: async () => '',
    body: new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array([0, 1, 2, 3]));
        controller.close();
      },
    }),
  });
  try {
    const { res, calls } = mockRes();
    await handler(
      {
        method: 'GET',
        query: { url: 'https://origem.test/hls/g3/seg0.ts' },
        headers: {},
      },
      res
    );
    assert.equal(calls.status, 200);
    assert.equal(calls.contentType, 'video/MP2T');
    // O corpo chega por streaming (write), não por buffer inteiro.
    assert.deepEqual(Buffer.concat(calls.chunks), Buffer.from([0, 1, 2, 3]));
    assert.equal(calls.ended, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('proxy responde 502 quando o mp4 final é o placeholder bloqueado.mp4', async () => {
  const originalFetch = globalThis.fetch;
  (globalThis as any).fetch = async () => ({
    ok: true,
    status: 200,
    // O upstream redirecionou o mp4 da lista para o placeholder.
    url: 'https://blue-dawn-7934.oo44yryo0fjv.workers.dev/bloqueado.mp4',
    headers: {
      get: (name: string) =>
        name.toLowerCase() === 'content-type' ? 'video/mp4' : null,
    },
    text: async () => '',
    body: new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array([0, 0, 0, 1]));
        controller.close();
      },
    }),
  });
  try {
    const { res, calls } = mockRes();
    await handler(
      {
        method: 'GET',
        query: { url: 'http://encontreaquix.org:80/movie/x/y/123.mp4' },
        headers: {},
      },
      res
    );
    // 502 em JSON, sem transmitir um único byte do placeholder.
    assert.equal(calls.status, 502);
    assert.match(String((calls.body as { error?: string })?.error || ''), /bloqueada/i);
    assert.equal(calls.chunks.length, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('proxy responde 502 quando o mp4 final é o engodo /t/ no host do fornecedor (UA de navegador)', async () => {
  const originalFetch = globalThis.fetch;
  (globalThis as any).fetch = async () => ({
    ok: true,
    status: 200,
    // A UAs de navegador o fornecedor serve o ficheiro gigante de
    // engodo em vez de bloqueado.mp4 — mesmo host, outro caminho.
    url: 'https://blue-dawn-7934.oo44yryo0fjv.workers.dev/t/1796847538.abc/u/Teste-Completo.24Horas-U8Up/e1.xyz',
    headers: {
      get: (name: string) =>
        name.toLowerCase() === 'content-type' ? 'video/mp4' : null,
    },
    text: async () => '',
    body: new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array([0, 0, 0, 1]));
        controller.close();
      },
    }),
  });
  try {
    const { res, calls } = mockRes();
    await handler(
      {
        method: 'GET',
        query: { url: 'http://encontreaquix.org:80/movie/x/y/123.mp4' },
        headers: {},
      },
      res
    );
    assert.equal(calls.status, 502);
    assert.match(String((calls.body as { error?: string })?.error || ''), /bloqueada/i);
    assert.equal(calls.chunks.length, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('proxy responde 502 quando o engodo /t/ está no host NOVO do fornecedor (o host roda)', async () => {
  const originalFetch = globalThis.fetch;
  (globalThis as any).fetch = async () => ({
    ok: true,
    status: 200,
    // O host rodou de blue-dawn-... para lively-moon-...: a regra é o
    // caminho /t/ em *.workers.dev, não o nome do host.
    url: 'https://lively-moon-4c4c.dasdqw3r4t56u65yerwewd.workers.dev/t/1796851340.abc/u/LinhaZed099183u/e1.xyz',
    headers: {
      get: (name: string) =>
        name.toLowerCase() === 'content-type' ? 'video/mp4' : null,
    },
    text: async () => '',
    body: new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array([0, 0, 0, 1]));
        controller.close();
      },
    }),
  });
  try {
    const { res, calls } = mockRes();
    await handler(
      {
        method: 'GET',
        query: { url: 'http://dbonline.tech-cdn.top:80/movie/x/y/123.mp4' },
        headers: {},
      },
      res
    );
    assert.equal(calls.status, 502);
    assert.match(String((calls.body as { error?: string })?.error || ''), /bloqueada/i);
    assert.equal(calls.chunks.length, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('proxy responde 502 quando a própria URL pedida já é bloqueado.mp4', async () => {
  const originalFetch = globalThis.fetch;
  (globalThis as any).fetch = async () => ({
    ok: true,
    status: 200,
    url: 'https://outro.test/bloqueado.mp4',
    headers: {
      get: (name: string) =>
        name.toLowerCase() === 'content-type' ? 'video/mp4' : null,
    },
    text: async () => '',
    body: new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array([0]));
        controller.close();
      },
    }),
  });
  try {
    const { res, calls } = mockRes();
    await handler(
      {
        method: 'GET',
        query: { url: 'https://outro.test/bloqueado.mp4' },
        headers: {},
      },
      res
    );
    assert.equal(calls.status, 502);
    assert.match(String((calls.body as { error?: string })?.error || ''), /bloqueada/i);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('proxy transmite mp4 normal (não bloqueado) até ao fim', async () => {
  const originalFetch = globalThis.fetch;
  (globalThis as any).fetch = async () => ({
    ok: true,
    status: 200,
    url: 'https://cdn.test/filme.mp4',
    headers: {
      get: (name: string) =>
        name.toLowerCase() === 'content-type'
          ? 'video/mp4'
          : name.toLowerCase() === 'content-length'
            ? '3'
            : null,
    },
    text: async () => '',
    body: new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array([1, 2, 3]));
        controller.close();
      },
    }),
  });
  try {
    const { res, calls } = mockRes();
    await handler(
      {
        method: 'GET',
        query: { url: 'https://cdn.test/filme.mp4' },
        headers: {},
      },
      res
    );
    assert.equal(calls.status, 200);
    assert.deepEqual(Buffer.concat(calls.chunks), Buffer.from([1, 2, 3]));
    assert.equal(calls.ended, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('proxy transmite mp4 com Range (206 + Content-Range) sem carregar tudo', async () => {
  const originalFetch = globalThis.fetch;
  (globalThis as any).fetch = async () => ({
    ok: true,
    status: 206,
    url: 'http://filme.test/movie/1.mp4',
    headers: {
      get: (name: string) => {
        const n = name.toLowerCase();
        if (n === 'content-type') return 'video/mp4';
        if (n === 'content-length') return '4';
        if (n === 'content-range') return 'bytes 0-3/100';
        if (n === 'accept-ranges') return 'bytes';
        return null;
      },
    },
    text: async () => '',
    body: new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array([9, 8]));
        controller.enqueue(new Uint8Array([7, 6]));
        controller.close();
      },
    }),
  });
  try {
    const { res, calls } = mockRes();
    await handler(
      {
        method: 'GET',
        query: { url: 'http://filme.test/movie/1.mp4' },
        headers: { range: 'bytes=0-3' },
      },
      res
    );
    assert.equal(calls.status, 206);
    assert.equal(calls.contentType, 'video/mp4');
    assert.equal(res.headers['content-range'], 'bytes 0-3/100');
    assert.equal(res.headers['accept-ranges'], 'bytes');
    assert.deepEqual(Buffer.concat(calls.chunks), Buffer.from([9, 8, 7, 6]));
    assert.equal(calls.ended, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
