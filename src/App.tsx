// ---------------------------------------------------------------------------
// SantsTV+ — shell principal
// RECONSTRUÍDO (2026-12-08): este ficheiro veio com 0 bytes no export do
// AI Studio. Foi reconstruído a partir das props exatas dos componentes
// intactos (HeaderNav, HeroCarousel, ContentRail, MediaGrid, SearchView,
// SportsView, HistoryView, ProfileView, SettingsView, AddonsView,
// AuthGate, AuthBridgeView) e dos serviços intactos (firestoreUser,
// storage, addonManager, catalog, epg, iptvFallback).
// Dados: só catálogo real (SantsTV + EmbedTV + addons do utilizador); zero
// addons pré-instalados; nada de títulos/posters fictícios do PDF de design.
// ---------------------------------------------------------------------------

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signOut, updateProfile, type User } from 'firebase/auth';
import { auth } from './firebase';
import type {
  CatalogMap,
  Category,
  EPGProgram,
  EPGResult,
  KodiAddonConfig,
  ListSourcesConfig,
  MediaItem,
  MediaKind,
  NavView,
  RecentChannel,
  SantsTVEpisode,
  StremioAddonConfig,
  StreamSource,
} from './types/media';
import { HeaderNav, MobileBottomNav } from './components/HeaderNav';
import { HeroCarousel } from './components/HeroCarousel';
import { ContentRail } from './components/ContentRail';
import { MediaGrid } from './components/MediaGrid';
import { SearchView } from './components/SearchView';
import { FutebolView } from './components/FutebolView';
import { HistoryView } from './components/HistoryView';
import { ProfileView } from './components/ProfileView';
import { SettingsView } from './components/SettingsView';
import { AddonsView } from './components/AddonsView';
import { AuthGate } from './components/AuthGate';
import { AuthBridgeView } from './components/AuthBridgeView';
import { PlayerModal } from './components/PlayerModal';
import { DetailModal } from './components/DetailModal';
import { LiveTVGuide } from './components/LiveTVGuide';
import { MiniLivePlayer } from './components/MiniLivePlayer';
import { useTVKeyboardNavigation } from './hooks/useTVKeyboardNavigation';
import { useWakeLock } from './hooks/useWakeLock';
import {
  deleteWatchProgress,
  ensureUserProfile,
  setBlockedItemInFirestore,
  setCategoryPrefInFirestore,
  setFavoriteInFirestore,
  subscribeUserData,
  updateAutoOpenLastChannelInFirestore,
  updateLastLiveChannelInFirestore,
  updateParentalPinInFirestore,
  upsertRecentChannelInFirestore,
  upsertWatchProgress,
  type UserSyncedProfile,
} from './services/firestoreUser';
import {
  STORAGE_KEYS,
  loadFavorites,
  loadHistory,
  loadListSources,
  loadRecentLiveChannels,
  loadStremioAddons,
  loadKodiAddons,
  normalizeListSourceKind,
  saveKodiAddons,
  saveListSources,
  saveStremioAddons,
  scopedKey,
  store,
} from './services/storage';
import {
  emptyLoadedCatalogs,
  fetchFichasEntry,
  fetchSantsTVSeriesEpisodesFor,
  fetchStremioJson,
  fetchStremioMetaEpisodes,
  fetchNixplayMovieFallback,
  fetchText,
  fetchTmdbIdFromFichas,
  findStremioTitleMatch,
  loadSantsTVCatalogs,
  mapStremioCatalogMetaToItem,
  resolveItemSources,
  resolveStremioSources,
  stremioStreamUrl,
  stremioTypeForItem,
} from './services/streamingApi';
import {
  fetchXtreamCatalogs,
  fetchXtreamSeriesEpisodes,
  isXtreamConfigured,
} from './services/xtreamApi';
import { parseM3uList } from './utils/m3uParser';
import { parseM3UPlaylist } from './utils/addonManager';
import { isBlockedPlaceholderUrl } from './utils/streamProxy';
import {
  dailyHighlights,
  isExplicitItemBlocked,
  itemBlockKey,
  itemId,
  itemName,
  relatedMediaItems,
  visibleItems,
} from './utils/catalog';
import {
  LANCAMENTOS_CATEGORY_ID,
  isLancamentosCategoryId,
  tmdbGenreCategoryId,
  tmdbGenreIdFromCategoryId,
  useTmdbBrowse,
  useTmdbGenres,
} from './utils/tmdbCatalog';
import { normalizeChannelName } from './utils/epg';
import { isBackKey, isEditableElement } from './utils/spatialNav';
import {
  exitTizenApp,
  isDuplicateTizenBack,
  isTizenHWKeyBackEvent,
  isTizenTV,
} from './utils/tizenBack';
import { resolveInitialBridgeQuery } from './utils/authBridge';
import {
  addonServerKey,
  deriveAddonServers,
  deriveServers,
  filterSourcesByServers,
  loadDisabledServers,
  saveDisabledServers,
  type ServerInfo,
} from './utils/servers';
import {
  clearSeriesResume,
  episodeLabel,
  findEpisode,
  firstEpisode,
  isResumeFinished,
  loadSeriesResume,
  localResumeStorage,
  nextEpisode,
  saveSeriesResume,
  type SeriesResume,
} from './utils/seriesResume';
import { registerFichasPosterResolver } from './utils/posterCache';

const EMPTY_CATALOGS: CatalogMap = {
  canais: { categories: [], items: [], loaded: false, error: null },
  filmes: { categories: [], items: [], loaded: false, error: null },
  series: { categories: [], items: [], loaded: false, error: null },
  kids: { categories: [], items: [], loaded: false, error: null },
};

/** Põe a mesma mensagem de erro nas secções vazias (nunca por cima de conteúdo carregado). */
function withSectionErrors(catalogs: CatalogMap, message: string): CatalogMap {
  return {
    canais: { ...catalogs.canais, error: catalogs.canais.items.length ? catalogs.canais.error : message },
    filmes: { ...catalogs.filmes, error: catalogs.filmes.items.length ? catalogs.filmes.error : message },
    series: { ...catalogs.series, error: catalogs.series.items.length ? catalogs.series.error : message },
    kids: catalogs.kids,
  };
}

interface PlayingState {
  item: MediaItem;
  view: MediaKind;
  sources: StreamSource[];
  episodeSources?: StreamSource[];
  /** O título tinha fontes, mas todas caíram no filtro de servidores. */
  blockedByServerFilter?: boolean;
  /** O fallback Stremio por título foi tentado e não encontrou nada. */
  stremioFallbackTried?: boolean;
  /** Episódio a tocar (séries) — para o retomar e o próximo episódio. */
  episode?: SantsTVEpisode;
  /** Retomar no segundo exato (séries). */
  startAt?: number;
}

interface DetailState {
  item: MediaItem;
  view: MediaKind;
}

