// ---------------------------------------------------------------------------
// SantsTV+ — cache e enriquecimento de posters (filmes/séries)
// Os shards VOD não trazem poster nenhum; o poster vem de /api/poster
// (TMDB com chave, senão iTunes p/ filmes e TVMaze p/ séries).
//
// Regras:
//  - Só se procura o poster dos itens que estão mesmo no ecrã (a página
//    atual da grelha / carrossel / detalhe). Nunca pré-carregar os
//    32.793 filmes / 13.940 séries — isso esgotaria os serviços.
//  - Concorrência máxima de 4 pedidos em simultâneo; pedidos repetidos
//    para o mesmo título são deduplicados.
//  - Resultados positivos ficam em memória E em localStorage (máx. 500);
//    resultados negativos ("sem poster") só ficam em memória nesta sessão,
//    para um poster que apareça depois não ficar bloqueado para sempre.
//  - Quando um poster resolve, os componentes subscritos voltam a renderizar
//    e o MediaImage passa a mostrar a imagem real. Sem poster, mantém-se
//    o cartão de título — nunca se mostra um poster errado.
// ---------------------------------------------------------------------------

import { useEffect, useMemo, useState } from 'react';
import type { MediaItem, MediaKind } from '../types/media';
import { itemImg, itemName } from './catalog';

export type PosterKind = 'movie' | 'tv';

const LS_KEY = 'santstv.posters.v1';
const MAX_LS_ENTRIES = 500;
const MAX_CONCURRENT = 4;

/** Normaliza um título para chave de cache (sem acentos, minúsculas). */
export function normalizePosterKeyTitle(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function posterCacheKey(
  title: string,
  year: string | number | undefined,
  kind: PosterKind
): string {
  const y = String(year || '').slice(0, 4);
  return `${kind}|${normalizePosterKeyTitle(title)}|${y}`;
}

function itemYear(item: MediaItem): string {
  return String(item.year || item.releasedate || item.releaseDate || '').slice(0, 4);
}

export function posterKindFor(item: MediaItem, fallback: MediaKind): PosterKind {
  const view = item._view || fallback;
  return view === 'series' ? 'tv' : 'movie';
}

const memoryCache = new Map<string, string>(); // chave -> URL do poster (positivos)
const negativeCache = new Set<string>(); // chave -> sem poster (só nesta sessão)
const inflight = new Map<string, Promise<string | null>>();
const requested = new Set<string>();
let lsLoaded = false;

function loadLocalStorage(): void {
  if (lsLoaded) return;
  lsLoaded = true;
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const raw = window.localStorage.getItem(LS_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, string>;
    for (const [key, url] of Object.entries(parsed || {})) {
      if (typeof url === 'string' && /^https:\/\//i.test(url)) {
        memoryCache.set(key, url);
      }
    }
  } catch {
    // localStorage indisponível ou corrompido: seguir só com memória.
  }
}

function saveLocalStorage(): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const entries = [...memoryCache.entries()].slice(-MAX_LS_ENTRIES);
    window.localStorage.setItem(LS_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Quota cheia ou localStorage bloqueado: seguir só com memória.
  }
}

/** Poster já em cache (memória/localStorage) ou null. */
export function getCachedPoster(
  title: string,
  year: string | number | undefined,
  kind: PosterKind
): string | null {
  loadLocalStorage();
  return memoryCache.get(posterCacheKey(title, year, kind)) || null;
}

const listeners = new Set<() => void>();
function notify(): void {
  for (const fn of listeners) fn();
}

/** Subscrever notificações "um poster resolveu" (força novo render). */
export function subscribePosterUpdates(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

let activeFetches = 0;
const waiting: Array<() => void> = [];

function acquireSlot(): Promise<void> {
  if (activeFetches < MAX_CONCURRENT) {
    activeFetches++;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    waiting.push(() => {
      activeFetches++;
      resolve();
    });
  });
}

function releaseSlot(): void {
  activeFetches = Math.max(0, activeFetches - 1);
  const next = waiting.shift();
  if (next) next();
}

/**
 * Procura o poster de um título (via /api/poster). Deduplica pedidos em
 * curso e devolve null quando não há poster — sem lançar exceções.
 */
export async function fetchPoster(
  title: string,
  year: string | number | undefined,
  kind: PosterKind
): Promise<string | null> {
  const key = posterCacheKey(title, year, kind);
  const cached = memoryCache.get(key);
  if (cached) return cached;
  if (negativeCache.has(key)) return null;
  const existing = inflight.get(key);
  if (existing) return existing;

  const promise = (async (): Promise<string | null> => {
    await acquireSlot();
    try {
      const params = new URLSearchParams({
        title: String(title || '').slice(0, 200),
        year: String(year || '').slice(0, 4),
        kind,
      });
      const res = await fetch(`/api/poster?${params.toString()}`, {
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { poster?: unknown };
      const poster =
        typeof data?.poster === 'string' && /^https:\/\//i.test(data.poster)
          ? data.poster
          : null;
      if (poster) {
        memoryCache.set(key, poster);
        if (memoryCache.size > MAX_LS_ENTRIES) {
          const first = memoryCache.keys().next();
          if (!first.done) memoryCache.delete(first.value);
        }
        saveLocalStorage();
      } else {
        negativeCache.add(key);
      }
      return poster;
    } catch {
      negativeCache.add(key);
      return null;
    } finally {
      releaseSlot();
      inflight.delete(key);
      notify();
    }
  })();
  inflight.set(key, promise);
  return promise;
}

/**
 * Hook: devolve os itens com `cover` preenchido pelo poster em cache
 * (quando o item ainda não tem imagem) e dispara a procura dos posters
 * em falta — só para os itens recebidos (a página atual), no máximo 4
 * pedidos em simultâneo. Os itens que já têm imagem passam intactos.
 */
export function useEnrichedItems<T extends MediaItem>(items: T[], kind: MediaKind): T[] {
  const [version, setVersion] = useState(0);

  useEffect(() => subscribePosterUpdates(() => setVersion((v) => v + 1)), []);

  useEffect(() => {
    for (const item of items) {
      if (itemImg(item)) continue;
      const title = itemName(item);
      if (!title || title === 'Sem título') continue;
      const pkind = posterKindFor(item, kind);
      const key = posterCacheKey(title, itemYear(item), pkind);
      if (memoryCache.has(key) || negativeCache.has(key) || requested.has(key)) continue;
      requested.add(key);
      void fetchPoster(title, itemYear(item), pkind).catch(() => undefined);
    }
  }, [items, kind]);

  return useMemo(
    () =>
      items.map((item) => {
        if (itemImg(item)) return item;
        const poster = getCachedPoster(
          itemName(item),
          itemYear(item),
          posterKindFor(item, kind)
        );
        return poster ? { ...item, cover: poster } : item;
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [items, kind, version]
  );
}
