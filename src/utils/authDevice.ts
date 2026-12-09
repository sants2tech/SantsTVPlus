// ---------------------------------------------------------------------------
// SantsTV+ — login social no telemóvel (2026-12-09)
// No telemóvel, o login do Google por pop-up é frágil: o Firebase abre a
// página de autenticação numa nova janela e, em WebViews, PWAs ou
// navegadores que não devolvem o pop-up ao app, essa janela fica branca
// e o login nunca volta. No telemóvel usa-se redirecionamento direto
// (signInWithRedirect), que é o fluxo recomendado para estes casos e
// volta à própria aba do app; no PC o pop-up continua como antes.
// ---------------------------------------------------------------------------

export interface AuthDeviceInfo {
  userAgent?: string;
  maxTouchPoints?: number;
  pointerCoarse?: boolean;
}

function readDeviceInfo(opts?: AuthDeviceInfo): Required<AuthDeviceInfo> {
  const userAgent =
    opts?.userAgent ??
    (typeof navigator !== 'undefined' ? navigator.userAgent || '' : '');
  const maxTouchPoints =
    opts?.maxTouchPoints ??
    (typeof navigator !== 'undefined' ? navigator.maxTouchPoints || 0 : 0);
  const pointerCoarse =
    opts?.pointerCoarse ??
    (typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(pointer: coarse)').matches
      : false);
  return { userAgent, maxTouchPoints, pointerCoarse };
}

/**
 * Verdadeiro quando o login social deve usar redirecionamento direto em
 * vez de pop-up: telemóveis/tablets (User-Agent móvel, ou ponteiro
 * grosso com toque). Portáteis com ecrã tátil (Windows, ponteiro fino)
 * continuam no pop-up, como no PC.
 */
export function shouldUseRedirectFirst(opts?: AuthDeviceInfo): boolean {
  const { userAgent, maxTouchPoints, pointerCoarse } = readDeviceInfo(opts);
  if (/Android|iPhone|iPad|iPod|Mobile|IEMobile|BlackBerry|webOS/i.test(userAgent)) {
    return true;
  }
  return pointerCoarse && maxTouchPoints > 0;
}
