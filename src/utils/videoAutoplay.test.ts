// SantsTV+ — regressão 1.3.0: play() rejeitado por autoplay NÃO é fonte
// morta. Estes testes FALHAM no comportamento da 1.3.0 (rejeição caía no
// "Carregue em reproduzir" e o watchdog declarava a fonte parada ao fim
// de 25 s, mostrando o cartão de erro em todos os filmes/séries) e
// PASSAM com o arranque em src/utils/videoAutoplay.ts.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isAutoplayNotAllowedError,
  startVideoPlayback,
  type PlaybackVideoLike,
} from './videoAutoplay';

type Behavior = 'ok' | 'not-allowed' | 'not-allowed-always' | 'other-error';

/** <video> falso: regista com que muted cada play() foi chamado. */
class FakeVideo implements PlaybackVideoLike {
  muted = false;
  readonly plays: boolean[] = [];
  constructor(private readonly behavior: Behavior) {}
  async play(): Promise<void> {
    this.plays.push(this.muted);
    if (this.behavior === 'ok') return;
    if (this.behavior === 'other-error') {
      throw new DOMException('cannot play', 'NotSupportedError');
    }
    if (this.behavior === 'not-allowed-always') {
      throw new DOMException('play() blocked', 'NotAllowedError');
    }
    // 'not-allowed': só rejeita com som; silenciado arranca.
    if (!this.muted) throw new DOMException('play() blocked', 'NotAllowedError');
  }
}

test('startVideoPlayback: play com som a funcionar não mexe no muted', async () => {
  const video = new FakeVideo('ok');
  const res = await startVideoPlayback(video);
  assert.deepEqual(res, { started: true, muted: false, needsGesture: false });
  assert.equal(video.muted, false);
  assert.deepEqual(video.plays, [false]);
});

test('startVideoPlayback: autoplay com som bloqueado → arranca silenciado', async () => {
  const video = new FakeVideo('not-allowed');
  const res = await startVideoPlayback(video);
  // A imagem arranca (o watchdog fica satisfeito); o som ativa-se com um toque.
  assert.deepEqual(res, { started: true, muted: true, needsGesture: false });
  assert.equal(video.muted, true);
  // 1ª tentativa com som, 2ª silenciada.
  assert.deepEqual(video.plays, [false, true]);
});

test('startVideoPlayback: nem silenciado arranca → precisa de gesto', async () => {
  const video = new FakeVideo('not-allowed-always');
  const res = await startVideoPlayback(video);
  assert.deepEqual(res, { started: false, muted: true, needsGesture: true });
  assert.deepEqual(video.plays, [false, true]);
});

test('startVideoPlayback: erro de rede/decodificação não tenta silenciado', async () => {
  const video = new FakeVideo('other-error');
  const res = await startVideoPlayback(video);
  // Não é autoplay: o caminho normal de erro (onError/watchdog) decide.
  assert.deepEqual(res, { started: false, muted: false, needsGesture: false });
  assert.deepEqual(video.plays, [false]);
});

test('isAutoplayNotAllowedError só casa NotAllowedError', () => {
  assert.equal(isAutoplayNotAllowedError(new DOMException('x', 'NotAllowedError')), true);
  assert.equal(isAutoplayNotAllowedError(new DOMException('x', 'NotSupportedError')), false);
  assert.equal(isAutoplayNotAllowedError(new Error('NotAllowedError')), false);
  assert.equal(isAutoplayNotAllowedError(null), false);
  assert.equal(isAutoplayNotAllowedError(undefined), false);
});
