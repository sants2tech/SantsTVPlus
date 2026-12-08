import type { Category, MediaItem, StreamSource } from '../types/media';

export interface RawEmbedTVCategory {
  id: number | string;
  name: string;
}

export interface RawEmbedTVChannel {
  id: string;
  name: string;
  image?: string;
  preview?: string;
  categories?: Array<number | string>;
  url?: string;
}

export interface RawEmbedTVChannelsPayload {
  categories?: RawEmbedTVCategory[];
  channels?: RawEmbedTVChannel[];
}

export interface RawEmbedTVEvent {
  id: number | string;
  slug?: string;
  title?: string;
  league?: { name?: string; image?: string };
  teams?: {
    home?: { name?: string; image?: string };
    away?: { name?: string; image?: string };
  };
  time_start?: string;
  time_end?: string;
  players?: string[];
}

export function mapEmbedTVChannelsResponse(payload: unknown): {
  categories: Category[];
  items: MediaItem[];
} {
  if (!payload || typeof payload !== 'object') {
    return { categories: [], items: [] };
  }

  const raw = payload as RawEmbedTVChannelsPayload;
  const rawCats = Array.isArray(raw.categories) ? raw.categories : [];
  const rawChannels = Array.isArray(raw.channels) ? raw.channels : [];

  const catNameById = new Map<string, string>();
  const categories: Category[] = [];

  for (const cat of rawCats) {
    if (!cat || cat.id == null || !cat.name) continue;
    const idStr = String(cat.id).trim();
    const label = String(cat.name).trim();
    if (!idStr || !label) continue;
    // Skip id "0" ("Todos") because LiveTVGuide provides "Todos os canais"
    if (idStr === '0' || label.toLowerCase() === 'todos') continue;
    catNameById.set(idStr, label);
    categories.push({
      category_id: idStr,
      category_name: label,
      parent_id: 0,
    });
  }

  const seen = new Set<string>();
  const items: MediaItem[] = [];

  for (const ch of rawChannels) {
    if (!ch || !ch.id || !ch.name) continue;
    const chId = String(ch.id).trim();
    const url = String(ch.url || '').trim();
    if (!chId || !url || seen.has(chId)) continue;
    seen.add(chId);

    const rawCatIds = Array.isArray(ch.categories)
      ? ch.categories
          .map((c) => String(c).trim())
          .filter((cid) => cid && cid !== '0')
      : [];
    const categoryIds = [...new Set(rawCatIds)];
    const primaryCategoryId = categoryIds[0] || '0';
    const categoryNames = categoryIds
      .map((cid) => catNameById.get(cid))
      .filter((name): name is string => Boolean(name));

    items.push({
      stream_id: chId,
      id: chId,
      name: String(ch.name).trim(),
      stream_type: 'live',
      stream_icon: String(ch.image || ch.preview || '').trim(),
      preview_image: String(ch.preview || '').trim(),
      stream_url: url,
      embed_players: [url],
      category_id: primaryCategoryId,
      category_ids: categoryIds,
      category_name: categoryNames.join(', ') || 'TV ao Vivo',
      _view: 'canais',
    });
  }

  return { categories, items };
}

export function mapEmbedTVEventsResponse(payload: unknown): MediaItem[] {
  if (!Array.isArray(payload)) return [];

  const out: MediaItem[] = [];
  const seen = new Set<string>();

  for (const ev of payload as RawEmbedTVEvent[]) {
    if (!ev || ev.id == null) continue;
    const rawPlayers = Array.isArray(ev.players)
      ? ev.players.map((p) => String(p || '').trim()).filter((p) => /^https?:\/\//i.test(p))
      : [];
    const players = [...new Set(rawPlayers)];
    if (!players.length) continue;

    const id = `event:${String(ev.id).trim()}`;
    if (seen.has(id)) continue;
    seen.add(id);

    const home = ev.teams?.home?.name?.trim() || '';
    const away = ev.teams?.away?.name?.trim() || '';
    const title = String(ev.title || (home && away ? `${home} x ${away}` : '') || 'Evento ao Vivo').trim();
    const leagueName = String(ev.league?.name || 'Evento ao Vivo').trim();
    const icon =
      String(ev.league?.image || ev.teams?.home?.image || ev.teams?.away?.image || '').trim();

    out.push({
      stream_id: id,
      id,
      name: title,
      stream_type: 'live',
      stream_icon: icon,
      stream_url: players[0],
      embed_players: players,
      category_id: 'events',
      category_ids: ['events'],
      category_name: leagueName,
      event_meta: {
        league: leagueName,
        leagueImage: ev.league?.image || '',
        homeName: home,
        homeImage: ev.teams?.home?.image || '',
        awayName: away,
        awayImage: ev.teams?.away?.image || '',
        timeStart: ev.time_start || '',
        timeEnd: ev.time_end || '',
      },
      _view: 'canais',
    });
  }

  return out;
}

export function buildEmbedStreamSources(item: MediaItem | null | undefined): StreamSource[] {
  if (!item) return [];
  const candidates = [
    ...(Array.isArray(item.embed_players) ? item.embed_players : []),
    ...(item.stream_url ? [item.stream_url] : []),
  ]
    .map((u) => String(u || '').trim())
    .filter((u) => /^https?:\/\//i.test(u));

  const unique = [...new Set(candidates)];
  return unique.map((url, idx) => ({
    url,
    kind: /\.(m3u8|mp4|mkv|webm|ts)(\?|$)/i.test(url) ? 'video' : 'embed',
    label: unique.length > 1 ? `Player ${idx + 1} · KamuflaTV+` : 'KamuflaTV+ · Ao Vivo',
  }));
}

export function extractCleanEmbedHlsUrl(html: string): string | null {
  if (!html || typeof html !== 'string') return null;
  const patterns = [
    /\bconst\s+src\s*=\s*["'](https?:[^"']+\.m3u8[^"']*)["']/i,
    /\bsource\s*:\s*["'](https?:[^"']+\.m3u8[^"']*)["']/i,
    /["'](https?:\\?\/\\?\/[^"']+\.m3u8[^"']*)["']/i,
  ];
  for (const re of patterns) {
    const match = html.match(re);
    if (!match?.[1]) continue;
    const candidate = match[1].replace(/\\\//g, '/').trim();
    if (!/^https?:\/\//i.test(candidate)) continue;
    if (/\/hls\/live\/2000341\/test\/master\.m3u8/i.test(candidate)) continue;
    if (/servetraff|doubleclick|googlesyndication/i.test(candidate)) continue;
    return candidate;
  }
  return null;
}
