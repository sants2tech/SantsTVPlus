import React, { useEffect, useRef, useState } from 'react';
import {
  Blocks,
  Check,
  Copy,
  Download,
  Lock,
  LogIn,
  LogOut,
  RefreshCw,
  Server,
  Shield,
  Unlock,
  User as UserIcon,
} from 'lucide-react';
import type { CatalogMap, Category, MediaItem, MediaKind } from '../types/media';
import { injectBridgeMetaIntoHtml } from '../utils/authBridge';
import { categoryKey, isCategoryBlocked, itemBlockKey, itemId, itemName } from '../utils/catalog';
import { simplifyCategoryLabel } from '../utils/iptvFallback';
import type { ServerInfo } from '../utils/servers';

interface SettingsViewProps {
  catalogs: CatalogMap;
  categoryPrefs: Record<string, boolean>;
  blockedItems: Set<string>;
  parentalPassword: string;
  autoOpenLastChannel: boolean;
  userLabel: string;
  userEmail: string;
  userProvider: string;
  isCloudConnected: boolean;
  initialFocusSection?: 'general' | 'parental';
  onOpenAuthModal: () => void;
  onSignOut: () => void;
  onToggleCategoryBlock: (view: MediaKind, category: Category) => void;
  onLockAllAdult: () => void;
  onUnblockItem: (key: string) => void;
  onChangePassword: (newPassword: string) => void;
  onToggleAutoOpenLastChannel: (enabled: boolean) => void;
  onReloadAll: () => void;
  onOpenAddons: () => void;
  servers: ServerInfo[];
  disabledServers: ReadonlySet<string>;
  onToggleServer: (key: string) => void;
  onEnableAllServers: () => void;
  onDisableAllServers: () => void;
  onEnableOnlyServer: (key: string) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  catalogs,
  categoryPrefs,
  blockedItems,
  parentalPassword,
  autoOpenLastChannel,
  userLabel,
  userEmail,
  userProvider,
  isCloudConnected,
  initialFocusSection,
  onOpenAuthModal,
  onSignOut,
  onToggleCategoryBlock,
  onLockAllAdult,
  onUnblockItem,
  onChangePassword,
  onToggleAutoOpenLastChannel,
  onReloadAll,
  onOpenAddons,
  servers,
  disabledServers,
  onToggleServer,
  onEnableAllServers,
  onDisableAllServers,
  onEnableOnlyServer,
}) => {
  const [parentalUnlocked, setParentalUnlocked] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [newPinInput, setNewPinInput] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [htmlCopyState, setHtmlCopyState] = useState<'idle' | 'copying' | 'copied' | 'error'>('idle');
  const parentalSectionRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (initialFocusSection === 'parental') {
      parentalSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [initialFocusSection]);

  const buildPersonalizedHtml = async () => {
    const res = await fetch('/SantsTV.html', { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const rawHtml = await res.text();
    return injectBridgeMetaIntoHtml(rawHtml, window.location.origin);
  };

  const handleDownloadFullHtml = async (e: React.MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    try {
      const htmlText = await buildPersonalizedHtml();
      const blob = new Blob([htmlText], { type: 'text/html;charset=utf-8' });
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = 'SantsTV.html';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 4000);
    } catch {
      window.location.assign('/SantsTV.html');
    }
  };

  const handleCopyFullHtml = async () => {
    setHtmlCopyState('copying');
    try {
      const htmlText = await buildPersonalizedHtml();
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(htmlText);
      } else {
        const ta = document.createElement('textarea');
        ta.value = htmlText;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(ta);
        if (!ok) throw new Error('copy-failed');
      }
      setHtmlCopyState('copied');
      window.setTimeout(() => setHtmlCopyState('idle'), 3000);
    } catch {
      setHtmlCopyState('error');
      window.setTimeout(() => setHtmlCopyState('idle'), 3000);
    }
  };

  const allCategories: Array<{ view: MediaKind; category: Category }> = [];
  (['canais', 'filmes', 'series'] as MediaKind[]).forEach((v) => {
    (catalogs[v]?.categories || []).forEach((category) => {
      allCategories.push({ view: v, category });
    });
  });

  const blockedCatalogList: Array<{ item: MediaItem; view: MediaKind; key: string }> = [];
  (['canais', 'filmes', 'series'] as MediaKind[]).forEach((v) => {
    (catalogs[v]?.items || []).forEach((item) => {
      const key = itemBlockKey(v, itemId(item));
      if (blockedItems.has(key)) {
        blockedCatalogList.push({ item, view: v, key });
      }
    });
  });

  const handleVerifyPin = (e: React.FormEvent) => {
    e.preventDefault();
    if (pinInput === parentalPassword) {
      setParentalUnlocked(true);
      setPinInput('');
      setFeedback(null);
    } else {
      setFeedback({ type: 'err', text: 'Senha parental incorreta. (Padrão: 0000)' });
    }
  };

  const handleUpdatePin = (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{4,12}$/.test(newPinInput)) {
      setFeedback({ type: 'err', text: 'A nova senha deve ter de 4 a 12 dígitos numéricos.' });
      return;
    }
    onChangePassword(newPinInput);
    setNewPinInput('');
    setFeedback({ type: 'ok', text: 'Senha parental atualizada com sucesso.' });
  };

  return (
    <section
      className="h-full flex flex-col overflow-hidden bg-[#080B16]"
      aria-label="Configurações e Controle Parental"
    >
      <div className="shrink-0 px-4 sm:px-6 lg:px-8 pt-5 pb-3 border-b border-white/[0.06]">
        <h1 className="font-display text-xl sm:text-2xl font-extrabold text-[#F4F7FF] tracking-tight">
          Configurações
        </h1>
        <p className="text-xs text-[#8E9BB8] mt-0.5">
          Gerencie preferências de reprodução, catálogo, conta e Controle dos Pais.
        </p>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto sants-scroll px-4 sm:px-6 lg:px-8 py-5">
        <div className="max-w-3xl space-y-4">
          {/* Account Card */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl bg-[#11182A] border border-white/[0.08]">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-full bg-[#286BFF]/18 text-[#286BFF] flex items-center justify-center shrink-0">
                <UserIcon className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-bold text-white truncate">{userLabel}</div>
                <div className="text-xs text-[#8E9BB8] truncate">
                  {userEmail || 'Perfil local neste dispositivo'} · {userProvider}
                </div>
              </div>
            </div>
            {isCloudConnected ? (
              <button
                type="button"
                onClick={onSignOut}
                className="px-4 py-2 rounded-xl bg-[#17213B] hover:bg-[#286BFF] text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors shrink-0 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sair da conta</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenAuthModal}
                className="px-4 py-2 rounded-xl bg-[#286BFF] hover:bg-[#3A7BFF] text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors shrink-0 cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Conectar conta</span>
              </button>
            )}
          </div>

          {/* Playback Toggle */}
          <div className="flex items-center justify-between gap-4 p-4 rounded-2xl bg-[#11182A] border border-white/[0.08]">
            <div>
              <div className="text-sm font-semibold text-white">Abrir último canal ao iniciar</div>
              <div className="text-xs text-[#8E9BB8] mt-0.5">
                Sintoniza o último canal assistido automaticamente ao abrir a SantsTV.
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={autoOpenLastChannel}
              onClick={() => onToggleAutoOpenLastChannel(!autoOpenLastChannel)}
              className={`w-12 h-7 rounded-full transition-colors p-1 shrink-0 cursor-pointer ${
                autoOpenLastChannel ? 'bg-[#286BFF]' : 'bg-white/15'
              }`}
            >
              <span
                className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                  autoOpenLastChannel ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {/* Addons & Lists */}
          <div className="flex items-center justify-between gap-4 p-4 rounded-2xl bg-[#11182A] border border-white/[0.08]">
            <div>
              <div className="text-sm font-semibold text-white">Addons e Listas (SantsTV, Stremio e Kodi)</div>
              <div className="text-xs text-[#8E9BB8] mt-0.5">
                Configure as listas de canais/VOD e gerencie addons do Stremio e Kodi.
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenAddons}
              className="px-4 py-2 rounded-xl bg-[#286BFF] hover:bg-[#3A7BFF] text-white text-xs font-semibold flex items-center gap-1.5 transition-colors shrink-0 cursor-pointer"
            >
              <Blocks className="w-3.5 h-3.5" />
              <span>Abrir Addons</span>
            </button>
          </div>

          {/* Reload Catalog */}
          <div className="flex items-center justify-between gap-4 p-4 rounded-2xl bg-[#11182A] border border-white/[0.08]">
            <div>
              <div className="text-sm font-semibold text-white">Atualizar Catálogo e Grade EPG</div>
              <div className="text-xs text-[#8E9BB8] mt-0.5">
                Recarrega canais ao vivo, filmes, séries e horários de programação.
              </div>
            </div>
            <button
              type="button"
              onClick={onReloadAll}
              className="px-4 py-2 rounded-xl bg-[#17213B] hover:bg-[#286BFF] text-white text-xs font-semibold flex items-center gap-1.5 transition-colors shrink-0 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Atualizar</span>
            </button>
          </div>

          {/* Servidores */}
          <div className="p-5 rounded-2xl bg-[#11182A] border border-white/[0.08]">
            <div className="flex items-center gap-2.5 mb-1">
              <Server className="w-5 h-5 text-[#16D9C0]" />
              <h2 className="font-display text-base font-bold text-white">
                Servidores ({servers.length})
              </h2>
            </div>
            <p className="text-xs text-[#8E9BB8] mb-4">
              Escolha de quais servidores o app pode tocar — um por um, todos ou só uma
              parte. Só as fontes dos servidores ativos são usadas, em canais, filmes e
              episódios de séries. Um servidor novo do catálogo entra sempre ativo.
            </p>

            {servers.length === 0 ? (
              <p className="text-xs text-[#8E9BB8]">
                Nenhum servidor carregado ainda. Carregue o catálogo primeiro.
              </p>
            ) : (
              <>
                {disabledServers.size >= servers.length && (
                  <div className="mb-3 px-3.5 py-2.5 rounded-xl text-xs font-medium border bg-amber-500/15 border-amber-500/40 text-amber-200">
                    Todos os servidores estão desligados — nada vai tocar até ativar pelo
                    menos um.
                  </div>
                )}
                <div className="flex flex-wrap gap-2 mb-3">
                  <button
                    type="button"
                    onClick={onEnableAllServers}
                    className="px-3.5 py-2 rounded-xl bg-[#286BFF] hover:bg-[#3A7BFF] text-white text-xs font-semibold transition-colors cursor-pointer"
                  >
                    Usar todos
                  </button>
                  <button
                    type="button"
                    onClick={onDisableAllServers}
                    className="px-3.5 py-2 rounded-xl bg-[#17213B] hover:bg-[#212F54] text-white text-xs font-semibold transition-colors cursor-pointer"
                  >
                    Usar nenhum
                  </button>
                </div>
                <div className="max-h-64 overflow-y-auto sants-scroll divide-y divide-white/[0.06] pr-1">
                  {servers.map((server) => {
                    const enabled = !disabledServers.has(server.key);
                    return (
                      <div key={server.key} className="flex items-center justify-between gap-3 py-2.5">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-white truncate">
                            {server.key}
                          </div>
                          <div className="text-[11px] text-[#8E9BB8] truncate">
                            {server.host} · {server.channels}{' '}
                            {server.channels === 1 ? 'canal' : 'canais'} · {server.sources}{' '}
                            {server.sources === 1 ? 'fonte' : 'fontes'} ·{' '}
                            {enabled ? 'Ativo' : 'Desligado'}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => onEnableOnlyServer(server.key)}
                            className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-[#C8D2EA] text-xs font-semibold transition-colors cursor-pointer"
                          >
                            Só este
                          </button>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={enabled}
                            aria-label={`Servidor ${server.key}`}
                            onClick={() => onToggleServer(server.key)}
                            className={`w-12 h-7 rounded-full transition-colors p-1 shrink-0 cursor-pointer ${
                              enabled ? 'bg-[#286BFF]' : 'bg-white/15'
                            }`}
                          >
                            <span
                              className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                                enabled ? 'translate-x-5' : 'translate-x-0'
                              }`}
                            />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>

          {/* Standalone Export */}
          {typeof window !== 'undefined' &&
            !['file:', 'content:', 'capacitor:', 'about:'].includes(window.location.protocol) && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl bg-[#11182A] border border-white/[0.08]">
                <div>
                  <div className="text-sm font-semibold text-white">Arquivo HTML Offline (APK / TV)</div>
                  <div className="text-xs text-[#8E9BB8] mt-0.5">
                    Baixe ou copie o pacote único SantsTV.html para rodar em qualquer dispositivo.
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleCopyFullHtml}
                    disabled={htmlCopyState === 'copying'}
                    className="px-3.5 py-2 rounded-xl bg-[#17213B] hover:bg-[#212F54] text-white text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {htmlCopyState === 'copied' ? (
                      <Check className="w-3.5 h-3.5 text-[#16D9C0]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {htmlCopyState === 'copying'
                        ? 'Copiando...'
                        : htmlCopyState === 'copied'
                          ? 'Copiado!'
                          : htmlCopyState === 'error'
                            ? 'Falhou'
                            : 'Copiar HTML'}
                    </span>
                  </button>
                  <a
                    href="/SantsTV.html"
                    download="SantsTV.html"
                    onClick={handleDownloadFullHtml}
                    className="px-4 py-2 rounded-xl bg-[#286BFF] hover:bg-[#3A7BFF] text-white text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Baixar HTML</span>
                  </a>
                </div>
              </div>
            )}

          {/* Parental Control Section */}
          <div
            ref={parentalSectionRef}
            className="p-5 rounded-2xl bg-[#11182A] border border-white/[0.08]"
          >
            <div className="flex items-center gap-2.5 mb-2">
              <Shield className="w-5 h-5 text-[#16D9C0]" />
              <h2 className="font-display text-base font-bold text-white">Controle dos Pais</h2>
            </div>

            {feedback && (
              <div
                className={`mb-4 px-3.5 py-2.5 rounded-xl text-xs font-medium border ${
                  feedback.type === 'err'
                    ? 'bg-rose-500/15 border-rose-500/40 text-rose-200'
                    : 'bg-[#16D9C0]/15 border-[#16D9C0]/40 text-[#16D9C0]'
                }`}
              >
                {feedback.text}
              </div>
            )}

            {!parentalUnlocked ? (
              <form onSubmit={handleVerifyPin} className="mt-2">
                <p className="text-xs text-[#8E9BB8] mb-3">
                  Digite a senha parental (padrão{' '}
                  <span className="text-white font-semibold tabular-nums">0000</span>) para
                  gerenciar bloqueios de categorias e canais.
                </p>
                <div className="flex items-center gap-2">
                  <input
                    type="password"
                    inputMode="numeric"
                    value={pinInput}
                    onChange={(e) => setPinInput(e.target.value)}
                    placeholder="Senha parental"
                    aria-label="Senha parental"
                    className="flex-1 h-10 px-3.5 rounded-xl bg-[#080B16] border border-white/15 text-sm text-white outline-none focus:border-[#286BFF]"
                  />
                  <button
                    type="submit"
                    className="h-10 px-5 rounded-xl bg-[#286BFF] hover:bg-[#3A7BFF] text-white text-xs font-semibold cursor-pointer"
                  >
                    Acessar
                  </button>
                </div>
              </form>
            ) : (
              <div className="mt-3 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                  <form onSubmit={handleUpdatePin} className="flex items-center gap-2 flex-1">
                    <input
                      type="password"
                      inputMode="numeric"
                      value={newPinInput}
                      onChange={(e) => setNewPinInput(e.target.value)}
                      placeholder="Nova senha (4-12 dígitos)"
                      aria-label="Nova senha parental"
                      className="flex-1 h-9 px-3 rounded-xl bg-[#080B16] border border-white/15 text-xs text-white outline-none focus:border-[#286BFF]"
                    />
                    <button
                      type="submit"
                      className="h-9 px-3.5 rounded-xl bg-[#17213B] hover:bg-[#286BFF] text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Trocar senha
                    </button>
                  </form>

                  <button
                    type="button"
                    onClick={() => {
                      onLockAllAdult();
                      setFeedback({ type: 'ok', text: 'Todas as categorias foram bloqueadas.' });
                    }}
                    className="h-9 px-3.5 rounded-xl bg-[#286BFF]/20 hover:bg-[#286BFF] border border-[#286BFF]/40 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Bloquear todas categorias
                  </button>
                </div>

                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#8E9BB8] mb-2">
                    Categorias ({allCategories.length})
                  </h3>
                  <div className="max-h-52 overflow-y-auto sants-scroll divide-y divide-white/[0.06] pr-1">
                    {allCategories.length === 0 ? (
                      <p className="text-xs text-[#8E9BB8] py-3">Nenhuma categoria carregada ainda.</p>
                    ) : (
                      allCategories.map(({ view, category }) => {
                        const key = categoryKey(view, category.category_id);
                        const blocked = isCategoryBlocked(view, category, categoryPrefs);
                        const viewLabel =
                          view === 'canais' ? 'Canais' : view === 'filmes' ? 'Filmes' : 'Séries';
                        return (
                          <div key={key} className="flex items-center justify-between gap-3 py-2.5">
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-white truncate">
                                {simplifyCategoryLabel(category.category_name)}
                              </div>
                              <div className="text-[11px] text-[#8E9BB8]">
                                {viewLabel} · {blocked ? 'Bloqueada' : 'Liberada'}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => onToggleCategoryBlock(view, category)}
                              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 ${
                                blocked
                                  ? 'bg-[#286BFF] text-white'
                                  : 'bg-white/10 hover:bg-white/20 text-[#C8D2EA]'
                              }`}
                            >
                              {blocked ? (
                                <>
                                  <Unlock className="w-3.5 h-3.5" />
                                  <span>Desbloquear</span>
                                </>
                              ) : (
                                <>
                                  <Lock className="w-3.5 h-3.5" />
                                  <span>Bloquear</span>
                                </>
                              )}
                            </button>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>

                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#8E9BB8] mb-2">
                    Itens Bloqueados ({blockedCatalogList.length})
                  </h3>
                  {blockedCatalogList.length === 0 ? (
                    <p className="text-xs text-[#8E9BB8]">Nenhum item individual bloqueado.</p>
                  ) : (
                    <div className="max-h-36 overflow-y-auto sants-scroll divide-y divide-white/[0.06] pr-1">
                      {blockedCatalogList.map(({ item, key }) => (
                        <div key={key} className="flex items-center justify-between gap-3 py-2">
                          <span className="text-xs text-white truncate">{itemName(item)}</span>
                          <button
                            type="button"
                            onClick={() => onUnblockItem(key)}
                            className="px-3 py-1 rounded-lg bg-white/10 hover:bg-[#286BFF] text-white text-xs font-semibold transition-colors cursor-pointer shrink-0"
                          >
                            Desbloquear
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
