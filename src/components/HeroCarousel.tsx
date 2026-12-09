import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Info, Play, Plus, Tv } from 'lucide-react';
import type { MediaItem, MediaKind } from '../types/media';
import { itemId, itemImg, itemName } from '../utils/catalog';
import { useEnrichedItems } from '../utils/posterCache';

interface HeroSlide {
  item: MediaItem;
  view: 'filmes' | 'series';
}

interface HeroCarouselProps {
  slides: HeroSlide[];
  favoriteIds: string[];
  lastChannel: { id: string; name: string } | null;
  onOpenDetail: (item: MediaItem, view: MediaKind) => void;
  onPlayNow: (item: MediaItem, view: MediaKind) => void;
  onToggleFavorite: (item: MediaItem, view: MediaKind) => void;
  onPlayLastChannel: () => void;
}

export const HeroCarousel: React.FC<HeroCarouselProps> = ({
  slides: slidesProp,
  favoriteIds,
  lastChannel,
  onOpenDetail,
  onPlayNow,
  onToggleFavorite,
  onPlayLastChannel,
}) => {
  const [activeIndex, setActiveIndex] = useState(0);
  const [imgFailed, setImgFailed] = useState(false);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  // Posters dos destaques (só estes, via /api/poster). O `item` de cada
  // slide passa a trazer `cover` quando o poster resolve.
  const slideItems = useMemo(() => slidesProp.map((s) => s.item), [slidesProp]);
  const enrichedSlideItems = useEnrichedItems(slideItems, 'filmes');
  const slides = useMemo(
    () => slidesProp.map((s, i) => ({ ...s, item: enrichedSlideItems[i] || s.item })),
    [slidesProp, enrichedSlideItems]
  );

  useEffect(() => {
    if (slides.length <= 1) return;
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % slides.length);
    }, 9000);
    return () => window.clearInterval(timer);
  }, [slides.length]);

  useEffect(() => {
    if (activeIndex >= slides.length) setActiveIndex(0);
  }, [slides.length, activeIndex]);

  const currentSlide = slides[activeIndex] || slides[0];
  const currentImgUrl = currentSlide ? itemImg(currentSlide.item) : '';

  useEffect(() => {
    setImgFailed(false);
  }, [currentImgUrl]);

  if (!slides.length || !currentSlide) return null;

  const { item, view } = currentSlide;
  const id = itemId(item);
  const title = itemName(item);
  const image = currentImgUrl;
  const isFav = favoriteIds.includes(id);
  const year = item.releasedate || item.releaseDate || item.year || '';
  const rating = item.rating ? String(item.rating) : '';
  const genre = item.genre || (item.genres || []).slice(0, 3).join(', ');
  const summary =
    String(item.plot || item.description || item.overview || '').replace(/\s+/g, ' ').trim() ||
    'Assista em alta definição na SantsTV quando e onde quiser.';

  return (
    <section
      className="relative w-full min-h-[290px] sm:min-h-[340px] lg:min-h-[380px] rounded-2xl overflow-hidden bg-[#11182A] border border-white/[0.08] mb-7 group"
      aria-label={`Destaque: ${title}`}
      onTouchStart={(e) => {
        if (e.touches.length === 1) {
          touchStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        }
      }}
      onTouchEnd={(e) => {
        const start = touchStartRef.current;
        touchStartRef.current = null;
        if (!start || slides.length <= 1 || !e.changedTouches.length) return;
        const dx = e.changedTouches[0].clientX - start.x;
        const dy = e.changedTouches[0].clientY - start.y;
        if (Math.abs(dx) >= 45 && Math.abs(dx) > Math.abs(dy)) {
          if (dx < 0) {
            setActiveIndex((prev) => (prev + 1) % slides.length);
          } else {
            setActiveIndex((prev) => (prev - 1 + slides.length) % slides.length);
          }
        }
      }}
    >
      {/* Background Art + Dark Neon Ambient Gradient */}
      {image && !imgFailed ? (
        <div className="absolute inset-0 pointer-events-none bg-[#080B16]">
          <img
            src={image}
            alt=""
            referrerPolicy="no-referrer"
            className="absolute right-0 top-0 h-full w-full md:w-[66%] lg:w-[58%] object-cover object-[50%_20%] opacity-80 [mask-image:linear-gradient(to_right,transparent_0%,black_30%,black_100%)] transition-transform duration-700"
            onError={() => setImgFailed(true)}
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#080B16] via-[#0A0F1F]/88 via-45% to-[#080B16]/15" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#080B16] via-transparent to-[#080B16]/40" />
          <div className="absolute -left-24 -top-24 w-96 h-96 rounded-full bg-[#286BFF]/18 blur-[95px]" />
          <div className="absolute left-1/3 -bottom-24 w-80 h-80 rounded-full bg-[#8B5CFF]/15 blur-[95px]" />
        </div>
      ) : (
        <div className="absolute inset-0 bg-gradient-to-br from-[#141D38] via-[#10162B] to-[#080B16]" />
      )}

      {/* Foreground Content */}
      <div className="relative z-10 flex flex-col justify-end min-h-[290px] sm:min-h-[340px] lg:min-h-[380px] p-5 sm:p-8 lg:p-10 max-w-2xl">
        <div className="flex items-center gap-2 text-xs font-bold tracking-wider uppercase text-[#16D9C0] mb-2">
          <span>Um novo capítulo começa</span>
          <span aria-hidden="true" className="text-white/25">·</span>
          <span className="text-[#C8D2EA]">{view === 'series' ? 'Série' : 'Filme'}</span>
        </div>

        <h1 className="font-display text-2xl sm:text-4xl lg:text-[42px] font-extrabold text-[#F4F7FF] tracking-tight leading-[1.06] text-balance mb-2.5">
          {title}
        </h1>

        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs sm:text-sm text-[#8E9BB8] font-medium mb-3 tabular-nums">
          {year && <span>{String(year).slice(0, 4)}</span>}
          {rating && (
            <>
              {year && <span aria-hidden="true">·</span>}
              <span className="text-[#16D9C0] font-semibold">★ {rating}</span>
            </>
          )}
          {genre && (
            <>
              <span aria-hidden="true">·</span>
              <span className="truncate max-w-[260px] text-[#C8D2EA]">{genre}</span>
            </>
          )}
          <span aria-hidden="true">·</span>
          <span className="text-[#F4F7FF] font-semibold">HD</span>
        </div>

        <p className="text-xs sm:text-sm text-[#B8C4DF] leading-relaxed line-clamp-2 sm:line-clamp-3 mb-5 max-w-xl">
          {summary}
        </p>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            data-tv-autofocus="true"
            onClick={() => onPlayNow(item, view)}
            className="min-h-[42px] px-5 rounded-xl bg-[#286BFF] hover:bg-[#3A7BFF] text-white font-semibold text-sm flex items-center gap-2 shadow-[0_8px_24px_rgba(40,107,255,0.4)] transition-all cursor-pointer whitespace-nowrap"
          >
            <Play className="w-4 h-4 fill-current" />
            <span>Assistir agora</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenDetail(item, view)}
            className="min-h-[42px] px-4 rounded-xl bg-[#17213B]/90 hover:bg-[#212E52] border border-white/[0.14] text-[#F4F7FF] font-semibold text-sm flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Info className="w-4 h-4" />
            <span>Mais detalhes</span>
          </button>

          <button
            type="button"
            onClick={() => onToggleFavorite(item, view)}
            aria-label={isFav ? `Remover ${title} da Minha Lista` : `Adicionar ${title} à Minha Lista`}
            className={`min-h-[42px] px-3.5 rounded-xl border text-sm font-semibold flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
              isFav
                ? 'bg-[#286BFF]/20 border-[#286BFF] text-white'
                : 'bg-[#11182A]/85 hover:bg-[#17213B] border-white/[0.12] text-[#F4F7FF]'
            }`}
          >
            {isFav ? <Check className="w-4 h-4 text-[#16D9C0]" /> : <Plus className="w-4 h-4" />}
            <span className="hidden sm:inline">{isFav ? 'Na lista' : 'Minha lista'}</span>
          </button>

          {lastChannel && (
            <button
              type="button"
              onClick={onPlayLastChannel}
              className="min-h-[42px] px-3.5 rounded-xl bg-[#11182A]/90 hover:bg-[#17213B] border border-[#16D9C0]/30 text-[#F4F7FF] font-semibold text-sm flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Tv className="w-4 h-4 text-[#16D9C0]" />
              <span className="truncate max-w-[150px]">{lastChannel.name}</span>
            </button>
          )}
        </div>
      </div>

      {/* Carousel Controls & Pagination Dots */}
      {slides.length > 1 && (
        <>
          <button
            type="button"
            onClick={() => setActiveIndex((prev) => (prev - 1 + slides.length) % slides.length)}
            aria-label="Destaque anterior"
            className="hidden sm:flex absolute left-3 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-[#0A0F1F]/80 hover:bg-[#286BFF] border border-white/15 text-white items-center justify-center opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => setActiveIndex((prev) => (prev + 1) % slides.length)}
            aria-label="Próximo destaque"
            className="hidden sm:flex absolute right-3 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-[#0A0F1F]/80 hover:bg-[#286BFF] border border-white/15 text-white items-center justify-center opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer"
          >
            <ChevronRight className="w-5 h-5" />
          </button>

          <div className="absolute bottom-5 right-6 z-20 flex items-center gap-1.5">
            {slides.map((_, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setActiveIndex(idx)}
                aria-label={`Ver destaque ${idx + 1}`}
                className={`h-1.5 rounded-full transition-all cursor-pointer ${
                  idx === activeIndex
                    ? 'w-7 bg-[#286BFF] shadow-[0_0_10px_rgba(40,107,255,0.8)]'
                    : 'w-2 bg-white/30 hover:bg-white/60'
                }`}
              />
            ))}
          </div>
        </>
      )}
    </section>
  );
};
