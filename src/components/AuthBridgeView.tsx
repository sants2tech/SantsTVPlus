import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  getRedirectResult,
  GoogleAuthProvider,
  OAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  LogOut,
  ShieldCheck,
} from 'lucide-react';
import { auth } from '../firebase';
import {
  BRIDGE_CHANNEL_NAME,
  BRIDGE_SYNC_EVENT_KEY,
  clearPendingBridgeQuery,
  encodeAuthBridgeToken,
  injectBridgeMetaIntoHtml,
  isHttpReturnUrl,
  REDIRECT_PENDING_KEY,
  savePendingBridgeQuery,
  type AuthBridgePayload,
} from '../utils/authBridge';
import { translateFirebaseAuthError } from '../utils/userData';
import { shouldUseRedirectFirst } from '../utils/authDevice';
import { SantsLogo } from './SantsLogo';

interface AuthBridgeViewProps {
  currentUser: User | null;
  requestedProvider: 'google' | 'apple' | null;
  bridgeState: string;
  returnTo: string;
  onContinueInWebApp: () => void;
}

export const AuthBridgeView: React.FC<AuthBridgeViewProps> = ({
  currentUser,
  requestedProvider,
  bridgeState,
  returnTo,
  onContinueInWebApp,
}) => {
  const [busyProvider, setBusyProvider] = useState<'google' | 'apple' | null>(null);
  const [stalledProvider, setStalledProvider] = useState<'google' | 'apple' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [returnStatus, setReturnStatus] = useState<'idle' | 'sent_opener' | 'redirecting' | 'ready'>('idle');
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'error'>('idle');
  const [downloadingHtml, setDownloadingHtml] = useState(false);
  const autoDispatchedUidRef = useRef<string | null>(null);
  const popupWatchRef = useRef<number | null>(null);

  const isTopWindow = typeof window !== 'undefined' ? window.top === window.self : true;
  const verifiedUser = currentUser && currentUser.emailVerified ? currentUser : null;

  const clearPopupWatch = useCallback(() => {
    if (popupWatchRef.current !== null) {
      window.clearTimeout(popupWatchRef.current);
      popupWatchRef.current = null;
    }
  }, []);

  useEffect(() => clearPopupWatch, [clearPopupWatch]);

  const bridgePayload = useMemo<AuthBridgePayload | null>(() => {
    if (!verifiedUser) return null;
    const rawUserJson =
      typeof verifiedUser.toJSON === 'function'
        ? (verifiedUser.toJSON() as Record<string, unknown>)
        : {};
    const providerId =
      verifiedUser.providerData?.[0]?.providerId ||
      (requestedProvider === 'apple' ? 'apple.com' : 'google.com');
    return {
      type: 'KAMUFLA_AUTH_BRIDGE',
      state: bridgeState || 'kamuflatv',
      providerId,
      userJson: rawUserJson,
      issuedAt: Date.now(),
    };
  }, [verifiedUser, bridgeState, requestedProvider]);

  const bridgeToken = useMemo(
    () => (bridgePayload ? encodeAuthBridgeToken(bridgePayload) : ''),
    [bridgePayload]
  );

  // Handle OAuth redirect return if signInWithRedirect ran on this page
  useEffect(() => {
    let active = true;
    let pendingRedirectProvider = '';
    try {
      pendingRedirectProvider = window.sessionStorage.getItem(REDIRECT_PENDING_KEY) || '';
    } catch {
      pendingRedirectProvider = '';
    }

    getRedirectResult(auth)
      .then((res) => {
        if (!active) return;
        try {
          window.sessionStorage.removeItem(REDIRECT_PENDING_KEY);
        } catch {
          // Ignore
        }
        if (!res && pendingRedirectProvider && !auth.currentUser) {
          setErrorMsg(
            'Seu navegador bloqueou os dados de sessão durante o redirecionamento entre domínios. Clique em "Continuar com Google" acima ou libere cookies de terceiros para este site.'
          );
        }
      })
      .catch((err) => {
        try {
          window.sessionStorage.removeItem(REDIRECT_PENDING_KEY);
        } catch {
          // Ignore
        }
        if (active && err) {
          setErrorMsg(translateFirebaseAuthError(err));
        }
      });

    return () => {
      active = false;
    };
  }, []);

  const dispatchBackToHtml = useCallback(
    (payload: AuthBridgePayload, token: string) => {
      clearPendingBridgeQuery();

      try {
        if (typeof BroadcastChannel !== 'undefined') {
          const ch = new BroadcastChannel(BRIDGE_CHANNEL_NAME);
          ch.postMessage(payload);
          ch.close();
        }
      } catch {
        // Ignore BroadcastChannel error
      }

      try {
        window.localStorage.setItem(BRIDGE_SYNC_EVENT_KEY, JSON.stringify(payload));
      } catch {
        // Ignore storage error
      }

      let sentToOpener = false;
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage(payload, '*');
          sentToOpener = true;
        }
      } catch {
        sentToOpener = false;
      }

      if (sentToOpener) {
        setReturnStatus('sent_opener');
        window.setTimeout(() => {
          try {
            window.close();
          } catch {
            // Browser may prevent closing tab if opened manually
          }
        }, 650);
        return;
      }

      if (returnTo && isHttpReturnUrl(returnTo)) {
        setReturnStatus('redirecting');
        const target = new URL(returnTo);
        target.hash = `kamuflaAuth=${encodeURIComponent(token)}`;
        window.location.replace(target.toString());
        return;
      }

      setReturnStatus('ready');
    },
    [returnTo]
  );

  // Automatically return session once user is authenticated
  useEffect(() => {
    if (!verifiedUser || !bridgePayload || !bridgeToken) return;
    if (autoDispatchedUidRef.current === verifiedUser.uid) return;
    autoDispatchedUidRef.current = verifiedUser.uid;
    dispatchBackToHtml(bridgePayload, bridgeToken);
  }, [verifiedUser, bridgePayload, bridgeToken, dispatchBackToHtml]);

  const buildProvider = (providerKind: 'google' | 'apple') => {
    if (providerKind === 'google') {
      const p = new GoogleAuthProvider();
      p.setCustomParameters({ prompt: 'select_account' });
      return p;
    }
    const p = new OAuthProvider('apple.com');
    p.addScope('email');
    p.addScope('name');
    return p;
  };

  const startSocialLogin = async (providerKind: 'google' | 'apple', forceRedirect = false) => {
    clearPopupWatch();
    setErrorMsg(null);
    setStalledProvider(null);
    setBusyProvider(providerKind);

    savePendingBridgeQuery({
      active: true,
      provider: providerKind,
      state: bridgeState,
      returnTo,
    });

    const provider = buildProvider(providerKind);

    // Telemóvel: redirecionamento direto em vez de pop-up — o pop-up
    // fica com a tela branca em WebViews/PWAs e o login nunca volta.
    // No PC o pop-up continua como antes.
    const useRedirect = forceRedirect || shouldUseRedirectFirst();

    if (useRedirect && isTopWindow) {
      try {
        window.sessionStorage.setItem(REDIRECT_PENDING_KEY, providerKind);
      } catch {
        // Ignore
      }
      try {
        await signInWithRedirect(auth, provider);
      } catch (err) {
        try {
          window.sessionStorage.removeItem(REDIRECT_PENDING_KEY);
        } catch {
          // Ignore
        }
        setErrorMsg(translateFirebaseAuthError(err));
        setBusyProvider(null);
      }
      return;
    }

    popupWatchRef.current = window.setTimeout(() => {
      setBusyProvider((cur) => (cur === providerKind ? null : cur));
      setStalledProvider(providerKind);
    }, 4500);

    try {
      await signInWithPopup(auth, provider);
      clearPopupWatch();
      setStalledProvider(null);
    } catch (err) {
      clearPopupWatch();
      const code = (err as { code?: string })?.code || '';
      if (
        (code === 'auth/popup-blocked' ||
          code === 'auth/operation-not-supported-in-this-environment') &&
        isTopWindow
      ) {
        try {
          window.sessionStorage.setItem(REDIRECT_PENDING_KEY, providerKind);
        } catch {
          // Ignore
        }
        await signInWithRedirect(auth, provider);
        return;
      }
      setErrorMsg(translateFirebaseAuthError(err));
      setStalledProvider(providerKind);
    } finally {
      clearPopupWatch();
      setBusyProvider(null);
    }
  };

  const handleCopyToken = async () => {
    if (!bridgeToken) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(bridgeToken);
      } else {
        const ta = document.createElement('textarea');
        ta.value = bridgeToken;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(ta);
        if (!ok) throw new Error('copy-failed');
      }
      setCopyState('copied');
      window.setTimeout(() => setCopyState('idle'), 3000);
    } catch {
      setCopyState('error');
      window.setTimeout(() => setCopyState('idle'), 3000);
    }
  };

  const handleDownloadConnectedHtml = async () => {
    if (!bridgePayload) return;
    setDownloadingHtml(true);
    try {
      const res = await fetch('/SantsTV.html', { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const rawHtml = await res.text();
      const connectedHtml = injectBridgeMetaIntoHtml(
        rawHtml,
        window.location.origin,
        bridgePayload
      );
      const blob = new Blob([connectedHtml], { type: 'text/html;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'SantsTV.html';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch {
      setErrorMsg('Não foi possível gerar o HTML conectado agora.');
    } finally {
      setDownloadingHtml(false);
    }
  };

  const handleSwitchAccount = async () => {
    autoDispatchedUidRef.current = null;
    setReturnStatus('idle');
    setErrorMsg(null);
    await signOut(auth);
  };

  return (
    <div className="min-h-screen bg-[#0B0C10] text-[#F5F6F8] relative overflow-hidden flex items-center justify-center p-4 sm:p-6">
      <div
        className="pointer-events-none absolute -top-40 -left-40 w-[520px] h-[520px] rounded-full bg-[#286BFF]/14 blur-[120px]"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute -bottom-40 -right-40 w-[460px] h-[460px] rounded-full bg-[#286BFF]/8 blur-[120px]"
        aria-hidden="true"
      />

      <main className="relative z-10 w-full max-w-md rounded-2xl bg-[#13151C]/95 backdrop-blur-xl border border-white/[0.1] shadow-[0_24px_80px_rgba(0,0,0,0.65)] p-6 sm:p-8">
        <div className="flex flex-col items-center text-center mb-6">
          <div className="mb-3">
            <SantsLogo size="md" />
          </div>

          <h1 className="font-display text-xl font-bold text-white">
            {verifiedUser ? 'Login conectado!' : 'Conectar conta ao SantsTV'}
          </h1>
          <p className="text-xs sm:text-sm text-[#9AA1B2] mt-1.5 leading-relaxed">
            {verifiedUser
              ? `Conta ${verifiedUser.email || verifiedUser.displayName || 'autenticada'} conectada com sucesso.`
              : 'Faça login com Google ou Apple nesta janela para retornar automaticamente ao SantsTV.'}
          </p>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="mb-4 px-3.5 py-2.5 rounded-xl bg-[#286BFF]/15 border border-[#286BFF]/45 text-xs text-[#FFB3B6] flex items-start gap-2.5 leading-relaxed"
          >
            <AlertCircle className="w-4 h-4 text-[#286BFF] shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {verifiedUser && bridgePayload ? (
          <div className="space-y-3">
            <div className="px-3.5 py-3 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-xs text-emerald-200 flex items-start gap-2.5 leading-relaxed">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <span>
                {returnStatus === 'sent_opener'
                  ? 'Credenciais enviadas de volta para a aba anterior do SantsTV! Se esta aba não fechar sozinha, volte para a aba anterior.'
                  : returnStatus === 'redirecting'
                    ? 'Redirecionando de volta ao SantsTV...'
                    : 'Login confirmado! Volte para a aba do HTML e cole a chave abaixo ou baixe o HTML já conectado.'}
              </span>
            </div>

            {typeof window !== 'undefined' && window.opener && !window.opener.closed && (
              <button
                type="button"
                data-tv-autofocus="true"
                onClick={() => dispatchBackToHtml(bridgePayload, bridgeToken)}
                className="w-full h-11 rounded-xl bg-[#286BFF] hover:bg-[#3A7BFF] text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <ExternalLink className="w-4 h-4" />
                <span>Voltar para o SantsTV</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleCopyToken}
              className="w-full h-11 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/15 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              {copyState === 'copied' ? (
                <Check className="w-4 h-4 text-emerald-400" />
              ) : (
                <Copy className="w-4 h-4" />
              )}
              <span>
                {copyState === 'copied'
                  ? 'Chave de retorno copiada!'
                  : 'Copiar chave de retorno para o HTML'}
              </span>
            </button>

            <button
              type="button"
              onClick={handleDownloadConnectedHtml}
              disabled={downloadingHtml}
              className="w-full h-10 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-[#E6E8EE] text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
            >
              <Download className="w-4 h-4 text-[#286BFF]" />
              <span>
                {downloadingHtml ? 'Gerando HTML conectado...' : 'Baixar HTML já conectado'}
              </span>
            </button>

            <button
              type="button"
              onClick={onContinueInWebApp}
              className="w-full h-10 rounded-xl bg-[#286BFF]/15 hover:bg-[#286BFF]/25 border border-[#286BFF]/40 text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              Continuar assistindo aqui no navegador
            </button>

            <button
              type="button"
              onClick={handleSwitchAccount}
              className="w-full h-9 rounded-xl border border-white/[0.08] hover:bg-white/[0.05] text-[#9AA1B2] hover:text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Entrar com outra conta</span>
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <button
              type="button"
              data-tv-autofocus={requestedProvider !== 'apple' ? 'true' : undefined}
              onClick={() => startSocialLogin('google', false)}
              disabled={busyProvider !== null}
              className={`w-full h-11 px-4 rounded-xl bg-white hover:bg-[#F1F3F5] disabled:opacity-60 text-[#111318] text-sm font-semibold flex items-center justify-center gap-2.5 transition-colors cursor-pointer ${
                requestedProvider === 'google' ? 'ring-2 ring-[#286BFF]' : ''
              }`}
            >
              <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"
                />
              </svg>
              <span>
                {busyProvider === 'google' ? 'Conectando Google...' : 'Continuar com Google'}
              </span>
            </button>

            <button
              type="button"
              data-tv-autofocus={requestedProvider === 'apple' ? 'true' : undefined}
              onClick={() => startSocialLogin('apple', false)}
              disabled={busyProvider !== null}
              className={`w-full h-11 px-4 rounded-xl bg-[#000000] hover:bg-[#1A1C23] border border-white/20 disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2.5 transition-colors cursor-pointer ${
                requestedProvider === 'apple' ? 'ring-2 ring-[#286BFF]' : ''
              }`}
            >
              <svg viewBox="0 0 24 24" className="w-4 h-4 fill-current shrink-0" aria-hidden="true">
                <path d="M17.05 20.28c-.98.95-2.05.8-3.08.35-1.09-.46-2.09-.48-3.24 0-1.44.62-2.2.44-3.06-.35C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.54 4.09l.01-.01zM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25z" />
              </svg>
              <span>
                {busyProvider === 'apple' ? 'Conectando Apple...' : 'Continuar com Apple'}
              </span>
            </button>

            {isTopWindow && (
              <div
                className={`p-3 rounded-xl border space-y-2 ${
                  stalledProvider
                    ? 'bg-[#1B161B] border-[#286BFF]/60'
                    : 'bg-white/[0.03] border-white/[0.08]'
                }`}
              >
                <div className="text-[11px] font-semibold text-[#E6E8EE] leading-snug">
                  {stalledProvider
                    ? 'O pop-up ficou com a tela branca ou não abriu?'
                    : 'Pop-up ficando em branco? Entre sem pop-up:'}
                </div>
                <button
                  type="button"
                  onClick={() =>
                    startSocialLogin(stalledProvider || requestedProvider || 'google', true)
                  }
                  disabled={busyProvider !== null}
                  className="w-full h-9 px-3 rounded-lg bg-[#286BFF] hover:bg-[#3A7BFF] disabled:opacity-60 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <ArrowRight className="w-3.5 h-3.5" />
                  <span>
                    Entrar por redirecionamento direto (
                    {(stalledProvider || requestedProvider) === 'apple' ? 'Apple' : 'Google'})
                  </span>
                </button>
              </div>
            )}

            <div className="pt-3 border-t border-white/[0.06] flex items-center justify-center gap-2 text-[11px] text-[#7A8294]">
              <ShieldCheck className="w-3.5 h-3.5 text-[#286BFF] shrink-0" />
              <span>Login oficial via Firebase com retorno automático ao HTML.</span>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
