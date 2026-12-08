import React, { useMemo, useState } from 'react';
import { ChevronRight, Play, Trophy } from 'lucide-react';
import type { Category, MediaItem } from '../types/media';
import { itemId, itemImg, itemMatchesCategory, itemName } from '../utils/catalog';
import { formatEPGTime } from '../utils/epg';
import { classifySportModality, SPORT_MODALITIES, type SportModality } from '../utils/iptvFallback';
import { MediaImage } from './MediaImage';

interface SportsViewProps {
  liveEvents: MediaItem[];
  channels: MediaItem[];
  channelCategories: Category[];
  activeChannelId: string | null;
  onPlayEvent: (ev: MediaItem) => void;
  onPlayChannel: (ch: MediaItem) => void;
}

export const SportsView: React.FC<SportsViewProps> = ({
  liveEvents,
  channels,
  channelCategories,
  activeChannelId,
  onPlayEvent,
  onPlayChannel,
}) => {
  const [modality, setModality] = useState<SportModality>('Todos');

  const sportsChannelCatIds = useMemo(
    () =>
      new Set(
        channelCategories
          .filter((c) => /esport|sport|futebol|ppv|combate|premiere/i.test(c.category_name))
          .map((c) => String(c.category_id))
      ),
    [channelCategories]
  );

  const sportsChannels = useMemo(
    () =>
      channels.filter((ch) => {
        if (sportsChannelCatIds.size > 0) {
          for (const cid of sportsChannelCatIds) {
            if (itemMatchesCategory(ch, cid)) return true;
          }
        }
        return /sport|espn|combate|premiere|caz[eé]|band\s*sports|fox\s*sports|tnt/i.test(
          `${itemName(ch)} ${ch.category_name || ''}`
        );
      }),
    [channels, sportsChannelCatIds]
  );

  const filteredEvents = useMemo(() => {
    if (modality === 'Todos') return liveEvents;
    return liveEvents.filter((ev) => classifySportModality(ev) === modality);
  }, [liveEvents, modality]);

  const filteredChannels = useMemo(() => {
    if (modality === 'Todos') return sportsChannels;
    const matched = sportsChannels.filter((ch) => classifySportModality(ch) === modality);
    return matched.length ? matched : sportsChannels;
  }, [sportsChannels, modality]);

  const featuredEvent = filteredEvents[0] || liveEvents[0] || null;
  const upcomingEvents = (filteredEvents.length > 1 ? filteredEvents.slice(1) : filteredEvents).slice(
    0,
    8
  );

  return (
    <section
      className="h-full flex flex-col overflow-hidden bg-[#080B16]"
      aria-label="Esportes ao Vivo"
    >
      {/* Pinned Top Modality Bar */}
      <div className="shrink-0 px-4 sm:px-6 lg:px-8 pt-5 pb-3 border-b border-white/[0.06] bg-[#080B16]">
        <div className="flex items-baseline justify-between gap-4 mb-3">
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-extrabold text-[#F4F7FF] tracking-tight">
              Esportes
            </h1>
            <p className="text-xs text-[#8E9BB8] mt-0.5">
              Grandes eventos ao vivo e canais esportivos dedicados
            </p>
          </div>
          <span className="text-xs text-[#8E9BB8] tabular-nums shrink-0">
            {filteredEvents.length} {filteredEvents.length === 1 ? 'evento' : 'eventos'}
          </span>
        </div>

        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
          {SPORT_MODALITIES.map((mod) => {
            const active = modality === mod;
            return (
              <button
                key={mod}
                type="button"
                onClick={() => setModality(mod)}
                className={`px-4 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#286BFF] border-[#286BFF] text-white shadow-[0_4px_14px_rgba(40,107,255,0.35)]'
                    : 'bg-[#11182A] border-white/[0.07] text-[#8E9BB8] hover:text-white hover:border-white/20'
                }`}
              >
                {mod}
              </button>
            );
          })}
        </div>
      </div>

      {/* Scrollable Sports Body */}
      <div className="flex-1 min-h-0 overflow-y-auto sants-scroll px-4 sm:px-6 lg:px-8 py-5 space-y-7">
        {/* Top Split: Featured Live Event + Próximos jogos */}
        <div className="grid grid-cols-1 lg:grid-cols-[1.4fr_1fr] gap-5">
          {/* Featured Live Event Hero */}
          <div className="relative rounded-2xl overflow-hidden bg-gradient-to-br from-[#121D3D] via-[#0E1630] to-[#090D1C] border border-[#286BFF]/30 p-6 sm:p-8 flex flex-col justify-between min-h-[250px]">
            <div
              className="pointer-events-none absolute -right-12 -top-12 w-72 h-72 rounded-full bg-[#286BFF]/22 blur-[80px]"
              aria-hidden="true"
            />
            <div
              className="pointer-events-none absolute -left-10 -bottom-16 w-64 h-64 rounded-full bg-[#16D9C0]/16 blur-[80px]"
              aria-hidden="true"
            />
            {/* Architectural Neon Pitch / Arena Graphic */}
            <svg
              viewBox="0 0 360 220"
              className="pointer-events-none absolute right-0 top-0 h-full w-auto opacity-30"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id="pitchGlow" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#16D9C0" stopOpacity="0.45" />
                  <stop offset="100%" stopColor="#286BFF" stopOpacity="0.1" />
                </linearGradient>
              </defs>
              <rect x="65" y="18" width="275" height="184" rx="14" fill="none" stroke="url(#pitchGlow)" strokeWidth="2" />
              <line x1="202" y1="18" x2="202" y2="202" stroke="url(#pitchGlow)" strokeWidth="1.5" />
              <circle cx="202" cy="110" r="36" fill="none" stroke="url(#pitchGlow)" strokeWidth="2" />
              <circle cx="202" cy="110" r="4" fill="#16D9C0" />
              <rect x="278" y="64" width="62" height="92" rx="6" fill="none" stroke="url(#pitchGlow)" strokeWidth="1.5" />
              <rect x="65" y="64" width="62" height="92" rx="6" fill="none" stroke="url(#pitchGlow)" strokeWidth="1.5" />
            </svg>

            <div className="relative z-10 max-w-lg">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#16D9C0] mb-2">
                <span className="w-2 h-2 rounded-full bg-[#16D9C0] animate-pulse" />
                <span>
                  {featuredEvent?.event_meta?.league ||
                    (modality === 'Todos' ? 'Futebol ao vivo' : `${modality} ao vivo`)}
                </span>
                <span className="text-[#8E9BB8] font-semibold">· HD 1080p</span>
              </div>

              <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
                {featuredEvent ? itemName(featuredEvent) : 'Transmissões Esportivas ao Vivo'}
              </h2>
              <p className="text-sm text-[#B8C4DF] mt-1.5">
                Grandes jogos, emoções reais em alta definição.
              </p>
            </div>

            <div className="relative z-10 mt-6 flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={() => {
                  if (featuredEvent) onPlayEvent(featuredEvent);
                  else if (filteredChannels[0]) onPlayChannel(filteredChannels[0]);
                }}
                className="min-h-[42px] px-5 rounded-xl bg-[#286BFF] hover:bg-[#3A7BFF] text-white text-sm font-semibold flex items-center gap-2 shadow-[0_8px_24px_rgba(40,107,255,0.45)] transition-colors cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>Assistir agora</span>
              </button>
              {featuredEvent?.event_meta?.timeStart && (
                <span className="text-xs font-medium text-[#8E9BB8] tabular-nums">
                  {formatEPGTime(featuredEvent.event_meta.timeStart)}
                  {featuredEvent.event_meta.timeEnd
                    ? ` – ${formatEPGTime(featuredEvent.event_meta.timeEnd)}`
                    : ''}
                </span>
              )}
            </div>
          </div>

          {/* Right Column: Próximos jogos */}
          <div className="rounded-2xl bg-[#11182A] border border-white/[0.08] p-4 flex flex-col min-h-[240px]">
            <div className="flex items-center justify-between gap-2 pb-3 mb-2 border-b border-white/[0.06]">
              <h3 className="font-display text-sm sm:text-base font-bold text-[#F4F7FF] flex items-center gap-2">
                <Trophy className="w-4 h-4 text-[#286BFF]" />
                <span>Próximos jogos</span>
              </h3>
              <span className="text-[11px] text-[#8E9BB8] tabular-nums">
                {upcomingEvents.length} em agenda
              </span>
            </div>

            {!upcomingEvents.length ? (
              <div className="flex-1 flex items-center justify-center text-xs text-[#8E9BB8] py-8">
                Nenhum evento listado nesta modalidade.
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto sants-scroll divide-y divide-white/[0.05] max-h-[212px] pr-1">
                {upcomingEvents.map((ev) => {
                  const evId = itemId(ev);
                  const meta = ev.event_meta;
                  const timeStr = meta?.timeStart ? formatEPGTime(meta.timeStart) : 'Ao Vivo';
                  const isWatching = activeChannelId === evId;

                  return (
                    <button
                      key={evId}
                      type="button"
                      onClick={() => onPlayEvent(ev)}
                      className={`w-full py-2.5 px-2 flex items-center justify-between gap-3 text-left rounded-lg transition-colors cursor-pointer ${
                        isWatching ? 'bg-[#286BFF]/18' : 'hover:bg-white/[0.04]'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-[#F4F7FF] truncate">
                          {itemName(ev)}
                        </div>
                        <div className="text-[11px] text-[#8E9BB8] truncate tabular-nums mt-0.5">
                          {meta?.league || classifySportModality(ev)} · {timeStr}
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-[#8E9BB8] shrink-0" />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Sports Channels Grid */}
        <div>
          <h3 className="font-display text-base sm:text-lg font-bold text-[#F4F7FF] mb-3">
            Canais Esportivos ({filteredChannels.length})
          </h3>
          {!filteredChannels.length ? (
            <div className="p-8 rounded-2xl bg-[#11182A] border border-white/[0.06] text-center text-sm text-[#8E9BB8]">
              Nenhum canal esportivo encontrado.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
              {filteredChannels.map((ch) => {
                const id = itemId(ch);
                const name = itemName(ch);
                const isWatching = activeChannelId === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => onPlayChannel(ch)}
                    className={`rounded-xl p-3.5 bg-[#11182A] border flex items-center gap-3 text-left transition-all cursor-pointer group ${
                      isWatching
                        ? 'border-[#286BFF] shadow-[0_0_20px_rgba(40,107,255,0.28)]'
                        : 'border-white/[0.08] hover:border-[#286BFF]'
                    }`}
                  >
                    <div className="w-12 h-12 rounded-xl bg-[#080B16] border border-white/[0.08] flex items-center justify-center p-1.5 shrink-0">
                      <MediaImage
                        src={itemImg(ch)}
                        alt={name}
                        kind="canais"
                        className="w-full h-full object-contain"
                        fallbackClassName="w-5 h-5 text-[#286BFF]"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-bold text-[#F4F7FF] truncate">{name}</div>
                      <div className="text-[11px] text-[#16D9C0] font-semibold mt-0.5 flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#16D9C0]" />
                        <span>{classifySportModality(ch)} · Ao Vivo</span>
                      </div>
                    </div>
                    <span className="w-8 h-8 rounded-lg bg-[#17213B] group-hover:bg-[#286BFF] text-white flex items-center justify-center transition-colors shrink-0">
                      <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
