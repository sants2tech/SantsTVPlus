import React, { useState } from 'react';
import {
  Check,
  ChevronRight,
  Clock,
  Heart,
  Info,
  LogIn,
  LogOut,
  Shield,
  SlidersHorizontal,
  User as UserIcon,
  X,
} from 'lucide-react';
import type { NavView } from '../types/media';
import { SantsLogo } from './SantsLogo';

interface ProfileViewProps {
  userLabel: string;
  userEmail: string;
  isCloudConnected: boolean;
  favoritesCount: number;
  historyCount: number;
  parentalActive: boolean;
  onUpdateDisplayName: (nextName: string) => void;
  onNavigate: (view: NavView, settingsFocus?: 'general' | 'parental') => void;
  onOpenAuthModal: () => void;
  onSignOut: () => void;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  userLabel,
  userEmail,
  isCloudConnected,
  favoritesCount,
  historyCount,
  parentalActive,
  onUpdateDisplayName,
  onNavigate,
  onOpenAuthModal,
  onSignOut,
}) => {
  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState(userLabel);
  const [showAbout, setShowAbout] = useState(false);

  const handleSaveName = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = draftName.trim();
    if (cleaned) {
      onUpdateDisplayName(cleaned.slice(0, 80));
    }
    setEditing(false);
  };

  return (
    <section
      className="h-full flex flex-col overflow-hidden bg-[#080B16]"
      aria-label="Perfil SantsTV"
    >
      {/* Header */}
      <div className="shrink-0 px-4 sm:px-6 lg:px-8 pt-5 pb-3 border-b border-white/[0.06]">
        <h1 className="font-display text-xl sm:text-2xl font-extrabold text-[#F4F7FF] tracking-tight">
          Perfil
        </h1>
        <p className="text-xs text-[#8E9BB8] mt-0.5">Sua conta, suas preferências.</p>
      </div>

      {/* Scrollable Body matching bottom-right PNG screen */}
      <div className="flex-1 min-h-0 overflow-y-auto sants-scroll px-4 sm:px-6 lg:px-8 py-6">
        <div className="max-w-5xl mx-auto space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-[300px_1fr] gap-5">
            {/* Left Identity Card */}
            <div className="rounded-2xl bg-[#11182A] border border-white/[0.08] p-6 flex flex-col items-center justify-center text-center">
              <div className="w-24 h-24 rounded-full bg-[#286BFF]/12 border-2 border-[#286BFF] text-[#286BFF] flex items-center justify-center shadow-[0_0_28px_rgba(40,107,255,0.28)] mb-4">
                <UserIcon className="w-11 h-11" />
              </div>

              {editing ? (
                <form onSubmit={handleSaveName} className="w-full space-y-2.5 mb-2">
                  <input
                    type="text"
                    autoFocus
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    placeholder="Seu nome"
                    aria-label="Nome do perfil"
                    className="w-full h-9 px-3 rounded-lg bg-[#080B16] border border-[#286BFF] text-sm text-white text-center outline-none"
                  />
                  <div className="flex items-center justify-center gap-2">
                    <button
                      type="submit"
                      className="h-8 px-3.5 rounded-lg bg-[#286BFF] hover:bg-[#3A7BFF] text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Salvar</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDraftName(userLabel);
                        setEditing(false);
                      }}
                      className="h-8 px-3 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>Cancelar</span>
                    </button>
                  </div>
                </form>
              ) : (
                <>
                  <h2 className="font-display text-lg sm:text-xl font-bold text-[#F4F7FF] truncate max-w-full">
                    {userLabel}
                  </h2>
                  <p className="text-xs text-[#8E9BB8] mt-1 truncate max-w-full">
                    {userEmail || 'Salvo localmente neste dispositivo'}
                  </p>

                  <div className="mt-5 flex flex-col gap-2 w-full max-w-[200px]">
                    <button
                      type="button"
                      onClick={() => {
                        setDraftName(userLabel);
                        setEditing(true);
                      }}
                      className="w-full h-9 px-4 rounded-xl bg-[#286BFF] hover:bg-[#3A7BFF] text-white text-xs font-semibold shadow-[0_6px_18px_rgba(40,107,255,0.35)] transition-colors cursor-pointer"
                    >
                      Editar perfil
                    </button>

                    {!isCloudConnected && (
                      <button
                        type="button"
                        onClick={onOpenAuthModal}
                        className="w-full h-9 px-4 rounded-xl bg-[#17213B] hover:bg-[#1F2C4D] border border-white/[0.1] text-[#F4F7FF] text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <LogIn className="w-3.5 h-3.5 text-[#16D9C0]" />
                        <span>Conectar conta</span>
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>

            {/* Right Interactive Rows Card */}
            <div className="rounded-2xl bg-[#11182A] border border-white/[0.08] divide-y divide-white/[0.06] overflow-hidden flex flex-col justify-center">
              <button
                type="button"
                onClick={() => onNavigate('favoritos')}
                className="w-full px-5 py-4 flex items-center justify-between gap-4 hover:bg-white/[0.03] transition-colors cursor-pointer text-left"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <Heart className="w-5 h-5 text-[#8E9BB8] shrink-0" />
                  <span className="text-sm font-semibold text-[#F4F7FF]">Minha lista</span>
                </div>
                <div className="flex items-center gap-2 text-xs font-medium text-[#8E9BB8] tabular-nums shrink-0">
                  <span>
                    {favoritesCount} {favoritesCount === 1 ? 'item' : 'itens'}
                  </span>
                  <ChevronRight className="w-4 h-4" />
                </div>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('historico')}
                className="w-full px-5 py-4 flex items-center justify-between gap-4 hover:bg-white/[0.03] transition-colors cursor-pointer text-left"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <Clock className="w-5 h-5 text-[#8E9BB8] shrink-0" />
                  <span className="text-sm font-semibold text-[#F4F7FF]">Histórico</span>
                </div>
                <div className="flex items-center gap-2 text-xs font-medium text-[#8E9BB8] tabular-nums shrink-0">
                  <span>
                    {historyCount} {historyCount === 1 ? 'item' : 'itens'}
                  </span>
                  <ChevronRight className="w-4 h-4" />
                </div>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('configuracoes', 'general')}
                className="w-full px-5 py-4 flex items-center justify-between gap-4 hover:bg-white/[0.03] transition-colors cursor-pointer text-left"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <SlidersHorizontal className="w-5 h-5 text-[#8E9BB8] shrink-0" />
                  <span className="text-sm font-semibold text-[#F4F7FF]">Preferências</span>
                </div>
                <div className="flex items-center gap-2 text-xs font-medium text-[#8E9BB8] shrink-0">
                  <span>Reprodução, EPG, etc.</span>
                  <ChevronRight className="w-4 h-4" />
                </div>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('configuracoes', 'parental')}
                className="w-full px-5 py-4 flex items-center justify-between gap-4 hover:bg-white/[0.03] transition-colors cursor-pointer text-left"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <Shield className="w-5 h-5 text-[#8E9BB8] shrink-0" />
                  <span className="text-sm font-semibold text-[#F4F7FF]">Controle dos Pais</span>
                </div>
                <div className="flex items-center gap-2 text-xs font-semibold shrink-0">
                  <span className={parentalActive ? 'text-[#16D9C0]' : 'text-[#8E9BB8]'}>
                    {parentalActive ? 'Ativado' : 'Desativado'}
                  </span>
                  <ChevronRight className="w-4 h-4 text-[#8E9BB8]" />
                </div>
              </button>

              <button
                type="button"
                onClick={() => setShowAbout((prev) => !prev)}
                className="w-full px-5 py-4 flex items-center justify-between gap-4 hover:bg-white/[0.03] transition-colors cursor-pointer text-left"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <Info className="w-5 h-5 text-[#8E9BB8] shrink-0" />
                  <span className="text-sm font-semibold text-[#F4F7FF]">Sobre a SantsTV</span>
                </div>
                <div className="flex items-center gap-2 text-xs font-medium text-[#8E9BB8] tabular-nums shrink-0">
                  <span>Versão 1.0.0</span>
                  <ChevronRight className="w-4 h-4" />
                </div>
              </button>
            </div>
          </div>

          {showAbout && (
            <div className="rounded-2xl bg-[#11182A] border border-[#286BFF]/30 p-4 text-xs text-[#C8D2EA] leading-relaxed">
              SantsTV Dark Neon Experience · Versão 1.0.0. Experiência de TV ao vivo estilo TiviMate,
              grade EPG em tempo real, esportes, filmes, séries e controle dos pais integrado.
            </div>
          )}

          {/* Bottom Brand + Sair Bar matching PNG */}
          <div className="rounded-2xl bg-[#11182A] border border-white/[0.08] px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <SantsLogo size="sm" showText={false} />
              <div className="text-xs sm:text-sm font-semibold text-[#F4F7FF]">
                SantsTV <span className="text-[#8E9BB8] font-normal">· Sua TV, do seu jeito.</span>
              </div>
            </div>

            {isCloudConnected ? (
              <button
                type="button"
                onClick={onSignOut}
                className="px-4 py-2 rounded-xl bg-[#17213B] hover:bg-[#286BFF] border border-white/[0.08] text-xs font-semibold text-white flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sair</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenAuthModal}
                className="px-4 py-2 rounded-xl bg-[#17213B] hover:bg-[#286BFF] border border-white/[0.08] text-xs font-semibold text-white flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Entrar</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
