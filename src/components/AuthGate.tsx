import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  getRedirectResult,
  GoogleAuthProvider,
  OAuthProvider,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  RefreshCw,
  ShieldCheck,
  User as UserIcon,
  X,
} from 'lucide-react';
import { auth, restoreFirebaseSessionFromJson } from '../firebase';
import {
  BRIDGE_CHANNEL_NAME,
  BRIDGE_STORAGE_KEY,
  BRIDGE_SYNC_EVENT_KEY,
  buildAuthBridgeUrl,
  createBridgeStateToken,
  decodeAuthBridgeToken,
  getConfiguredBridgeOrigin,
  isValidAuthBridgePayload,
  REDIRECT_PENDING_KEY,
  type AuthBridgePayload,
} from '../utils/authBridge';
import { isBackKey, isEditableElement } from '../utils/spatialNav';
import { shouldUseRedirectFirst } from '../utils/authDevice';
import {
  translateFirebaseAuthError,
  validateAuthPassword,
  validateEmail,
} from '../utils/userData';
import { SantsLogo } from './SantsLogo';

interface AuthGateProps {
  pendingUser: User | null;
  allowLocalMode?: boolean;
  onClose?: () => void;
  onEnterLocalMode?: () => void;
  onVerificationConfirmed: (refreshedUser: User) => void;
}

type AuthMode = 'login' | 'signup' | 'reset';

