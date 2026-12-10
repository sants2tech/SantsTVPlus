import type { CatalogMap, Category, MediaItem, MediaKind, StreamSource } from '../types/media';
import { channelLogoFor } from './channelLogos';
import { validateProxyReferer, validateProxyUserAgent } from './streamProxy';

export const adultCategoryRegex =
  /adult(?:o|a|os|as|s)?|\b(?:18\s*\+|\+\s*18|mais\s*18)\b|\bxxx+\b|\b(?:porn|porno|pornografia|pornô|hentai)\b|\b(?:er[oó]tic|erotic|sensual|sexo|sexual|nude|nudes|nudist|naked)\w*|\b(?:onlyfans|olyfans|fansly)\b|\b(?:safada|safados|ninfeta|tarado|tarados|masturb|fetiche|fetish|prostitut|acompanhante)\w*|\bhot\s*(?:club|girls?|videos?)\b/i;

export const badItemRegex =
  /adulto|hentai|18\s*\+|porn|xxx|er[oó]tic|erotic|pornografia|sensual|\bhot\b|safada|ninfeta|tarado|masturb|sexo|sexual|onlyfans|olyfans/i;

export function itemId(item: MediaItem | null | undefined): string {
  if (!item) return '';
  if (item.stream_id != null) return String(item.stream_id);
  if (item.series_id != null) return String(item.series_id);
  if (item.id != null) return String(item.id);
  return '';
}

export function itemName(item: MediaItem | null | undefined): string {
  if (!item) return 'Sem título';
  return item.name || item.title || 'Sem título';
}

export function itemImg(item: MediaItem | null | undefined): string {
  if (!item) return '';
  return (
    item.stream_icon ||
    item.cover ||
    item.movie_image ||
    // Canais sem `logo:` no catálogo: mapa de logos oficiais (TNT Sports,
    // Prime Video). Não inventa logos — fora do mapa, devolve '' e o
    // MediaImage mostra o emblema de letras.
    channelLogoFor(itemName(item))
  );
}

export function isKidsCategoryName(name: string | undefined | null): boolean {
  const normalized = String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('pt-BR');
  return /infantil|infantis|animacao|animacoes|animada|animadas|animado|animados|funimation|crunchyroll|desenho|kids/.test(
    normalized
  );
}

export function categoryKey(view: string, categoryId: string | number): string {
  return `${view}:${String(categoryId)}`;
}

export function itemBlockKey(view: string, id: string | number): string {
  return `${view}:${String(id)}`;
}

export function isAdultCategory(category: Category | null | undefined): boolean {
  return !!category && adultCategoryRegex.test(String(category.category_name || ''));
}

export function isCategoryBlocked(
  view: string,
  category: Category,
  categoryPrefs: Record<string, boolean>
): boolean {
  const key = categoryKey(view, category.category_id);
  return Object.prototype.hasOwnProperty.call(categoryPrefs, key)
    ? categoryPrefs[key] === true
    : isAdultCategory(category);
}

export function isExplicitItemBlocked(
  item: MediaItem,
  view: string | undefined,
  blockedItems: Set<string>
): boolean {
  const actualView = item._view || view || 'filmes';
  return blockedItems.has(itemBlockKey(actualView, itemId(item)));
}

export function itemCategoryIds(item: MediaItem | null | undefined): string[] {
  if (!item) return [];
  const ids: string[] = [];
  if (Array.isArray(item.category_ids)) {
    item.category_ids.forEach((c) => {
      const s = String(c || '').trim();
      if (s && s !== '0') ids.push(s);
    });
  }
  if (item.category_id != null) {
    const s = String(item.category_id).trim();
    if (s && s !== '0') ids.push(s);
  }
  return [...new Set(ids)];
}

export function itemMatchesCategory(item: MediaItem | null | undefined, categoryId: string | null): boolean {
  if (!categoryId) return true;
  const target = String(categoryId);
  return itemCategoryIds(item).includes(target);
}

export function categoryForItem(
  item: MediaItem,
  view: MediaKind | undefined,
  catalogs: CatalogMap
): { view: MediaKind; category: Category } | null {
  const ids = itemCategoryIds(item);
  if (!ids.length) return null;
  const actualView = item._view || view;
  const views: MediaKind[] = actualView ? [actualView] : ['canais', 'filmes', 'series'];
  for (const v of views) {
    for (const id of ids) {
      const found = (catalogs[v]?.categories || []).find((c) => String(c.category_id) === id);
      if (found) return { view: v, category: found };
    }
  }
  return null;
}

export function itemCategoryBlocked(
  item: MediaItem,
  view: MediaKind | undefined,
  catalogs: CatalogMap,
  categoryPrefs: Record<string, boolean>
): boolean {
  const ids = itemCategoryIds(item);
  const actualView = item._view || view;
  const views: MediaKind[] = actualView ? [actualView] : ['canais', 'filmes', 'series'];
  for (const v of views) {
    for (const id of ids) {
      const found = (catalogs[v]?.categories || []).find((c) => String(c.category_id) === id);
      if (found && isCategoryBlocked(v, found, categoryPrefs)) {
        return true;
      }
    }
  }
  return false;
}

export function visibleItems(
  items: MediaItem[],
  view: string | undefined,
  catalogs: CatalogMap,
  categoryPrefs: Record<string, boolean>,
  blockedItems: Set<string>
): MediaItem[] {
  return (items || []).filter((item) => {
    const itemView = (item._view || view) as MediaKind | undefined;
    if (!itemView) return true;
    if (itemView === 'canais' || itemView === 'filmes' || itemView === 'series') {
      if (itemCategoryBlocked(item, itemView, catalogs, categoryPrefs)) {
        return false;
      }
    }
    return !isExplicitItemBlocked(item, itemView, blockedItems);
  });
}

