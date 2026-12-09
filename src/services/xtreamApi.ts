// ---------------------------------------------------------------------------
// SantsTV+ — cliente Xtream Codes (Fonte da lista › Xtream Codes)
// Usa a player API padrão do Xtream:
//   /player_api.php?username=..&password=..&action=get_live_streams
//   get_live_categories / get_vod_streams / get_vod_categories /
//   get_series / get_series_categories / get_series_info
// Streams: live -> /live/{user}/{pass}/{id}.m3u8
//          filme -> /movie/{user}/{pass}/{id}.{ext}
//          episódio -> /series/{user}/{pass}/{id}.{ext}
// As URLs de stream são quase sempre http: chegam ao player como
// santstv_sources e passam pelo proxy existente (como qualquer fonte
// http), nunca diretas a partir da página https.
// Chamadas à API: hosts https vão diretas; hosts http passam pelo
// /api/proxy (o navegador bloqueia fetch http a partir de página https
// — mixed content). As credenciais ficam só na configuração do
// utilizador (localStorage/conta), nunca em código.
// EPG: o Xtream tem xmltv.php, mas ainda não é ligado ao epgMap
// (falta um parser XMLTV); os canais Xtream ficam sem guia por agora.
// ---------------------------------------------------------------------------

import type { Category, MediaItem, SantsTVEpisode, XtreamConfig } from '../types/media';

const API_TIMEOUT_MS = 12000;

