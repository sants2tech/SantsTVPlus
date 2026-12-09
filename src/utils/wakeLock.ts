// SantsTV+ — manter o ecrã ligado enquanto o app está visível.
// Sem UI, sem prompt, sem erro: quando o navegador não tem a API
// (navegadores antigos, desktop sem suporte), é um no-op silencioso.
// O bloqueio é libertado sozinho pelo sistema quando o separador fica
// oculto; volta a pedir-se quando fica visível outra vez. Vive no núcleo
// do app (App.tsx), não só no player — o utilizador quer o ecrã ligado
// em qualquer página do app.

export interface WakeLockHandle {
  release: () => Promise<void> | void;
}

export interface WakeLockApi {
  request: (type: 'screen') => Promise<WakeLockHandle>;
}

export interface WakeLockDocument {
  visibilityState: string;
  addEventListener: (type: 'visibilitychange', listener: () => void) => void;
  removeEventListener: (type: 'visibilitychange', listener: () => void) => void;
}

/** A API do navegador, se existir; null nos navegadores sem suporte. */
export function getWakeLockApi(): WakeLockApi | null {
  try {
    const nav = (
      globalThis as unknown as {
        navigator?: { wakeLock?: WakeLockApi };
      }
    ).navigator;
    const api = nav?.wakeLock;
    if (api && typeof api.request === 'function') return api;
  } catch {
    // Sem API — no-op silencioso.
  }
  return null;
}

export interface WakeLockController {
  /** Começa a pedir o bloqueio quando o documento está visível. */
  start: () => void;
  /** Para de pedir e liberta o bloqueio, se o houver. */
  stop: () => void;
}

/**
 * Controlador sem dependência de React (testável em Node com um
 * documento/navigator falsos). Sem documento válido, é um no-op.
 */
export function createWakeLockController(
  doc: WakeLockDocument | null | undefined
): WakeLockController {
  let lock: WakeLockHandle | null = null;
  let stopped = true;

  const acquire = async (): Promise<void> => {
    if (stopped || !doc) return;
    const api = getWakeLockApi();
    if (!api) return;
    try {
      if (doc.visibilityState !== 'visible') return;
      lock = await api.request('screen');
    } catch {
      // Pedido recusado (ex.: poupança de bateria): fica sem bloqueio,
      // sem erro visível; volta a tentar na próxima visibilidade.
      lock = null;
    }
  };

  const release = async (): Promise<void> => {
    const current = lock;
    lock = null;
    try {
      await current?.release();
    } catch {
      // Já libertado pelo sistema.
    }
  };

  const onVisibility = (): void => {
    if (!doc) return;
    if (doc.visibilityState === 'visible') void acquire();
    else void release();
  };

  return {
    start() {
      if (!doc || typeof doc.addEventListener !== 'function') return;
      stopped = false;
      doc.addEventListener('visibilitychange', onVisibility);
      void acquire();
    },
    stop() {
      stopped = true;
      if (doc && typeof doc.removeEventListener === 'function') {
        doc.removeEventListener('visibilitychange', onVisibility);
      }
      void release();
    },
  };
}