export default function App(): React.ReactElement {
  useTVKeyboardNavigation();
  // Ecrã ligado em qualquer página do app (não só no player); no-op
  // silencioso nos navegadores sem a Wake Lock API.
  useWakeLock();

  const [view, setView] = useState<NavView>('inicio');
  const [settingsFocus, setSettingsFocus] = useState<'general' | 'parental' | undefined>(undefined);
  const [catalogs, setCatalogs] = useState<CatalogMap>(EMPTY_CATALOGS);
  const [epgMap, setEpgMap] = useState<Record<string, EPGProgram[]>>({});
  const [events, setEvents] = useState<MediaItem[]>([]);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [loadingCatalogs, setLoadingCatalogs] = useState(true);

  const [user, setUser] = useState<User | null>(null);
  const [pendingUser, setPendingUser] = useState<User | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [localMode, setLocalMode] = useState(false);
  const [bridgeQuery] = useState(() => resolveInitialBridgeQuery(window.location.search));

  const [listSources, setListSources] = useState<ListSourcesConfig>(() => loadListSources(null));
  const [stremioAddons, setStremioAddons] = useState<StremioAddonConfig[]>(() => loadStremioAddons(null));
  const [kodiAddons, setKodiAddons] = useState<KodiAddonConfig[]>(() => loadKodiAddons(null));

  // --- Escolha de servidores (Configurações › Servidores) -------------------
  // Guarda-se só o conjunto dos DESLIGADOS: sem nada guardado tudo está
  // ligado, e um servidor novo de um catálogo futuro fica ligado por omissão.
  const [disabledServers, setDisabledServers] = useState<Set<string>>(() => loadDisabledServers());
  const servers: ServerInfo[] = useMemo(() => {
    const items = [...catalogs.canais.items, ...catalogs.filmes.items, ...catalogs.series.items];
    const hostServers = deriveServers(items);
    // Addons como servidores: os itens Stremio não trazem URL de stream
    // (resolvem-se por título na hora de tocar), por isso o addon em si
    // é a linha do servidor; os canais Kodi trazem URLs reais e os seus
    // hosts já aparecem em hostServers, mas a linha do addon é o
    // interruptor do addon inteiro. Só entram os addons da fonte ativa.
    const kind = normalizeListSourceKind(listSources.sourceKind);
    const addonKinds: Array<'stremio' | 'kodi'> =
      kind === 'stremio' ? ['stremio'] : kind === 'kodi' ? ['kodi'] : kind === 'saimo' ? ['stremio', 'kodi'] : [];
    const addonServers = deriveAddonServers(items, [
      ...(addonKinds.includes('stremio')
        ? stremioAddons
            .filter((a) => a.enabled)
            .map((a) => ({ kind: 'stremio' as const, id: a.id, name: a.name, url: a.baseUrl }))
        : []),
      ...(addonKinds.includes('kodi')
        ? kodiAddons
            .filter((a) => a.enabled && a.embeddedPlaylist)
            .map((a) => ({ kind: 'kodi' as const, id: a.id, name: a.name, url: a.playlistUrl || a.sourceUrl }))
        : []),
    ]);
    return [...hostServers, ...addonServers];
  }, [catalogs, listSources, stremioAddons, kodiAddons]);
  useEffect(() => {
    saveDisabledServers(disabledServers);
  }, [disabledServers]);
  const toggleServer = useCallback((key: string) => {
    setDisabledServers((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);
  const enableAllServers = useCallback(() => setDisabledServers(new Set()), []);
  const disableAllServers = useCallback(
    () => setDisabledServers(new Set(servers.map((s) => s.key))),
    [servers]
  );
  const enableOnlyServer = useCallback(
    (key: string) => setDisabledServers(new Set(servers.map((s) => s.key).filter((k) => k !== key))),
    [servers]
  );

  const [favoriteIds, setFavoriteIds] = useState<string[]>(() => loadFavorites(null).ids);
  const [favoriteItems, setFavoriteItems] = useState<MediaItem[]>(() => loadFavorites(null).items);
  const [historyItems, setHistoryItems] = useState<MediaItem[]>(() => loadHistory(null));
  const [recentChannels, setRecentChannels] = useState<RecentChannel[]>(() => loadRecentLiveChannels(null));
  const [blockedItems, setBlockedItems] = useState<Set<string>>(new Set());
  const [categoryPrefs, setCategoryPrefs] = useState<Record<string, boolean>>({});
  const [parentalPassword, setParentalPassword] = useState('0000');
  const [autoOpenLastChannel, setAutoOpenLastChannel] = useState(false);
  const [lastLiveChannel, setLastLiveChannel] = useState<{ id: string; name: string } | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [playing, setPlaying] = useState<PlayingState | null>(null);
  const playingRef = useRef<PlayingState | null>(null);
  playingRef.current = playing;
  // Próximo episódio automático (séries): contagem decrescente depois
  // de um episódio acabar; fim da série quando era o último episódio.
  const [nextUp, setNextUp] = useState<{ episode: SantsTVEpisode; secondsLeft: number } | null>(
    null
  );
  const [seriesEnded, setSeriesEnded] = useState(false);
  const [detail, setDetail] = useState<DetailState | null>(null);
  const [detailEpisodes, setDetailEpisodes] = useState<Record<string, SantsTVEpisode[]> | null>(null);
  // A carregar os episódios do detalhe (o detalhe abre a série e a
  // lista carrega sozinha — sem botão "Carregar episódios").
  const [detailEpisodesLoading, setDetailEpisodesLoading] = useState(false);
  const detailEpisodesLoadTokenRef = useRef(0);
  // De onde vieram os episódios do detalhe (ex.: via addon Stremio) e a
  // explicação quando a série não tem episódios em lado nenhum.
  const [detailEpisodesSource, setDetailEpisodesSource] = useState<string | null>(null);
  const [detailNoEpisodesHint, setDetailNoEpisodesHint] = useState<string | null>(null);
  const [guideChannel, setGuideChannel] = useState<MediaItem | null>(null);
  const [activeChannelId, setActiveChannelId] = useState<string | null>(null);
  // Botão Voltar (um só dono, aqui no App) e confirmação de fecho do app.
  const [playerOverlayOpen, setPlayerOverlayOpen] = useState(false);
  const [closeOverlayRequest, setCloseOverlayRequest] = useState(0);
  const [closeConfirmOpen, setCloseConfirmOpen] = useState(false);
  const [closeBlocked, setCloseBlocked] = useState(false);

  const uidRef = useRef<string | null>(null);
  const historyItemsRef = useRef<MediaItem[]>(loadHistory(null));
  const recentChannelsRef = useRef<RecentChannel[]>(loadRecentLiveChannels(null));
  const catalogsRef = useRef(catalogs);
  catalogsRef.current = catalogs;
  const autoOpenedRef = useRef(false);
  const progressFlushRef = useRef<number | null>(null);

  const userLabel = user?.displayName || user?.email || 'Visitante';
  const userEmail = user?.email || '';
  const userProvider = user?.providerData?.[0]?.providerId || (localMode ? 'local' : 'email');

  // --- Auth: sessão Firebase + sincronização Firestore -----------------------
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      uidRef.current = nextUser?.uid || null;
      setPendingUser(nextUser && !nextUser.emailVerified ? nextUser : null);
      if (nextUser) {
        setListSources(loadListSources(nextUser.uid));
        setStremioAddons(loadStremioAddons(nextUser.uid));
        setKodiAddons(loadKodiAddons(nextUser.uid));
        const fav = loadFavorites(nextUser.uid);
        setFavoriteIds(fav.ids);
        setFavoriteItems(fav.items);
        setHistoryItems(loadHistory(nextUser.uid));
        setRecentChannels(loadRecentLiveChannels(nextUser.uid));
        void ensureUserProfile(nextUser).catch(() => undefined);
        const unsubData = subscribeUserData(nextUser.uid, {
          onProfile: (profile: UserSyncedProfile) => {
            setParentalPassword(profile.parentalPassword || '0000');
            setAutoOpenLastChannel(profile.autoOpenLastChannel);
            setLastLiveChannel(profile.lastLiveChannel);
          },
          onHistory: (items) => {
            historyItemsRef.current = items;
            setHistoryItems(items);
          },
          onFavorites: (ids, items) => {
            setFavoriteIds(ids);
            setFavoriteItems(items);
          },
          onBlockedItems: (keys) => setBlockedItems(keys),
          onCategoryPrefs: (prefs) => setCategoryPrefs(prefs),
          onRecentChannels: (channels) => {
            recentChannelsRef.current = channels;
            setRecentChannels(channels);
          },
          onError: () => undefined,
        });
        return () => unsubData();
      }
      return undefined;
    });
    return () => unsub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // --- Catálogos -------------------------------------------------------------
  // Fonte da lista ativa (Configurações › Fonte da lista): 'saimo' usa as
  // listas SantsTV + EmbedTV e mistura os addons do utilizador (o
  // comportamento de sempre); qualquer outra fonte SUBSTITUI a SantsTV —
  // o conteúdo vem SÓ dessa fonte, nunca misturado com a lista Saimo.
  const reloadCatalogs = useCallback(async () => {
    setLoadingCatalogs(true);
    try {
      const kind = normalizeListSourceKind(listSources.sourceKind);

      // --- Xtream Codes ------------------------------------------------------
      if (kind === 'xtream') {
        const cfg = listSources.xtream;
        if (!isXtreamConfigured(cfg)) {
          const msg =
            'Xtream Codes sem configuração. Informe o servidor, o usuário e a senha em Configurações › Fonte da lista.';
          setCatalogs(withSectionErrors(emptyLoadedCatalogs().catalogs, msg));
          setEpgMap({});
          setEvents([]);
          setCatalogError(msg);
          return;
        }
        const xt = await fetchXtreamCatalogs(cfg);
        setCatalogs({
          canais: {
            categories: xt.channelCategories,
            items: xt.channels,
            loaded: true,
            error: xt.channels.length ? null : 'Nenhum canal ao vivo encontrado no Xtream.',
          },
          filmes: {
            categories: xt.movieCategories,
            items: xt.movies,
            loaded: true,
            error: xt.movies.length ? null : 'Nenhum filme encontrado no Xtream.',
          },
          series: {
            categories: xt.seriesCategories,
            items: xt.series,
            loaded: true,
            error: xt.series.length ? null : 'Nenhuma série encontrada no Xtream.',
          },
          kids: { categories: [], items: [], loaded: true, error: null },
        });
        // EPG do Xtream (xmltv.php) ainda não está ligado ao guia.
        setEpgMap({});
        setEvents([]);
        setCatalogError(xt.errors.length ? xt.errors[0] : null);
        return;
      }

      // --- Lista m3u ---------------------------------------------------------
      if (kind === 'm3u') {
        const url = (listSources.m3uUrl || '').trim();
        if (!url) {
          const msg =
            'Lista m3u sem URL. Informe a URL da lista em Configurações › Fonte da lista.';
          setCatalogs(withSectionErrors(emptyLoadedCatalogs().catalogs, msg));
          setEpgMap({});
          setEvents([]);
          setCatalogError(msg);
          return;
        }
        const text = await fetchText(url, 15000);
        const parsed = parseM3uList(text);
        const m3uNote = 'A lista m3u só traz canais ao vivo (sem filmes, séries nem guia).';
        setCatalogs({
          canais: {
            categories: parsed.categories,
            items: parsed.channels,
            loaded: true,
            error: parsed.channels.length ? null : 'A lista m3u não trouxe nenhum canal.',
          },
          filmes: { categories: [], items: [], loaded: true, error: m3uNote },
          series: { categories: [], items: [], loaded: true, error: m3uNote },
          kids: { categories: [], items: [], loaded: true, error: null },
        });
        setEpgMap({});
        setEvents([]);
        setCatalogError(parsed.channels.length ? null : 'A lista m3u não trouxe nenhum canal.');
        return;
      }

      // --- SantsTV (Saimo) / Addons Stremio / Addons Kodi --------------------
      // Com a fonte ativa em 'stremio' ou 'kodi', a SantsTV nem é carregada:
      // o conteúdo vem só dos addons escolhidos.
      const loaded = kind === 'saimo' ? await loadSantsTVCatalogs(listSources) : emptyLoadedCatalogs();
      let merged = loaded.catalogs;
      const useStremio = kind === 'saimo' || kind === 'stremio';
      const useKodi = kind === 'saimo' || kind === 'kodi';
      // Addons do utilizador: catálogos Stremio + playlists Kodi (M3U).
      const addonMovies: MediaItem[] = [];
      const addonSeries: MediaItem[] = [];
      const addonChannels: MediaItem[] = [];
      const addonChannelCategories: Category[] = [];
      for (const addon of stremioAddons.filter((a) => useStremio && a.enabled)) {
        for (const cat of addon.catalogs) {
          // Catálogos `tv` são canais ao vivo (ex.: Fenix TV, com
          // "Fenix TV" e "Eventos Ao Vivo"): antes eram ignorados e o
          // addon devolvia zero itens.
          if (cat.type !== 'movie' && cat.type !== 'series' && cat.type !== 'tv') continue;
          try {
            const data = (await fetchStremioJson(
              `${addon.baseUrl}/catalog/${cat.type}/${cat.id}.json`,
              8000
            )) as {
              metas?: Array<Record<string, unknown>>;
            };
            for (const meta of data.metas || []) {
              const item = mapStremioCatalogMetaToItem(addon, cat, meta);
              if (!item) continue;
              if (cat.type === 'movie') addonMovies.push(item);
              else if (cat.type === 'series') addonSeries.push(item);
              else {
                addonChannels.push(item);
                const categoryId = String(item.category_id || '');
                if (
                  categoryId &&
                  !addonChannelCategories.some((c) => String(c.category_id) === categoryId)
                ) {
                  addonChannelCategories.push({
                    category_id: categoryId,
                    category_name: String(item.category_name || addon.name),
                    parent_id: 0,
                  });
                }
              }
            }
          } catch {
            // Catálogo do addon sem resposta: ignora sem quebrar o resto.
          }
        }
      }
      for (const addon of kodiAddons.filter((a) => useKodi && a.enabled && a.embeddedPlaylist)) {
        try {
          const parsed = parseM3UPlaylist(addon.embeddedPlaylist || '', addon.name, addon.id);
          addonChannels.push(...parsed.channels);
          addonMovies.push(...parsed.movies);
        } catch {
          // Playlist inválida: ignora.
        }
      }
      if (addonMovies.length || addonSeries.length || addonChannels.length) {
        merged = {
          ...merged,
          canais: {
            ...merged.canais,
            categories: [...merged.canais.categories, ...addonChannelCategories],
            items: [...merged.canais.items, ...addonChannels],
          },
          filmes: { ...merged.filmes, items: [...merged.filmes.items, ...addonMovies] },
          series: { ...merged.series, items: [...merged.series.items, ...addonSeries] },
        };
      }
      // Estados vazios claros quando a fonte ativa é só addons.
      const totalItems =
        merged.canais.items.length + merged.filmes.items.length + merged.series.items.length;
      if (kind === 'stremio' && !stremioAddons.some((a) => a.enabled)) {
        const msg =
          'Nenhum addon Stremio ativo. Ative um addon em Configurações › Fonte da lista › Addons Stremio.';
        merged = withSectionErrors(merged, msg);
        setCatalogError(msg);
      } else if (kind === 'kodi' && !kodiAddons.some((a) => a.enabled && a.embeddedPlaylist)) {
        const msg =
          'Nenhum addon Kodi com lista. Adicione um addon Kodi com playlist em Configurações › Fonte da lista › Addons Kodi.';
        merged = withSectionErrors(merged, msg);
        setCatalogError(msg);
      } else if ((kind === 'stremio' || kind === 'kodi') && totalItems === 0) {
        const msg =
          'Os addons ativos não devolveram conteúdo. Verifique os addons em Configurações › Fonte da lista.';
        merged = withSectionErrors(merged, msg);
        setCatalogError(msg);
      } else {
        setCatalogError(loaded.errors.length ? loaded.errors[0] : null);
      }
      setCatalogs(merged);
      setEpgMap(loaded.epgMap);
      setEvents(loaded.events);
    } catch (err) {
      setCatalogError(err instanceof Error ? err.message : 'Falha ao carregar o catálogo.');
    } finally {
      setLoadingCatalogs(false);
    }
  }, [listSources, stremioAddons, kodiAddons]);

  useEffect(() => {
    void reloadCatalogs();
  }, [reloadCatalogs]);

  // Retoma automática do último canal (watchdog armado no PlayerModal).
  useEffect(() => {
    if (autoOpenedRef.current || loadingCatalogs || !autoOpenLastChannel || !lastLiveChannel) return;
    const channel = catalogs.canais.items.find((c) => itemId(c) === lastLiveChannel.id);
    if (!channel) return;
    autoOpenedRef.current = true;
    void playItem(channel, 'canais');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadingCatalogs, autoOpenLastChannel, lastLiveChannel, catalogs.canais.items]);

  // --- EPG por canal (para os rails) ----------------------------------------
  const epgByChannelId = useMemo(() => {
    const out: Record<string, EPGResult | null> = {};
    for (const ch of catalogs.canais.items) {
      const id = itemId(ch);
      const programs = epgMap[`id:${id}`] || epgMap[normalizeChannelName(ch.name)] || [];
      if (id) out[id] = { source: 'santstv', programs };
    }
    return out;
  }, [catalogs.canais.items, epgMap]);

  const allChannels = catalogs.canais.items;
  const visibleChannels = useMemo(
    () => visibleItems(allChannels, 'canais', catalogs, categoryPrefs, blockedItems),
    [allChannels, catalogs, categoryPrefs, blockedItems]
  );
  const visibleMovies = useMemo(
    () => visibleItems(catalogs.filmes.items, 'filmes', catalogs, categoryPrefs, blockedItems),
    [catalogs, categoryPrefs, blockedItems]
  );
  const visibleSeries = useMemo(
    () => visibleItems(catalogs.series.items, 'series', catalogs, categoryPrefs, blockedItems),
    [catalogs, categoryPrefs, blockedItems]
  );

  // --- Categorias TMDB (Filmes/Séries) --------------------------------------
  // Ordem da faixa: Lançamentos (primeira), géneros TMDB em pt-BR, e depois
  // as etiquetas locais do categorias.txt (Kids, Anime, Dorama, Novela…)
  // que não duplicam um género TMDB. As categorias "Letra X" saem da
  // faixa — o catálogo completo continua em "Todos" e na pesquisa.
  const tmdbKind = view === 'series' ? 'tv' : 'movie';
  const { genres: tmdbGenres } = useTmdbGenres(tmdbKind);
  const isTmdbSelection =
    isLancamentosCategoryId(selectedCategoryId) ||
    tmdbGenreIdFromCategoryId(selectedCategoryId) > 0;
  const isVodBlocked = useCallback(
    (item: MediaItem) => isExplicitItemBlocked(item, view, blockedItems),
    [view, blockedItems]
  );
  const tmdbBrowse = useTmdbBrowse(
    tmdbKind,
    selectedCategoryId,
    view === 'series' ? visibleSeries : visibleMovies,
    isVodBlocked
  );

  const vodCategories = useMemo(() => {
    const section =
      view === 'filmes' ? catalogs.filmes : view === 'series' ? catalogs.series : null;
    if (!section) return [];
    const norm = (s: string): string =>
      String(s || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();
    const tmdbNames = new Set(tmdbGenres.map((g) => norm(g.name)));
    const localKept = (section.categories || []).filter((cat) => {
      const name = String(cat.category_name || '').trim();
      if (/^letra\s/i.test(name)) return false;
      return !tmdbNames.has(norm(name));
    });
    return [
      { category_id: LANCAMENTOS_CATEGORY_ID, category_name: 'Lançamentos', parent_id: 0 },
      ...tmdbGenres.map((g) => ({
        category_id: tmdbGenreCategoryId(g.id),
        category_name: g.name,
        parent_id: 0,
      })),
      ...localKept,
    ];
  }, [catalogs, view, tmdbGenres]);

  // Itens da grelha Filmes/Séries conforme a categoria escolhida:
  //  - TMDB (Lançamentos/género): só títulos locais que casaram com o TMDB;
  //  - etiqueta local: filtro por category_id/category_ids;
  //  - Todos (null): o catálogo completo visível.
  const vodItems = useMemo(() => {
    if (view !== 'filmes' && view !== 'series') return [];
    if (tmdbBrowse) return tmdbBrowse.items;
    const base = view === 'filmes' ? visibleMovies : visibleSeries;
    if (!selectedCategoryId) return base;
    return base.filter(
      (item) =>
        (item.category_ids || []).includes(selectedCategoryId) ||
        String(item.category_id) === String(selectedCategoryId)
    );
  }, [view, tmdbBrowse, visibleMovies, visibleSeries, selectedCategoryId]);

  const vodSubtitle = useMemo(() => {
    if (view === 'series') {
      if (isLancamentosCategoryId(selectedCategoryId))
        return 'Lançamentos · últimos 8 meses, do mais recente ao mais antigo';
      const genreId = tmdbGenreIdFromCategoryId(selectedCategoryId);
      if (genreId > 0) {
        const genre = tmdbGenres.find((g) => g.id === genreId);
        return genre ? `Séries de ${genre.name} · do catálogo SantsTV` : 'Séries do catálogo SantsTV e addons';
      }
      return 'Séries do catálogo SantsTV e addons';
    }
    if (isLancamentosCategoryId(selectedCategoryId))
      return 'Lançamentos · últimos 8 meses, do mais recente ao mais antigo';
    const genreId = tmdbGenreIdFromCategoryId(selectedCategoryId);
    if (genreId > 0) {
      const genre = tmdbGenres.find((g) => g.id === genreId);
      return genre ? `Filmes de ${genre.name} · do catálogo SantsTV` : 'Catálogo SantsTV e addons';
    }
    return 'Catálogo SantsTV e addons';
  }, [view, selectedCategoryId, tmdbGenres]);

  const highlights = useMemo(
    () => dailyHighlights(visibleMovies, visibleSeries),
    [visibleMovies, visibleSeries]
  );

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const pool = [...visibleChannels, ...visibleMovies, ...visibleSeries];
    return pool.filter((i) => itemName(i).toLowerCase().includes(q)).slice(0, 60);
  }, [searchQuery, visibleChannels, visibleMovies, visibleSeries]);

  // --- Reprodução ------------------------------------------------------------
  const recordHistory = useCallback(
    (item: MediaItem, view: MediaKind, progress = 0, duration = 0) => {
      const id = itemId(item);
      const next: MediaItem = {
        ...item,
        _view: view,
        _progress: progress,
        _duration: duration,
        _resumeUrl: item.stream_url || (item.santstv_sources?.[0]?.url ?? ''),
        _resumeTitle: itemName(item),
        _srcType: view === 'canais' ? 'tv' : view === 'series' ? 'series' : 'movie',
        _srcId: id,
      };
      const rest = historyItemsRef.current.filter((h) => itemId(h) !== id || h._view !== view);
      const list = [next, ...rest].slice(0, 40);
      historyItemsRef.current = list;
      store.set(scopedKey(uidRef.current, STORAGE_KEYS.HISTORY), list);
      setHistoryItems(list);
      const uid = uidRef.current;
      if (uid) {
        void upsertWatchProgress({
          uid,
          item,
          view,
          progress,
          duration,
          resumeUrl: next._resumeUrl || '',
          resumeTitle: next._resumeTitle || '',
          srcType: next._srcType,
          srcId: id,
        }).catch(() => undefined);
      }
    },
    []
  );

  // --- Retomar de séries -----------------------------------------------------
  // Último progresso visto (para guardar o retomar exato ao fechar o
  // player — o flush de 10 s do histórico pode estar atrasado).
  const latestProgressRef = useRef<{ seconds: number; duration: number } | null>(null);
  const seriesResumeSaveAtRef = useRef(0);

  /** Guarda o retomar da série a tocar (temporada, episódio, segundo). */
  const saveSeriesResumeNow = useCallback(() => {
    const current = playingRef.current;
    const latest = latestProgressRef.current;
    if (!current || current.view !== 'series' || !current.episode || !latest) return;
    if (!latest.duration || latest.seconds <= 0) return;
    saveSeriesResume(
      localResumeStorage,
      scopedKey(uidRef.current, STORAGE_KEYS.SERIES_RESUME),
      itemId(current.item),
      {
        season: current.episode.season,
        episode: current.episode.episode,
        time: latest.seconds,
        duration: latest.duration,
        updatedAt: Date.now(),
      }
    );
  }, []);

  /** Fechar o player: guarda o retomar exato antes de desmontar. */
  const closePlayer = useCallback(() => {
    saveSeriesResumeNow();
    setNextUp(null);
    setSeriesEnded(false);
    setPlaying(null);
  }, [saveSeriesResumeNow]);

  // Streams crus de um item de addon Stremio (/stream/{type}/{id}.json),
  // sem filtro de servidores (quem chama aplica-o e decide o
  // blockedByServerFilter). Devolve [] sem addon ativo ou sem resposta.
  const fetchStremioItemStreams = useCallback(
    async (addonItem: MediaItem): Promise<StreamSource[]> => {
      const addon = stremioAddons.find((a) => a.id === addonItem.addon_id && a.enabled);
      if (!addon) return [];
      try {
        const data = (await fetchStremioJson(
          stremioStreamUrl(
            addon.baseUrl,
            stremioTypeForItem(addonItem),
            addonItem._srcId || itemId(addonItem)
          ),
          10000
        )) as { streams?: Array<{ url?: string; name?: string; title?: string; description?: string; behaviorHints?: { notWebReady?: boolean; proxyHeaders?: { request?: Record<string, unknown> } } }> };
        return resolveStremioSources(data.streams || []);
      } catch {
        return [];
      }
    },
    [stremioAddons]
  );

  /**
   * Fallback Stremio por título (+ano): o mesmo título num addon Stremio
   * ativo já carregado. Usado pelo playItem (sem fontes úteis) e pelo
   * áudio silencioso (a fonte "toca" mas sem som). `tried` diz se o
   * casamento existiu (para o cartão de erro saber que já se tentou);
   * `sources` são as fontes encontradas (vazio quando não há). Nunca
   * contorna o filtro de servidores.
   */
  const tryStremioTitleFallback = useCallback(
    async (item: MediaItem, view: MediaKind): Promise<{ tried: boolean; sources: StreamSource[] }> => {
      if (view !== 'filmes' && view !== 'series') return { tried: false, sources: [] };
      if (item.addon_id) return { tried: false, sources: [] };
      const match = findStremioTitleMatch(
        catalogs[view].items,
        item.name || item.title || '',
        item.year
      );
      if (!match || !match.addon_id) return { tried: false, sources: [] };
      if (disabledServers.has(addonServerKey('stremio', match.addon_id))) {
        return { tried: false, sources: [] };
      }
      const rawFallback = await fetchStremioItemStreams(match);
      const sources = filterSourcesByServers(rawFallback, disabledServers);
      return { tried: true, sources };
    },
    [catalogs, disabledServers, fetchStremioItemStreams]
  );

  /**
   * Episódios de uma série, sem tocar no estado do detalhe: a mesma
   * orquestração do loadDetailEpisodes (Xtream, Stremio, Saimo + fallback
   * Stremio por título). Usado pelo playItem (Reproduzir da série sem
   * episódio escolhido) e pelo próximo episódio automático.
   */
  const fetchEpisodesFor = useCallback(
    async (item: MediaItem): Promise<{
      eps: Record<string, SantsTVEpisode[]>;
      sourceLabel: string | null;
      noEpsHint: string | null;
    }> => {
      let eps: Record<string, SantsTVEpisode[]> = {};
      let sourceLabel: string | null = null;
      let noEpsHint: string | null = null;
      if (normalizeListSourceKind(listSources.sourceKind) === 'xtream' && listSources.xtream) {
        // Episódios Xtream: get_series_info do painel.
        eps = await fetchXtreamSeriesEpisodes(
          listSources.xtream,
          String(item._srcId || item.series_id || '')
        ).catch(() => ({}));
      } else if (item.addon_id) {
        // Série de addon Stremio: episódios via /meta do addon (a lista
        // Saimo não tem episódios, e o detalhe Stremio também não os
        // tinha — era "Nenhum episódio encontrado" para todas as séries).
        const addon = stremioAddons.find((a) => a.id === item.addon_id && a.enabled);
        if (addon) {
          eps = await fetchStremioMetaEpisodes(
            addon.baseUrl,
            addon.id,
            String(item._srcId || '')
          ).catch(() => ({}));
          if (Object.keys(eps).length) {
            sourceLabel = `Episódios via addon Stremio · ${addon.name}`;
          }
        }
      } else {
        eps = await fetchSantsTVSeriesEpisodesFor(item, listSources.vodUrl).catch(() => ({}));
        if (!Object.keys(eps).length) {
          // Sem episódios no ficheiro de episódios da lista Saimo:
          // tentar o mesmo título (+ano) num addon Stremio ativo já
          // carregado.
          const match = findStremioTitleMatch(
            catalogs.series.items,
            item.name || item.title || '',
            item.year
          );
          const addon = match
            ? stremioAddons.find((a) => a.id === match.addon_id && a.enabled)
            : undefined;
          if (match && addon) {
            eps = await fetchStremioMetaEpisodes(
              addon.baseUrl,
              addon.id,
              String(match._srcId || '')
            ).catch(() => ({}));
            if (Object.keys(eps).length) {
              sourceLabel = `Episódios via addon Stremio · ${addon.name}`;
            }
          }
          if (!Object.keys(eps).length) {
            noEpsHint = stremioAddons.some((a) => a.enabled)
              ? 'Esta lista não traz episódios para esta série, e os addons Stremio ativos também não têm este título.'
              : 'Esta lista não traz episódios para esta série. Adicione um addon Stremio em Configurações › Fonte da lista para ver os episódios.';
          }
        }
      }
      return { eps, sourceLabel, noEpsHint };
    },
    [listSources, stremioAddons, catalogs]
  );

  const playItem = useCallback(
    async (
      item: MediaItem,
      view: MediaKind,
      episode?: SantsTVEpisode,
      options?: { fromStart?: boolean; startAt?: number }
    ) => {
      // Troca de conteúdo: guardar o retomar do episódio anterior antes
      // de o substituir, e limpar a contagem do próximo episódio.
      saveSeriesResumeNow();
      setNextUp(null);
      setSeriesEnded(false);
      // Séries sem episódio escolhido (botão Reproduzir do detalhe,
      // "Continuar assistindo" ou próximo episódio automático): resolver
      // o episódio — S1E1 quando nunca vista, ou o retomar exato
      // (temporada, episódio e segundo) quando já foi assistida. "Do
      // início" ignora o retomar e apaga-o.
      let startAt = options?.startAt ?? 0;
      if (view === 'series' && !episode) {
        const resumeKey = scopedKey(uidRef.current, STORAGE_KEYS.SERIES_RESUME);
        const resume = options?.fromStart
          ? null
          : loadSeriesResume(localResumeStorage, resumeKey, itemId(item));
        if (options?.fromStart) {
          clearSeriesResume(localResumeStorage, resumeKey, itemId(item));
        }
        const { eps } = await fetchEpisodesFor(item);
        if (resume && !isResumeFinished(resume)) {
          episode = findEpisode(eps, resume.season, resume.episode) || firstEpisode(eps);
          if (
            episode &&
            episode.season === resume.season &&
            episode.episode === resume.episode
          ) {
            startAt = resume.time;
          }
        } else if (resume && isResumeFinished(resume)) {
          // Parou nos últimos segundos do episódio: o retomar é o seguinte.
          episode = nextEpisode(eps, resume.season, resume.episode) || firstEpisode(eps);
        } else {
          episode = firstEpisode(eps);
        }
        // Sem episódios em lado nenhum: o caminho normal mostra o cartão
        // de erro honesto (sem fontes para tocar).
      }
      let sources: StreamSource[] = [];
      let episodeSources: StreamSource[] | undefined;
      let blockedByServerFilter = false;
      let stremioFallbackTried = false;
      if (episode?.sources?.length) {
        // Episódios de séries: as fontes chegam cruas (sem passar por
        // resolveItemSources) — o filtro de servidores aplica-se aqui.
        const rawEpisodeSources = episode.sources.map((s) => ({ ...s, url: s.url }));
        episodeSources = filterSourcesByServers(rawEpisodeSources, disabledServers);
        sources = episodeSources;
        blockedByServerFilter = rawEpisodeSources.length > 0 && episodeSources.length === 0;
      } else if (episode && (episode.stremioStreamId || item.addon_id)) {
        // Episódio Stremio (via /meta do addon): os streams resolvem-se
        // agora, por episódio — /stream/series/<id>:<temp>:<ep>.json.
        const streamId =
          episode.stremioStreamId ||
          `${item._srcId || ''}:${episode.season}:${episode.episode}`;
        const addonId = episode.addonId || item.addon_id;
        const addon = addonId
          ? stremioAddons.find((a) => a.id === addonId && a.enabled)
          : undefined;
        if (!addonId) {
          sources = [];
          episodeSources = [];
        } else if (addon && !disabledServers.has(addonServerKey('stremio', addonId))) {
          try {
            const data = (await fetchStremioJson(
              `${addon.baseUrl}/stream/series/${streamId}.json`,
              10000
            )) as { streams?: Array<{ url?: string; name?: string; title?: string; description?: string; behaviorHints?: { notWebReady?: boolean; proxyHeaders?: { request?: Record<string, unknown> } } }> };
            const rawStreams = resolveStremioSources(data.streams || []);
            episodeSources = filterSourcesByServers(rawStreams, disabledServers);
            sources = episodeSources;
            blockedByServerFilter = rawStreams.length > 0 && episodeSources.length === 0;
          } catch {
            sources = [];
            episodeSources = [];
          }
        } else {
          sources = [];
          episodeSources = [];
          blockedByServerFilter = !!addon;
        }
      } else if (item.addon_id) {
        // Stream Stremio: /stream/{type}/{id}.json do addon.
        const addon = stremioAddons.find((a) => a.id === item.addon_id && a.enabled);
        if (addon) {
          // Addon desligado como servidor: bloqueado sem tentar resolver.
          if (disabledServers.has(addonServerKey('stremio', item.addon_id))) {
            sources = [];
            blockedByServerFilter = true;
          } else {
            const rawStreams = await fetchStremioItemStreams(item);
            sources = filterSourcesByServers(rawStreams, disabledServers);
            blockedByServerFilter = rawStreams.length > 0 && sources.length === 0;
          }
        } else {
          // Item de playlist Kodi (tem fontes próprias) ou de addon
          // desconhecido: o filtro de servidores — incluindo o
          // interruptor do addon (`kodi:<id>`) — vive dentro de
          // resolveItemSources, no mesmo lugar que os outros itens.
          const unfiltered = resolveItemSources(item);
          sources = resolveItemSources(item, disabledServers);
          blockedByServerFilter = unfiltered.length > 0 && sources.length === 0;
        }
      } else {
        // Canais/filmes/séries do catálogo: o filtro de servidores vive
        // dentro de resolveItemSources (um só lugar; o MiniLivePlayer
        // usa a mesma função e também fica filtrado).
        const unfiltered = resolveItemSources(item);
        sources = resolveItemSources(item, disabledServers);
        blockedByServerFilter = unfiltered.length > 0 && sources.length === 0;
      }
      // Fallback NixPlay por id do TMDB (prioridade #1 do `/api/stream`
      // do Saimo): filmes que na lista só têm fontes http bloqueadas
      // podem existir no NixPlay com o mesmo id — a URL determinística é
      // sondada antes de entrar. Só depois, sem NixPlay, o fallback
      // Stremio por título. Nunca contorna o filtro de servidores.
      if (
        !episode &&
        view === 'filmes' &&
        !item.addon_id &&
        !blockedByServerFilter &&
        (sources.length === 0 || sources.every((s) => isBlockedPlaceholderUrl(s.url)))
      ) {
        const nix = await fetchNixplayMovieFallback(listSources.vodUrl, item);
        const nixFiltered = filterSourcesByServers(nix, disabledServers);
        if (nixFiltered.length) {
          sources = nixFiltered;
          episodeSources = undefined;
        }
      }
      // Fallback Stremio (só filmes/séries, sem episódio): sem fontes
      // úteis na lista atual — vazias ou só placeholders de bloqueio —
      // tentar o mesmo título (+ano) num addon Stremio ativo já
      // carregado. Nunca contorna o filtro de servidores escolhido pelo
      // utilizador: com o filtro a bloquear, não há fallback.
      if (
        !episode &&
        (view === 'filmes' || view === 'series') &&
        !item.addon_id &&
        !blockedByServerFilter &&
        (sources.length === 0 || sources.every((s) => isBlockedPlaceholderUrl(s.url)))
      ) {
        const fb = await tryStremioTitleFallback(item, view);
        if (fb.tried) stremioFallbackTried = true;
        if (fb.sources.length) {
          sources = fb.sources;
          episodeSources = undefined;
        }
      }
      setDetail(null);
      setGuideChannel(view === 'canais' ? item : guideChannel);
      setActiveChannelId(view === 'canais' ? itemId(item) : activeChannelId);
      setPlaying({
        item,
        view,
        sources,
        episodeSources,
        blockedByServerFilter,
        stremioFallbackTried,
        episode,
        startAt,
      });
      recordHistory(item, view, 0, 0);
      if (view === 'canais') {
        const entry: RecentChannel = { id: itemId(item), name: itemName(item), at: Date.now() };
        const recentList = [entry, ...recentChannelsRef.current.filter((r) => r.id !== entry.id)].slice(0, 20);
        recentChannelsRef.current = recentList;
        store.set(scopedKey(uidRef.current, STORAGE_KEYS.RECENT_LIVE_CHANNELS), recentList);
        setRecentChannels(recentList);
        const uid = uidRef.current;
        if (uid) {
          void upsertRecentChannelInFirestore(uid, entry).catch(() => undefined);
          void updateLastLiveChannelInFirestore(uid, entry.id, entry.name).catch(() => undefined);
        }
        setLastLiveChannel({ id: entry.id, name: entry.name });
      }
    },
    [stremioAddons, guideChannel, activeChannelId, recordHistory, disabledServers, fetchStremioItemStreams, listSources, tryStremioTitleFallback, fetchEpisodesFor, saveSeriesResumeNow]
  );

  /**
   * Áudio silencioso: o player já trocou de faixa de áudio e nenhuma
   * produziu som (ex.: faixa predefinida AC-3, que o navegador não
   * descodifica). Tentam-se os fallbacks por título sem as fontes que
   * falharam (NixPlay por TMDB nos filmes, depois Stremio) e o player
   * reabre com elas — a `key` do PlayerModal muda com as fontes e ele
   * remonta. Devolve true se reabriu, false quando não há mais nada
   * (o player falha a fonte como as outras).
   */
  const handleSilentAudio = useCallback(
    async (item: MediaItem, view: MediaKind, failedUrls: string[]): Promise<boolean> => {
      if (view !== 'filmes' && view !== 'series') return false;
      const current = playingRef.current;
      if (!current || itemId(current.item) !== itemId(item)) return false;
      const failed = new Set((failedUrls || []).map((u) => String(u)));
      let sources: StreamSource[] = [];
      if (view === 'filmes') {
        const nix = await fetchNixplayMovieFallback(listSources.vodUrl, item);
        sources = filterSourcesByServers(nix, disabledServers).filter((s) => !failed.has(s.url));
      }
      if (!sources.length) {
        const fb = await tryStremioTitleFallback(item, view);
        sources = fb.sources.filter((s) => !failed.has(s.url));
      }
      if (!sources.length) return false;
      const stillOpen = playingRef.current;
      if (!stillOpen || itemId(stillOpen.item) !== itemId(item)) return false;
      setPlaying((prev) =>
        prev
          ? { ...prev, item, view, sources, episodeSources: undefined, stremioFallbackTried: true }
          : prev
      );
      return true;
    },
    [disabledServers, listSources, tryStremioTitleFallback]
  );

  const playLastChannel = useCallback(() => {
    if (!lastLiveChannel) return;
    const channel = allChannels.find((c) => itemId(c) === lastLiveChannel.id);
    if (channel) void playItem(channel, 'canais');
  }, [lastLiveChannel, allChannels, playItem]);

  // Minimizar o player: guarda o retomar exato, fecha o ecrã inteiro e
  // mantém o canal no MiniLivePlayer.
  const handleMinimizePlayer = useCallback(() => {
    if (!playing) return;
    saveSeriesResumeNow();
    if (playing.view === 'canais') setGuideChannel(playing.item);
    setPlaying(null);
  }, [playing, saveSeriesResumeNow]);

  const handlePlayerProgress = useCallback(
    (seconds: number, duration: number) => {
      if (!playing) return;
      latestProgressRef.current = { seconds, duration };
      // Retomar da série: guarda-se no máximo de 5 em 5 s (o timeupdate
      // dispara várias vezes por segundo) e ao fechar o player.
      if (playing.view === 'series' && playing.episode && duration > 0 && seconds > 0) {
        const now = Date.now();
        if (now - seriesResumeSaveAtRef.current >= 5000) {
          seriesResumeSaveAtRef.current = now;
          saveSeriesResumeNow();
        }
      }
      if (progressFlushRef.current !== null) return;
      progressFlushRef.current = window.setTimeout(() => {
        progressFlushRef.current = null;
        if (!playing) return;
        recordHistory(playing.item, playing.view, duration ? seconds / duration : 0, duration);
      }, 10000);
    },
    [playing, recordHistory, saveSeriesResumeNow]
  );

  /**
   * Fim de um episódio (séries): resolve o seguinte e começa a contagem
   * decrescente de 10 s (o utilizador pode cancelar ou ver já). Sem
   * episódio seguinte, é o fim da série: apaga-se o retomar e mostra-se
   * o cartão de fim (ver do início ou fechar). Filmes e canais não têm
   * "seguinte" — o onEnded do player só chega aqui para séries com
   * episódio.
   */
  const handlePlayerEnded = useCallback(async () => {
    const current = playingRef.current;
    if (!current || current.view !== 'series' || !current.episode) return;
    const resumeKey = scopedKey(uidRef.current, STORAGE_KEYS.SERIES_RESUME);
    const { eps } = await fetchEpisodesFor(current.item).catch(() => ({
      eps: {} as Record<string, SantsTVEpisode[]>,
    }));
    const next = nextEpisode(eps, current.episode.season, current.episode.episode);
    if (!next) {
      clearSeriesResume(localResumeStorage, resumeKey, itemId(current.item));
      setSeriesEnded(true);
      return;
    }
    // O retomar passa para o episódio seguinte (segundo 0): se o
    // utilizador fechar o app a meio da contagem, o Reproduzir volta ao
    // episódio seguinte e não ao que acabou.
    saveSeriesResume(localResumeStorage, resumeKey, itemId(current.item), {
      season: next.season,
      episode: next.episode,
      time: 0,
      duration: 0,
      updatedAt: Date.now(),
    });
    setNextUp({ episode: next, secondsLeft: 10 });
  }, [fetchEpisodesFor]);

  // Contagem decrescente do próximo episódio: a 0 s, toca o seguinte.
  useEffect(() => {
    if (!nextUp) return;
    if (nextUp.secondsLeft <= 0) {
      const current = playingRef.current;
      const ep = nextUp.episode;
      setNextUp(null);
      if (current) void playItem(current.item, 'series', ep);
      return;
    }
    const timer = window.setTimeout(() => {
      setNextUp((prev) => (prev ? { ...prev, secondsLeft: prev.secondsLeft - 1 } : prev));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [nextUp, playItem]);

  // --- Favoritos / bloqueios / preferências ----------------------------------
  const toggleFavorite = useCallback(
    (item: MediaItem, view: MediaKind) => {
      const id = itemId(item);
      const isFav = favoriteIds.includes(id);
      const nextIds = isFav ? favoriteIds.filter((f) => f !== id) : [...favoriteIds, id];
      const nextItems = isFav
        ? favoriteItems.filter((f) => itemId(f) !== id)
        : [...favoriteItems, { ...item, _view: view }];
      setFavoriteIds(nextIds);
      setFavoriteItems(nextItems);
      const uid = uidRef.current;
      store.set(scopedKey(uid, STORAGE_KEYS.FAVORITES), nextIds);
      store.set(scopedKey(uid, STORAGE_KEYS.FAVORITE_ITEMS), nextItems);
      if (uid) void setFavoriteInFirestore(uid, item, view, !isFav).catch(() => undefined);
    },
    [favoriteIds, favoriteItems]
  );

  const toggleBlock = useCallback(
    (item: MediaItem, view: MediaKind) => {
      const key = itemBlockKey(view, itemId(item));
      setBlockedItems((prev) => {
        const next = new Set(prev);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
      });
      const uid = uidRef.current;
      if (uid) {
        void setBlockedItemInFirestore(uid, key, item, view, itemId(item), !blockedItems.has(key)).catch(() => undefined);
      }
    },
    [blockedItems]
  );

  const toggleCategoryBlock = useCallback(
    (viewKind: MediaKind, category: Category) => {
      const key = `${viewKind}:${category.category_id}`;
      const next = { ...categoryPrefs, [key]: !categoryPrefs[key] };
      setCategoryPrefs(next);
      const uid = uidRef.current;
      if (uid) void setCategoryPrefInFirestore(uid, key, next[key]).catch(() => undefined);
    },
    [categoryPrefs]
  );

  const lockAllAdult = useCallback(() => {
    const next = { ...categoryPrefs };
    (['canais', 'filmes', 'series'] as MediaKind[]).forEach((v) => {
      (catalogs[v]?.categories || []).forEach((cat) => {
        if (/adult|18\s*\+|xxx|porn|er[oó]tic/i.test(cat.category_name)) {
          next[`${v}:${cat.category_id}`] = true;
        }
      });
    });
    setCategoryPrefs(next);
  }, [catalogs, categoryPrefs]);

  const openDetail = useCallback((item: MediaItem, view: MediaKind) => {
    // Uma carga de episódios anterior fica sem efeito (o token invalida-a).
    detailEpisodesLoadTokenRef.current += 1;
    setDetailEpisodesLoading(false);
    setDetailEpisodes(null);
    setDetailEpisodesSource(null);
    setDetailNoEpisodesHint(null);
    setDetail({ item, view });
  }, []);

  const loadDetailEpisodes = useCallback(
    async (item: MediaItem) => {
      const token = ++detailEpisodesLoadTokenRef.current;
      setDetailEpisodesLoading(true);
      try {
        const { eps, sourceLabel, noEpsHint } = await fetchEpisodesFor(item);
        // O detalhe pode ter mudado enquanto a carga corria (o utilizador
        // abriu outra série): resultados velhos são descartados.
        if (detailEpisodesLoadTokenRef.current !== token) return;
        setDetailEpisodes(eps);
        setDetailEpisodesSource(sourceLabel);
        setDetailNoEpisodesHint(noEpsHint);
        setDetail((d) => (d ? { ...d, item: { ...d.item, episodes: eps } } : d));
      } finally {
        if (detailEpisodesLoadTokenRef.current === token) setDetailEpisodesLoading(false);
      }
    },
    [fetchEpisodesFor]
  );

  // Os episódios carregam sozinhos ao abrir o detalhe da série (igual
  // ao Saimo, que os carrega na abertura): sem botão "Carregar
  // episódios" — era o botão + os ~8 s de carga que faziam o utilizador
  // concluir que não havia episódios. O detalhe mostra "A carregar
  // episódios…" enquanto a carga corre.
  useEffect(() => {
    if (!detail || detail.view !== 'series') return;
    if (detailEpisodes !== null || detailEpisodesLoading) return;
    void loadDetailEpisodes(detail.item);
  }, [detail, detailEpisodes, detailEpisodesLoading, loadDetailEpisodes]);

  // Retomar da série aberta no detalhe (para o botão Continuar / Do
  // início): lê-se quando o detalhe abre; o retomar guarda-se enquanto
  // se vê o episódio e volta a ler-se ao reabrir o detalhe.
  const [detailSeriesResume, setDetailSeriesResume] = useState<SeriesResume | null>(null);
  useEffect(() => {
    if (!detail || detail.view !== 'series') {
      setDetailSeriesResume(null);
      return;
    }
    setDetailSeriesResume(
      loadSeriesResume(
        localResumeStorage,
        scopedKey(uidRef.current, STORAGE_KEYS.SERIES_RESUME),
        itemId(detail.item)
      )
    );
  }, [detail]);

  // Resolver o id do TMDB de um título no fichas.txt (para a sinopse
  // direta por id no detalhe).
  const resolveDetailTmdbId = useCallback(
    (item: MediaItem) =>
      fetchTmdbIdFromFichas(listSources.vodUrl, itemName(item), String(item.year || '')),
    [listSources]
  );

  // Pôsteres do fichas.txt (capas locais, sem gastar o TMDB): o
  // resolvedor usa a base VOD ativa; sem registo, o posterCache usa a
  // base padrão.
  useEffect(() => {
    registerFichasPosterResolver(async (title: string, year: string) => {
      const entry = await fetchFichasEntry(listSources.vodUrl, title, year).catch(
        () => null
      );
      if (!entry || !entry.poster) return null;
      return { poster: entry.poster, tmdbId: Number(entry.id) || undefined };
    });
  }, [listSources.vodUrl]);

  const selectView = useCallback((next: NavView, focus?: 'general' | 'parental') => {
    setView(next);
    if (focus) setSettingsFocus(focus);
    setSelectedCategoryId(null);
  }, []);

  // --- Botão Voltar: UM SÓ DONO (fase de captura, antes de qualquer outro
  // handler) ---------------------------------------------------------------
  // Ordem, sem disparar duas vezes (stopImmediatePropagation):
  //   1. modal de login aberto → o AuthGate trata as suas próprias teclas;
  //      o App não fecha nada por acidente;
  //   2. diálogo "fechar o app" aberto → Voltar cancela-o;
  //   3. player aberto com a grade única aberta → fechar só a grade
  //      (o PlayerModal recebe o pedido por closeOverlayRequest);
  //   4. player aberto sem overlay → fechar o player (sai do fullscreen);
  //   5. modal de detalhes aberto → fechá-lo;
  //   6. outra vista que não a Início → voltar à Início;
  //   7. Início → perguntar se quer fechar o app.
  // Teclas: Escape, GoBack/BrowserBack, teclas de Voltar da TV Android
  // (keyCode 10009/461/4) e Backspace fora de campos de texto. Nota: com o
  // player em ecrã inteiro real, o navegador consome o primeiro Esc para
  // sair do fullscreen sem entregar a tecla à página — nesse caso é preciso
  // um segundo Voltar para fechar o player.
  // Na Samsung Tizen, o mesmo toque no Voltar chega duas vezes: o evento
  // `tizenhwkey` (keyName 'back') e o `keydown` keyCode 10009. O
  // `tizenhwkey` marca a hora e o `keydown` seguinte é ignorado durante a
  // janela de `isDuplicateTizenBack`, senão o Voltar corria duas vezes.
  const lastTizenBackRef = useRef(0);
  useEffect(() => {
    const doBack = () => {
      if (authModalOpen || pendingUser !== null) return;
      if (closeConfirmOpen) {
        setCloseConfirmOpen(false);
        setCloseBlocked(false);
        return;
      }
      if (playing) {
        if (playerOverlayOpen) {
          setCloseOverlayRequest((n) => n + 1);
          return;
        }
        setPlaying(null);
        return;
      }
      if (detail) {
        setDetail(null);
        return;
      }
      if (view !== 'inicio') {
        selectView('inicio');
        return;
      }
      setCloseBlocked(false);
      setCloseConfirmOpen(true);
    };
    const onBackKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const inField = isEditableElement(e.target as Element | null);
      if (!isBackKey(e, inField)) return;
      if (isDuplicateTizenBack(Date.now(), lastTizenBackRef.current)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      doBack();
    };
    const onTizenHWKey = (e: Event) => {
      if (!isTizenHWKeyBackEvent(e)) return;
      lastTizenBackRef.current = Date.now();
      if (e.cancelable) e.preventDefault();
      e.stopImmediatePropagation();
      doBack();
    };
    window.addEventListener('keydown', onBackKey, true);
    window.addEventListener('tizenhwkey', onTizenHWKey as EventListener, true);
    return () => {
      window.removeEventListener('keydown', onBackKey, true);
      window.removeEventListener('tizenhwkey', onTizenHWKey as EventListener, true);
    };
  }, [authModalOpen, pendingUser, closeConfirmOpen, playing, playerOverlayOpen, detail, view, selectView]);

  // --- Render ----------------------------------------------------------------
  if (bridgeQuery.active) {
    return (
      <AuthBridgeView
        currentUser={user}
        requestedProvider={bridgeQuery.provider}
        bridgeState={bridgeQuery.state}
        returnTo={bridgeQuery.returnTo}
        onContinueInWebApp={() => {
          window.location.href = bridgeQuery.returnTo || window.location.origin;
        }}
      />
    );
  }

  const showAuthGate = authModalOpen || pendingUser !== null;
  const detailRelated = detail
    ? relatedMediaItems(
        detail.view === 'filmes' ? visibleMovies : detail.view === 'series' ? visibleSeries : visibleChannels,
        detail.item
      )
    : [];

  return (
    <div className="flex flex-col md:flex-row h-full w-full bg-[#080B16] text-[#F4F7FF] overflow-hidden">
      <HeaderNav activeView={view} userLabel={userLabel} onSelectView={(v) => selectView(v)} />

      <main className="flex-1 min-w-0 min-h-0 overflow-y-auto sants-scroll pb-20 md:pb-0">
        {view === 'inicio' && (
          <div className="px-4 sm:px-6 lg:px-8 py-5 space-y-7">
            <HeroCarousel
              slides={highlights}
              favoriteIds={favoriteIds}
              lastChannel={lastLiveChannel}
              onOpenDetail={openDetail}
              onPlayNow={(item, v) => void playItem(item, v)}
              onToggleFavorite={toggleFavorite}
              onPlayLastChannel={playLastChannel}
            />
            {catalogError && (
              <p className="text-xs text-[#8E9BB8] rounded-xl bg-[#11182A] border border-white/[0.08] px-4 py-3">
                Aviso: {catalogError}
              </p>
            )}
            <ContentRail
              title="Ao vivo agora"
              items={visibleChannels.slice(0, 16)}
              view="canais"
              variant="channel"
              epgByChannelId={epgByChannelId}
              onSeeAll={() => selectView('canais')}
              onOpenItem={(item) => openDetail(item, 'canais')}
            />
            {historyItems.length > 0 && (
              <ContentRail
                title="Continuar assistindo"
                items={historyItems}
                view="filmes"
                variant="history"
                onOpenItem={(item, v) => openDetail(item, v)}
                onRemoveHistory={(id) => {
                  const list = historyItemsRef.current.filter((h) => itemId(h) !== id);
                  historyItemsRef.current = list;
                  setHistoryItems(list);
                  const uid = uidRef.current;
                  if (uid) void deleteWatchProgress(uid, 'filmes', id).catch(() => undefined);
                }}
              />
            )}
            <ContentRail
              title="Destaques do dia"
              items={highlights.map((h) => h.item)}
              view="filmes"
              variant="poster"
              onOpenItem={(item, v) => openDetail(item, v)}
            />
            <ContentRail
              title="Filmes"
              items={visibleMovies.slice(0, 16)}
              view="filmes"
              variant="poster"
              onSeeAll={() => selectView('filmes')}
              onOpenItem={(item) => openDetail(item, 'filmes')}
            />
            <ContentRail
              title="Séries"
              items={visibleSeries.slice(0, 16)}
              view="series"
              variant="poster"
              onSeeAll={() => selectView('series')}
              onOpenItem={(item) => openDetail(item, 'series')}
            />
          </div>
        )}

        {view === 'canais' && (
          <div className="px-4 sm:px-6 lg:px-8 py-5 space-y-5">
            <h1 className="font-display text-xl sm:text-2xl font-extrabold tracking-tight">Ao vivo</h1>
            {loadingCatalogs ? (
              <p className="text-sm text-[#8E9BB8]">A carregar canais e guia…</p>
            ) : (
              <LiveTVGuide
                channels={visibleChannels}
                categories={catalogs.canais.categories}
                epgMap={epgMap}
                selectedChannelId={guideChannel ? itemId(guideChannel) : null}
                onSelectChannel={(ch) => setGuideChannel(ch)}
                onPlayChannel={(ch) => void playItem(ch, 'canais')}
              />
            )}
          </div>
        )}

        {(view === 'filmes' || view === 'series') && (
          <div className="px-4 sm:px-6 lg:px-8 py-5">
            <MediaGrid
              title={view === 'filmes' ? 'Filmes' : 'Séries'}
              subtitle={vodSubtitle}
              items={vodItems}
              categories={vodCategories}
              selectedCategoryId={selectedCategoryId}
              defaultView={view}
              showCategories
              loaded={
                catalogs[view].loaded &&
                !(tmdbBrowse && tmdbBrowse.loading && tmdbBrowse.items.length === 0)
              }
              error={isTmdbSelection ? tmdbBrowse?.error || null : catalogs[view].error}
              emptyMessage={
                loadingCatalogs
                  ? 'A carregar…'
                  : isTmdbSelection
                    ? 'Nenhum lançamento deste tipo no catálogo ainda. Tente outra categoria.'
                    : 'Nada por aqui ainda.'
              }
              hasMoreRemote={tmdbBrowse?.hasMore}
              loadingRemote={tmdbBrowse?.loading}
              onLoadMoreRemote={tmdbBrowse?.loadMore}
              onSelectCategory={(catId) => setSelectedCategoryId(catId)}
              onOpenItem={(item, v) => openDetail(item, v)}
              onRetry={() => void reloadCatalogs()}
            />
          </div>
        )}

        {/* Futebol: conteúdo do repositório FutebolAoVivo (central de partidas ao vivo/próximos jogos, sem streams) */}
        {view === 'esportes' && (
          <div className="px-4 sm:px-6 lg:px-8 py-5">
            <FutebolView />
          </div>
        )}

        {view === 'favoritos' && (
          <div className="px-4 sm:px-6 lg:px-8 py-5">
            <MediaGrid
              title="Minha lista"
              subtitle="Os seus favoritos, canais, filmes e séries"
              items={favoriteItems}
              categories={[]}
              selectedCategoryId={null}
              defaultView="filmes"
              showCategories={false}
              loaded
              error={null}
              emptyMessage="Ainda não há favoritos. Toque no coração de um título para o guardar aqui."
              onSelectCategory={() => undefined}
              onOpenItem={(item, v) => openDetail(item, item._view || v)}
            />
          </div>
        )}

        {view === 'historico' && (
          <HistoryView
            historyItems={historyItems}
            recentChannels={recentChannels}
            allChannels={allChannels}
            onOpenItem={(item, v) => openDetail(item, v)}
            onPlayChannel={(ch) => void playItem(ch, 'canais')}
            onRemoveHistory={(id) => {
              const list = historyItemsRef.current.filter((h) => itemId(h) !== id);
              historyItemsRef.current = list;
              setHistoryItems(list);
              const uid = uidRef.current;
              if (uid) void deleteWatchProgress(uid, 'filmes', id).catch(() => undefined);
            }}
            onClearHistory={() => {
              historyItemsRef.current = [];
              recentChannelsRef.current = [];
              setHistoryItems([]);
              setRecentChannels([]);
              store.set(scopedKey(uidRef.current, STORAGE_KEYS.HISTORY), []);
              store.set(scopedKey(uidRef.current, STORAGE_KEYS.RECENT_LIVE_CHANNELS), []);
            }}
          />
        )}

        {view === 'search' && (
          <div className="px-4 sm:px-6 lg:px-8 py-5">
            <SearchView
              query={searchQuery}
              results={searchResults}
              favoriteIds={favoriteIds}
              onQueryChange={setSearchQuery}
              onOpenItem={(item, v) => openDetail(item, v)}
              onToggleFavorite={toggleFavorite}
            />
          </div>
        )}

        {view === 'addons' && (
          <div className="px-4 sm:px-6 lg:px-8 py-5">
            <AddonsView
              listSources={listSources}
              stremioAddons={stremioAddons}
              kodiAddons={kodiAddons}
              stats={{
                channelsCount: allChannels.length,
                moviesCount: catalogs.filmes.items.length,
                seriesCount: catalogs.series.items.length,
              }}
              onSaveListSources={(cfg) => {
                setListSources(cfg);
                const uid = uidRef.current;
                saveListSources(uid, cfg);
              }}
              onAddStremioAddon={(addon) => {
                const next = [...stremioAddons, addon];
                setStremioAddons(next);
                saveStremioAddons(uidRef.current, next);
              }}
              onToggleStremioAddon={(id) => {
                const next = stremioAddons.map((a) => (a.id === id ? { ...a, enabled: !a.enabled } : a));
                setStremioAddons(next);
                saveStremioAddons(uidRef.current, next);
              }}
              onRemoveStremioAddon={(id) => {
                const next = stremioAddons.filter((a) => a.id !== id);
                setStremioAddons(next);
                saveStremioAddons(uidRef.current, next);
              }}
              onAddKodiAddon={(addon) => {
                const next = [...kodiAddons, addon];
                setKodiAddons(next);
                saveKodiAddons(uidRef.current, next);
              }}
              onUpdateKodiPlaylistUrl={(id, playlistUrl) => {
                const next = kodiAddons.map((a) => (a.id === id ? { ...a, playlistUrl } : a));
                setKodiAddons(next);
                saveKodiAddons(uidRef.current, next);
              }}
              onToggleKodiAddon={(id) => {
                const next = kodiAddons.map((a) => (a.id === id ? { ...a, enabled: !a.enabled } : a));
                setKodiAddons(next);
                saveKodiAddons(uidRef.current, next);
              }}
              onRemoveKodiAddon={(id) => {
                const next = kodiAddons.filter((a) => a.id !== id);
                setKodiAddons(next);
                saveKodiAddons(uidRef.current, next);
              }}
            />
          </div>
        )}

        {view === 'perfil' && (
          <div className="px-4 sm:px-6 lg:px-8 py-5">
            <ProfileView
              userLabel={userLabel}
              userEmail={userEmail}
              isCloudConnected={!!user}
              favoritesCount={favoriteIds.length}
              historyCount={historyItems.length + recentChannels.length}
              parentalActive={Object.values(categoryPrefs).some(Boolean) || blockedItems.size > 0}
              onUpdateDisplayName={async (nextName) => {
                if (user) {
                  try {
                    await updateProfile(user, { displayName: nextName });
                  } catch {
                    // Nome local: sem sessão, não há onde guardar.
                  }
                }
              }}
              onNavigate={(v, focus) => selectView(v, focus)}
              onOpenAuthModal={() => setAuthModalOpen(true)}
              onSignOut={() => {
                void signOut(auth).catch(() => undefined);
                setUser(null);
              }}
            />
          </div>
        )}

        {view === 'configuracoes' && (
          <SettingsView
            catalogs={catalogs}
            categoryPrefs={categoryPrefs}
            blockedItems={blockedItems}
            parentalPassword={parentalPassword}
            autoOpenLastChannel={autoOpenLastChannel}
            userLabel={userLabel}
            userEmail={userEmail}
            userProvider={userProvider}
            isCloudConnected={!!user}
            initialFocusSection={settingsFocus}
            onOpenAuthModal={() => setAuthModalOpen(true)}
            onSignOut={() => {
              void signOut(auth).catch(() => undefined);
              setUser(null);
            }}
            onToggleCategoryBlock={toggleCategoryBlock}
            onLockAllAdult={lockAllAdult}
            onUnblockItem={(key) => {
              setBlockedItems((prev) => {
                const next = new Set(prev);
                next.delete(key);
                return next;
              });
            }}
            onChangePassword={(newPassword) => {
              setParentalPassword(newPassword);
              store.set(scopedKey(uidRef.current, STORAGE_KEYS.PARENTAL_PASSWORD), newPassword);
              const uid = uidRef.current;
              if (uid) void updateParentalPinInFirestore(uid, newPassword).catch(() => undefined);
            }}
            onToggleAutoOpenLastChannel={(enabled) => {
              setAutoOpenLastChannel(enabled);
              const uid = uidRef.current;
              if (uid) void updateAutoOpenLastChannelInFirestore(uid, enabled).catch(() => undefined);
            }}
            onReloadAll={() => void reloadCatalogs()}
            onOpenAddons={() => selectView('addons')}
            listSources={listSources}
            stremioAddons={stremioAddons}
            kodiAddons={kodiAddons}
            onSaveListSources={(cfg) => {
              setListSources(cfg);
              saveListSources(uidRef.current, cfg);
            }}
            servers={servers}
            disabledServers={disabledServers}
            onToggleServer={toggleServer}
            onEnableAllServers={enableAllServers}
            onDisableAllServers={disableAllServers}
            onEnableOnlyServer={enableOnlyServer}
          />
        )}
      </main>

      <MobileBottomNav activeView={view} onSelectView={(v) => selectView(v)} />

      {guideChannel && !playing && (
        <MiniLivePlayer
          channel={guideChannel}
          playUrl={resolveItemSources(guideChannel, disabledServers)[0]?.url}
          onExpand={() => void playItem(guideChannel, 'canais')}
          onClose={() => setGuideChannel(null)}
        />
      )}

      {detail && (
        <DetailModal
          item={detail.item}
          view={detail.view}
          isFavorite={favoriteIds.includes(itemId(detail.item))}
          related={detailRelated}
          episodes={detailEpisodes}
          episodesLoading={detailEpisodesLoading}
          episodesSourceLabel={detailEpisodesSource}
          noEpisodesHint={detailNoEpisodesHint}
          onLoadEpisodes={detail.view === 'series' ? (item) => void loadDetailEpisodes(item) : undefined}
          onAddStremioAddon={() => {
            // A lista Saimo não traz episódios: o caminho é um addon
            // Stremio — abrir a lista de addons para o utilizador adicionar
            // um (nada pré-instalado, o utilizador escolhe o manifesto).
            setDetail(null);
            selectView('addons');
          }}
          onPlay={(item, v, episode, options) => void playItem(item, v, episode, options)}
          onPlayFromStart={(item, v) => void playItem(item, v, undefined, { fromStart: true })}
          seriesResume={detail.view === 'series' ? detailSeriesResume : null}
          resolveTmdbId={resolveDetailTmdbId}
          onOpenItem={(item, v) => openDetail(item, v)}
          onToggleFavorite={toggleFavorite}
          onToggleBlock={toggleBlock}
          onClose={() => setDetail(null)}
        />
      )}

      {playing && (
        <PlayerModal
          key={`${itemId(playing.item)}|${playing.episode?.season ?? ''}-${playing.episode?.episode ?? ''}|${playing.sources.length}|${playing.sources[0]?.url ?? ''}`}
          item={playing.item}
          view={playing.view}
          sources={playing.sources}
          episodeSources={playing.episodeSources}
          blockedByServerFilter={playing.blockedByServerFilter}
          stremioFallbackTried={playing.stremioFallbackTried}
          onSilentAudio={handleSilentAudio}
          epg={
            playing.view === 'canais'
              ? epgByChannelId[itemId(playing.item)] || null
              : null
          }
          channels={visibleChannels}
          categories={catalogs.canais.categories}
          epgMap={epgMap}
          favoriteIds={favoriteIds}
          onClose={closePlayer}
          onToggleFavorite={toggleFavorite}
          onZapChannel={(ch) => void playItem(ch, 'canais')}
          onSelectGuideChannel={(ch) => setGuideChannel(ch)}
          onMinimize={handleMinimizePlayer}
          onOverlayChange={setPlayerOverlayOpen}
          closeOverlayRequest={closeOverlayRequest}
          onProgress={handlePlayerProgress}
          onEnded={handlePlayerEnded}
          startAt={playing.startAt}
          nextUp={
            nextUp
              ? {
                  label: `${itemName(playing.item)} · ${episodeLabel(nextUp.episode)}`,
                  secondsLeft: nextUp.secondsLeft,
                  onPlayNow: () => {
                    const ep = nextUp.episode;
                    setNextUp(null);
                    void playItem(playing.item, 'series', ep);
                  },
                  onCancel: () => setNextUp(null),
                }
              : null
          }
          seriesEnded={
            seriesEnded
              ? {
                  onReplayFromStart: () => {
                    setSeriesEnded(false);
                    void playItem(playing.item, 'series', undefined, { fromStart: true });
                  },
                }
              : null
          }
        />
      )}

      {showAuthGate && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <AuthGate
            pendingUser={pendingUser}
            allowLocalMode
            onClose={() => setAuthModalOpen(false)}
            onEnterLocalMode={() => {
              setLocalMode(true);
              setAuthModalOpen(false);
              setPendingUser(null);
            }}
            onVerificationConfirmed={(refreshedUser) => {
              setUser(refreshedUser);
              setPendingUser(null);
              setAuthModalOpen(false);
            }}
          />
        </div>
      )}

      {closeConfirmOpen && (
        <div
          className="fixed inset-0 z-[60] bg-black/80 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Fechar o app"
        >
          <div className="w-full max-w-sm bg-[#11182A] border border-white/10 rounded-2xl p-5 text-center">
            {!closeBlocked ? (
              <>
                <h2 className="font-display text-lg font-extrabold text-white">Deseja fechar o app?</h2>
                <p className="text-sm text-[#8E9BB8] mt-2">
                  {isTizenTV()
                    ? 'O app vai ser fechado na TV.'
                    : 'O app vai ser fechado. Se o navegador não fechar esta aba sozinho, feche a aba manualmente.'}
                </p>
                <div className="flex gap-2 mt-5">
                  <button
                    type="button"
                    onClick={() => {
                      // Na TV Samsung, window.close() não faz nada — é a API
                      // Tizen que fecha o app. No navegador mantém-se o
                      // comportamento anterior (window.close() + aviso).
                      if (!exitTizenApp()) {
                        window.close();
                        setCloseBlocked(true);
                      }
                    }}
                    className="flex-1 px-4 py-2.5 rounded-xl bg-[#FF3B30] hover:bg-[#FF5A4E] text-white text-sm font-bold cursor-pointer"
                  >
                    Sim, fechar
                  </button>
                  <button
                    type="button"
                    data-tv-autofocus="true"
                    onClick={() => setCloseConfirmOpen(false)}
                    className="flex-1 px-4 py-2.5 rounded-xl bg-[#17213B] hover:bg-white/10 text-white text-sm font-semibold cursor-pointer"
                  >
                    Não
                  </button>
                </div>
              </>
            ) : (
              <>
                <h2 className="font-display text-lg font-extrabold text-white">A fechar…</h2>
                <p className="text-sm text-[#8E9BB8] mt-2">
                  O navegador não deixou fechar esta aba automaticamente — só deixa o site fechar
                  abas que ele próprio abriu. Feche a aba manualmente quando quiser sair.
                </p>
                <button
                  type="button"
                  data-tv-autofocus="true"
                  onClick={() => {
                    setCloseConfirmOpen(false);
                    setCloseBlocked(false);
                  }}
                  className="w-full mt-5 px-4 py-2.5 rounded-xl bg-[#286BFF] hover:bg-[#3B7BFF] text-white text-sm font-bold cursor-pointer"
                >
                  Entendi
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
