// ---------------------------------------------------------------------------
// SantsTV+ — cache e enriquecimento de posters (filmes/séries)
// Os shards VOD não trazem poster nenhum. O poster vem, por ordem:
//   1) do `fichas.txt` do catálogo (pôster TMDB + id, local, sem gastar
//      o limite do TMDB — cobre ~90% dos títulos Saimo amostrados);
//   2) do /api/poster (TMDB com chave, senão iTunes p/ filmes e TVMaze
//      p/ séries). Quando o TMDB casa, a mesma resposta traz os
//      metadados (nota, géneros em pt-BR, data de lançamento, sinopse,
//      id TMDB) — sem pedido extra. A sinopse também se pode pedir
//      direta por id do TMDB (fetchPosterMetaById), para títulos que
//      têm imagem mas ainda não têm sinopse.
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
//  - A classificação indicativa (BR) é pedida à parte (/api/certification),
//    só para itens com id TMDB e só quando estão no ecrã (máx. 2 em
//    simultâneo) — é 1 pedido TMDB por título, por isso não se faz em
//    lista inteira. Sem classificação no TMDB, não se mostra nada.
//  - Quando um poster/metadado resolve, os componentes subscritos voltam
//    a renderizar e o MediaImage passa a mostrar a imagem real. Sem
//    poster, mantém-se o cartão de título — nunca se mostra um poster
//    ou uma nota errados.
// ---------------------------------------------------------------------------

import { useEffect, useMemo, useState } from 'react';
import type { MediaItem, MediaKind } from '../types/media';
import { itemImg, itemName } from './catalog';
import { fetchCertification, getCachedCertification } from './tmdbCatalog';
import { DEFAULT_SANTSTV_VOD_URL } from './santstvParser';
import { fetchFichasEntry } from '../services/streamingApi';

export type PosterKind = 'movie' | 'tv';

/** Metadados de um título vindos de /api/poster (TMDB quando há chave). */
export interface TmdbMeta {
  poster: string | null;
  tmdbId?: number;
  voteAverage?: number;
  releaseDate?: string;
  genres?: string[];
  overview?: string;
}

const LS_KEY = 'santstv.posters.v1';
const LS_CERT_KEY = 'santstv.certs.v1';
const MAX_LS_ENTRIES = 500;
const MAX_CONCURRENT = 4;
const MAX_CERT_CONCURRENT = 2;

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

const memoryCache = new Map<string, TmdbMeta>(); // chave -> metadados (positivos)
const negativeCache = new Set<string>(); // chave -> sem poster (só nesta sessão)
const inflight = new Map<string, Promise<TmdbMeta | null>>();
const requested = new Set<string>();
let lsLoaded = false;

// Classificação: memória + localStorage (só positivas), negativos na sessão.
const certMemory = new Map<string, string>();
const certNegative = new Set<string>();
const certRequested = new Set<string>();
let certLsLoaded = false;