/** Normaliza o host: tira '/' do fim; sem esquema, assume http:// (o padrão dos painéis Xtream). */
export function normalizeXtreamHost(raw: string): string {
  let host = String(raw || '').trim().replace(/\/+$/, '');
  if (!host) return '';
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(host)) host = `http://${host}`;
  try {
    const parsed = new URL(host);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function isXtreamConfigured(cfg: XtreamConfig | null | undefined): cfg is XtreamConfig {
  return Boolean(
    cfg && normalizeXtreamHost(cfg.host) && String(cfg.username || '').trim() && String(cfg.password || '')
  );
}

/** URL da player API para uma ação (com credenciais na query, como o Xtream exige). */
export function xtreamPlayerApiUrl(
  cfg: XtreamConfig,
  action: string,
  extra?: Record<string, string | number>
): string {
  const host = normalizeXtreamHost(cfg.host);
  const params = new URLSearchParams({
    username: String(cfg.username || '').trim(),
    password: String(cfg.password || ''),
    action,
  });
  for (const [k, v] of Object.entries(extra || {})) params.set(k, String(v));
  return `${host}/player_api.php?${params.toString()}`;
}

async function fetchJsonWithTimeout(url: string, timeoutMs: number): Promise<unknown> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('Tempo esgotado ao contactar o servidor.');
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Busca JSON da player API. Hosts https vão diretos; hosts http passam
 * pelo /api/proxy do próprio site (o navegador bloqueia fetch http a
 * partir de uma página https).
 */
export async function fetchXtreamJson(
  cfg: XtreamConfig,
  action: string,
  extra?: Record<string, string | number>,
  timeoutMs = API_TIMEOUT_MS
): Promise<unknown> {
  const apiUrl = xtreamPlayerApiUrl(cfg, action, extra);
  const host = normalizeXtreamHost(cfg.host);
  if (host.startsWith('https:')) {
    return fetchJsonWithTimeout(apiUrl, timeoutMs);
  }
  return fetchJsonWithTimeout(`/api/proxy?url=${encodeURIComponent(apiUrl)}`, timeoutMs);
}

/** URL de stream ao vivo (m3u8). */
export function xtreamLiveStreamUrl(cfg: XtreamConfig, streamId: string | number): string {
  const host = normalizeXtreamHost(cfg.host);
  return `${host}/live/${encodeURIComponent(String(cfg.username || '').trim())}/${encodeURIComponent(
    String(cfg.password || '')
  )}/${encodeURIComponent(String(streamId))}.m3u8`;
}

/** URL de stream de filme. */
export function xtreamMovieStreamUrl(
  cfg: XtreamConfig,
  streamId: string | number,
  containerExtension?: string
): string {
  const host = normalizeXtreamHost(cfg.host);
  const ext = String(containerExtension || 'mp4').replace(/^\./, '') || 'mp4';
  return `${host}/movie/${encodeURIComponent(String(cfg.username || '').trim())}/${encodeURIComponent(
    String(cfg.password || '')
  )}/${encodeURIComponent(String(streamId))}.${ext}`;
}

/** URL de stream de episódio de série. */
export function xtreamEpisodeStreamUrl(
  cfg: XtreamConfig,
  episodeId: string | number,
  containerExtension?: string
): string {
  const host = normalizeXtreamHost(cfg.host);
  const ext = String(containerExtension || 'mp4').replace(/^\./, '') || 'mp4';
  return `${host}/series/${encodeURIComponent(String(cfg.username || '').trim())}/${encodeURIComponent(
    String(cfg.password || '')
  )}/${encodeURIComponent(String(episodeId))}.${ext}`;
}

// --- Tipos da player API (campos usados; o resto é ignorado) --------------

export interface XtreamCategoryRaw {
  category_id?: string | number;
  category_name?: string;
  parent_id?: number;
}

export interface XtreamLiveStreamRaw {
  stream_id?: string | number;
  num?: number;
  name?: string;
  stream_icon?: string;
  category_id?: string | number;
  epg_channel_id?: string;
}

export interface XtreamVodStreamRaw {
  stream_id?: string | number;
  num?: number;
  name?: string;
  stream_icon?: string;
  category_id?: string | number;
  container_extension?: string;
  rating?: string | number;
  year?: string | number;
  plot?: string;
  genre?: string;
  releasedate?: string;
}

export interface XtreamSeriesRaw {
  series_id?: string | number;
  num?: number;
  name?: string;
  cover?: string;
  category_id?: string | number;
  year?: string | number;
  plot?: string;
  genre?: string;
  rating?: string | number;
  releaseDate?: string;
}

export interface XtreamSeriesInfoRaw {
  seasons?: Array<{ season_number?: number; name?: string }>;
  episodes?: Record<string, Array<{ id?: string | number; episode_num?: number; title?: string; container_extension?: string }>>;
}

function toArray(data: unknown): Array<Record<string, unknown>> {
  return Array.isArray(data) ? (data as Array<Record<string, unknown>>) : [];
}

function categoryMapFrom(raw: unknown): Map<string, string> {
  const map = new Map<string, string>();
  for (const c of toArray(raw)) {
    const id = String(c.category_id ?? '').trim();
    const name = String(c.category_name || '').trim();
    if (id && name) map.set(id, name);
  }
  return map;
}

export function mapXtreamCategories(raw: unknown, prefix: string): Category[] {
  const out: Category[] = [];
  const seen = new Set<string>();
  for (const c of toArray(raw)) {
    const id = String(c.category_id ?? '').trim();
    const name = String(c.category_name || '').trim();
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    out.push({ category_id: `${prefix}-${id}`, category_name: name, parent_id: 0 });
  }
  return out;
}

/** Categorias derivadas dos itens (quando a API de categorias falha). */
function deriveCategories(
  items: MediaItem[],
  prefix: string,
  names: Map<string, string>
): Category[] {
  const out: Category[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    const rawId = String(item.category_id ?? '').trim();
    if (!rawId || seen.has(rawId)) continue;
    seen.add(rawId);
    out.push({
      category_id: `${prefix}-${rawId}`,
      category_name: names.get(rawId) || `Categoria ${rawId}`,
      parent_id: 0,
    });
  }
  return out;
}

export function mapXtreamLiveStreams(
  cfg: XtreamConfig,
  raw: unknown,
  categoryNames: Map<string, string>
): MediaItem[] {
  const items: MediaItem[] = [];
  for (const s of toArray(raw)) {
    const streamId = String(s.stream_id ?? '').trim();
    const name = String(s.name || '').trim();
    if (!streamId || !name) continue;
    const url = xtreamLiveStreamUrl(cfg, streamId);
    const catId = String(s.category_id ?? '').trim();
    items.push({
      stream_id: `xtream:live:${streamId}`,
      name,
      stream_type: 'live',
      stream_icon: typeof s.stream_icon === 'string' ? s.stream_icon : '',
      stream_url: url,
      santstv_sources: [{ url, label: 'Xtream', kind: 'video' }],
      category_id: catId || undefined,
      category_name: categoryNames.get(catId) || undefined,
      channel_number: typeof s.num === 'number' ? s.num : undefined,
      epg_slug: typeof s.epg_channel_id === 'string' && s.epg_channel_id ? s.epg_channel_id : undefined,
      _view: 'canais',
      _srcType: 'tv',
      _srcId: streamId,
    });
  }
  return items;
}

export function mapXtreamVodStreams(
  cfg: XtreamConfig,
  raw: unknown,
  categoryNames: Map<string, string>
): MediaItem[] {
  const items: MediaItem[] = [];
  for (const s of toArray(raw)) {
    const streamId = String(s.stream_id ?? '').trim();
    const name = String(s.name || '').trim();
    if (!streamId || !name) continue;
    const ext = typeof s.container_extension === 'string' ? s.container_extension : 'mp4';
    const url = xtreamMovieStreamUrl(cfg, streamId, ext);
    const catId = String(s.category_id ?? '').trim();
    items.push({
      stream_id: `xtream:movie:${streamId}`,
      name,
      stream_icon: typeof s.stream_icon === 'string' ? s.stream_icon : '',
      stream_url: url,
      santstv_sources: [{ url, label: 'Xtream', kind: 'video' }],
      category_id: catId || undefined,
      category_name: categoryNames.get(catId) || undefined,
      container_extension: ext,
      rating: s.rating != null ? String(s.rating) : undefined,
      year: s.year != null ? String(s.year) : undefined,
      description: typeof s.plot === 'string' ? s.plot : undefined,
      genre: typeof s.genre === 'string' ? s.genre : undefined,
      releasedate: typeof s.releasedate === 'string' ? s.releasedate : undefined,
      _view: 'filmes',
      _srcType: 'movie',
      _srcId: streamId,
    });
  }
  return items;
}

export function mapXtreamSeries(
  raw: unknown,
  categoryNames: Map<string, string>
): MediaItem[] {
  const items: MediaItem[] = [];
  for (const s of toArray(raw)) {
    const seriesId = String(s.series_id ?? '').trim();
    const name = String(s.name || '').trim();
    if (!seriesId || !name) continue;
    const catId = String(s.category_id ?? '').trim();
    items.push({
      stream_id: `xtream:series:${seriesId}`,
      series_id: seriesId,
      name,
      cover: typeof s.cover === 'string' ? s.cover : '',
      stream_icon: typeof s.cover === 'string' ? s.cover : '',
      category_id: catId || undefined,
      category_name: categoryNames.get(catId) || undefined,
      year: s.year != null ? String(s.year) : undefined,
      description: typeof s.plot === 'string' ? s.plot : undefined,
      genre: typeof s.genre === 'string' ? s.genre : undefined,
      rating: s.rating != null ? String(s.rating) : undefined,
      releaseDate: typeof s.releaseDate === 'string' ? s.releaseDate : undefined,
      _view: 'series',
      _srcType: 'series',
      _srcId: seriesId,
    });
  }
  return items;
}

/** Episódios de get_series_info: { "1": [{id, episode_num, title, container_extension}] } */
export function mapXtreamSeriesInfo(cfg: XtreamConfig, raw: unknown): Record<string, SantsTVEpisode[]> {
  const out: Record<string, SantsTVEpisode[]> = {};
  const obj = raw && typeof raw === 'object' ? (raw as XtreamSeriesInfoRaw) : null;
  const episodes = obj?.episodes && typeof obj.episodes === 'object' ? obj.episodes : {};
  for (const [seasonKey, list] of Object.entries(episodes)) {
    const season = String(Number(seasonKey) || seasonKey);
    const eps: SantsTVEpisode[] = [];
    for (const ep of Array.isArray(list) ? list : []) {
      const id = String(ep.id ?? '').trim();
      if (!id) continue;
      const ext = typeof ep.container_extension === 'string' ? ep.container_extension : 'mp4';
      eps.push({
        season,
        episode: String(ep.episode_num ?? ''),
        sources: [
          {
            url: xtreamEpisodeStreamUrl(cfg, id, ext),
            label: ep.title ? `Ep. ${ep.episode_num ?? ''} · ${ep.title}` : `Episódio ${ep.episode_num ?? ''}`,
            kind: 'video',
          },
        ],
      });
    }
    if (eps.length) out[season] = eps.sort((a, b) => Number(a.episode) - Number(b.episode));
  }
  return out;
}

// --- Orquestração ------------------------------------------------------------

export interface XtreamTestResult {
  live: number;
  vod: number;
  series: number;
}

/** Testa a ligação: devolve quantos canais/filmes/séries a API encontrou. */
export async function testXtreamConnection(cfg: XtreamConfig): Promise<XtreamTestResult> {
  if (!isXtreamConfigured(cfg)) {
    throw new Error('Preencha o servidor, o usuário e a senha do Xtream Codes.');
  }
  const [live, vod, series] = await Promise.all([
    fetchXtreamJson(cfg, 'get_live_streams'),
    fetchXtreamJson(cfg, 'get_vod_streams'),
    fetchXtreamJson(cfg, 'get_series'),
  ]);
  return {
    live: toArray(live).length,
    vod: toArray(vod).length,
    series: toArray(series).length,
  };
}

export interface XtreamCatalogsResult {
  channels: MediaItem[];
  movies: MediaItem[];
  series: MediaItem[];
  channelCategories: Category[];
  movieCategories: Category[];
  seriesCategories: Category[];
  errors: string[];
}

export async function fetchXtreamCatalogs(cfg: XtreamConfig): Promise<XtreamCatalogsResult> {
  const errors: string[] = [];
  const [liveCats, live, vodCats, vod, seriesCats, series] = await Promise.all([
    fetchXtreamJson(cfg, 'get_live_categories').catch((e) => {
      errors.push(e instanceof Error ? e.message : String(e));
      return null;
    }),
    fetchXtreamJson(cfg, 'get_live_streams').catch((e) => {
      errors.push(e instanceof Error ? e.message : String(e));
      return null;
    }),
    fetchXtreamJson(cfg, 'get_vod_categories').catch((e) => {
      errors.push(e instanceof Error ? e.message : String(e));
      return null;
    }),
    fetchXtreamJson(cfg, 'get_vod_streams').catch((e) => {
      errors.push(e instanceof Error ? e.message : String(e));
      return null;
    }),
    fetchXtreamJson(cfg, 'get_series_categories').catch((e) => {
      errors.push(e instanceof Error ? e.message : String(e));
      return null;
    }),
    fetchXtreamJson(cfg, 'get_series').catch((e) => {
      errors.push(e instanceof Error ? e.message : String(e));
      return null;
    }),
  ]);

  const liveNames = categoryMapFrom(liveCats);
  const vodNames = categoryMapFrom(vodCats);
  const seriesNames = categoryMapFrom(seriesCats);
  const channels = mapXtreamLiveStreams(cfg, live, liveNames);
  const movies = mapXtreamVodStreams(cfg, vod, vodNames);
  const seriesItems = mapXtreamSeries(series, seriesNames);

  const channelCategories =
    mapXtreamCategories(liveCats, 'xtream-live').length > 0
      ? mapXtreamCategories(liveCats, 'xtream-live')
      : deriveCategories(channels, 'xtream-live', liveNames);
  const movieCategories =
    mapXtreamCategories(vodCats, 'xtream-vod').length > 0
      ? mapXtreamCategories(vodCats, 'xtream-vod')
      : deriveCategories(movies, 'xtream-vod', vodNames);
  const seriesCategories =
    mapXtreamCategories(seriesCats, 'xtream-series').length > 0
      ? mapXtreamCategories(seriesCats, 'xtream-series')
      : deriveCategories(seriesItems, 'xtream-series', seriesNames);

  return { channels, movies, series: seriesItems, channelCategories, movieCategories, seriesCategories, errors };
}

/** Episódios de uma série Xtream (carregados a pedido no detalhe). */
export async function fetchXtreamSeriesEpisodes(
  cfg: XtreamConfig,
  seriesId: string
): Promise<Record<string, SantsTVEpisode[]>> {
  const id = String(seriesId || '').trim();
  if (!id) return {};
  const data = await fetchXtreamJson(cfg, 'get_series_info', { series_id: id });
  return mapXtreamSeriesInfo(cfg, data);
}
