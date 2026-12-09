import React, { useMemo, useState } from 'react';
import { Play, Search, Star, X } from 'lucide-react';
import type { MediaItem, MediaKind } from '../types/media';
import { itemId, itemImg, itemName } from '../utils/catalog';
import { useEnrichedItems } from '../utils/posterCache';
import { MediaImage } from './MediaImage';

interface SearchViewProps {
  query: string;
  results: MediaItem[];
  favoriteIds: string[];
  onQueryChange: (value: string) => void;
  onOpenItem: (item: MediaItem, view: MediaKind) => void;
  onToggleFavorite: (item: MediaItem, view: MediaKind) => void;
}

type SearchScope = 'all' | 'canais' | 'filmes' | 'series';

export const SearchView: React.FC<SearchViewProps> = ({
  query,
  results,
  favoriteIds,
  onQueryChange,
  onOpenItem,
  onToggleFavorite,
}) => {
  const [scope, setScope] = useState<SearchScope>('all');

  const scopedResults = useMemo(() => {
    if (scope === 'all') return results;
    return results.filter((it) => (it._view || 'filmes') === scope);
  }, [results, scope]);

  // Posters dos resultados visíveis (máx. 96, via /api/poster).
  const enrichedResults = useEnrichedItems(scopedResults.slice(0, 96), 'filmes');

  return (
    <section
      className="h-full flex flex-col overflow-hidden bg-[#080B16]"
      aria-label="Pesquisar na SantsTV"
    >
      {/* Pinned Search Input & Scope Bar */}
      <div className="shrink-0 px-4 sm:px-6 lg:px-8 pt-5 pb-3 border-b border-white/[0.06] space-y-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-extrabold text-[#F4F7FF] tracking-tight">
            Pesquisar
          </h1>
          <p className="text-xs text-[#8E9BB8] mt-0.5">
            Encontre rapidamente canais ao vivo, filmes, séries e eventos esportivos
          </p>
        </div>

        <div className="relative max-w-2xl">
          <Search
            className="w-4 h-4 text-[#8E9BB8] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            id="sants-search-input"
            type="text"
            autoFocus
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder="Digite o nome de um canal, filme, série ou jogo..."
            aria-label="Buscar no catálogo SantsTV"
            className="w-full h-11 pl-10 pr-10 rounded-xl bg-[#11182A] border border-white/[0.1] text-sm text-[#F4F7FF] placeholder:text-[#8E9BB8] focus:border-[#286BFF] outline-none transition-colors"
          />
          {query && (
            <button
              type="button"
              onClick={() => onQueryChange('')}
              aria-label="Limpar busca"
              className="absolute right-3 top-1/2 -translate-y-1/2 text-[#8E9BB8] hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
          {(
            [
              ['all', 'Tudo'],
              ['canais', 'Ao vivo'],
              ['filmes', 'Filmes'],
              ['series', 'Séries'],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setScope(val)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${
                scope === val
                  ? 'bg-[#286BFF] border-[#286BFF] text-white'
                  : 'bg-[#11182A] border-white/[0.07] text-[#8E9BB8] hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Scrollable Results Grid */}
      <div className="flex-1 min-h-0 overflow-y-auto sants-scroll px-4 sm:px-6 lg:px-8 py-5">
        {!query.trim() ? (
          <div className="py-16 px-4 text-center rounded-2xl bg-[#11182A] border border-white/[0.07] text-[#8E9BB8] text-sm">
            Comece a digitar acima para pesquisar em toda a grade da SantsTV.
          </div>
        ) : !scopedResults.length ? (
          <div className="py-16 px-4 text-center rounded-2xl bg-[#11182A] border border-white/[0.07] text-[#8E9BB8] text-sm">
            Nenhum resultado encontrado para "{query}".
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
            {enrichedResults.map((item) => {
              const id = itemId(item);
              const name = itemName(item);
              const view = item._view || 'filmes';
              const isFav = favoriteIds.includes(id);

              return (
                <div key={`${view}:${id}`} className="relative group">
                  <button
                    type="button"
                    onClick={() => onOpenItem(item, view)}
                    className="w-full text-left rounded-xl overflow-hidden bg-[#11182A] border border-white/[0.08] hover:border-[#286BFF] transition-all cursor-pointer block"
                  >
                    <div
                      className={`relative aspect-[2/3] w-full overflow-hidden flex items-center justify-center ${
                        view === 'canais'
                          ? 'bg-gradient-to-br from-[#17213B] via-[#0F172E] to-[#080B16] p-6'
                          : 'bg-[#17213B]'
                      }`}
                    >
                      {view === 'canais' && (
                        <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#16D9C0]">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#16D9C0]" />
                          <span>AO VIVO</span>
                        </div>
                      )}
                      <MediaImage
                        src={itemImg(item)}
                        alt={name}
                        kind={view}
                        className={`w-full h-full ${
                          view === 'canais' ? 'object-contain' : 'object-cover'
                        } group-hover:scale-105 transition-transform duration-300`}
                        fallbackClassName="w-8 h-8 text-[#8E9BB8]"
                      />
                      <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center pointer-events-none">
                        <span className="w-10 h-10 rounded-full bg-[#286BFF] text-white flex items-center justify-center shadow-lg">
                          <Play className="w-4 h-4 fill-current ml-0.5" />
                        </span>
                      </div>
                    </div>
                    <div className="p-2.5">
                      <div className="text-xs sm:text-[13px] font-semibold text-[#F4F7FF] truncate">
                        {name}
                      </div>
                      <div className="text-[11px] text-[#8E9BB8] truncate mt-0.5">
                        {view === 'canais' ? 'Ao vivo' : view === 'series' ? 'Série' : 'Filme'}
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => onToggleFavorite(item, view)}
                    aria-label={isFav ? `Remover ${name} dos favoritos` : `Favoritar ${name}`}
                    className={`absolute top-2 right-2 z-10 w-8 h-8 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer ${
                      isFav ? 'bg-[#286BFF] text-white opacity-100' : 'bg-[#080B16]/85 text-white'
                    }`}
                  >
                    <Star className={`w-3.5 h-3.5 ${isFav ? 'fill-current' : ''}`} />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
};
