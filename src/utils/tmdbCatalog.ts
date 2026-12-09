// ---------------------------------------------------------------------------
// SantsTV+ — catálogo TMDB (géneros, lançamentos, classificação)
// O catálogo local só traz título + ano + streams — sem género, nota ou
// classificação. Estes metadados vêm do TMDB (/api/genres, /api/discover,
// /api/certification) e só se aplicam a títulos que existem no catálogo
// local (são os únicos com stream): o cruzamento é por título normalizado
// + ano, com o mesmo limiar rigoroso do /api/poster (Dice >= 0.6).
// Nunca se mostra um título do TMDB sem stream local, nem uma nota ou
// classificação inventada: sem dados TMDB, não se mostra nada.
// ---------------------------------------------------------------------------

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MediaItem, MediaKind } from '../types/media';
import { itemId, itemName } from './catalog';

export type TmdbKind = 'movie' | 'tv';

export interface TmdbGenre {
  id: number;
  name: string;
}

export interface TmdbDiscoverItem {
  tmdbId: number;
  title: string;
  year: string;
  releaseDate: string;
  poster: string;
  genreIds: number[];
  genres: string[];
  voteAverage: number;
  overview: string;
}

export const LANCAMENTOS_CATEGORY_ID = 'tmdb:lancamentos';
export const TMDB_GENRE_PREFIX = 'tmdb:genre:';

/** Id de categoria TMDB a partir do id numérico do género. */
export function tmdbGenreCategoryId(genreId: number): string {
  return `${TMDB_GENRE_PREFIX}${genreId}`;
}

export function isTmdbCategoryId(categoryId: string | null | undefined): boolean {
  return !!categoryId && categoryId.startsWith('tmdb:');
}

export function isLancamentosCategoryId(categoryId: string | null | undefined): boolean {
  return categoryId === LANCAMENTOS_CATEGORY_ID;
}

