import React from 'react';
import {
  Blocks,
  Clock,
  Film,
  Heart,
  Home,
  Search,
  Settings,
  Trophy,
  Tv,
  Tv2,
  User as UserIcon,
} from 'lucide-react';
import type { NavView } from '../types/media';
import { SantsLogo } from './SantsLogo';

interface HeaderNavProps {
  activeView: NavView;
  userLabel: string;
  onSelectView: (view: NavView) => void;
}

const PRIMARY_NAV: Array<{ view: NavView; label: string; icon: React.ReactNode }> = [
  { view: 'inicio', label: 'Início', icon: <Home className="w-[18px] h-[18px]" /> },
  { view: 'canais', label: 'Ao vivo', icon: <Tv className="w-[18px] h-[18px]" /> },
  { view: 'filmes', label: 'Filmes', icon: <Film className="w-[18px] h-[18px]" /> },
  { view: 'series', label: 'Séries', icon: <Tv2 className="w-[18px] h-[18px]" /> },
  { view: 'esportes', label: 'Esportes', icon: <Trophy className="w-[18px] h-[18px]" /> },
  { view: 'favoritos', label: 'Minha lista', icon: <Heart className="w-[18px] h-[18px]" /> },
  { view: 'historico', label: 'Histórico', icon: <Clock className="w-[18px] h-[18px]" /> },
  { view: 'search', label: 'Pesquisar', icon: <Search className="w-[18px] h-[18px]" /> },
  { view: 'addons', label: 'Addons', icon: <Blocks className="w-[18px] h-[18px]" /> },
  { view: 'perfil', label: 'Perfil', icon: <UserIcon className="w-[18px] h-[18px]" /> },
];

const MOBILE_BOTTOM_NAV: Array<{ view: NavView; label: string; icon: React.ReactNode }> = [
  { view: 'inicio', label: 'Início', icon: <Home className="w-[18px] h-[18px]" /> },
  { view: 'canais', label: 'Ao vivo', icon: <Tv className="w-[18px] h-[18px]" /> },
  { view: 'filmes', label: 'Filmes', icon: <Film className="w-[18px] h-[18px]" /> },
  { view: 'series', label: 'Séries', icon: <Tv2 className="w-[18px] h-[18px]" /> },
  { view: 'esportes', label: 'Esportes', icon: <Trophy className="w-[18px] h-[18px]" /> },
];

