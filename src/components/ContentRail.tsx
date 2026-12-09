import React, { useRef } from 'react';
import { ChevronLeft, ChevronRight, Lock, Play, Star, X } from 'lucide-react';
import type { EPGResult, MediaItem, MediaKind } from '../types/media';
import { itemId, itemImg, itemName } from '../utils/catalog';
import { useEnrichedItems } from '../utils/posterCache';
import { certificationBadgeClass, certificationLabel } from '../utils/tmdbCatalog';
import { elapsedProgramPercent, formatEPGTime, getCurrentAndNextEPG, programTitleText } from '../utils/epg';
import { MediaImage } from './MediaImage';

interface ContentRailProps {
  title: string;
  items: MediaItem[];
  view: MediaKind;
  variant?: 'poster' | 'channel' | 'history';
  favoriteIds: string[];
  epgByChannelId?: Record<string, EPGResult | null>;
  onSeeAll?: () => void;
  onOpenItem: (item: MediaItem, view: MediaKind) => void;
  onToggleFavorite: (item: MediaItem, view: MediaKind) => void;
  onToggleBlock: (item: MediaItem, view: MediaKind) => void;
  onRemoveHistory?: (id: string) => void;
}

export const ContentRail: React.FC<ContentRailProps> = ({
  title,
  items,
  view,
  variant = 'poster',
  favoriteIds,
  epgByChannelId = {},
  onSeeAll,
  onOpenItem,
  onToggleFavorite,
  onToggleBlock,
  onRemoveHistory,
}) => {
  const scrollerRef = useRef<HTMLDivElement>(null);
  // Posters dos filmes/séries do carrossel (só estes itens, via /api/poster).
  const enrichedItems = useEnrichedItems(items, view);

  if (!enrichedItems.length) return null;

  const scrollByAmount = (direction: -1 | 1) => {
    const el = scrollerRef.current;
    if (!el) return;
    const distance = Math.max(320, el.clientWidth * 0.78);
    el.scrollBy({ left: direction * distance, behavior: 'smooth' });
  };

  return (
    <section className="mb-7 relative group/rail">
      <div className="flex items-center justify-between gap-4 mb-3 px-0.5">
        <h2 className="font-display text-base sm:text-lg font-bold text-[#F4F7FF] tracking-tight">
          {title}
        </h2>
        {onSeeAll && (
          <button
            type="button"
            onClick={onSeeAll}
            className="text-xs font-semibold text-[#8E9BB8] hover:text-white flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <span>Ver todos</span>
            <ChevronRight className="w-4 h-4 text-[#286BFF]" />
          </button>
        )}
      </div>

      <div className="relative">
        <button
          type="button"
          tabIndex={-1}
          onClick={() => scrollByAmount(-1)}
          aria-label={`Rolar ${title} para esquerda`}
          className="hidden md:flex absolute -left-3 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-[#0A0F1F]/95 hover:bg-[#286BFF] border border-white/15 text-white items-center justify-center opacity-0 group-hover/rail:opacity-100 focus-visible:opacity-100 transition-opacity shadow-lg cursor-pointer"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>

        <div
          ref={scrollerRef}
          className="flex gap-3 sm:gap-4 overflow-x-auto no-scrollbar scroll-smooth touch-pan-x py-1 px-0.5"
        >
          {enrichedItems.map((item) => {
            const id = itemId(item);
            const name = itemName(item);
            const img = itemImg(item);
            const actualView = item._view || view;
            const isFav = favoriteIds.includes(id);

            if (variant === 'channel') {
              const epg = epgByChannelId[id];
              const { current } = getCurrentAndNextEPG(epg);
              const pct = elapsedProgramPercent(current);
              const progTitle = current ? programTitleText(current) : 'Transmissão ao vivo';
              const timeRange = current
                ? `${formatEPGTime(current.start)} – ${formatEPGTime(current.stop)}`
                : 'Ao Vivo';

              return (
                <div
                  key={`${actualView}:${id}`}
                  className="w-[218px] sm:w-[244px] shrink-0 rounded-xl bg-[#11182A] border border-white/[0.08] hover:border-[#286BFF] overflow-hidden transition-all group/card relative"
                >
                  <button
                    type="button"
                    onClick={() => onOpenItem(item, actualView)}
                    className="w-full text-left cursor-pointer block rounded-xl"
                    aria-label={`Assistir ${name}`}
                  >
                    <div className="relative h-24 bg-gradient-to-br from-[#17213B] to-[#0B1021] flex items-center justify-center p-4">
                      <MediaImage
                        src={img}
                        alt={name}
                        kind="canais"
                        className="max-h-14 max-w-[75%] object-contain drop-shadow-md group-hover/card:scale-105 transition-transform"
                        fallbackClassName="w-7 h-7 text-[#286BFF]"
                      />
                      <span className="absolute top-2.5 left-2.5 flex items-center gap-1.5 text-[10px] font-bold tracking-wider uppercase text-[#F4F7FF]">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#16D9C0]" />
                        AO VIVO
                      </span>
                    </div>
                    <div className="p-3">
                      <div className="text-sm font-bold text-[#F4F7FF] truncate">{name}</div>
                      <div className="text-xs text-[#8E9BB8] truncate mt-0.5">{progTitle}</div>
                      <div className="text-[11px] text-[#8E9BB8]/80 tabular-nums mt-1">{timeRange}</div>
                    </div>
                    <div className="h-1 w-full bg-white/[0.07]">
                      <div
                        className="h-full bg-gradient-to-r from-[#286BFF] to-[#16D9C0] transition-all"
                        style={{ width: `${pct != null ? pct : 35}%` }}
                      />
                    </div>
                  </button>
                </div>
              );
            }

            if (variant === 'history') {
              const progressPct =
                item._duration && item._duration > 0 && item._progress
                  ? Math.min(100, Math.max(8, Math.round((item._progress / item._duration) * 100)))
                  : 28;

              return (
                <div
                  key={`${actualView}:${id}`}
                  className="w-[230px] sm:w-[258px] shrink-0 relative group/card"
                >
                  <button
                    type="button"
                    onClick={() => onOpenItem(item, actualView)}
                    className="w-full text-left rounded-xl overflow-hidden bg-[#11182A] border border-white/[0.08] hover:border-[#286BFF] transition-all cursor-pointer block"
                    aria-label={`Continuar assistindo ${name}`}
                  >
                    <div className="relative aspect-video w-full overflow-hidden bg-[#17213B] flex items-center justify-center">
                      <MediaImage
                        src={img}
                        alt={name}
                        kind={actualView}
                        className="w-full h-full object-cover group-hover/card:scale-105 transition-transform duration-300"
                        fallbackClassName="w-8 h-8 text-[#8E9BB8]"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-[#080B16]/90 via-transparent to-transparent" />
                      <div className="absolute inset-0 bg-black/35 opacity-0 group-hover/card:opacity-100 transition-opacity flex items-center justify-center">
                        <span className="w-10 h-10 rounded-full bg-[#286BFF] text-white flex items-center justify-center shadow-lg">
                          <Play className="w-4 h-4 fill-current ml-0.5" />
                        </span>
                      </div>
                      <div className="absolute bottom-0 left-0 right-0 h-1 bg-white/15">
                        <div
                          className="h-full bg-gradient-to-r from-[#286BFF] to-[#16D9C0]"
                          style={{ width: `${progressPct}%` }}
                        />
                      </div>
                    </div>
                    <div className="p-2.5">
                      <div className="text-xs sm:text-[13px] font-bold text-[#F4F7FF] truncate">
                        {name}
                      </div>
                      <div className="text-[11px] text-[#8E9BB8] truncate mt-0.5">
                        {item._resumeTitle && item._resumeTitle !== name ? item._resumeTitle : 'Continuar assistindo'}
                      </div>
                    </div>
                  </button>

                  {onRemoveHistory && (
                    <button
                      type="button"
                      data-nav-secondary="true"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemoveHistory(id);
                      }}
                      aria-label={`Remover ${name} de Continuar Assistindo`}
                      title="Remover"
                      className="touch-card-actions absolute top-2 right-2 z-10 w-7 h-7 rounded-full bg-[#080B16]/85 hover:bg-[#286BFF] text-white flex items-center justify-center opacity-0 group-hover/card:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              );
            }

            return (
              <div
                key={`${actualView}:${id}`}
                className="w-[136px] sm:w-[154px] lg:w-[164px] shrink-0 relative group/card"
              >
                <button
                  type="button"
                  onClick={() => onOpenItem(item, actualView)}
                  className="w-full text-left rounded-xl overflow-hidden bg-[#11182A] border border-white/[0.08] hover:border-[#286BFF] focus-visible:border-[#286BFF] hover:-translate-y-1 transition-all cursor-pointer block"
                  aria-label={`Abrir ${name}`}
                >
                  <div className="relative aspect-[2/3] w-full overflow-hidden flex items-center justify-center bg-[#17213B]">
                    <MediaImage
                      src={img}
                      alt={name}
                      kind={actualView}
                      className="w-full h-full object-cover group-hover/card:scale-105 transition-transform duration-300"
                      fallbackClassName="w-8 h-8 text-[#8E9BB8]"
                    />

                    <div className="absolute inset-0 bg-black/40 opacity-0 group-hover/card:opacity-100 group-focus-within/card:opacity-100 transition-opacity flex items-center justify-center pointer-events-none">
                      <span className="w-11 h-11 rounded-full bg-[#286BFF] text-white flex items-center justify-center shadow-[0_0_18px_rgba(40,107,255,0.6)]">
                        <Play className="w-5 h-5 fill-current ml-0.5" />
                      </span>
                    </div>
                  </div>

                  <div className="p-2.5">
                    <div className="text-xs sm:text-[13px] font-semibold text-[#F4F7FF] truncate">
                      {name}
                    </div>
                    <div className="text-[11px] text-[#8E9BB8] truncate mt-0.5 tabular-nums">
                      {item._certification && (
                        <span
                          className={`inline-block px-1 py-px rounded text-[10px] font-bold mr-1 align-middle ${certificationBadgeClass(item._certification)}`}
                        >
                          {certificationLabel(item._certification)}
                        </span>
                      )}
                      {item.rating ? `★ ${item.rating}` : actualView === 'series' ? 'Série' : 'Filme'}
                      {item.year ? ` · ${String(item.year).slice(0, 4)}` : ''}
                    </div>
                  </div>
                </button>

                <div className="touch-card-actions absolute top-2 right-2 z-10 flex gap-1.5 opacity-0 group-hover/card:opacity-100 focus-within:opacity-100 transition-opacity">
                  <button
                    type="button"
                    data-nav-secondary="true"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleFavorite(item, actualView);
                    }}
                    aria-label={isFav ? `Remover ${name} dos favoritos` : `Favoritar ${name}`}
                    title={isFav ? 'Remover dos favoritos' : 'Favoritar'}
                    className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                      isFav
                        ? 'bg-[#286BFF] text-white'
                        : 'bg-[#080B16]/85 hover:bg-[#286BFF] text-white'
                    }`}
                  >
                    <Star className={`w-3.5 h-3.5 ${isFav ? 'fill-current' : ''}`} />
                  </button>
                  <button
                    type="button"
                    data-nav-secondary="true"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleBlock(item, actualView);
                    }}
                    aria-label={`Bloquear ${name}`}
                    title="Bloquear (Controle dos Pais)"
                    className="w-8 h-8 rounded-full bg-[#080B16]/85 hover:bg-[#286BFF] text-white flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <Lock className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        <button
          type="button"
          tabIndex={-1}
          onClick={() => scrollByAmount(1)}
          aria-label={`Rolar ${title} para direita`}
          className="hidden md:flex absolute -right-3 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-[#0A0F1F]/95 hover:bg-[#286BFF] border border-white/15 text-white items-center justify-center opacity-0 group-hover/rail:opacity-100 focus-visible:opacity-100 transition-opacity shadow-lg cursor-pointer"
        >
          <ChevronRight className="w-5 h-5" />
        </button>
      </div>
    </section>
  );
};