export function localDayKey(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate()
  ).padStart(2, '0')}`;
}

export function dailyHighlights(
  filmes: MediaItem[],
  series: MediaItem[],
  dayKey = localDayKey()
): Array<{ item: MediaItem; view: 'filmes' | 'series' }> {
  const pool: Array<{ item: MediaItem; view: 'filmes' | 'series' }> = [
    ...filmes.map((item) => ({ item, view: 'filmes' as const })),
    ...series.map((item) => ({ item, view: 'series' as const })),
  ];
  const score = (value: string) => {
    let h = 2166136261;
    for (let i = 0; i < value.length; i++) {
      h ^= value.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  };
  return pool
    .map((entry) => ({
      ...entry,
      _dailyScore: score(`${dayKey}|${entry.view}|${itemId(entry.item)}`),
    }))
    .sort((a, b) => a._dailyScore - b._dailyScore)
    .slice(0, 8)
    .map(({ item, view }) => ({ item, view }));
}

export function relatedMediaItems(
  allItems: MediaItem[],
  currentItem: MediaItem | null,
  filterCategoryId?: string | null,
  limit = 16
): MediaItem[] {
  const currentId = currentItem ? itemId(currentItem) : '';
  let items = allItems.filter((it) => itemId(it) !== currentId);
  const genreTokens = String(
    (currentItem && (currentItem.genre || (currentItem.genres || []).join(', '))) || ''
  )
    .toLowerCase()
    .split(/[,|/]+/)
    .map((x) => x.trim())
    .filter(Boolean);

  const score = (item: MediaItem) => {
    let n = 0;
    if (currentItem && currentItem.category_id != null && String(item.category_id) === String(currentItem.category_id)) {
      n += 3;
    }
    const genres = String(item.genre || (item.genres || []).join(', ') || '').toLowerCase();
    genreTokens.forEach((g) => {
      if (g && genres.includes(g)) n += 2;
    });
    return n;
  };

  items = items.slice().sort((a, b) => score(b) - score(a));
  if (filterCategoryId) {
    items = items.filter((it) => String(it.category_id) === String(filterCategoryId));
  }
  return items.slice(0, limit);
}

export interface RawStremioStream {
  url?: string;
  name?: string;
  title?: string;
  description?: string;
  behaviorHints?: {
    notWebReady?: boolean;
    /** Cabeçalhos que o addon pede ao buscar o stream (ex.: Fenix TV). */
    proxyHeaders?: { request?: Record<string, unknown> };
  };
}

/**
 * Cabeçalhos de um stream Stremio (`behaviorHints.proxyHeaders.request`):
 * só `Referer` e `User-Agent` são aproveitados — e só depois de validados
 * (mesma regra do proxy: sem Origin, sem cabeçalhos arbitrários, sem
 * endereços privados). Qualquer outro campo é ignorado. A busca é
 * insensível a maiúsculas/minúsculas no nome do cabeçalho.
 */
export function extractStremioProxyHeaders(stream: RawStremioStream): {
  referer?: string;
  userAgent?: string;
} {
  const request = stream?.behaviorHints?.proxyHeaders?.request;
  if (!request || typeof request !== 'object') return {};
  const out: { referer?: string; userAgent?: string } = {};
  for (const [key, value] of Object.entries(request)) {
    const lower = String(key).toLowerCase();
    if (lower === 'referer' && !out.referer) {
      const ref = validateProxyReferer(value);
      if (ref) out.referer = ref;
    } else if (lower === 'user-agent' && !out.userAgent) {
      const ua = validateProxyUserAgent(value);
      if (ua) out.userAgent = ua;
    }
    // Origin e tudo o resto: ignorado — o proxy não precisa deles.
  }
  return out;
}

export function rankStreamSources(streams: RawStremioStream[]): RawStremioStream[] {
  const valid = (streams || []).filter(
    (s) => s && typeof s.url === 'string' && /^https?:/i.test(s.url)
  );
  const unique = valid.filter((s, i, a) => a.findIndex((x) => x.url === s.url) === i);

  const sourceRank = (s: RawStremioStream) => {
    const url = String(s.url || '').toLowerCase();
    const hint = s.behaviorHints && s.behaviorHints.notWebReady ? 2 : 0;
    if (/\.m3u8(?:\?|$)/i.test(url)) return hint;
    if (/\.(mp4|webm|mkv)(?:\?|$)/i.test(url) || /\/movie\//i.test(url)) return 1 + hint;
    if (/\.ts(?:\?|$)/i.test(url)) return 6 + hint;
    return 3 + hint;
  };

  return unique.sort((a, b) => sourceRank(a) - sourceRank(b));
}

export function formatSourceLabel(stream: RawStremioStream, index: number): string {
  const clean = (t: string | undefined) => String(t || '').replace(/\s+/g, ' ').trim();
  let text = [clean(stream.name), clean(stream.title || stream.description)].filter(Boolean).join(' — ');
  if (text.length > 56) text = text.slice(0, 53).trimEnd() + '…';
  const warn = stream.behaviorHints && stream.behaviorHints.notWebReady ? ' (pode não abrir)' : '';
  return `Fonte ${index + 1}${text ? ' · ' + text : ''}${warn}`;
}

export function buildRankedSources(streams: RawStremioStream[]): StreamSource[] {
  return rankStreamSources(streams).map((s, i) => ({
    url: String(s.url),
    label: formatSourceLabel(s, i),
    ...extractStremioProxyHeaders(s),
  }));
}

export function formatPlaybackTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const sec = Math.floor(seconds % 60);
  return (h > 0 ? `${h}:` : '') + `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}
