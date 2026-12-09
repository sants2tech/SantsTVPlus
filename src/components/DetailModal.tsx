// ---------------------------------------------------------------------------
// SantsTV+ — modal de detalhe (filme, série ou canal)
// RECONSTRUÍDO (2026-12-08): este ficheiro veio com 0 bytes no export.
// Usa apenas dados reais do catálogo; nunca inventa títulos/posters.
// ---------------------------------------------------------------------------

import React, { useEffect, useState } from 'react';
import { Ban, Check, Play, Plus, X } from 'lucide-react';
import type { MediaItem, MediaKind, SantsTVEpisode } from '../types/media';
import { itemId, itemImg, itemName } from '../utils/catalog';
import { useEnrichedItems } from '../utils/posterCache';
import {
  certificationBadgeClass,
  certificationLabel,
  useCertification,
} from '../utils/tmdbCatalog';
import { MediaImage } from './MediaImage';

export interface DetailModalProps {
  item: MediaItem;
  view: MediaKind;
  isFavorite: boolean;
  related: MediaItem[];
  episodes?: Record<string, SantsTVEpisode[]> | null;
  /** Os episódios estão a ser carregados (o detalhe carrega-os sozinho). */
  episodesLoading?: boolean;
  /** De onde vieram os episódios (ex.: "Episódios via addon Stremio · Cinemeta"). */
  episodesSourceLabel?: string | null;
  /** Explicação quando a série não tem episódios em lado nenhum. */
  noEpisodesHint?: string | null;
  onLoadEpisodes?: (item: MediaItem) => void;
  /** Abrir a lista de addons (botão "Adicionar addon Stremio"). */
  onAddStremioAddon?: () => void;
  onPlay: (item: MediaItem, view: MediaKind, episode?: SantsTVEpisode) => void;
  onOpenItem: (item: MediaItem, view: MediaKind) => void;
  onToggleFavorite: (item: MediaItem, view: MediaKind) => void;
  onToggleBlock?: (item: MediaItem, view: MediaKind) => void;
  onClose: () => void;
}

