import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Lock, Play, Star } from 'lucide-react';
import type { Category, MediaItem, MediaKind } from '../types/media';
import { itemId, itemImg, itemName } from '../utils/catalog';
import { useEnrichedItems } from '../utils/posterCache';
import { certificationBadgeClass, certificationLabel } from '../utils/tmdbCatalog';
import { simplifyCategoryLabel } from '../utils/iptvFallback';
import { MediaImage } from './MediaImage';

interface MediaGridProps {
  title: string;
  subtitle?: string;
  items: MediaItem[];
  categories: Category[];
  selectedCategoryId: string | null;
  defaultView: MediaKind;
  showCategories: boolean;
  loaded: boolean;
  error: string | null;
  emptyMessage: string;
  favoriteIds: string[];
  /** Categorias TMDB (Lançamentos/género): há mais páginas no servidor. */
  hasMoreRemote?: boolean;
  loadingRemote?: boolean;
  onLoadMoreRemote?: () => void;
  onSelectCategory: (catId: string | null) => void;
  onOpenItem: (item: MediaItem, view: MediaKind) => void;
  onToggleFavorite: (item: MediaItem, view: MediaKind) => void;
  onToggleBlock: (item: MediaItem, view: MediaKind) => void;
  onRetry?: () => void;
}

export const MediaGrid: React.FC<MediaGridProps> = ({
  title,
  subtitle,
  items,
  categories,
  selectedCategoryId,
  defaultView,
  showCategories,
  loaded,
  error,
  emptyMessage,
  favoriteIds,
  hasMoreRemote,
  loadingRemote,
  onLoadMoreRemote,
  onSelectCategory,
  onOpenItem,
  onToggleFavorite,
  onToggleBlock,
  onRetry,
}) => {
  const [visibleCount, setVisibleCount] = useState(48);
  const sentinelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setVisibleCount(48);
  }, [selectedCategoryId, items.length, title]);

  const displayedItems = useMemo(() => items.slice(0, visibleCount), [items, visibleCount]);
  // Posters: os shards VOD não trazem imagem; procura-se o poster (via
  // /api/poster) só dos itens desta página, no máximo 4 em simultâneo.
  const enrichedItems = useEnrichedItems(displayedItems, defaultView);

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el) return;
    // Fim da lista local: se for uma categoria TMDB com mais páginas no
    // servidor, o sentinela pede a próxima página do TMDB em vez de parar.
    if (visibleCount >= items.length) {
      if (!hasMoreRemote || loadingRemote || !onLoadMoreRemote) return;
      const observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) onLoadMoreRemote();
        },
        { rootMargin: '400px' }
      );
      observer.observe(el);
      return () => observer.disconnect();
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleCount((prev) => Math.min(items.length, prev + 48));
        }
      },
      { rootMargin: '400px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [visibleCount, items.length, hasMoreRemote, loadingRemote, onLoadMoreRemote]);

  if (!loaded) {
    return (
      <div className="h-full flex flex-col items-center justify-center text-[#8E9BB8] p-6">
        <div className="w-8 h-8 border-2 border-white/15 border-t-[#286BFF] rounded-full animate-spin mb-3" />
        <p className="text-sm font-medium">Carregando {title.toLowerCase()}...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="h-full flex items-center justify-center p-6">
        <div className="p-6 rounded-2xl bg-[#11182A] border border-[#286BFF]/35 text-center max-w-md">
          <p className="text-white font-semibold mb-1">Não foi possível carregar {title.toLowerCase()}</p>
          <p className="text-xs text-[#8E9BB8] mb-4">{error}</p>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="px-5 py-2.5 rounded-xl bg-[#286BFF] hover:bg-[#3A7BFF] text-white text-sm font-semibold cursor-pointer"
            >
              Tentar novamente
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <section className="h-full flex flex-col overflow-hidden bg-[#080B16]">
      {/* Pinned Top Header + Genre Strip */}
      <div className="shrink-0 px-4 sm:px-6 lg:px-8 pt-5 pb-3 border-b border-white/[0.06] bg-[#080B16]">
        <div className="flex items-baseline justify-between gap-4">
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-extrabold text-[#F4F7FF] tracking-tight">
              {title}
            </h1>
            {subtitle && <p className="text-xs text-[#8E9BB8] mt-0.5">{subtitle}</p>}
          </div>
          <span className="text-xs text-[#8E9BB8] tabular-nums shrink-0">
            {items.length} {items.length === 1 ? 'título' : 'títulos'}
          </span>
        </div>

        {showCategories && categories.length > 0 && (
          <div className="relative flex items-center gap-2 pt-3">
            <div
              id="sants-genre-strip"
              className="flex-1 flex items-center gap-2 overflow-x-auto no-scrollbar pr-6 [mask-image:linear-gradient(to_right,black_calc(100%-28px),transparent)]"
            >
              <button
                type="button"
                onClick={() => onSelectCategory(null)}
                className={`px-4 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${
                  selectedCategoryId === null
                    ? 'bg-[#286BFF] border-[#286BFF] text-white shadow-[0_4px_14px_rgba(40,107,255,0.35)]'
                    : 'bg-[#11182A] border-white/[0.07] text-[#8E9BB8] hover:text-white hover:border-white/20'
                }`}
              >
                Todos
              </button>
              {categories.map((cat) => {
                const active = String(selectedCategoryId) === String(cat.category_id);
                const label = simplifyCategoryLabel(cat.category_name);
                return (
                  <button
                    key={cat.category_id}
                    type="button"
                    onClick={() => onSelectCategory(String(cat.category_id))}
                    className={`px-4 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#286BFF] border-[#286BFF] text-white shadow-[0_4px_14px_rgba(40,107,255,0.35)]'
                        : 'bg-[#11182A] border-white/[0.07] text-[#8E9BB8] hover:text-white hover:border-white/20'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              aria-label="Rolar gêneros para a direita"
              onClick={() => {
                const strip = document.getElementById('sants-genre-strip');
                strip?.scrollBy({ left: 260, behavior: 'smooth' });
              }}
              className="shrink-0 w-7 h-7 rounded-lg bg-[#11182A] hover:bg-[#17213B] border border-white/[0.08] text-[#8E9BB8] hover:text-white flex items-center justify-center cursor-pointer"
            >
              ›
            </button>
          </div>
        )}
      </div>

      {/* Scrollable Internal Poster Grid */}
      <div className="flex-1 min-h-0 overflow-y-auto sants-scroll px-4 sm:px-6 lg:px-8 py-5">
        {!enrichedItems.length ? (
          <div className="py-16 px-4 text-center rounded-2xl bg-[#11182A] border border-white/[0.07] text-[#8E9BB8] text-sm">
            {emptyMessage}
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7 gap-3.5 sm:gap-4">
            {enrichedItems.map((item) => {
              const id = itemId(item);
              const name = itemName(item);
              const img = itemImg(item);
              const view = item._view || defaultView;
              const isFav = favoriteIds.includes(id);

              return (
                <div key={`${view}:${id}`} className="relative group">
                  <button
                    type="button"
                    onClick={() => onOpenItem(item, view)}
                    className="w-full text-left rounded-xl overflow-hidden bg-[#11182A] border border-white/[0.08] hover:border-[#286BFF] focus-visible:border-[#286BFF] hover:-translate-y-1 transition-all cursor-pointer block"
                    aria-label={`Abrir ${name}`}
                  >
                    <div
                      className={`relative aspect-[2/3] w-full overflow-hidden flex items-center justify-center ${
                        view === 'canais'
                          ? 'bg-gradient-to-br from-[#17213B] to-[#0B1021] p-4'
                          : 'bg-[#17213B]'
                      }`}
                    >
                      <MediaImage
                        src={img}
                        alt={name}
                        kind={view}
                        className={`w-full h-full ${
                          view === 'canais' ? 'object-contain' : 'object-cover'
                        } group-hover:scale-105 transition-transform duration-300`}
                        fallbackClassName="w-8 h-8 text-[#8E9BB8]"
                      />

                      <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity flex items-center justify-center pointer-events-none">
                        <span className="w-11 h-11 rounded-full bg-[#286BFF] text-white flex items-center justify-center shadow-[0_0_20px_rgba(40,107,255,0.65)]">
                          <Play className="w-5 h-5 fill-current ml-0.5" />
                        </span>
                      </div>
                    </div>

                    <div className="p-2.5">
                      <div className="text-xs sm:text-[13px] font-semibold text-[#F4F7FF] truncate">
                        {name}
                      </div>
                      <div className="text-[11px] text-[#8E9BB8] truncate mt-0.5 tabular-nums">
                        {item._certification && view !== 'canais' && (
                          <span
                            className={`inline-block px-1 py-px rounded text-[10px] font-bold mr-1 align-middle ${certificationBadgeClass(item._certification)}`}
                          >
                            {certificationLabel(item._certification)}
                          </span>
                        )}
                        {view === 'canais'
                          ? 'Ao vivo'
                          : `${item.rating ? `★ ${item.rating}` : view === 'series' ? 'Série' : 'Filme'}${
                              item.year ? ` · ${String(item.year).slice(0, 4)}` : ''
                            }`}
                      </div>
                    </div>
                  </button>

                  <div className="touch-card-actions absolute top-2 right-2 z-10 flex gap-1.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                    <button
                      type="button"
                      data-nav-secondary="true"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleFavorite(item, view);
                      }}
                      aria-label={isFav ? `Remover ${name} dos favoritos` : `Favoritar ${name}`}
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
                        onToggleBlock(item, view);
                      }}
                      aria-label={`Bloquear ${name}`}
                      className="w-8 h-8 rounded-full bg-[#080B16]/85 hover:bg-[#286BFF] text-white flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <Lock className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {visibleCount < items.length && (
          <div ref={sentinelRef} className="py-6 text-center">
            <button
              type="button"
              onClick={() => setVisibleCount((prev) => Math.min(items.length, prev + 48))}
              className="px-5 py-2 rounded-xl bg-[#11182A] hover:bg-[#286BFF] border border-white/10 text-xs font-semibold text-white transition-colors cursor-pointer"
            >
              Carregar mais ({items.length - visibleCount} restantes)
            </button>
          </div>
        )}

        {visibleCount >= items.length && hasMoreRemote && (
          <div ref={sentinelRef} className="py-6 text-center">
            <button
              type="button"
              disabled={loadingRemote}
              onClick={() => onLoadMoreRemote?.()}
              className="px-5 py-2 rounded-xl bg-[#11182A] hover:bg-[#286BFF] border border-white/10 text-xs font-semibold text-white transition-colors cursor-pointer disabled:opacity-60"
            >
              {loadingRemote ? 'A carregar…' : 'Carregar mais desta categoria'}
            </button>
          </div>
        )}
        {visibleCount >= items.length && !hasMoreRemote && <div ref={sentinelRef} />}
      </div>
    </section>
  );
};