export const AuthGate: React.FC<AuthGateProps> = ({
  pendingUser,
  allowLocalMode = false,
  onClose,
  onEnterLocalMode,
  onVerificationConfirmed,
}) => {
  const [mode, setMode] = useState<AuthMode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busyProvider, setBusyProvider] = useState<'google' | 'apple' | 'email' | 'verify' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [bridgePending, setBridgePending] = useState<{
    provider: 'google' | 'apple';
    state: string;
    url: string;
    opened: boolean;
  } | null>(null);
  const [socialFallback, setSocialFallback] = useState<{
    provider: 'google' | 'apple';
    state: string;
    url: string;
  } | null>(null);
  const [bridgeTokenInput, setBridgeTokenInput] = useState('');
  const popupWatchRef = useRef<number | null>(null);

  const isEmbeddedFrame = typeof window !== 'undefined' && window.top !== window.self;

  const clearPopupWatch = useCallback(() => {
    if (popupWatchRef.current !== null) {
      window.clearTimeout(popupWatchRef.current);
      popupWatchRef.current = null;
    }
  }, []);

  useEffect(() => clearPopupWatch, [clearPopupWatch]);

  const defaultIframeBridgeUrl = useMemo(() => {
    if (typeof window === 'undefined' || allowLocalMode) return '';
    return buildAuthBridgeUrl(window.location.origin, {
      provider: 'google',
      state: 'frame',
      returnTo: window.location.href,
    });
  }, [allowLocalMode]);

  const completeBridgeLogin = useCallback(
    async (payload: AuthBridgePayload) => {
      clearPopupWatch();
      setErrorMsg(null);
      setBusyProvider(payload.providerId.includes('apple') ? 'apple' : 'google');
      try {
        const restored = await restoreFirebaseSessionFromJson(payload.userJson);
        try {
          window.localStorage.setItem(BRIDGE_STORAGE_KEY, JSON.stringify(payload.userJson));
        } catch {
          // Ignore
        }
        setBridgePending(null);
        setSocialFallback(null);
        setBridgeTokenInput('');
        onVerificationConfirmed(restored);
      } catch (err) {
        setErrorMsg(translateFirebaseAuthError(err));
      } finally {
        setBusyProvider(null);
      }
    },
    [clearPopupWatch, onVerificationConfirmed]
  );

  useEffect(() => {
    if (!allowLocalMode) {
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
          if (res?.user && res.user.emailVerified) {
            onVerificationConfirmed(res.user);
          } else if (!res && pendingRedirectProvider && !auth.currentUser) {
            setErrorMsg(
              'Seu navegador bloqueou os dados do redirecionamento. Use o pop-up ou abra o login em nova guia.'
            );
          }
        })
        .catch((err) => {
          try {
            window.sessionStorage.removeItem(REDIRECT_PENDING_KEY);
          } catch {
            // Ignore
          }
          if (active && err) setErrorMsg(translateFirebaseAuthError(err));
        });

      const handlePayload = (payload: unknown) => {
        if (!isValidAuthBridgePayload(payload)) return;
        void completeBridgeLogin(payload);
      };

      const onMessage = (event: MessageEvent) => handlePayload(event.data);
      const onStorage = (event: StorageEvent) => {
        if (event.key !== BRIDGE_SYNC_EVENT_KEY || !event.newValue) return;
        try {
          handlePayload(JSON.parse(event.newValue));
        } catch {
          // Ignore
        }
      };
      const tryHashToken = () => {
        const parsed = decodeAuthBridgeToken(window.location.hash || '');
        if (parsed) {
          try {
            window.history.replaceState(null, '', window.location.pathname + window.location.search);
          } catch {
            // Ignore
          }
          void completeBridgeLogin(parsed);
        }
      };

      let channel: BroadcastChannel | null = null;
      try {
        if (typeof BroadcastChannel !== 'undefined') {
          channel = new BroadcastChannel(BRIDGE_CHANNEL_NAME);
          channel.onmessage = (ev) => handlePayload(ev.data);
        }
      } catch {
        channel = null;
      }

      window.addEventListener('message', onMessage);
      window.addEventListener('storage', onStorage);
      window.addEventListener('hashchange', tryHashToken);
      tryHashToken();
      return () => {
        active = false;
        window.removeEventListener('message', onMessage);
        window.removeEventListener('storage', onStorage);
        window.removeEventListener('hashchange', tryHashToken);
        channel?.close();
      };
    }

    const onMessage = (event: MessageEvent) => {
      if (!isValidAuthBridgePayload(event.data)) return;
      if (bridgePending?.state && event.data.state && event.data.state !== bridgePending.state) {
        return;
      }
      void completeBridgeLogin(event.data);
    };

    const tryHashToken = () => {
      const parsed = decodeAuthBridgeToken(window.location.hash || '');
      if (parsed) {
        try {
          window.history.replaceState(null, '', window.location.pathname + window.location.search);
        } catch {
          // Ignore
        }
        void completeBridgeLogin(parsed);
      }
    };

    let localChannel: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        localChannel = new BroadcastChannel(BRIDGE_CHANNEL_NAME);
        localChannel.onmessage = (ev) => {
          if (isValidAuthBridgePayload(ev.data)) {
            void completeBridgeLogin(ev.data);
          }
        };
      }
    } catch {
      localChannel = null;
    }

    window.addEventListener('message', onMessage);
    window.addEventListener('hashchange', tryHashToken);
    tryHashToken();
    return () => {
      window.removeEventListener('message', onMessage);
      window.removeEventListener('hashchange', tryHashToken);
      localChannel?.close();
    };
  }, [allowLocalMode, bridgePending, completeBridgeLogin, onVerificationConfirmed]);

  const startStandaloneSocialBridge = (providerKind: 'google' | 'apple') => {
    const state = createBridgeStateToken();
    const url = buildAuthBridgeUrl(getConfiguredBridgeOrigin(), {
      provider: providerKind,
      state,
      returnTo: window.location.href,
    });
    const popup = window.open(url, 'santstv_auth_bridge');
    setBridgePending({
      provider: providerKind,
      state,
      url,
      opened: Boolean(popup),
    });
    setSuccessMsg(
      popup
        ? 'Página de login aberta em nova janela. Conclua o acesso para retornar automaticamente.'
        : 'Clique no botão abaixo para autenticar em nova guia.'
    );
  };

  const handleApplyPastedBridgeToken = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const decoded = decodeAuthBridgeToken(bridgeTokenInput);
    if (!decoded) {
      setErrorMsg('Chave de retorno inválida.');
      return;
    }
    void completeBridgeLogin(decoded);
  };

  const buildSocialProvider = (providerKind: 'google' | 'apple') => {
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

  const triggerSocialRedirect = async (providerKind: 'google' | 'apple') => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setBusyProvider(providerKind);
    try {
      window.sessionStorage.setItem(REDIRECT_PENDING_KEY, providerKind);
    } catch {
      // Ignore
    }
    try {
      await signInWithRedirect(auth, buildSocialProvider(providerKind));
    } catch (err) {
      try {
        window.sessionStorage.removeItem(REDIRECT_PENDING_KEY);
      } catch {
        // Ignore
      }
      setErrorMsg(translateFirebaseAuthError(err));
      setBusyProvider(null);
    }
  };

  const startHttpSocialLogin = async (providerKind: 'google' | 'apple') => {
    clearPopupWatch();
    setErrorMsg(null);
    setSuccessMsg(null);
    setSocialFallback(null);
    setBusyProvider(providerKind);

    // Telemóvel: redirecionamento direto em vez de pop-up — o pop-up
    // fica com a tela branca em WebViews/PWAs e o login nunca volta.
    // No PC o fluxo abaixo (pop-up primeiro) continua como antes.
    if (shouldUseRedirectFirst()) {
      await triggerSocialRedirect(providerKind);
      return;
    }

    const state = createBridgeStateToken();
    const fullTabUrl = buildAuthBridgeUrl(window.location.origin, {
      provider: providerKind,
      state,
      returnTo: window.location.href,
    });

    popupWatchRef.current = window.setTimeout(() => {
      setBusyProvider((cur) => (cur === providerKind ? null : cur));
      setSocialFallback({ provider: providerKind, state, url: fullTabUrl });
    }, 4500);

    const provider = buildSocialProvider(providerKind);
    try {
      await signInWithPopup(auth, provider);
      clearPopupWatch();
      setSocialFallback(null);
    } catch (err) {
      clearPopupWatch();
      const code = (err as { code?: string })?.code || '';
      if (
        (code === 'auth/popup-blocked' ||
          code === 'auth/operation-not-supported-in-this-environment') &&
        !isEmbeddedFrame
      ) {
        await triggerSocialRedirect(providerKind);
        return;
      }
      setErrorMsg(translateFirebaseAuthError(err));
      setSocialFallback({ provider: providerKind, state, url: fullTabUrl });
    } finally {
      clearPopupWatch();
      setBusyProvider(null);
    }
  };

  const handleGoogleLogin = async () => {
    if (allowLocalMode) {
      setErrorMsg(null);
      setSuccessMsg(null);
      startStandaloneSocialBridge('google');
      return;
    }
    await startHttpSocialLogin('google');
  };

  const handleAppleLogin = async () => {
    if (allowLocalMode) {
      setErrorMsg(null);
      setSuccessMsg(null);
      startStandaloneSocialBridge('apple');
      return;
    }
    await startHttpSocialLogin('apple');
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const trimmedEmail = email.trim();
    if (!validateEmail(trimmedEmail)) {
      setErrorMsg('Informe um endereço de e-mail válido.');
      return;
    }

    if (mode === 'reset') {
      setBusyProvider('email');
      try {
        await sendPasswordResetEmail(auth, trimmedEmail);
        setSuccessMsg('Enviamos um link de redefinição para o seu e-mail.');
      } catch (err) {
        setErrorMsg(translateFirebaseAuthError(err));
      } finally {
        setBusyProvider(null);
      }
      return;
    }

    const pwError = validateAuthPassword(password);
    if (pwError) {
      setErrorMsg(pwError);
      return;
    }

    if (mode === 'signup' && password !== confirmPassword) {
      setErrorMsg('As senhas digitadas não coincidem.');
      return;
    }

    setBusyProvider('email');
    try {
      if (mode === 'signup') {
        const cred = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
        const cleanName = name.trim();
        if (cleanName) {
          await updateProfile(cred.user, { displayName: cleanName.slice(0, 120) });
        }
        await sendEmailVerification(cred.user);
      } else {
        await signInWithEmailAndPassword(auth, trimmedEmail, password);
      }
    } catch (err) {
      setErrorMsg(translateFirebaseAuthError(err));
    } finally {
      setBusyProvider(null);
    }
  };

  const handleCheckVerification = async () => {
    if (!auth.currentUser) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setBusyProvider('verify');
    try {
      await reload(auth.currentUser);
      await auth.currentUser.getIdToken(true);
      if (auth.currentUser.emailVerified) {
        onVerificationConfirmed(auth.currentUser);
      } else {
        setErrorMsg('Seu e-mail ainda não foi confirmado. Verifique sua caixa de entrada.');
      }
    } catch (err) {
      setErrorMsg(translateFirebaseAuthError(err));
    } finally {
      setBusyProvider(null);
    }
  };

  const handleResendVerification = async () => {
    if (!auth.currentUser) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setBusyProvider('verify');
    try {
      await sendEmailVerification(auth.currentUser);
      setSuccessMsg('Novo e-mail de confirmação enviado!');
    } catch (err) {
      setErrorMsg(translateFirebaseAuthError(err));
    } finally {
      setBusyProvider(null);
    }
  };

  const handleSignOutPending = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    await signOut(auth);
  };

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setErrorMsg(null);
    setSuccessMsg(null);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!isBackKey(e, isEditableElement(e.target as Element | null))) return;
      if (mode === 'reset') {
        e.preventDefault();
        switchMode('login');
      } else if (onClose) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mode, onClose]);

  return (
    <div
      className="fixed inset-0 z-50 bg-[#080B16]/88 backdrop-blur-md text-[#F4F7FF] overflow-y-auto flex items-center justify-center p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Conectar conta SantsTV"
      onClick={(e) => {
        if (onClose && e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative z-10 w-full max-w-md rounded-2xl bg-[#11182A] border border-white/[0.1] shadow-[0_24px_80px_rgba(0,0,0,0.75)] p-6 sm:p-7">
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar login"
            className="absolute top-4 right-4 w-8 h-8 rounded-full bg-white/10 hover:bg-[#286BFF] text-white flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}

        {/* Brand Header */}
        <div className="flex flex-col items-center text-center mb-5">
          <div className="mb-3">
            <SantsLogo size="md" />
          </div>

          {pendingUser ? (
            <>
              <h1 className="font-display text-lg font-bold text-white">Confirme seu e-mail</h1>
              <p className="text-xs text-[#8E9BB8] mt-1 leading-relaxed">
                Enviamos um link para <span className="text-white font-semibold">{pendingUser.email}</span>.
              </p>
            </>
          ) : (
            <>
              <h1 className="font-display text-lg font-bold text-white">
                {mode === 'signup'
                  ? 'Criar conta na nuvem'
                  : mode === 'reset'
                    ? 'Recuperar senha'
                    : 'Conectar conta SantsTV'}
              </h1>
              <p className="text-xs text-[#8E9BB8] mt-1 leading-relaxed">
                Sincronize sua lista, histórico e Controle dos Pais entre dispositivos.
              </p>
            </>
          )}
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="mb-4 px-3.5 py-2.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-200 flex items-start gap-2.5 leading-relaxed"
          >
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {successMsg && (
          <div
            role="status"
            className="mb-4 px-3.5 py-2.5 rounded-xl bg-[#16D9C0]/15 border border-[#16D9C0]/40 text-xs text-[#16D9C0] flex items-start gap-2.5 leading-relaxed"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{successMsg}</span>
          </div>
        )}

        {pendingUser ? (
          <div className="space-y-3">
            <button
              type="button"
              onClick={handleCheckVerification}
              disabled={busyProvider !== null}
              className="w-full h-11 rounded-xl bg-[#286BFF] hover:bg-[#3A7BFF] disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${busyProvider === 'verify' ? 'animate-spin' : ''}`} />
              <span>Já confirmei meu e-mail</span>
            </button>

            <button
              type="button"
              onClick={handleResendVerification}
              disabled={busyProvider !== null}
              className="w-full h-10 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              Reenviar e-mail de confirmação
            </button>

            <button
              type="button"
              onClick={handleSignOutPending}
              disabled={busyProvider !== null}
              className="w-full h-10 rounded-xl border border-white/[0.08] hover:bg-white/[0.05] text-[#8E9BB8] hover:text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Usar outra conta</span>
            </button>
          </div>
        ) : (
          <>
            {mode !== 'reset' && (
              <div className="space-y-2.5 mb-4">
                <button
                  type="button"
                  onClick={handleGoogleLogin}
                  disabled={busyProvider !== null}
                  className="w-full h-10 px-4 rounded-xl bg-white hover:bg-[#F1F3F5] disabled:opacity-60 text-[#080B16] text-sm font-semibold flex items-center justify-center gap-2.5 transition-colors cursor-pointer"
                >
                  <span>
                    {busyProvider === 'google' ? 'Conectando Google...' : 'Continuar com Google'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleAppleLogin}
                  disabled={busyProvider !== null}
                  className="w-full h-10 px-4 rounded-xl bg-[#080B16] hover:bg-[#17213B] border border-white/20 disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2.5 transition-colors cursor-pointer"
                >
                  <span>
                    {busyProvider === 'apple' ? 'Conectando Apple...' : 'Continuar com Apple'}
                  </span>
                </button>

                {!allowLocalMode && socialFallback && (
                  <div className="p-3 rounded-xl bg-[#17213B] border border-[#286BFF]/50 space-y-2">
                    <div className="text-[11px] font-semibold text-white">
                      Pop-up bloqueado ou em branco?
                    </div>
                    <a
                      href={socialFallback.url}
                      target="_blank"
                      rel="opener"
                      className="w-full h-9 px-3 rounded-lg bg-[#286BFF] hover:bg-[#3A7BFF] text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Abrir login em nova guia</span>
                    </a>
                    {!isEmbeddedFrame && (
                      <button
                        type="button"
                        onClick={() => void triggerSocialRedirect(socialFallback.provider)}
                        disabled={busyProvider !== null}
                        className="w-full h-8 px-3 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-white text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <ArrowRight className="w-3.5 h-3.5" />
                        <span>Redirecionar nesta aba</span>
                      </button>
                    )}
                  </div>
                )}

                {!allowLocalMode && !socialFallback && isEmbeddedFrame && defaultIframeBridgeUrl && (
                  <div className="text-center">
                    <a
                      href={defaultIframeBridgeUrl}
                      target="_blank"
                      rel="opener"
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#8E9BB8] hover:text-white underline underline-offset-2"
                    >
                      <ExternalLink className="w-3 h-3 text-[#286BFF]" />
                      <span>Abrir login em nova guia</span>
                    </a>
                  </div>
                )}
              </div>
            )}

            {mode !== 'reset' && (
              <div className="flex items-center gap-3 mb-4">
                <div className="flex-1 h-px bg-white/[0.08]" />
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#8E9BB8] shrink-0">
                  ou com e-mail
                </span>
                <div className="flex-1 h-px bg-white/[0.08]" />
              </div>
            )}

            {mode !== 'reset' ? (
              <div
                role="tablist"
                aria-label="Modo de acesso"
                className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#080B16] border border-white/[0.06] mb-4"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'login'}
                  onClick={() => switchMode('login')}
                  className={`h-9 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    mode === 'login' ? 'bg-[#286BFF] text-white' : 'text-[#8E9BB8] hover:text-white'
                  }`}
                >
                  Entrar
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'signup'}
                  onClick={() => switchMode('signup')}
                  className={`h-9 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    mode === 'signup' ? 'bg-[#286BFF] text-white' : 'text-[#8E9BB8] hover:text-white'
                  }`}
                >
                  Criar conta
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#8E9BB8] hover:text-white mb-4 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Voltar para entrar</span>
              </button>
            )}

            <form onSubmit={handleEmailSubmit} noValidate className="space-y-3">
              {mode === 'signup' && (
                <div>
                  <label htmlFor="auth-name" className="block text-xs font-semibold text-[#C8D2EA] mb-1">
                    Nome
                  </label>
                  <div className="relative">
                    <UserIcon
                      className="w-4 h-4 text-[#8E9BB8] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      id="auth-name"
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Seu nome"
                      className="w-full h-10 pl-10 pr-3.5 rounded-xl bg-[#080B16] border border-white/12 text-sm text-white focus:border-[#286BFF] outline-none"
                    />
                  </div>
                </div>
              )}

              <div>
                <label htmlFor="auth-email" className="block text-xs font-semibold text-[#C8D2EA] mb-1">
                  E-mail
                </label>
                <div className="relative">
                  <Mail
                    className="w-4 h-4 text-[#8E9BB8] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="auth-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="voce@exemplo.com"
                    className="w-full h-10 pl-10 pr-3.5 rounded-xl bg-[#080B16] border border-white/12 text-sm text-white focus:border-[#286BFF] outline-none"
                  />
                </div>
              </div>

              {mode !== 'reset' && (
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="auth-password" className="block text-xs font-semibold text-[#C8D2EA]">
                      Senha
                    </label>
                    {mode === 'login' && (
                      <button
                        type="button"
                        onClick={() => switchMode('reset')}
                        className="text-[11px] font-semibold text-[#286BFF] hover:text-[#6695FF] cursor-pointer"
                      >
                        Esqueci minha senha
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Lock
                      className="w-4 h-4 text-[#8E9BB8] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Sua senha"
                      className="w-full h-10 pl-10 pr-10 rounded-xl bg-[#080B16] border border-white/12 text-sm text-white focus:border-[#286BFF] outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#8E9BB8] hover:text-white cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              )}

              {mode === 'signup' && (
                <div>
                  <label htmlFor="auth-confirm-password" className="block text-xs font-semibold text-[#C8D2EA] mb-1">
                    Confirmar senha
                  </label>
                  <div className="relative">
                    <Lock
                      className="w-4 h-4 text-[#8E9BB8] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      id="auth-confirm-password"
                      type={showPassword ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Repita sua senha"
                      className="w-full h-10 pl-10 pr-3.5 rounded-xl bg-[#080B16] border border-white/12 text-sm text-white focus:border-[#286BFF] outline-none"
                    />
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={busyProvider !== null}
                className="w-full h-10 rounded-xl bg-[#286BFF] hover:bg-[#3A7BFF] disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                {busyProvider === 'email'
                  ? 'Processando...'
                  : mode === 'signup'
                    ? 'Criar conta'
                    : mode === 'reset'
                      ? 'Enviar link'
                      : 'Entrar com e-mail'}
              </button>
            </form>

            {allowLocalMode && bridgePending && (
              <div className="mt-4 p-3 rounded-xl bg-[#17213B] border border-[#286BFF]/40 space-y-2">
                <a
                  href={bridgePending.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full h-9 rounded-lg bg-[#286BFF] hover:bg-[#3A7BFF] text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Abrir página de login</span>
                </a>
                <form onSubmit={handleApplyPastedBridgeToken} className="flex items-center gap-1.5">
                  <div className="relative flex-1">
                    <KeyRound className="w-3.5 h-3.5 text-[#8E9BB8] absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={bridgeTokenInput}
                      onChange={(e) => setBridgeTokenInput(e.target.value)}
                      placeholder="Chave de retorno"
                      className="w-full h-8 pl-8 pr-2 rounded-lg bg-[#080B16] border border-white/12 text-[11px] text-white outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    className="h-8 px-2.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-[11px] font-semibold cursor-pointer"
                  >
                    Conectar
                  </button>
                </form>
              </div>
            )}

            {allowLocalMode && onEnterLocalMode && (
              <div className="mt-4">
                <button
                  type="button"
                  onClick={onEnterLocalMode}
                  className="w-full h-9 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-white text-xs font-semibold cursor-pointer"
                >
                  Continuar sem conta
                </button>
              </div>
            )}

            <div className="mt-4 pt-3 border-t border-white/[0.06] flex items-center justify-center gap-2 text-[11px] text-[#8E9BB8]">
              <ShieldCheck className="w-3.5 h-3.5 text-[#16D9C0] shrink-0" />
              <span>Sua lista, histórico e preferências ficam sincronizados.</span>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
