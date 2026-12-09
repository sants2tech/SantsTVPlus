import assert from 'node:assert/strict';
import test from 'node:test';
import {
  exitTizenApp,
  isDuplicateTizenBack,
  isTizenHWKeyBackEvent,
  isTizenTV,
  TIZEN_BACK_DEDUPE_WINDOW_MS,
} from './tizenBack';

function hwKeyEvent(keyName: string): Event {
  const event = new Event('tizenhwkey') as Event & { keyName: string };
  event.keyName = keyName;
  return event;
}

test('isTizenHWKeyBackEvent só casa tizenhwkey com keyName back', () => {
  assert.equal(isTizenHWKeyBackEvent(hwKeyEvent('back')), true);
  assert.equal(isTizenHWKeyBackEvent(hwKeyEvent('menu')), false);
  assert.equal(isTizenHWKeyBackEvent(new Event('keydown')), false);
  assert.equal(isTizenHWKeyBackEvent(new Event('tizenhwkey')), false);
});

test('isDuplicateTizenBack ignora o keydown 10009 que segue o tizenhwkey', () => {
  assert.equal(isDuplicateTizenBack(1000, 0), false);
  assert.equal(isDuplicateTizenBack(1000, 900), true);
  assert.equal(isDuplicateTizenBack(1000, 600), true);
  assert.equal(isDuplicateTizenBack(1000, 500), false);
  assert.equal(isDuplicateTizenBack(1000, 499), false);
  assert.equal(isDuplicateTizenBack(2000, 900), false);
  assert.equal(TIZEN_BACK_DEDUPE_WINDOW_MS, 500);
});

test('isTizenTV e exitTizenApp são seguros sem runtime Tizen', () => {
  const g = globalThis as unknown as { window?: unknown };
  const saved = g.window;
  try {
    delete g.window;
    assert.equal(isTizenTV(), false);
    assert.equal(exitTizenApp(), false);
  } finally {
    if (saved !== undefined) g.window = saved;
  }
});

test('exitTizenApp chama tizen.application.getCurrentApplication().exit()', () => {
  const g = globalThis as unknown as { window?: Record<string, unknown> };
  const saved = g.window;
  let exited = false;
  try {
    g.window = {
      tizen: {
        application: { getCurrentApplication: () => ({ exit: () => void (exited = true) }) },
      },
    };
    assert.equal(isTizenTV(), true);
    assert.equal(exitTizenApp(), true);
    assert.equal(exited, true);
  } finally {
    if (saved !== undefined) g.window = saved;
    else delete g.window;
  }
});

test('exitTizenApp devolve false quando exit() rebenta', () => {
  const g = globalThis as unknown as { window?: Record<string, unknown> };
  const saved = g.window;
  try {
    g.window = {
      tizen: {
        application: {
          getCurrentApplication: () => ({
            exit: () => {
              throw new Error('no tizen');
            },
          }),
        },
      },
    };
    assert.equal(exitTizenApp(), false);
  } finally {
    if (saved !== undefined) g.window = saved;
    else delete g.window;
  }
});