export const HeaderNav: React.FC<HeaderNavProps> = ({
  activeView,
  userLabel,
  onSelectView,
}) => {
  return (
    <>
      {/* Desktop / Smart TV Static Sidebar (#0A0F1F) */}
      <aside className="hidden md:flex w-52 lg:w-56 shrink-0 h-full bg-[#0A0F1F] border-r border-white/[0.06] flex-col select-none">
        {/* Brand Header */}
        <div className="h-16 px-5 flex items-center shrink-0">
          <button
            type="button"
            onClick={() => onSelectView('inicio')}
            className="flex items-center gap-2 focus-visible:rounded-xl px-1 py-1 cursor-pointer group"
            aria-label="SantsTV Início"
          >
            <SantsLogo size="sm" />
          </button>
        </div>

        {/* Scrollable Primary Nav */}
        <nav
          className="flex-1 min-h-0 px-3 py-2 space-y-1 overflow-y-auto sants-scroll"
          aria-label="Navegação principal"
        >
          {PRIMARY_NAV.map((item) => {
            const isActive = activeView === item.view;
            return (
              <button
                key={item.view}
                type="button"
                onClick={() => onSelectView(item.view)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-[13.5px] font-semibold transition-all cursor-pointer whitespace-nowrap ${
                  isActive
                    ? 'bg-[#286BFF] text-white shadow-[0_6px_20px_rgba(40,107,255,0.35)]'
                    : 'text-[#8E9BB8] hover:text-[#F4F7FF] hover:bg-white/[0.05]'
                }`}
                aria-current={isActive ? 'page' : undefined}
              >
                <span className={isActive ? 'text-white' : 'text-[#8E9BB8]'}>{item.icon}</span>
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Static Bottom Configurações Item */}
        <div className="p-3 border-t border-white/[0.06] shrink-0">
          <button
            type="button"
            onClick={() => onSelectView('configuracoes')}
            className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-[13.5px] font-semibold transition-all cursor-pointer whitespace-nowrap ${
              activeView === 'configuracoes'
                ? 'bg-[#286BFF] text-white shadow-[0_6px_20px_rgba(40,107,255,0.35)]'
                : 'text-[#8E9BB8] hover:text-[#F4F7FF] hover:bg-white/[0.05]'
            }`}
            aria-current={activeView === 'configuracoes' ? 'page' : undefined}
          >
            <Settings className="w-[18px] h-[18px]" />
            <span>Configurações</span>
          </button>
        </div>
      </aside>

      {/* Mobile Compact Top Utility Bar (<= 48px, never bloats viewport) */}
      <header className="md:hidden h-12 shrink-0 px-3 bg-[#0A0F1F] border-b border-white/[0.06] flex items-center justify-between gap-2 z-30">
        <button
          type="button"
          onClick={() => onSelectView('inicio')}
          className="flex items-center cursor-pointer"
          aria-label="SantsTV Início"
        >
          <SantsLogo size="sm" />
        </button>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onSelectView('search')}
            aria-label="Pesquisar"
            className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
              activeView === 'search'
                ? 'bg-[#286BFF] text-white'
                : 'bg-[#11182A] text-[#8E9BB8] hover:text-white'
            }`}
          >
            <Search className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onSelectView('favoritos')}
            aria-label="Minha lista"
            className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
              activeView === 'favoritos'
                ? 'bg-[#286BFF] text-white'
                : 'bg-[#11182A] text-[#8E9BB8] hover:text-white'
            }`}
          >
            <Heart className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onSelectView('historico')}
            aria-label="Histórico"
            className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
              activeView === 'historico'
                ? 'bg-[#286BFF] text-white'
                : 'bg-[#11182A] text-[#8E9BB8] hover:text-white'
            }`}
          >
            <Clock className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onSelectView('addons')}
            aria-label="Addons"
            className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
              activeView === 'addons'
                ? 'bg-[#286BFF] text-white'
                : 'bg-[#11182A] text-[#8E9BB8] hover:text-white'
            }`}
          >
            <Blocks className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onSelectView('perfil')}
            aria-label={`Perfil (${userLabel})`}
            className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
              activeView === 'perfil' || activeView === 'configuracoes'
                ? 'bg-[#286BFF] text-white'
                : 'bg-[#11182A] text-[#8E9BB8] hover:text-white'
            }`}
          >
            <UserIcon className="w-4 h-4" />
          </button>
        </div>
      </header>
    </>
  );
};

export const MobileBottomNav: React.FC<{
  activeView: NavView;
  onSelectView: (view: NavView) => void;
}> = ({ activeView, onSelectView }) => (
  <nav
    className="md:hidden h-14 shrink-0 bg-[#0A0F1F]/95 border-t border-white/[0.08] grid grid-cols-5 items-center px-1 z-30"
    aria-label="Navegação móvel"
  >
    {MOBILE_BOTTOM_NAV.map((item) => {
      const isActive = activeView === item.view;
      return (
        <button
          key={item.view}
          type="button"
          onClick={() => onSelectView(item.view)}
          className={`flex flex-col items-center justify-center gap-0.5 h-full rounded-lg transition-colors cursor-pointer ${
            isActive ? 'text-[#286BFF]' : 'text-[#8E9BB8] hover:text-white'
          }`}
          aria-current={isActive ? 'page' : undefined}
        >
          {item.icon}
          <span className="text-[10px] font-semibold leading-none whitespace-nowrap">
            {item.label}
          </span>
        </button>
      );
    })}
  </nav>
);
