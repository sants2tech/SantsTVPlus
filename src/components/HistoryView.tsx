import React from 'react';
import { Clock, Play, Trash2, Tv, X } from 'lucide-react';
import type { MediaItem, MediaKind, RecentChannel } from '../types/media';
import { itemId, itemImg, itemName } from '../utils/catalog';
import { useEnrichedItems } from '../utils/posterCache';
import { MediaImage } from './MediaImage';

interface HistoryViewProps {
  historyItems: MediaItem[];
  recentChannels: RecentChannel[];
  allChannels: MediaItem[];
  onOpenItem: (item: MediaItem, view: MediaKind) => void;
  onPlayChannel: (ch: MediaItem) => void;
  onRemoveHistory: (id: string) => void;
  onClearHistory: () => void;
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  historyItems,
  recentChannels,
  allChannels,
  onOpenItem,
  onPlayChannel,
  onRemoveHistory,
  onClearHistory,
}) => {
  const totalCount = historyItems.length + recentChannels.length;
  // Posters dos filmes/séries do histórico (só estes, via /api/poster).
  const enrichedHistory = useEnrichedItems(historyItems, 'filmes');

  return (
    <section
      className="h-full flex flex-col overflow-hidden bg-[#080B16]"
      aria-label="Histórico de Reprodução"
    >
      <div className="shrink-0 px-4 sm:px-6 lg:px-8 pt-5 pb-3 border-b border-white/[0.06] flex items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-extrabold text-[#F4F7FF] tracking-tight">
            Histórico
          </h1>
          <p className="text-xs text-[#8E9BB8] mt-0.5 tabular-nums">
            {totalCount} {totalCount === 1 ? 'item recente' : 'itens recentes'}
          </p>
        </div>

        {totalCount > 0 && (
          <button
            type="button"
            onClick={onClearHistory}
            className="px-3.5 py-2 rounded-xl bg-[#11182A] hover:bg-[#17213B] border border-white/[0.08] text-xs font-semibold text-[#C8D2EA] hover:text-white flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5 text-[#286BFF]" />
            <span>Limpar histórico</span>
          </button>
        )}
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto sants-scroll px-4 sm:px-6 lg:px-8 py-5 space-y-7">
        {totalCount === 0 ? (
          <div className="py-16 px-4 text-center rounded-2xl bg-[#11182A] border border-white/[0.07] text-[#8E9BB8] text-sm">
            Seu histórico está vazio. Os canais, filmes e séries reproduzidos aparecerão aqui para acesso rápido.
          </div>
        ) : (
          <>
            {recentChannels.length > 0 && (
              <div>
                <h2 className="font-display text-base font-bold text-[#F4F7FF] mb-3 flex items-center gap-2">
                  <Tv className="w-4 h-4 text-[#16D9C0]" />
                  <span>Canais assistidos recentemente</span>
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                  {recentChannels.map((rc) => {
                    const matched = allChannels.find((c) => itemId(c) === rc.id);
                    const dateLabel = rc.at
                      ? new Intl.DateTimeFormat('pt-BR', {
                          hour: '2-digit',
                          minute: '2-digit',
                        }).format(new Date(rc.at))
                      : '';
                    return (
                      <button
                        key={rc.id}
                        type="button"
                        onClick={() => {
                          if (matched) onPlayChannel(matched);
                        }}
                        disabled={!matched}
                        className="rounded-xl p-3 bg-[#11182A] border border-white/[0.08] hover:border-[#286BFF] disabled:opacity-50 flex items-center gap-3 text-left transition-colors cursor-pointer"
                      >
                        <div className="w-10 h-10 rounded-lg bg-[#080B16] border border-white/[0.08] flex items-center justify-center p-1 shrink-0">
                          <MediaImage
                            src={matched ? itemImg(matched) : ''}
                            alt=""
                            kind="canais"
                            className="w-full h-full object-contain"
                            fallbackClassName="w-4 h-4 text-[#286BFF]"
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold text-[#F4F7FF] truncate">{rc.name}</div>
                          <div className="text-[11px] text-[#8E9BB8] tabular-nums">
                            {dateLabel ? `Sintonizado às ${dateLabel}` : 'Ao vivo'}
                          </div>
                        </div>
                        <Play className="w-4 h-4 text-[#286BFF] fill-current shrink-0" />
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {historyItems.length > 0 && (
              <div>
                <h2 className="font-display text-base font-bold text-[#F4F7FF] mb-3 flex items-center gap-2">
                  <Clock className="w-4 h-4 text-[#286BFF]" />
                  <span>Filmes e séries em andamento</span>
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                  {enrichedHistory.map((item) => {
                    const id = itemId(item);
                    const name = itemName(item);
                    const view = item._view || 'filmes';
                    const pct =
                      item._duration && item._duration > 0 && item._progress
                        ? Math.min(100, Math.max(8, Math.round((item._progress / item._duration) * 100)))
                        : 30;

                    return (
                      <div key={`${view}:${id}`} className="relative group">
                        <button
                          type="button"
                          onClick={() => onOpenItem(item, view)}
                          className="w-full text-left rounded-xl overflow-hidden bg-[#11182A] border border-white/[0.08] hover:border-[#286BFF] transition-all cursor-pointer block"
                        >
                          <div className="relative aspect-video w-full bg-[#17213B] overflow-hidden">
                            <MediaImage
                              src={itemImg(item)}
                              alt={name}
                              kind={view}
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                              fallbackClassName="w-8 h-8 text-[#8E9BB8]"
                            />
                            <div className="absolute bottom-0 left-0 right-0 h-1 bg-white/15">
                              <div
                                className="h-full bg-gradient-to-r from-[#286BFF] to-[#16D9C0]"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                          <div className="p-3">
                            <div className="text-sm font-bold text-[#F4F7FF] truncate">{name}</div>
                            <div className="text-xs text-[#8E9BB8] truncate mt-0.5 tabular-nums">
                              {pct}% assistido
                            </div>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveHistory(id)}
                          aria-label={`Remover ${name} do histórico`}
                          className="absolute top-2 right-2 w-7 h-7 rounded-full bg-[#080B16]/85 hover:bg-[#286BFF] text-white flex items-center justify-center opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
};