/** Id numérico do género de um id de categoria 'tmdb:genre:<id>' (0 = inválido). */
export function tmdbGenreIdFromCategoryId(categoryId: string | null | undefined): number {
  if (!categoryId || !categoryId.startsWith(TMDB_GENRE_PREFIX)) return 0;
  const n = Number.parseInt(categoryId.slice(TMDB_GENRE_PREFIX.length), 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** Normalização de título para casamento (igual à do /api/poster, sem acentos). */
export function normalizeTmdbTitle(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((token) => token && !TMDB_STOPWORDS.has(token))
    .join(' ')
    .trim();
}

const TMDB_STOPWORDS = new Set([
  'the', 'a', 'an', 'o', 'os', 'as', 'de', 'do', 'da', 'dos', 'das', 'e', 'em',
  'um', 'uma', 'uns', 'umas', 'el', 'la', 'los', 'las', 'del', 'en', 'y', 'le',
  'les', 'des', 'du',
]);

/** Semelhança Dice sobre tokens (0..1) — mesmo critério do /api/poster. */
export function tmdbTitleScore(a: string, b: string): number {
  const setA = new Set(normalizeTmdbTitle(a).split(' ').filter(Boolean));
  const setB = new Set(normalizeTmdbTitle(b).split(' ').filter(Boolean));
  if (!setA.size || !setB.size) return 0;
  let inter = 0;
  for (const token of setA) if (setB.has(token)) inter++;
  return (2 * inter) / (setA.size + setB.size);
}

interface LocalEntry {
  item: MediaItem;
  normalized: string;
  tokens: Set<string>;
  year: string;
}

function localYear(item: MediaItem): string {
  return String(item.year || item.releasedate || item.releaseDate || '').slice(0, 4);
}

/**
 * Índice invertido por token para casar títulos TMDB com o catálogo local
 * sem varrer os ~33 mil filmes a cada página de descoberta.
 */
export function buildLocalTitleIndex(items: MediaItem[]): {
  entries: LocalEntry[];
  byToken: Map<string, LocalEntry[]>;
} {
  const entries: LocalEntry[] = [];
  const byToken = new Map<string, LocalEntry[]>();
  for (const item of items || []) {
    const normalized = normalizeTmdbTitle(itemName(item));
    if (!normalized) continue;
    const entry: LocalEntry = {
      item,
      normalized,
      tokens: new Set(normalized.split(' ').filter(Boolean)),
      year: localYear(item),
    };
    entries.push(entry);
    for (const token of entry.tokens) {
      const list = byToken.get(token);
      if (list) list.push(entry);
      else byToken.set(token, [entry]);
    }
  }
  return { entries, byToken };
}

/**
 * Casa um título TMDB com um item local: Dice >= 0.6 e, quando ambos têm
 * ano, o ano tem de ser igual. Devolve null quando nada casa.
 */
export function matchLocalItem(
  discoverItem: TmdbDiscoverItem,
  index: { entries: LocalEntry[]; byToken: Map<string, LocalEntry[]> }
): MediaItem | null {
  const normalized = normalizeTmdbTitle(discoverItem.title);
  if (!normalized) return null;
  const tokens = new Set(normalized.split(' ').filter(Boolean));
  const candidates = new Map<LocalEntry, boolean>();
  for (const token of tokens) {
    for (const entry of index.byToken.get(token) || []) candidates.set(entry, true);
  }
  let best: LocalEntry | null = null;
  let bestScore = 0;
  for (const entry of candidates.keys()) {
    let inter = 0;
    for (const token of tokens) if (entry.tokens.has(token)) inter++;
    const score = (2 * inter) / (tokens.size + entry.tokens.size);
    if (score < 0.6) continue;
    if (discoverItem.year && entry.year && discoverItem.year !== entry.year) continue;
    if (score > bestScore) {
      best = entry;
      bestScore = score;
    }
  }
  return best ? best.item : null;
}

/**
 * Cruza uma página de descoberta TMDB com o catálogo local, na ordem do
 * TMDB (a mais recente / mais popular primeiro), anexando os metadados
 * TMDB ao item local (que mantém os streams). Só devolve itens locais.
 */
export function intersectDiscoverWithLocal(
  discoverItems: TmdbDiscoverItem[],
  localItems: MediaItem[],
  index?: { entries: LocalEntry[]; byToken: Map<string, LocalEntry[]> }
): MediaItem[] {
  const idx = index || buildLocalTitleIndex(localItems);
  const seen = new Set<string>();
  const out: MediaItem[] = [];
  for (const d of discoverItems || []) {
    const local = matchLocalItem(d, idx);
    if (!local) continue;
    const id = itemId(local);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(attachTmdbMeta(local, d));
  }
  return out;
}

/** Anexa metadados TMDB a um item local, sem apagar dados que já existam. */
export function attachTmdbMeta(item: MediaItem, meta: TmdbDiscoverItem): MediaItem {
  return {
    ...item,
    cover: item.cover || item.stream_icon || meta.poster || '',
    stream_icon: item.stream_icon || meta.poster || '',
    rating:
      item.rating ??
      (meta.voteAverage > 0 ? Math.round(meta.voteAverage * 10) / 10 : undefined),
    genres: item.genres?.length ? item.genres : meta.genres.length ? meta.genres : undefined,
    overview: item.overview || item.plot || item.description || meta.overview || '',
    releaseDate: item.releaseDate || item.releasedate || meta.releaseDate || '',
    _tmdbId: meta.tmdbId,
  };
}

// --- Géneros TMDB -----------------------------------------------------------

const genreCache = new Map<TmdbKind, TmdbGenre[]>();
const genreInflight = new Map<TmdbKind, Promise<TmdbGenre[]>>();

/** Lista de géneros TMDB em pt-BR (em cache; sem chave, lista vazia). */
export async function fetchTmdbGenres(kind: TmdbKind): Promise<TmdbGenre[]> {
  const cached = genreCache.get(kind);
  if (cached) return cached;
  const existing = genreInflight.get(kind);
  if (existing) return existing;
  const promise = (async (): Promise<TmdbGenre[]> => {
    try {
      const res = await fetch(`/api/genres?kind=${kind}`, {
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) return [];
      const data = (await res.json()) as { genres?: unknown };
      const list = Array.isArray(data.genres)
        ? (data.genres as Array<{ id?: unknown; name?: unknown }>)
            .filter((g) => typeof g.id === 'number' && typeof g.name === 'string')
            .map((g) => ({ id: g.id as number, name: g.name as string }))
        : [];
      genreCache.set(kind, list);
      return list;
    } catch {
      return [];
    } finally {
      genreInflight.delete(kind);
    }
  })();
  genreInflight.set(kind, promise);
  return promise;
}

/** Hook: géneros TMDB do tipo pedido (carrega uma vez). */
export function useTmdbGenres(kind: TmdbKind): {
  genres: TmdbGenre[];
  loading: boolean;
  error: string | null;
} {
  const [genres, setGenres] = useState<TmdbGenre[]>(() => genreCache.get(kind) || []);
  const [loading, setLoading] = useState(() => !genreCache.has(kind));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (genreCache.has(kind)) {
      setGenres(genreCache.get(kind) || []);
      setLoading(false);
      return;
    }
    setLoading(true);
    void fetchTmdbGenres(kind)
      .then((list) => {
        if (cancelled) return;
        setGenres(list);
        setLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setError('Não foi possível carregar os géneros.');
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [kind]);

  return { genres, loading, error };
}

// --- Descoberta (Lançamentos / género) --------------------------------------

export interface DiscoverResponse {
  results: TmdbDiscoverItem[];
  page: number;
  totalPages: number;
  totalResults: number;
  error?: string;
}

async function fetchDiscoverPage(
  kind: TmdbKind,
  mode: 'lancamentos' | 'genre',
  genreId: number,
  page: number
): Promise<DiscoverResponse> {
  const params = new URLSearchParams({
    kind,
    page: String(page),
  });
  if (mode === 'lancamentos') params.set('window', '8m');
  else if (genreId > 0) params.set('genre', String(genreId));
  const res = await fetch(`/api/discover?${params.toString()}`, {
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = (await res.json()) as DiscoverResponse;
  return {
    results: Array.isArray(data.results) ? data.results : [],
    page: typeof data.page === 'number' ? data.page : page,
    totalPages: typeof data.totalPages === 'number' ? data.totalPages : 0,
    totalResults: typeof data.totalResults === 'number' ? data.totalResults : 0,
    error: typeof data.error === 'string' ? data.error : undefined,
  };
}

export interface TmdbBrowseState {
  items: MediaItem[];
  loading: boolean;
  error: string | null;
  hasMore: boolean;
  loadMore: () => void;
}

/**
 * Hook: navegação TMDB (Lançamentos ou um género). Só corre quando a
 * seleção é uma categoria TMDB; caso contrário devolve null e o App usa
 * o caminho local habitual. Cada "carregar mais" busca páginas do TMDB
 * até juntar 24 títulos locais novos (máx. 3 páginas por ação) — uma
 * página TMDB de 20 resultados raramente casa toda com o catálogo local.
 */
export function useTmdbBrowse(
  kind: TmdbKind,
  selection: string | null,
  localItems: MediaItem[],
  isBlocked: (item: MediaItem) => boolean
): TmdbBrowseState | null {
  const mode: 'lancamentos' | 'genre' | null = isLancamentosCategoryId(selection)
    ? 'lancamentos'
    : tmdbGenreIdFromCategoryId(selection) > 0
      ? 'genre'
      : null;
  const genreId = tmdbGenreIdFromCategoryId(selection);

  const [items, setItems] = useState<MediaItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const pageRef = useRef(1);
  const totalPagesRef = useRef(0);
  const loadingRef = useRef(false);
  const indexRef = useRef<{ entries: LocalEntry[]; byToken: Map<string, LocalEntry[]> } | null>(null);
  const indexKeyRef = useRef<MediaItem[] | null>(null);

  const getIndex = useCallback(() => {
    if (indexRef.current && indexKeyRef.current === localItems) return indexRef.current;
    const idx = buildLocalTitleIndex(localItems);
    indexRef.current = idx;
    indexKeyRef.current = localItems;
    return idx;
  }, [localItems]);

  const loadPages = useCallback(
    async (fromPage: number) => {
      if (!mode || loadingRef.current) return;
      loadingRef.current = true;
      setLoading(true);
      setError(null);
      try {
        const idx = getIndex();
        const seenIds = new Set<string>();
        let page = fromPage;
        let added: MediaItem[] = [];
        let lastTotalPages = totalPagesRef.current;
        // Buscar páginas até juntar títulos suficientes ou esgotar o lote.
        for (let fetched = 0; fetched < 3; fetched++) {
          if (page > lastTotalPages && lastTotalPages > 0) break;
          const data = await fetchDiscoverPage(kind, mode, genreId, page);
          if (data.error && !data.results.length) {
            setError(data.error);
            break;
          }
          lastTotalPages = data.totalPages;
          totalPagesRef.current = data.totalPages;
          const matched = intersectDiscoverWithLocal(data.results, localItems, idx).filter(
            (item) => !isBlocked(item)
          );
          const fresh = matched.filter((item) => {
            const id = itemId(item);
            if (seenIds.has(id)) return false;
            seenIds.add(id);
            return true;
          });
          added = [...added, ...fresh];
          page++;
          if (added.length >= 24) break;
          if (page > data.totalPages) break;
        }
        pageRef.current = page;
        setHasMore(page <= lastTotalPages);
        if (added.length) {
          setItems((prev) => {
            const prevIds = new Set(prev.map((i) => itemId(i)));
            return [...prev, ...added.filter((i) => !prevIds.has(itemId(i)))];
          });
        }
      } catch {
        setError('Não foi possível carregar esta categoria do TMDB.');
      } finally {
        loadingRef.current = false;
        setLoading(false);
      }
    },
    [mode, kind, genreId, getIndex, localItems, isBlocked]
  );

  useEffect(() => {
    setItems([]);
    setError(null);
    setHasMore(false);
    pageRef.current = 1;
    totalPagesRef.current = 0;
    if (!mode) return;
    void loadPages(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, genreId, kind, localItems]);

  const loadMore = useCallback(() => {
    if (!mode) return;
    void loadPages(pageRef.current);
  }, [mode, loadPages]);

  const state = useMemo<TmdbBrowseState | null>(() => {
    if (!mode) return null;
    return { items, loading, error, hasMore, loadMore };
  }, [mode, items, loading, error, hasMore, loadMore]);

  return state;
}

// --- Classificação indicativa ------------------------------------------------

const certCache = new Map<string, string | null>();
const certNegative = new Set<string>();
const certInflight = new Map<string, Promise<string | null>>();

function certCacheKey(kind: TmdbKind, tmdbId: number): string {
  return `${kind}|${tmdbId}`;
}

/** Classificação em cache (memória) ou undefined quando ainda não se sabe. */
export function getCachedCertification(kind: TmdbKind, tmdbId: number): string | null | undefined {
  const key = certCacheKey(kind, tmdbId);
  if (certCache.has(key)) return certCache.get(key) ?? null;
  if (certNegative.has(key)) return null;
  return undefined;
}

/** Busca a classificação indicativa (BR, senão US) de um título TMDB. */
export async function fetchCertification(kind: TmdbKind, tmdbId: number): Promise<string | null> {
  const key = certCacheKey(kind, tmdbId);
  const cached = certCache.get(key);
  if (cached !== undefined) return cached;
  if (certNegative.has(key)) return null;
  const existing = certInflight.get(key);
  if (existing) return existing;
  const promise = (async (): Promise<string | null> => {
    try {
      const params = new URLSearchParams({ kind, tmdbId: String(tmdbId) });
      const res = await fetch(`/api/certification?${params.toString()}`, {
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { certification?: unknown };
      const cert =
        typeof data?.certification === 'string' && data.certification.trim()
          ? data.certification.trim()
          : null;
      if (cert) certCache.set(key, cert);
      else certNegative.add(key);
      return cert;
    } catch {
      certNegative.add(key);
      return null;
    } finally {
      certInflight.delete(key);
    }
  })();
  certInflight.set(key, promise);
  return promise;
}

/**
 * Hook: classificação do título aberto. Devolve undefined enquanto carrega,
 * null quando o TMDB não tem classificação, ou a classificação (ex.: "12").
 */
export function useCertification(kind: TmdbKind, tmdbId: number | undefined): string | null | undefined {
  const [cert, setCert] = useState<string | null | undefined>(() =>
    tmdbId ? getCachedCertification(kind, tmdbId) : null
  );

  useEffect(() => {
    if (!tmdbId) {
      setCert(null);
      return;
    }
    const cached = getCachedCertification(kind, tmdbId);
    if (cached !== undefined) {
      setCert(cached);
      return;
    }
    let cancelled = false;
    setCert(undefined);
    void fetchCertification(kind, tmdbId).then((value) => {
      if (!cancelled) setCert(value);
    });
    return () => {
      cancelled = true;
    };
  }, [kind, tmdbId]);

  return cert;
}

/** Classe visual do selo de classificação (cores do padrão brasileiro). */
export function certificationBadgeClass(cert: string): string {
  const c = String(cert || '').trim().toUpperCase();
  if (c === 'L' || c === 'LIVRE') return 'bg-[#16A34A] text-white';
  if (c === '10') return 'bg-[#2563EB] text-white';
  if (c === '12') return 'bg-[#CA8A04] text-white';
  if (c === '14') return 'bg-[#EA580C] text-white';
  if (c === '16') return 'bg-[#DC2626] text-white';
  if (c === '18') return 'bg-[#7F1D1D] text-white';
  return 'bg-[#17213B] text-[#F4F7FF] border border-white/20';
}

/** Rótulo curto do selo (ex.: "12" -> "12"). */
export function certificationLabel(cert: string): string {
  return String(cert || '').trim();
}
