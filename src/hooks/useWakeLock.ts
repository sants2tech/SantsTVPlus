import { useEffect } from 'react';
import { createWakeLockController } from '../utils/wakeLock';

/**
 * Mantém o ecrã ligado enquanto o app está visível, em qualquer página
 * (não só no player). No-op silencioso nos navegadores sem a Wake Lock
 * API. Ver src/utils/wakeLock.ts.
 */
export function useWakeLock(): void {
  useEffect(() => {
    const controller = createWakeLockController(document);
    controller.start();
    return () => controller.stop();
  }, []);
}
