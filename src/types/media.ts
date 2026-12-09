// ---------------------------------------------------------------------------
// SantsTV+ — tipos partilhados
// RECONSTRUÍDO (2026-12-08): este ficheiro veio com 0 bytes no export do
// AI Studio (v1 e v2). Todos os tipos abaixo foram inferidos dos usos
// concretos no código intacto (utils, services e componentes). Campos
// marcados como opcionais são os que só aparecem em alguns usos.
// ---------------------------------------------------------------------------

/** Vista de catálogo: canais ao vivo, filmes ou séries. */
export type MediaKind = 'canais' | 'filmes' | 'series';

/** Vista de navegação do shell (ver HeaderNav). */
export type NavView =
  | 'inicio'
  | 'canais'
  | 'filmes'
  | 'series'
  | 'esportes'
  | 'favoritos'
  | 'historico'
  | 'search'
  | 'addons'
  | 'perfil'
  | 'configuracoes';

/** Uma fonte de reprodução (URL direta ou página de embed). */
export interface StreamSource {
  url: string;
  label?: string;
  /** 'video' = URL reproduzível diretamente (m3u8/mp4/...); 'embed' = página a resolver. */
  kind?: 'video' | 'embed';
  /** Cabeçalho Referer exigido por algumas fontes protegidas. */
  referer?: string;
  /** Idioma da fonte SantsTV ('dub' | 'leg'). */
  language?: string;
  /** Qualidade declarada na lista SantsTV ('FHD' | 'HD' | ...). */
  quality?: string;
  /** User-Agent declarado na lista SantsTV. */
  userAgent?: string;
  /** ClearKey DASH (KID:CHAVE hex) declarado na lista SantsTV. */
  clearKey?: string;
}

/** Um episódio de série resolvido a partir de um shard SantsTV. */
export interface SantsTVEpisode {
  season: string;
  episode: string;
  sources?: StreamSource[];
  /**
   * Episódio Stremio (via /meta do addon): id do stream
   * `<id-da-série>:<temporada>:<episódio>`; os streams resolvem-se na
   * hora de tocar. `addonId` diz de que addon veio.
   */
  stremioStreamId?: string;
  addonId?: string;
}

/** Item de catálogo: canal, filme, série ou evento ao vivo. */
export interface MediaItem {
  id?: string | number;
  stream_id?: string | number;
  series_id?: string | number;
  name?: string;
  title?: string;
  stream_icon?: string;
  cover?: string;
  movie_image?: string;
  category_id?: string | number;
  category_ids?: string[];
  category_name?: string;
  /** 'live' para canais/eventos. VOD normalmente não define este campo. */
  stream_type?: string;
  stream_url?: string;
  embed_players?: string[];
  preview_image?: string;
  channel_number?: number;
  rating?: string | number;
  year?: string | number;
  releasedate?: string;
  releaseDate?: string;
  genre?: string;
  genres?: string[];
  /** Metadados TMDB anexados pelo enriquecimento (nunca inventados). */
  _tmdbId?: number;
  /** Classificação indicativa BR (L/10/12/14/16/18) — só quando o TMDB a tem. */
  _certification?: string;
  plot?: string;
  description?: string;
  overview?: string;
  event_meta?: {
    league?: string;
    leagueImage?: string;
    homeName?: string;
    awayName?: string;
    homeImage?: string;
    awayImage?: string;
    timeStart?: string;
    timeEnd?: string;
  };
  /** Fontes SantsTV (canais e VOD), já ordenadas: https sem referer primeiro. */
  santstv_sources?: StreamSource[];
  /** Parte da série SantsTV (0 = parte única / primeira). */
  santstv_part?: number;
  /** Letra do shard SantsTV de onde o item veio ('#' quando o título não começa por letra). */
  santstv_shard?: string;
  /** Slug usado para casar o canal com o guia EPG. */
  epg_slug?: string;
  addon_id?: string;
  addon_name?: string;
  container_extension?: string;
  /** Vista a que o item pertence quando vem de histórico/favoritos. */
  _view?: MediaKind;
  /** Progresso de reprodução guardado (0..1) e duração em segundos. */
  _progress?: number;
  _duration?: number;
  _resumeUrl?: string;
  _resumeTitle?: string;
  _srcType?: 'movie' | 'series' | 'tv';
  _srcId?: string;
  /** Episódios carregados a pedido (séries SantsTV). */
  episodes?: Record<string, SantsTVEpisode[]>;
}

export interface Category {
  category_id: string | number;
  category_name: string;
  parent_id?: number;
}

export interface CatalogSection {
  categories: Category[];
  items: MediaItem[];
  loaded: boolean;
  error: string | null;
}

/** Catálogos por vista. 'kids' existe como chave mas não é um MediaKind. */
export interface CatalogMap {
  canais: CatalogSection;
  filmes: CatalogSection;
  series: CatalogSection;
  kids: CatalogSection;
}

export interface EPGProgram {
  start: string | number;
  stop: string | number;
  title: string;
  desc?: string;
  isTimestamp?: boolean;
}

export interface EPGResult {
  source: string;
  programs: EPGProgram[];
  channelId?: string;
  channelName?: string;
}

export interface ChannelDBRecord {
  id: string;
  name: string;
  epg_id?: string;
  xmltv_id?: string;
  epg_ids?: string[];
  epg_source_ids?: string[];
  aliases?: string[];
}

export interface RecentChannel {
  id: string;
  name: string;
  at: number;
}

export interface ListSourcesConfig {
  channelsUrl: string;
  vodUrl: string;
  /** Fonte da lista ativa (padrão 'saimo'). */
  sourceKind?: ListSourceKind;
  /** Credenciais Xtream Codes (só quando sourceKind === 'xtream'). */
  xtream?: XtreamConfig;
  /** URL da lista m3u (só quando sourceKind === 'm3u'). */
  m3uUrl?: string;
}

/** Fonte de onde vêm canais/filmes/séries: lista SantsTV (Saimo), addons Stremio, addons Kodi, Xtream Codes ou lista m3u. */
export type ListSourceKind = 'saimo' | 'stremio' | 'kodi' | 'xtream' | 'm3u';

/** Credenciais de um painel Xtream Codes (guardadas só no dispositivo/conta do utilizador, nunca em código). */
export interface XtreamConfig {
  host: string;
  username: string;
  password: string;
}

export interface StremioCatalogDescriptor {
  type: string;
  id: string;
  name?: string;
  extra?: unknown;
}

export interface StremioAddonConfig {
  id: string;
  name: string;
  version: string;
  description: string;
  logo: string;
  manifestUrl: string;
  baseUrl: string;
  types: string[];
  resources: string[];
  catalogs: StremioCatalogDescriptor[];
  enabled: boolean;
  addedAt: number;
}

export interface KodiRepoAddonEntry {
  id: string;
  name: string;
  version: string;
  providerName: string;
  summary: string;
  description: string;
  iconUrl?: string;
  extensionPoints: string[];
}

export interface KodiAddonConfig {
  id: string;
  name: string;
  version: string;
  providerName: string;
  summary?: string;
  description?: string;
  sourceKind: 'zip' | 'url' | 'xml' | 'm3u';
  sourceUrl?: string;
  embeddedPlaylist?: string;
  playlistUrl?: string;
  extensionPoints: string[];
  channelsCount?: number;
  enabled: boolean;
  addedAt: number;
}
