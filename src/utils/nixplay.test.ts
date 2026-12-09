// SantsTV+ — URLs determinísticas do NixPlay por id do TMDB
// (prioridade #1 do /api/stream do Saimo) + sonda de existência.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  nixplayMovieUrl,
  nixplaySeriesUrl,
  probeNixplayUrl,
  type NixplayFetch,
} from './nixplay';

test('nixplayMovieUrl constrói a URL determinística por id do TMDB', () => {
  assert.equal(
    nixplayMovieUrl(475754),
    'https://nixplay.lat/movie/saimo-vods/221097/475754.mp4'
  );
  assert.equal(
    nixplayMovieUrl('475754', 'leg'),
    'https://nixplay.lat/movie/saimo-vods/221097/475754.mp4?lang=leg'
  );
});

test('nixplaySeriesUrl constrói a URL determinística do episódio', () => {
  assert.equal(
    nixplaySeriesUrl(83047, 1, 1),
    'https://nixplay.lat/series/saimo-vods/221097/83047/1/1.mp4'
  );
  assert.equal(
    nixplaySeriesUrl('1396', '2', '5', 'leg'),
    'https://nixplay.lat/series/saimo-vods/221097/1396/2/5.mp4?lang=leg'
  );
});

function mockFetch(
  res: { ok: boolean; status: number; url?: string; contentType?: string }
): NixplayFetch {
  return (async () => ({
    ok: res.ok,
    status: res.status,
    url: res.url,
    headers: {
      get: (name: string) =>
        name.toLowerCase() === 'content-type' ? res.contentType || null : null,
    },
  })) as NixplayFetch;
}

test('probeNixplayUrl: vídeo real (206 video/mp4) existe', async () => {
  const ok = await probeNixplayUrl(
    nixplayMovieUrl(475754),
    mockFetch({ ok: true, status: 206, contentType: 'video/mp4' })
  );
  assert.equal(ok, true);
});

test('probeNixplayUrl: 200 com texto de erro não existe', async () => {
  const ok = await probeNixplayUrl(
    nixplayMovieUrl(999999999),
    mockFetch({ ok: true, status: 200, contentType: 'text/html; charset=utf-8' })
  );
  assert.equal(ok, false);
});

test('probeNixplayUrl: 404 não existe', async () => {
  const ok = await probeNixplayUrl(
    nixplayMovieUrl(999999999),
    mockFetch({ ok: false, status: 404, contentType: 'text/html' })
  );
  assert.equal(ok, false);
});

test('probeNixplayUrl: redirect final para o R2 existe', async () => {
  const ok = await probeNixplayUrl(
    nixplayMovieUrl(475754),
    mockFetch({
      ok: true,
      status: 200,
      url: 'https://pub-abc.r2.cloudflarestorage.com/filme.mp4',
      contentType: 'video/mp4',
    })
  );
  assert.equal(ok, true);
});

test('probeNixplayUrl: falha de rede é fail-open (o player tenta na mesma)', async () => {
  const throwing: NixplayFetch = async () => {
    throw new Error('rede em baixo');
  };
  assert.equal(await probeNixplayUrl(nixplayMovieUrl(475754), throwing), true);
});