function loadLocalStorage(): void {
  if (lsLoaded) return;
  lsLoaded = true;
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const raw = window.localStorage.getItem(LS_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    for (const [key, value] of Object.entries(parsed || {})) {
      // Formato novo: objeto TmdbMeta. Formato antigo (1.0.5): só a URL.
      if (typeof value === 'string' && /^https:\/\//i.test(value)) {
        memoryCache.set(key, { poster: value });
      } else if (value && typeof value === 'object') {
        const meta = value as Partial<TmdbMeta>;
        if (typeof meta.poster === 'string' && /^https:\/\//i.test(meta.poster)) {
          memoryCache.set(key, {
            poster: meta.poster,
            tmdbId: typeof meta.tmdbId === 'number' ? meta.tmdbId : undefined,
            voteAverage: typeof meta.voteAverage === 'number' ? meta.voteAverage : undefined,
            releaseDate: typeof meta.releaseDate === 'string' ? meta.releaseDate : undefined,
            genres: Array.isArray(meta.genres)
              ? meta.genres.filter((g): g is string => typeof g === 'string')
              : undefined,
            overview: typeof meta.overview === 'string' ? meta.overview : undefined,
          });
        }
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

function loadCertLocalStorage(): void {
  if (certLsLoaded) return;
  certLsLoaded = true;
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const raw = window.localStorage.getItem(LS_CERT_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    for (const [key, value] of Object.entries(parsed || {})) {
      if (typeof value === 'string' && value.trim()) certMemory.set(key, value.trim());
    }
  } catch {
    // localStorage indisponível ou corrompido: seguir só com memória.
  }
}

function saveCertLocalStorage(): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const entries = [...certMemory.entries()].slice(-MAX_LS_ENTRIES);
    window.localStorage.setItem(LS_CERT_KEY, JSON.stringify(Object.fromEntries(entries)));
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
  return memoryCache.get(posterCacheKey(title, year, kind))?.poster || null;
}

/** Metadados em cache (memória/localStorage) ou null. */
export function getCachedMeta(
  title: string,
  year: string | number | undefined,
  kind: PosterKind
): TmdbMeta | null {
  loadLocalStorage();
  return memoryCache.get(posterCacheKey(title, year, kind)) || null;
}

let activeCertFetches = 0;
const certWaiting: Array<() => void> = [];

function acquireCertSlot(): Promise<void> {
  if (activeCertFetches < MAX_CERT_CONCURRENT) {
    activeCertFetches++;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    certWaiting.push(() => {
      activeCertFetches++;
      resolve();
    });
  });
}

function releaseCertSlot(): void {
  activeCertFetches = Math.max(0, activeCertFetches - 1);
  const next = certWaiting.shift();
  if (next) next();
}

/**
 * Classificação em cache (memória/localStorage) ou null. Devolve undefined
 * quando ainda não se sabe (nem em cache, nem pedida).
 */
export function getCachedCertificationFor(
  title: string,
  year: string | number | undefined,
  kind: PosterKind
): string | null | undefined {
  loadCertLocalStorage();
  const key = posterCacheKey(title, year, kind);
  if (certMemory.has(key)) return certMemory.get(key) ?? null;
  if (certNegative.has(key)) return null;
  return undefined;
}

async function fetchCertificationForItem(item: MediaItem, kind: PosterKind): Promise<void> {
  const tmdbId = item._tmdbId;
  if (!tmdbId) return;
  const key = posterCacheKey(itemName(item), itemYear(item), kind);
  if (certMemory.has(key) || certNegative.has(key) || certRequested.has(key)) return;
  certRequested.add(key);
  await acquireCertSlot();
  try {
    const cert = await fetchCertification(kind, tmdbId);
    if (cert) {
      certMemory.set(key, cert);
      if (certMemory.size > MAX_LS_ENTRIES) {
        const first = certMemory.keys().next();
        if (!first.done) certMemory.delete(first.value);
      }
      saveCertLocalStorage();
      notify();
    } else {
      certNegative.add(key);
    }
  } catch {
    certNegative.add(key);
  } finally {
    releaseCertSlot();
  }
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
 * Procura o poster e os metadados TMDB de um título (via /api/poster).
 * Deduplica pedidos em curso e devolve null quando não há poster — sem
 * lançar exceções.
 */
export async function fetchPosterMeta(
  title: string,
  year: string | number | undefined,
  kind: PosterKind
): Promise<TmdbMeta | null> {
  const key = posterCacheKey(title, year, kind);
  const cached = memoryCache.get(key);
  if (cached) return cached;
  if (negativeCache.has(key)) return null;
  const existing = inflight.get(key);
  if (existing) return existing;

  const promise = (async (): Promise<TmdbMeta | null> => {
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
      const data = (await res.json()) as {
        poster?: unknown;
        tmdbId?: unknown;
        voteAverage?: unknown;
        releaseDate?: unknown;
        genres?: unknown;
        overview?: unknown;
      };
      const poster =
        typeof data?.poster === 'string' && /^https:\/\//i.test(data.poster)
          ? data.poster
          : null;
      const meta: TmdbMeta = {
        poster,
        tmdbId: typeof data?.tmdbId === 'number' ? data.tmdbId : undefined,
        voteAverage: typeof data?.voteAverage === 'number' ? data.voteAverage : undefined,
        releaseDate: typeof data?.releaseDate === 'string' ? data.releaseDate : undefined,
        genres: Array.isArray(data?.genres)
          ? (data.genres as unknown[]).filter((g): g is string => typeof g === 'string')
          : undefined,
        overview: typeof data?.overview === 'string' ? data.overview : undefined,
      };
      // Sem poster mas com id/sinopse do TMDB, a meta continua a valer:
      // a sinopse não se deita fora só porque falta o poster. Só quando
      // não há poster, nem id, nem sinopse é que não há nada para guardar.
      if (!poster && !meta.tmdbId && !meta.overview) {
        negativeCache.add(key);
        return null;
      }
      memoryCache.set(key, meta);
      if (memoryCache.size > MAX_LS_ENTRIES) {
        const first = memoryCache.keys().next();
        if (!first.done) memoryCache.delete(first.value);
      }
      saveLocalStorage();
      return meta;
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

/** Compatibilidade: só a URL do poster (ou null). */
export async function fetchPoster(
  title: string,
  year: string | number | undefined,
  kind: PosterKind
): Promise<string | null> {
  const meta = await fetchPosterMeta(title, year, kind);
  return meta?.poster || null;
}

/** Resultado do fichas.txt para um título: pôster + id do TMDB. */
export interface FichasPosterResult {
  poster: string;
  tmdbId?: number;
}

type FichasPosterResolver = (
  title: string,
  year: string
) => Promise<FichasPosterResult | null>;

/**
 * Resolvedor de pôsteres do fichas.txt. Por omissão usa a base VOD
 * padrão (o catálogo Saimo); o App regista-o de novo com a base VOD
 * ativa quando o utilizador muda a fonte da lista. Os testes registam
 * um resolvedor falso.
 */
let fichasPosterResolver: FichasPosterResolver | null = async (
  title: string,
  year: string
) => {
  const entry = await fetchFichasEntry(DEFAULT_SANTSTV_VOD_URL, title, year).catch(
    () => null
  );
  if (!entry || !entry.poster) return null;
  return { poster: entry.poster, tmdbId: Number(entry.id) || undefined };
};

export function registerFichasPosterResolver(fn: FichasPosterResolver | null): void {
  fichasPosterResolver = fn;
  // Os componentes subscritos voltam a tentar o enriquecimento — um
  // resolvedor registado tarde (base VOD personalizada) não fica sem
  // efeito para os itens já no ecrã.
  notify();
}

const fichasInflight = new Map<string, Promise<TmdbMeta | null>>();
const fichasNegative = new Set<string>();

/**
 * Pôster de um título no fichas.txt (local, sem gastar o limite do
 * TMDB). Guarda-se como meta normal (pôster + id) para os cartões e o
 * detalhe a aproveitarem; sem pôster no fichas, devolve null e o
 * /api/poster é tentado a seguir.
 */
export async function fetchFichasPosterMeta(
  title: string,
  year: string | number | undefined,
  kind: PosterKind
): Promise<TmdbMeta | null> {
  const key = posterCacheKey(title, year, kind);
  const cached = memoryCache.get(key);
  if (cached) return cached;
  if (fichasNegative.has(key)) return null;
  const existing = fichasInflight.get(key);
  if (existing) return existing;
  const promise = (async (): Promise<TmdbMeta | null> => {
    try {
      if (!fichasPosterResolver) return null;
      const result = await fichasPosterResolver(title, String(year || '').slice(0, 4));
      if (!result || !/^https:\/\//i.test(result.poster)) {
        fichasNegative.add(key);
        return null;
      }
      const meta: TmdbMeta = { poster: result.poster, tmdbId: result.tmdbId };
      memoryCache.set(key, meta);
      if (memoryCache.size > MAX_LS_ENTRIES) {
        const first = memoryCache.keys().next();
        if (!first.done) memoryCache.delete(first.value);
      }
      saveLocalStorage();
      return meta;
    } catch {
      fichasNegative.add(key);
      return null;
    } finally {
      fichasInflight.delete(key);
      notify();
    }
  })();
  fichasInflight.set(key, promise);
  return promise;
}

/**
 * Metadados diretos por id do TMDB (o id vem do fichas.txt ou de um
 * poster já em cache): GET /api/poster?tmdbId=... — casamento exato, sem
 * pesquisa por título. Guarda-se sob a chave do título quando o título
 * é conhecido, para os cartões e o detalhe a aproveitarem.
 */
const idInflight = new Map<string, Promise<TmdbMeta | null>>();

export async function fetchPosterMetaById(
  tmdbId: number,
  kind: PosterKind,
  title?: string,
  year?: string | number | undefined
): Promise<TmdbMeta | null> {
  const idKey = `id|${kind}|${tmdbId}`;
  const cached = memoryCache.get(idKey);
  if (cached) return cached;
  const existing = idInflight.get(idKey);
  if (existing) return existing;
  const promise = (async (): Promise<TmdbMeta | null> => {
    try {
      const params = new URLSearchParams({ tmdbId: String(tmdbId), kind });
      const res = await fetch(`/api/poster?${params.toString()}`, {
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        poster?: unknown;
        tmdbId?: unknown;
        voteAverage?: unknown;
        releaseDate?: unknown;
        genres?: unknown;
        overview?: unknown;
      };
      const poster =
        typeof data?.poster === 'string' && /^https:\/\//i.test(data.poster)
          ? data.poster
          : null;
      const meta: TmdbMeta = {
        poster,
        tmdbId: typeof data?.tmdbId === 'number' ? data.tmdbId : tmdbId,
        voteAverage: typeof data?.voteAverage === 'number' ? data.voteAverage : undefined,
        releaseDate: typeof data?.releaseDate === 'string' ? data.releaseDate : undefined,
        genres: Array.isArray(data?.genres)
          ? (data.genres as unknown[]).filter((g): g is string => typeof g === 'string')
          : undefined,
        overview: typeof data?.overview === 'string' ? data.overview : undefined,
      };
      if (!poster && !meta.overview) return null;
      memoryCache.set(idKey, meta);
      if (title) {
        const titleKey = posterCacheKey(title, year, kind);
        if (!memoryCache.has(titleKey)) memoryCache.set(titleKey, meta);
      }
      if (memoryCache.size > MAX_LS_ENTRIES) {
        const first = memoryCache.keys().next();
        if (!first.done) memoryCache.delete(first.value);
      }
      saveLocalStorage();
      return meta;
    } catch {
      return null;
    } finally {
      idInflight.delete(idKey);
      notify();
    }
  })();
  idInflight.set(idKey, promise);
  return promise;
}

/**
 * Enriquecimento de um título: primeiro o pôster do fichas.txt (local,
 * sem gastar o limite do TMDB), depois o /api/poster. Devolve null só
 * quando nenhum dos dois tem nada — aí fica o cartão de título.
 */
export async function fetchEnrichmentMeta(
  title: string,
  year: string | number | undefined,
  kind: PosterKind
): Promise<TmdbMeta | null> {
  const key = posterCacheKey(title, year, kind);
  const cached = memoryCache.get(key);
  if (cached) return cached;
  const viaFichas = await fetchFichasPosterMeta(title, year, kind);
  if (viaFichas) return viaFichas;
  return fetchPosterMeta(title, year, kind);
}

function attachMeta(item: MediaItem, kind: MediaKind): MediaItem {
  const pkind = posterKindFor(item, kind);
  const meta = getCachedMeta(itemName(item), itemYear(item), pkind);
  const cert = getCachedCertificationFor(itemName(item), itemYear(item), pkind);
  let next = item;
  if (meta) {
    next = {
      ...next,
      cover: itemImg(next) || meta.poster || '',
      stream_icon: next.stream_icon || meta.poster || '',
      rating:
        next.rating ??
        (meta.voteAverage && meta.voteAverage > 0
          ? Math.round(meta.voteAverage * 10) / 10
          : undefined),
      genres: next.genres?.length ? next.genres : meta.genres?.length ? meta.genres : undefined,
      overview: next.overview || next.plot || next.description || meta.overview || '',
      releaseDate: next.releaseDate || next.releasedate || meta.releaseDate || '',
      _tmdbId: next._tmdbId ?? meta.tmdbId,
    };
  }
  // Classificação: a do TMDB via /api/certification (getCachedCertification
  // do tmdbCatalog usa a chave kind|tmdbId) ou a guardada por título.
  if (!next._certification) {
    const byId =
      next._tmdbId !== undefined ? getCachedCertification(pkind, next._tmdbId) : undefined;
    if (typeof byId === 'string' && byId) next = { ...next, _certification: byId };
    else if (typeof cert === 'string' && cert) next = { ...next, _certification: cert };
  }
  return next;
}

/**
 * Hook: devolve os itens enriquecidos (poster + nota + géneros + sinopse
 * + classificação quando conhecida) e dispara a procura dos metadados em
 * falta — só para os itens recebidos (a página atual), no máximo 4
 * pedidos de poster e 2 de classificação em simultâneo. Os itens que já
 * têm imagem passam intactos (só lhes falta a nota/classificação).
 */
export function useEnrichedItems<T extends MediaItem>(items: T[], kind: MediaKind): T[] {
  const [version, setVersion] = useState(0);

  useEffect(() => subscribePosterUpdates(() => setVersion((v) => v + 1)), []);

  useEffect(() => {
    for (const item of items) {
      const title = itemName(item);
      if (!title || title === 'Sem título') continue;
      const pkind = posterKindFor(item, kind);
      const key = posterCacheKey(title, itemYear(item), pkind);
      if (!itemImg(item)) {
        if (!memoryCache.has(key) && !negativeCache.has(key) && !requested.has(key)) {
          requested.add(key);
          // Fichas primeiro (pôster local, sem gastar o TMDB), depois o
          // /api/poster — ver fetchEnrichmentMeta.
          void fetchEnrichmentMeta(title, itemYear(item), pkind).catch(() => undefined);
        }
      }
      // Classificação (lazy, só com id TMDB conhecido).
      const meta = memoryCache.get(key);
      const tmdbId = item._tmdbId ?? meta?.tmdbId;
      if (tmdbId && !item._certification) {
        void fetchCertificationForItem({ ...item, _tmdbId: tmdbId }, pkind).catch(
          () => undefined
        );
      }
    }
  }, [items, kind]);

  return useMemo(
    () => items.map((item) => attachMeta(item, kind) as T),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [items, kind, version]
  );
}