export const DetailModal: React.FC<DetailModalProps> = ({
  item,
  view,
  isFavorite,
  related,
  episodes,
  episodesLoading,
  episodesSourceLabel,
  noEpisodesHint,
  onLoadEpisodes,
  onAddStremioAddon,
  onPlay,
  onOpenItem,
  onToggleFavorite,
  onToggleBlock,
  onClose,
}) => {
  const [season, setSeason] = useState<string | null>(null);
  // Poster do item + relacionados (só estes, via /api/poster). Sem poster,
  // mantém-se o cartão "Sem imagem".
  const enriched = useEnrichedItems([item, ...related], view);
  const enrichedItem = enriched[0] || item;
  const enrichedRelated = enriched.slice(1);
  const title = itemName(enrichedItem);
  const image = itemImg(enrichedItem);
  const year = enrichedItem.releasedate || enrichedItem.releaseDate || enrichedItem.year || '';
  const genre = enrichedItem.genre || (enrichedItem.genres || []).slice(0, 3).join(', ');
  // Classificação indicativa: a do item (quando já conhecida) ou a pedida
  // ao TMDB só para este título aberto — nunca inventada.
  const certFromHook = useCertification(
    view === 'series' ? 'tv' : 'movie',
    enrichedItem._tmdbId
  );
  const certification = enrichedItem._certification || certFromHook || null;
  const summary = String(
    enrichedItem.plot || enrichedItem.description || enrichedItem.overview || ''
  ).trim();
  const seasons = episodes ? Object.keys(episodes).sort((a, b) => Number(a) - Number(b)) : [];
  const activeSeason = season || seasons[0];
  const seasonEpisodes = activeSeason && episodes ? episodes[activeSeason] || [] : [];

  // O botão Voltar é tratado pelo App (dono único); este modal não regista
  // o seu próprio Escape para não fechar duas vezes.
  useEffect(() => {
    setSeason(null);
  }, [item]);

  return (
    <div className="fixed inset-0 z-50 bg-black/85 flex items-end sm:items-center justify-center p-0 sm:p-6" role="dialog" aria-modal="true" aria-label={`Detalhes: ${title}`}>
      <div className="w-full max-w-3xl max-h-[92vh] overflow-y-auto sants-scroll bg-[#11182A] border border-white/10 rounded-t-2xl sm:rounded-2xl">
        <div className="relative">
          {image ? (
            <MediaImage src={image} alt={title} kind={view} className="w-full h-56 sm:h-72 object-cover" />
          ) : (
            <div className="w-full h-56 sm:h-72 bg-[#17213B] flex items-center justify-center text-[#8E9BB8] text-sm">
              Sem imagem
            </div>
          )}
          <button type="button" onClick={onClose} aria-label="Fechar detalhes" className="absolute top-3 right-3 p-2 rounded-xl bg-black/60 hover:bg-[#286BFF] text-white cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div>
            <h2 className="font-display text-2xl font-extrabold text-white">{title}</h2>
            <div className="flex flex-wrap items-center gap-2 mt-1">
              <p className="text-xs text-[#8E9BB8]">
                {[year ? String(year).slice(0, 4) : '', genre, enrichedItem.rating ? `★ ${enrichedItem.rating}` : '', enrichedItem.category_name].filter(Boolean).join(' · ')}
              </p>
              {certification && view !== 'canais' && (
                <span
                  className={`inline-block px-1.5 py-0.5 rounded text-[11px] font-bold ${certificationBadgeClass(certification)}`}
                  title="Classificação indicativa (TMDB)"
                >
                  {certificationLabel(certification)}
                </span>
              )}
            </div>
            {summary && <p className="text-sm text-[#F4F7FF]/85 mt-3 leading-relaxed">{summary}</p>}
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onPlay(enrichedItem, view)}
              className="px-5 py-2.5 rounded-xl bg-[#286BFF] hover:bg-[#3B7BFF] text-white text-sm font-bold flex items-center gap-2 cursor-pointer"
            >
              <Play className="w-4 h-4" /> {view === 'canais' ? 'Assistir ao vivo' : 'Reproduzir'}
            </button>
            <button
              type="button"
              onClick={() => onToggleFavorite(enrichedItem, view)}
              className="px-4 py-2.5 rounded-xl bg-[#17213B] hover:bg-white/10 text-white text-sm font-semibold flex items-center gap-2 cursor-pointer"
            >
              {isFavorite ? <Check className="w-4 h-4 text-[#16D9C0]" /> : <Plus className="w-4 h-4" />}
              {isFavorite ? 'Na minha lista' : 'Minha lista'}
            </button>
            {onToggleBlock && (
              <button
                type="button"
                onClick={() => onToggleBlock(item, view)}
                className="px-4 py-2.5 rounded-xl bg-[#17213B] hover:bg-white/10 text-white text-sm font-semibold flex items-center gap-2 cursor-pointer"
              >
                <Ban className="w-4 h-4" /> Bloquear
              </button>
            )}
          </div>

          {view === 'series' && (
            <div>
              <h3 className="font-display font-bold text-white mb-2">Episódios</h3>
              {episodesLoading && !episodes && (
                <p className="text-sm text-[#8E9BB8]">A carregar episódios…</p>
              )}
              {!episodes && !episodesLoading && onLoadEpisodes && (
                <button
                  type="button"
                  onClick={() => onLoadEpisodes(enrichedItem)}
                  className="px-4 py-2.5 rounded-xl bg-[#17213B] hover:bg-[#286BFF] text-white text-sm font-semibold cursor-pointer"
                >
                  Carregar episódios
                </button>
              )}
              {episodes && seasons.length === 0 && (
                <div className="space-y-2">
                  <p className="text-sm text-[#8E9BB8]">
                    Nenhum episódio encontrado para esta série.
                    {noEpisodesHint ? ` ${noEpisodesHint}` : ''}
                  </p>
                  {onAddStremioAddon && (
                    <button
                      type="button"
                      onClick={onAddStremioAddon}
                      className="px-4 py-2.5 rounded-xl bg-[#286BFF] hover:bg-[#3B7BFF] text-white text-sm font-bold cursor-pointer"
                    >
                      Adicionar addon Stremio
                    </button>
                  )}
                </div>
              )}
              {episodes && seasons.length > 0 && episodesSourceLabel && (
                <p className="text-xs text-[#8E9BB8] mb-2">{episodesSourceLabel}</p>
              )}
              {seasons.length > 1 && (
                <div className="flex gap-2 mb-3 overflow-x-auto no-scrollbar">
                  {seasons.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setSeason(s)}
                      className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap cursor-pointer ${s === activeSeason ? 'bg-[#286BFF] text-white' : 'bg-[#17213B] text-[#8E9BB8] hover:text-white'}`}
                    >
                      Temporada {s}
                    </button>
                  ))}
                </div>
              )}
              {seasonEpisodes.length > 0 && (
                <ul className="space-y-2">
                  {seasonEpisodes.map((ep) => (
                    <li key={`${ep.season}-${ep.episode}`}>
                      <button
                        type="button"
                        onClick={() => onPlay(enrichedItem, view, ep)}
                        className="w-full flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[#17213B] hover:bg-[#286BFF]/25 text-left cursor-pointer"
                      >
                        <span className="text-sm font-semibold text-white">
                          Episódio {ep.episode}
                          <span className="block text-xs font-normal text-[#8E9BB8]">
                            {(ep.sources || []).length} fonte(s)
                          </span>
                        </span>
                        <Play className="w-4 h-4 text-white shrink-0" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {enrichedRelated.length > 0 && (
            <div>
              <h3 className="font-display font-bold text-white mb-2">Relacionados</h3>
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-3">
                {enrichedRelated.slice(0, 8).map((rel) => (
                  <button
                    key={itemId(rel) || rel.name}
                    type="button"
                    onClick={() => onOpenItem(rel, view)}
                    className="text-left cursor-pointer group"
                  >
                    <span className="block aspect-[2/3] rounded-xl overflow-hidden bg-[#17213B]">
                      <MediaImage src={itemImg(rel)} alt={itemName(rel)} kind={view} className="w-full h-full object-cover group-hover:scale-105 transition-transform" />
                    </span>
                    <span className="block text-xs font-semibold text-white truncate mt-1.5">{itemName(rel)}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
