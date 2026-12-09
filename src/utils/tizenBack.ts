/**
 * Ajudantes Samsung Tizen (Smart TV) — sem dependência do runtime Tizen.
 *
 * A app corre dentro de um iframe no pacote Tizen, por isso estas funções
 * têm de ser seguras fora da TV (navegador normal): nunca rebentam quando
 * `window.tizen` não existe e devolvem `false` nesses casos.
 *
 * Tecla Voltar na Samsung:
 * - o controlo envia `keydown` com `keyCode 10009` (já tratado por
 *   `isBackKey` em `spatialNav.ts`);
 * - a plataforma também dispara o evento `tizenhwkey` com
 *   `keyName === 'back'`.
 * Os dois chegam para a mesma pressão física, por isso o `tizenhwkey`
 * marca a hora e o `keydown` seguinte é ignorado durante uma janela curta
 * (`isDuplicateTizenBack`) — sem isto o Voltar corria duas vezes (ex.:
 * fechava a grade E o player com um só toque).
 */

/** Evento `tizenhwkey` da Samsung: só interessa `keyName === 'back'`. */
export function isTizenHWKeyBackEvent(event: Event): boolean {
  if (!event || event.type !== 'tizenhwkey') return false;
  const keyName = (event as unknown as { keyName?: unknown }).keyName;
  return keyName === 'back';
}

/** Janela (ms) em que um `keydown` 10009 é tratado como duplicado do `tizenhwkey`. */
export const TIZEN_BACK_DEDUPE_WINDOW_MS = 500;

/**
 * Verdadeiro quando um `keydown` de Voltar chega demasiado depressa a seguir
 * a um `tizenhwkey` de Voltar — é o mesmo toque no controlo, não um segundo.
 */
export function isDuplicateTizenBack(
  nowMs: number,
  lastTizenBackMs: number,
  windowMs: number = TIZEN_BACK_DEDUPE_WINDOW_MS,
): boolean {
  if (!lastTizenBackMs) return false;
  return nowMs - lastTizenBackMs < windowMs;
}

/** Verdadeiro quando a página corre dentro do runtime Tizen (ex.: na TV Samsung). */
export function isTizenTV(): boolean {
  if (typeof window === 'undefined') return false;
  return 'tizen' in window;
}

type TizenApplicationLike = {
  getCurrentApplication: () => { exit: () => void };
};

type WindowWithTizen = typeof window & {
  tizen?: { application?: TizenApplicationLike };
};

/**
 * Fecha a app com a API da Samsung (`tizen.application...exit()`).
 * Devolve `true` quando o pedido foi feito, `false` quando não há runtime
 * Tizen (navegador normal) ou a chamada falhou — nesse caso quem chama
 * deve usar o caminho normal (`window.close()`).
 */
export function exitTizenApp(): boolean {
  try {
    if (typeof window === 'undefined') return false;
    const app = (window as WindowWithTizen).tizen?.application?.getCurrentApplication?.();
    if (!app || typeof app.exit !== 'function') return false;
    app.exit();
    return true;
  } catch {
    return false;
  }
}
