// Áudio silencioso: "Pedido de Casamento" toca vídeo sem som porque a
// faixa predefinida é AC-3 (que o Chrome/Android não descodifica) e a
// segunda faixa é AAC. A medição é por nível de saída (Web Audio): som
// a zero com o vídeo a andar = faixa sem som.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  audioTrackLanguageName,
  computeRms,
  pickNextAudioTrack,
  waitForAudibleAudio,
  type AudioProbe,
} from './audioSilence';

test('computeRms: silêncio digital (tudo 128) dá 0; onda dá > 0', () => {
  assert.equal(computeRms(new Uint8Array([128, 128, 128, 128])), 0);
  assert.equal(computeRms(new Uint8Array([])), 0);
  const sine = new Uint8Array([128, 255, 128, 0, 128, 255, 128, 0]);
  assert.ok(computeRms(sine) > 0.5);
  const quiet = new Uint8Array([128, 129, 127, 128, 129, 127]);
  assert.ok(computeRms(quiet) > 0 && computeRms(quiet) < 0.01);
});

test('pickNextAudioTrack: percorre as faixas sem repetir; sem outra, null', () => {
  assert.equal(pickNextAudioTrack(0, 2, new Set([0])), 1);
  assert.equal(pickNextAudioTrack(1, 2, new Set([0, 1])), null);
  assert.equal(pickNextAudioTrack(0, 1, new Set([0])), null);
  assert.equal(pickNextAudioTrack(2, 3, new Set([2, 0])), 1);
});

test('audioTrackLanguageName: códigos comuns traduzidos', () => {
  assert.equal(audioTrackLanguageName('por'), 'português');
  assert.equal(audioTrackLanguageName('eng'), 'inglês');
  assert.equal(audioTrackLanguageName('spa'), 'espanhol');
  assert.equal(audioTrackLanguageName('Áudio 2'), 'Áudio 2');
});

class FakeProbe implements AudioProbe {
  readonly samples: number[];
  advancing: boolean;
  audible: boolean;
  disposed = false;
  private i = 0;
  constructor(samples: number[], advancing = true, audible = true) {
    this.samples = samples;
    this.advancing = advancing;
    this.audible = audible;
  }
  sample(): number {
    return this.samples[Math.min(this.i++, this.samples.length - 1)];
  }
  isAdvancing(): boolean {
    return this.advancing;
  }
  isAudible(): boolean {
    return this.audible;
  }
  dispose(): void {
    this.disposed = true;
  }
}

const noSleep = async () => undefined;

test('waitForAudibleAudio: som audível logo na primeira amostra', async () => {
  const probe = new FakeProbe([0.2, 0.2]);
  assert.equal(
    await waitForAudibleAudio(probe, { windowMs: 100, sampleEveryMs: 10, sleep: noSleep }),
    'audible'
  );
});

test('waitForAudibleAudio: silêncio total com o vídeo a andar dá silent', async () => {
  const probe = new FakeProbe([0, 0, 0, 0, 0]);
  assert.equal(
    await waitForAudibleAudio(probe, { windowMs: 50, sampleEveryMs: 10, sleep: noSleep }),
    'silent'
  );
});

test('waitForAudibleAudio: som a meio da janela (diálogo tardio) dá audible', async () => {
  const probe = new FakeProbe([0, 0, 0.05, 0.3]);
  assert.equal(
    await waitForAudibleAudio(probe, { windowMs: 500, sampleEveryMs: 10, sleep: noSleep }),
    'audible'
  );
});

test('waitForAudibleAudio: som desligado ou vídeo parado dá unknown (não falha a fonte)', async () => {
  const muted = new FakeProbe([0, 0], true, false);
  assert.equal(
    await waitForAudibleAudio(muted, { windowMs: 50, sampleEveryMs: 10, sleep: noSleep }),
    'unknown'
  );
  const paused = new FakeProbe([0, 0], false, true);
  assert.equal(
    await waitForAudibleAudio(paused, { windowMs: 50, sampleEveryMs: 10, sleep: noSleep }),
    'unknown'
  );
});
