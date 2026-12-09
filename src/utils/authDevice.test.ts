import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldUseRedirectFirst } from './authDevice';

test('shouldUseRedirectFirst: telemóvel Android/iPhone usa redirecionamento', () => {
  assert.equal(
    shouldUseRedirectFirst({
      userAgent:
        'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
      maxTouchPoints: 5,
      pointerCoarse: true,
    }),
    true
  );
  assert.equal(
    shouldUseRedirectFirst({
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
      maxTouchPoints: 5,
      pointerCoarse: true,
    }),
    true
  );
});

test('shouldUseRedirectFirst: PC com rato continua no pop-up', () => {
  assert.equal(
    shouldUseRedirectFirst({
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      maxTouchPoints: 0,
      pointerCoarse: false,
    }),
    false
  );
  assert.equal(
    shouldUseRedirectFirst({
      userAgent:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      maxTouchPoints: 0,
      pointerCoarse: false,
    }),
    false
  );
});

test('shouldUseRedirectFirst: portátil com ecrã tátil continua no pop-up', () => {
  assert.equal(
    shouldUseRedirectFirst({
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      maxTouchPoints: 10,
      pointerCoarse: false,
    }),
    false
  );
});

test('shouldUseRedirectFirst: tablet com ponteiro grosso e toque usa redirecionamento', () => {
  assert.equal(
    shouldUseRedirectFirst({
      userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36',
      maxTouchPoints: 5,
      pointerCoarse: true,
    }),
    true
  );
});

test('shouldUseRedirectFirst: sem navegador (Node) não usa redirecionamento', () => {
  assert.equal(shouldUseRedirectFirst({ userAgent: '', maxTouchPoints: 0, pointerCoarse: false }), false);
});
