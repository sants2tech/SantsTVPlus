// SantsTV+ — teste do controlador de wake lock (sem React/DOM: o núcleo
// é testável em Node com documento e navigator falsos).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWakeLockController, getWakeLockApi } from './wakeLock';

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function stubNavigator(value: unknown): () => void {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    value,
    configurable: true,
    writable: true,
  });
  return () => {
    if (original) Object.defineProperty(globalThis, 'navigator', original);
    else delete (globalThis as any).navigator;
  };
}


function fakeDoc(initialState = 'visible') {
  const listeners = new Map<string, Array<() => void>>();
  const doc: any = {
    visibilityState: initialState,
    addEventListener(type: string, fn: () => void) {
      const list = listeners.get(type) ?? [];
      list.push(fn);
      listeners.set(type, list);
    },
    removeEventListener(type: string, fn: () => void) {
      listeners.set(
        type,
        (listeners.get(type) ?? []).filter((f) => f !== fn)
      );
    },
    emit(type: string) {
      for (const fn of listeners.get(type) ?? []) fn();
    },
    listenerCount(type: string) {
      return (listeners.get(type) ?? []).length;
    },
  };
  return doc;
}

function fakeNavigator() {
  let released = 0;
  let requests = 0;
  const nav: any = {
    requests: () => requests,
    released: () => released,
    wakeLock: {
      request: async (_type: string) => {
        requests += 1;
        return {
          release: async () => {
            released += 1;
          },
        };
      },
    },
  };
  return nav;
}

test('wake lock: pede o bloqueio ao arrancar com o documento visível', async () => {
  const nav = fakeNavigator();
  const restore = stubNavigator(nav);
  try {
    const doc = fakeDoc('visible');
    const controller = createWakeLockController(doc);
    controller.start();
    await tick();
    assert.equal(nav.requests(), 1);
    assert.equal(doc.listenerCount('visibilitychange'), 1);
    controller.stop();
    await tick();
    assert.equal(nav.released(), 1);
    assert.equal(doc.listenerCount('visibilitychange'), 0);
  } finally {
    restore();
  }
});

test('wake lock: liberta ao ocultar e volta a pedir ao mostrar', async () => {
  const nav = fakeNavigator();
  const restore = stubNavigator(nav);
  try {
    const doc = fakeDoc('visible');
    const controller = createWakeLockController(doc);
    controller.start();
    await tick();
    assert.equal(nav.requests(), 1);
    doc.visibilityState = 'hidden';
    doc.emit('visibilitychange');
    await tick();
    assert.equal(nav.released(), 1);
    doc.visibilityState = 'visible';
    doc.emit('visibilitychange');
    await tick();
    assert.equal(nav.requests(), 2);
    controller.stop();
  } finally {
    restore();
  }
});

test('wake lock: sem a API é um no-op silencioso', async () => {
  const restore = stubNavigator({});
  try {
    assert.equal(getWakeLockApi(), null);
    const doc = fakeDoc('visible');
    const controller = createWakeLockController(doc);
    controller.start();
    await tick();
    doc.visibilityState = 'hidden';
    doc.emit('visibilitychange');
    await tick();
    controller.stop();
    await tick();
    // Chegar aqui sem lançar já é o comportamento esperado.
  } finally {
    restore();
  }
});

test('wake lock: não pede nada com o documento oculto até ficar visível', async () => {
  const nav = fakeNavigator();
  const restore = stubNavigator(nav);
  try {
    const doc = fakeDoc('hidden');
    const controller = createWakeLockController(doc);
    controller.start();
    await tick();
    assert.equal(nav.requests(), 0);
    doc.visibilityState = 'visible';
    doc.emit('visibilitychange');
    await tick();
    assert.equal(nav.requests(), 1);
    controller.stop();
  } finally {
    restore();
  }
});
