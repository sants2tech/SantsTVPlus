// ---------------------------------------------------------------------------
// SantsTV+ — player estilo TiviMate (ecrã inteiro, HUD com auto-ocultação)
// REESCRITO (2026-12-08): o player anterior era um cartão centrado
// (max-w-5xl) sem lista de canais, sem zapping e sem guia dentro do
// player. Este segue o HUD das capturas do export (r1-tivimate-overlay,
// r1-live-fullscreen, r3-player-hud): vídeo em ecrã inteiro, barra
// superior "AO VIVO + canal", cartão de info "CH n · NO AR AGORA" com
// progresso do programa, e barra de controlo em pílula (Grade EPG,
// play/pausa, subir/descer de canal, volume, Fontes, ecrã inteiro).
// Regras (skill iptv_streaming_site_build) mantidas:
//  - watchdog armado em TODAS as aberturas, incluindo retoma automática
//    e em cada zapping; pausa que nunca arrancou conta como parado;
//  - após ~25 s sem imagem/som, tenta a próxima fonte quando existe;
//  - sem mais fontes, mostra erro com botão de repetição; fechar o
//    player desarma o erro;
//  - fontes http tocam dentro da página via /api/proxy; sem ecrã de
//    DNS nem de "página separada".
// Atalhos (captura de teclado, antes da navegação espacial global):
//  - Cima/Baixo: mudar de canal (ao vivo) / volume (VOD)
//  - Esquerda/Direita: linha do tempo EPG (ao vivo) / recuar-avançar 10 s (VOD)
//  - Enter: abrir/fechar lista de canais · Espaço/K: play/pausa
//  - 0-9 + Enter: saltar para o número do canal · G: guia EPG
//  - M: silenciar · F: ecrã inteiro · Esc: fechar overlay / fechar player
// ---------------------------------------------------------------------------

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  AlertTriangle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Heart,
  LayoutGrid,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Tv,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { Category, EPGProgram, EPGResult, MediaItem, MediaKind, StreamSource } from '../types/media';
import { elapsedProgramPercent, formatEPGTime, getCurrentAndNextEPG, programTitleText } from '../utils/epg';
import { computeEpgWindow } from '../utils/iptvFallback';
import { itemId, itemImg, itemName } from '../utils/catalog';
import { proxyStreamUrl } from '../utils/streamProxy';
import { MediaImage } from './MediaImage';
import { LiveTVGuide } from './LiveTVGuide';

export const STALL_TIMEOUT_MS = 25000;
const HUD_HIDE_MS = 4000;

export type PlayerOverlay = 'none' | 'channels' | 'guide' | 'timeline' | 'sources';

export interface PlayerModalProps {
  item: MediaItem;
  view: MediaKind;
  sources: StreamSource[];
  epg?: EPGResult | null;
  /** Episódio selecionado (séries): o player toca a sua primeira fonte. */
  episodeSources?: StreamSource[];
  /** Lista visível de canais (para zapping e para a lista lateral). */
  channels?: MediaItem[];
  categories?: Category[];
  epgMap?: Record<string, EPGProgram[]>;
  epgByChannelId?: Record<string, EPGResult | null>;
  favoriteIds?: string[];
  onClose: () => void;
  onToggleFavorite?: (item: MediaItem, view: MediaKind) => void;
  /** Mudar de canal sem desmontar o player (App: playItem). */
  onZapChannel?: (channel: MediaItem) => void;
  /** Canal selecionado no guia (App: setGuideChannel). */
  onSelectGuideChannel?: (channel: MediaItem) => void;
  /** Minimizar: fecha o ecrã inteiro e mantém o canal no MiniLivePlayer. */
  onMinimize?: (item: MediaItem) => void;
  onProgress?: (seconds: number, duration: number) => void;
  onEnded?: () => void;
}

export const PlayerModal: React.FC<PlayerModalProps> = ({
  item,
  view,
  sources,
  epg,
  episodeSources,
  channels,
  categories,
  epgMap,
  epgByChannelId,
  favoriteIds,
  onClose,
  onToggleFavorite,
  onZapChannel,
  onSelectGuideChannel,
  onMinimize,
  onProgress,
  onEnded,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const [sourceIndex, setSourceIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolume] = useState(0.8);
  const [isStalled, setIsStalled] = useState(false);
  const [resolvingEmbed, setResolvingEmbed] = useState(false);
  const [status, setStatus] = useState('A ligar…');
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // HUD / overlays
  const [controlsVisible, setControlsVisible] = useState(true);
  const [overlay, setOverlay] = useState<PlayerOverlay>('none');
  const [listCategory, setListCategory] = useState<string | null>(null);
  const [listFocus, setListFocus] = useState(0);
  const [numberBuffer, setNumberBuffer] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [guideOffsetHours, setGuideOffsetHours] = useState(0);

  // Estado do watchdog — refs para não reiniciar o temporizador a cada render.
  const openedAtRef = useRef<number>(Date.now());
  const startedRef = useRef(false);
  const lastAdvanceRef = useRef<number>(Date.now());
  const lastTimeRef = useRef(0);
  const stallTimerRef = useRef<number | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const numberTimerRef = useRef<number | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const progressRef = useRef(onProgress);
  progressRef.current = onProgress;

  const isLive = view === 'canais';
  const effectiveSources = useMemo(
    () => (episodeSources?.length ? episodeSources : sources),
    [episodeSources, sources]
  );
  const currentSource = effectiveSources[sourceIndex] || effectiveSources[0];
  const title = itemName(item);
  const { current: currentProgram, next: nextProgram } = getCurrentAndNextEPG(epg);
  const currentPct = elapsedProgramPercent(currentProgram, nowMs);
  const isFavorite = favoriteIds ? favoriteIds.includes(itemId(item)) : false;

  const channelIndex = useMemo(() => {
    if (!channels?.length) return -1;
    return channels.findIndex((c) => itemId(c) === itemId(item));
  }, [channels, item]);
  const channelNumber = channelIndex >= 0 ? channelIndex + 1 : null;

  // --- HUD: mostrar controlos e esconder após inatividade -------------------
  const overlayRef = useRef<PlayerOverlay>('none');
  overlayRef.current = overlay;
  const pausedRef = useRef(true);
  pausedRef.current = !isPlaying;
  const stalledRef = useRef(false);
  stalledRef.current = isStalled;

  const showControls = useCallback((ms: number = HUD_HIDE_MS) => {
    setControlsVisible(true);
    if (hideTimerRef.current !== null) window.clearTimeout(hideTimerRef.current);
    hideTimerRef.current = window.setTimeout(() => {
      if (overlayRef.current !== 'none' || pausedRef.current || stalledRef.current) {
        // Não esconder com overlay aberto, em pausa ou com erro: rearmar.
        showControls(ms);
        return;
      }
      setControlsVisible(false);
    }, ms);
  }, []);

  useEffect(() => {
    showControls();
    return () => {
      if (hideTimerRef.current !== null) window.clearTimeout(hideTimerRef.current);
    };
  }, [showControls]);

  // Relógio + progresso do programa (a cada 20 s).
  useEffect(() => {
    const t = window.setInterval(() => setNowMs(Date.now()), 20000);
    return () => window.clearInterval(t);
  }, []);

  // --- Watchdog --------------------------------------------------------------
  const armWatchdog = useCallback(() => {
    if (stallTimerRef.current !== null) window.clearInterval(stallTimerRef.current);
    stallTimerRef.current = window.setInterval(() => {
      const video = videoRef.current;
      if (!video || (startedRef.current && !video.paused && video.currentTime > lastTimeRef.current)) {
        return;
      }
      const now = Date.now();
      const neverStarted = !startedRef.current;
      // Parado que nunca arrancou (inclui pausa em 00:00) conta como parado.
      const stalled =
        (neverStarted && now - openedAtRef.current >= STALL_TIMEOUT_MS) ||
        (!neverStarted &&
          !video?.paused &&
          !video?.ended &&
          video != null &&
          video.currentTime <= lastTimeRef.current &&
          now - lastAdvanceRef.current >= STALL_TIMEOUT_MS);
      if (stalled) {
        setIsStalled(true);
        setStatus('Sem sinal desta fonte.');
        if (stallTimerRef.current !== null) {
          window.clearInterval(stallTimerRef.current);
          stallTimerRef.current = null;
        }
      }
    }, 1000);
  }, []);

  const disarmWatchdog = useCallback(() => {
    if (stallTimerRef.current !== null) {
      window.clearInterval(stallTimerRef.current);
      stallTimerRef.current = null;
    }
  }, []);

  const loadSource = useCallback(
    async (index: number) => {
      const video = videoRef.current;
      const source = effectiveSources[index];
      if (!video || !source) return;
      disarmWatchdog();
      setIsStalled(false);
      setStatus('A ligar…');
      startedRef.current = false;
      openedAtRef.current = Date.now();
      lastAdvanceRef.current = Date.now();
      lastTimeRef.current = 0;
      setCurrentTime(0);
      setDuration(0);
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }

      let playUrl = source.url;
      if (source.kind === 'embed') {
        // Página de embed: resolve para HLS direto no servidor.
        setResolvingEmbed(true);
        try {
          const res = await fetch(`/api/embedtv/resolve?url=${encodeURIComponent(source.url)}`);
          const data = (await res.json()) as { hlsUrl?: string | null };
          if (data.hlsUrl) playUrl = data.hlsUrl;
          else throw new Error('sem HLS');
        } catch {
          setIsStalled(true);
          setStatus('Não foi possível resolver esta fonte.');
          setResolvingEmbed(false);
          return;
        } finally {
          setResolvingEmbed(false);
        }
      }
      playUrl = proxyStreamUrl(playUrl);

      const isHls = /\.m3u8(\?|$)/i.test(playUrl);
      try {
        if (isHls && Hls.isSupported()) {
          const hls = new Hls({ maxBufferLength: 30 });
          hlsRef.current = hls;
          hls.loadSource(playUrl);
          hls.attachMedia(video);
          hls.on(Hls.Events.ERROR, (_e, data) => {
            if (data.fatal) setStatus('Erro ao carregar o fluxo.');
          });
        } else {
          video.src = playUrl;
        }
        await video.play().catch(() => {
          // Autoplay bloqueado: o utilizador dá play; o watchdog continua.
          setStatus('Carregue em reproduzir para começar.');
        });
      } catch {
        setStatus('Não foi possível iniciar esta fonte.');
      }
      armWatchdog();
    },
    [armWatchdog, disarmWatchdog, effectiveSources]
  );

  // Arma o watchdog em todas as aberturas e em cada zapping (o efeito corre
  // quando o item muda; o player NÃO é desmontado). Sem nenhuma fonte,
  // mostra logo o cartão de erro em vez de ficar preto.
  useEffect(() => {
    if (!effectiveSources.length) {
      setIsStalled(true);
      setStatus('Nenhuma fonte disponível para este conteúdo.');
      return;
    }
    setSourceIndex(0);
    setOverlay('none');
    showControls(6000);
    void loadSource(0);
    return () => {
      disarmWatchdog();
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item, view]);

  // Quando o watchdog dispara e há outra fonte, troca automaticamente.
  useEffect(() => {
    if (!isStalled) return;
    if (sourceIndex + 1 < effectiveSources.length) {
      const next = sourceIndex + 1;
      setSourceIndex(next);
      void loadSource(next);
    }
  }, [isStalled, sourceIndex, effectiveSources.length, loadSource]);

  // --- Ações do player -------------------------------------------------------
  const retry = useCallback(() => {
    setIsStalled(false);
    void loadSource(sourceIndex);
  }, [loadSource, sourceIndex]);

  const switchSource = useCallback(
    (index: number) => {
      if (index < 0 || index >= effectiveSources.length) return;
      setSourceIndex(index);
      setOverlay('none');
      void loadSource(index);
    },
    [effectiveSources.length, loadSource]
  );

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) void video.play().catch(() => undefined);
    else video.pause();
    showControls();
  }, [showControls]);

  const seekBy = useCallback(
    (deltaSeconds: number) => {
      const video = videoRef.current;
      if (!video || !Number.isFinite(video.duration)) return;
      video.currentTime = Math.max(0, Math.min(video.duration, video.currentTime + deltaSeconds));
      showControls();
    },
    [showControls]
  );

  const applyVolume = useCallback((nextVolume: number, muted: boolean) => {
    const video = videoRef.current;
    const v = Math.max(0, Math.min(1, nextVolume));
    setVolume(v);
    setIsMuted(muted);
    if (video) {
      video.volume = v;
      video.muted = muted;
    }
  }, []);

  const toggleMute = useCallback(() => {
    applyVolume(volume, !isMuted);
    showControls();
  }, [applyVolume, isMuted, showControls, volume]);

  const toggleFullscreen = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else void container.requestFullscreen?.().catch(() => undefined);
    showControls();
  }, [showControls]);

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const zap = useCallback(
    (delta: number) => {
      if (!isLive || !channels?.length || channelIndex < 0 || !onZapChannel) return;
      const next = (channelIndex + delta + channels.length) % channels.length;
      const ch = channels[next];
      if (!ch || itemId(ch) === itemId(item)) return;
      setOverlay('none');
      onZapChannel(ch);
    },
    [isLive, channels, channelIndex, onZapChannel, item]
  );

  const zapToNumber = useCallback(
    (n: number) => {
      if (!isLive || !channels?.length || !onZapChannel) return;
      if (n < 1 || n > channels.length) return;
      const ch = channels[n - 1];
      if (!ch || itemId(ch) === itemId(item)) return;
      setOverlay('none');
      onZapChannel(ch);
    },
    [isLive, channels, onZapChannel, item]
  );

  // --- Lista de canais (overlay lateral, estilo TiviMate) --------------------
  const listChannels = useMemo(() => {
    if (!channels) return [];
    if (listCategory === '__fav__') {
      const favs = new Set(favoriteIds || []);
      return channels.filter((c) => favs.has(itemId(c)));
    }
    if (!listCategory) return channels;
    return channels.filter(
      (c) => String(c.category_id) === listCategory || (c.category_ids || []).includes(listCategory)
    );
  }, [channels, listCategory, favoriteIds]);

  const listEpg = useMemo(() => {
    const out = new Map<string, string>();
    if (!epgByChannelId) return out;
    for (const ch of listChannels) {
      const id = itemId(ch);
      const { current } = getCurrentAndNextEPG(epgByChannelId[id] || null, nowMs);
      if (current) out.set(id, programTitleText(current));
    }
    return out;
  }, [listChannels, epgByChannelId, nowMs]);

  useEffect(() => {
    if (overlay !== 'channels') return;
    const idx = listChannels.findIndex((c) => itemId(c) === itemId(item));
    setListFocus(idx >= 0 ? idx : 0);
  }, [overlay, listChannels, item]);

  useEffect(() => {
    if (overlay !== 'channels') return;
    const el = listRef.current?.querySelector<HTMLElement>(`[data-row="${listFocus}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [listFocus, overlay]);

  const playListChannel = useCallback(
    (ch: MediaItem) => {
      setOverlay('none');
      if (itemId(ch) === itemId(item)) return;
      onZapChannel?.(ch);
    },
    [item, onZapChannel]
  );

  // --- Linha do tempo EPG (faixa inferior) ------------------------------------
  const timelineWindow = useMemo(
    () => computeEpgWindow(nowMs, guideOffsetHours, 2, 30),
    [nowMs, guideOffsetHours]
  );
  const timelinePrograms = useMemo(() => {
    if (!epg?.programs?.length) return [];
    const start = timelineWindow.startMs;
    const end = timelineWindow.endMs;
    return epg.programs
      .filter((p) => {
        const s = new Date(p.start).getTime();
        const e = new Date(p.stop).getTime();
        return Number.isFinite(s) && Number.isFinite(e) && e > start && s < end;
      })
      .sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime());
  }, [epg, timelineWindow]);
  const timelineNowPct =
    timelineWindow.endMs > timelineWindow.startMs
      ? Math.max(0, Math.min(100, ((nowMs - timelineWindow.startMs) / (timelineWindow.endMs - timelineWindow.startMs)) * 100))
      : 0;

  // --- Teclado (fase de captura: corre antes da navegação espacial global) ---
  const numberBufferRef = useRef('');
  numberBufferRef.current = numberBuffer;
  const overlayRefForKeys = overlayRef;
  const zapRef = useRef(zap);
  zapRef.current = zap;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      const inField = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        showControls();
        if (overlayRefForKeys.current !== 'none') setOverlay('none');
        else onClose();
        return;
      }
      if (inField) return;

      const key = e.key;
      const isArrow = key === 'ArrowUp' || key === 'ArrowDown' || key === 'ArrowLeft' || key === 'ArrowRight';

      if (isArrow) {
        e.preventDefault();
        e.stopPropagation();
        showControls();
        if (overlayRefForKeys.current === 'channels') {
          setListFocus((f) => {
            const d = key === 'ArrowUp' ? -1 : key === 'ArrowDown' ? 1 : 0;
            if (d === 0) return f;
            return Math.max(0, Math.min(listChannels.length - 1, f + d));
          });
          if (key === 'ArrowLeft' || key === 'ArrowRight') setOverlay('none');
          return;
        }
        if (overlayRefForKeys.current === 'timeline') {
          if (key === 'ArrowLeft') setGuideOffsetHours((h) => h - 0.5);
          if (key === 'ArrowRight') setGuideOffsetHours((h) => h + 0.5);
          if (key === 'ArrowUp' || key === 'ArrowDown') setOverlay('none');
          return;
        }
        if (overlayRefForKeys.current === 'guide') {
          if (key === 'ArrowUp' || key === 'ArrowDown') {
            const panel = document.getElementById('player-guide-panel');
            panel?.scrollBy({ top: key === 'ArrowUp' ? -220 : 220 });
          }
          return;
        }
        if (isLive) {
          if (key === 'ArrowUp') zapRef.current(1);
          else if (key === 'ArrowDown') zapRef.current(-1);
          else if (key === 'ArrowLeft' || key === 'ArrowRight') {
            setGuideOffsetHours(0);
            setOverlay('timeline');
          }
        } else {
          if (key === 'ArrowUp') applyVolume(volume + 0.1, false);
          else if (key === 'ArrowDown') applyVolume(volume - 0.1, false);
          else if (key === 'ArrowLeft') seekBy(-10);
          else if (key === 'ArrowRight') seekBy(10);
        }
        return;
      }

      if (/^[0-9]$/.test(key) && isLive) {
        e.preventDefault();
        e.stopPropagation();
        showControls();
        const buf = (numberBufferRef.current + key).slice(-3);
        setNumberBuffer(buf);
        if (numberTimerRef.current !== null) window.clearTimeout(numberTimerRef.current);
        numberTimerRef.current = window.setTimeout(() => setNumberBuffer(''), 1800);
        return;
      }

      if (key === 'Enter') {
        if (numberBufferRef.current) {
          e.preventDefault();
          e.stopPropagation();
          const n = parseInt(numberBufferRef.current, 10);
          setNumberBuffer('');
          if (Number.isFinite(n)) zapToNumber(n);
          return;
        }
        if (overlayRefForKeys.current === 'channels') {
          e.preventDefault();
          e.stopPropagation();
          const ch = listChannels[listFocus];
          if (ch) playListChannel(ch);
          return;
        }
        if (overlayRefForKeys.current !== 'none') return;
        if (tag === 'BUTTON') return; // clique nativo do botão focado
        e.preventDefault();
        e.stopPropagation();
        if (isLive) setOverlay('channels');
        else togglePlay();
        return;
      }

      if (key === ' ' || key.toLowerCase() === 'k') {
        if (tag === 'BUTTON') return;
        e.preventDefault();
        e.stopPropagation();
        showControls();
        togglePlay();
        return;
      }
      if (key === 'g' || key === 'G') {
        if (!isLive) return;
        e.preventDefault();
        e.stopPropagation();
        showControls();
        setOverlay((o) => (o === 'guide' ? 'none' : 'guide'));
        return;
      }
      if (key === 'm' || key === 'M') {
        e.preventDefault();
        e.stopPropagation();
        toggleMute();
        return;
      }
      if (key === 'f' || key === 'F') {
        e.preventDefault();
        e.stopPropagation();
        toggleFullscreen();
        return;
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [
    isLive,
    listChannels,
    listFocus,
    onClose,
    playListChannel,
    seekBy,
    showControls,
    toggleFullscreen,
    toggleMute,
    togglePlay,
    volume,
    applyVolume,
    zapToNumber,
  ]);

  useEffect(
    () => () => {
      if (numberTimerRef.current !== null) window.clearTimeout(numberTimerRef.current);
    },
    []
  );

  const onTimeUpdate = () => {
    const video = videoRef.current;
    if (!video) return;
    setCurrentTime(video.currentTime);
    setDuration(video.duration || 0);
    if (video.currentTime > 0.5) {
      if (!startedRef.current) {
        startedRef.current = true;
        setStatus('');
      }
      if (video.currentTime > lastTimeRef.current) {
        lastTimeRef.current = video.currentTime;
        lastAdvanceRef.current = Date.now();
      }
    }
    if (progressRef.current && video.duration) {
      progressRef.current(video.currentTime, video.duration);
    }
  };

  const fmt = (s: number) => {
    if (!Number.isFinite(s) || s < 0) return '00:00';
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = Math.floor(s % 60);
    return (h > 0 ? `${h}:` : '') + `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  };

  const clock = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(
    new Date(nowMs)
  );
  const sourceLabel = currentSource?.quality
    ? `Fonte ${sourceIndex + 1} · ${currentSource.quality}`
    : currentSource?.label || `Fonte ${sourceIndex + 1}`;
  const hudHidden = !controlsVisible;
  const seekPct = duration > 0 ? Math.max(0, Math.min(100, (currentTime / duration) * 100)) : 0;

  const seekToRatio = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const video = videoRef.current;
    if (video && Number.isFinite(video.duration)) video.currentTime = ratio * video.duration;
  };

  return (
    <div
      ref={containerRef}
      className="fixed inset-0 z-50 bg-black overflow-hidden select-none"
      role="dialog"
      aria-modal="true"
      aria-label={isLive ? `A reproduzir ao vivo: ${title}` : `A reproduzir: ${title}`}
      onMouseMove={() => showControls()}
      onClick={() => showControls()}
      onTouchStart={() => showControls()}
    >
      <video
        ref={videoRef}
        className="absolute inset-0 w-full h-full object-contain bg-black"
        controls={false}
        playsInline
        autoPlay
        muted={isMuted}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onTimeUpdate={onTimeUpdate}
        onEnded={() => onEnded?.()}
        onClick={(e) => {
          e.stopPropagation();
          togglePlay();
        }}
      />

      {/* Indicador de arranque / resolução de embed */}
      {!startedRef.current && !isStalled && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-10">
          <div className="text-sm text-white/80 bg-black/50 px-4 py-2 rounded-full">
            {resolvingEmbed ? 'A resolver a fonte…' : status}
          </div>
        </div>
      )}

      {/* Número do canal digitado (OSD TiviMate) */}
      {numberBuffer && (
        <div className="absolute top-24 left-1/2 -translate-x-1/2 z-30 pointer-events-none">
          <div className="bg-black/70 border border-white/20 rounded-2xl px-6 py-3 text-center">
            <div className="text-xs font-semibold tracking-widest text-[#16D9C0]">CANAL</div>
            <div className="font-display text-4xl font-extrabold text-white tabular-nums">{numberBuffer}</div>
          </div>
        </div>
      )}

      {/* Barra superior */}
      <div
        className={`absolute top-0 inset-x-0 z-20 bg-gradient-to-b from-black/85 via-black/50 to-transparent px-4 sm:px-6 pt-4 pb-10 transition-opacity duration-300 ${
          hudHidden ? 'opacity-0 pointer-events-none' : 'opacity-100'
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              {isLive && (
                <span className="inline-flex items-center gap-1.5 bg-[#286BFF] text-white text-[11px] font-extrabold tracking-wide px-2.5 py-1 rounded-md">
                  <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                  AO VIVO
                </span>
              )}
              <h2 className="font-display text-lg sm:text-2xl font-extrabold text-white truncate">
                {channelNumber ? `CH ${channelNumber} · ${title}` : title}
              </h2>
            </div>
            <p className="text-xs sm:text-sm text-white/70 truncate mt-0.5">
              {isLive
                ? `${currentProgram ? programTitleText(currentProgram) : 'SantsTV'} · ${sourceLabel}`
                : `${currentSource?.label || 'SantsTV+'}${duration ? ` · ${fmt(currentTime)} / ${fmt(duration)}` : ''}`}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden sm:block text-sm font-semibold text-white/80 tabular-nums px-2">{clock}</span>
            {onToggleFavorite && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleFavorite(item, view);
                }}
                aria-label={isFavorite ? 'Remover da Minha lista' : 'Guardar na Minha lista'}
                className="min-w-11 min-h-11 p-2.5 rounded-xl bg-black/50 border border-white/15 text-white hover:bg-[#286BFF] cursor-pointer"
              >
                <Heart className={`w-5 h-5 ${isFavorite ? 'fill-[#FF3B30] text-[#FF3B30]' : ''}`} />
              </button>
            )}
            {isLive && onMinimize && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onMinimize(item);
                }}
                className="min-w-11 min-h-11 px-3 rounded-xl bg-black/50 border border-white/15 text-white text-xs sm:text-sm font-semibold hover:bg-[#286BFF] flex items-center gap-2 cursor-pointer"
              >
                <PictureInPicture2 className="w-5 h-5" />
                <span className="hidden sm:inline">Mini Player</span>
              </button>
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggleFullscreen();
              }}
              aria-label={isFullscreen ? 'Sair do ecrã inteiro' : 'Ecrã inteiro'}
              className="min-w-11 min-h-11 p-2.5 rounded-xl bg-black/50 border border-white/15 text-white hover:bg-[#286BFF] cursor-pointer"
            >
              {isFullscreen ? <Minimize className="w-5 h-5" /> : <Maximize className="w-5 h-5" />}
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onClose();
              }}
              aria-label="Fechar player"
              className="min-w-11 min-h-11 p-2.5 rounded-xl bg-black/50 border border-white/15 text-white hover:bg-[#FF3B30] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>
      </div>

      {/* Cartão de info "NO AR AGORA" */}
      <div
        className={`absolute left-4 sm:left-6 bottom-24 sm:bottom-28 z-20 transition-opacity duration-300 ${
          hudHidden ? 'opacity-0 pointer-events-none' : 'opacity-100'
        }`}
      >
        <div className="bg-[#0B1220]/90 backdrop-blur border border-white/10 rounded-2xl px-4 py-3 w-[300px] sm:w-[340px] shadow-[0_16px_40px_rgba(0,0,0,0.6)]">
          <div className="flex items-center gap-3">
            <span className="w-11 h-11 rounded-xl bg-[#17213B] overflow-hidden shrink-0 flex items-center justify-center">
              {itemImg(item) ? (
                <MediaImage src={itemImg(item)} alt={title} kind="canais" className="w-full h-full object-cover" />
              ) : (
                <Tv className="w-5 h-5 text-[#8E9BB8]" />
              )}
            </span>
            <div className="min-w-0">
              <div className="text-[11px] font-extrabold tracking-widest text-[#16D9C0]">
                {isLive ? `CH ${channelNumber ?? '—'} · NO AR AGORA` : 'A REPRODUZIR'}
              </div>
              <div className="font-display font-bold text-white truncate">{title}</div>
              <div className="text-xs text-[#8E9BB8] truncate">
                {isLive
                  ? currentProgram
                    ? programTitleText(currentProgram)
                    : 'Transmissão contínua'
                  : title}
              </div>
            </div>
          </div>
          {isLive && currentProgram && currentPct !== null && (
            <div className="mt-3">
              <div className="h-1.5 rounded-full bg-white/15 overflow-hidden">
                <div className="h-full rounded-full bg-gradient-to-r from-[#286BFF] to-[#16D9C0]" style={{ width: `${currentPct}%` }} />
              </div>
              <div className="flex justify-between text-[11px] text-[#8E9BB8] mt-1 tabular-nums">
                <span>
                  {formatEPGTime(currentProgram.start)} – {formatEPGTime(currentProgram.stop)}
                </span>
                <span>{currentPct}%</span>
              </div>
            </div>
          )}
          {!isLive && duration > 0 && (
            <div className="mt-3">
              <div className="h-1.5 rounded-full bg-white/15 overflow-hidden">
                <div className="h-full rounded-full bg-gradient-to-r from-[#286BFF] to-[#16D9C0]" style={{ width: `${seekPct}%` }} />
              </div>
              <div className="flex justify-between text-[11px] text-[#8E9BB8] mt-1 tabular-nums">
                <span>{fmt(currentTime)}</span>
                <span>{fmt(duration)}</span>
              </div>
            </div>
          )}
          {isLive && (
            <div className="text-[11px] text-[#8E9BB8] mt-2 truncate">
              {nextProgram
                ? `A seguir: ${programTitleText(nextProgram)} · ${formatEPGTime(nextProgram.start)}`
                : 'Transmissão contínua'}
            </div>
          )}
        </div>
      </div>

      {/* Barra de progresso (VOD) */}
      {!isLive && duration > 0 && (
        <div
          className={`absolute bottom-[76px] inset-x-4 sm:inset-x-6 z-20 transition-opacity duration-300 ${
            hudHidden ? 'opacity-0 pointer-events-none' : 'opacity-100'
          }`}
        >
          <div
            className="h-2 rounded-full bg-white/20 cursor-pointer"
            onClick={(e) => {
              e.stopPropagation();
              seekToRatio(e);
            }}
            role="slider"
            aria-label="Progresso"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(seekPct)}
          >
            <div className="h-full rounded-full bg-[#286BFF]" style={{ width: `${seekPct}%` }} />
          </div>
        </div>
      )}

      {/* Linha do tempo EPG (faixa inferior) */}
      {overlay === 'timeline' && isLive && (
        <div className="absolute bottom-[92px] inset-x-4 sm:inset-x-6 z-30 bg-[#0B1220]/95 backdrop-blur border border-white/10 rounded-2xl p-3 sm:p-4">
          <div className="flex items-center justify-between gap-2 mb-2">
            <div className="text-xs font-extrabold tracking-widest text-[#16D9C0]">
              GUIA · {title} · {timelineWindow.slots[0]?.label || ''} –{' '}
              {timelineWindow.slots[timelineWindow.slots.length - 1]?.label || ''}
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setGuideOffsetHours((h) => h - 0.5)}
                aria-label="Guia mais cedo"
                className="p-2 rounded-lg bg-[#17213B] text-white hover:bg-[#286BFF] cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setGuideOffsetHours(0)}
                className="px-2.5 py-2 rounded-lg bg-[#17213B] text-white text-xs font-semibold hover:bg-[#286BFF] cursor-pointer"
              >
                Agora
              </button>
              <button
                type="button"
                onClick={() => setGuideOffsetHours((h) => h + 0.5)}
                aria-label="Guia mais tarde"
                className="p-2 rounded-lg bg-[#17213B] text-white hover:bg-[#286BFF] cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setOverlay('none')}
                aria-label="Fechar linha do tempo"
                className="p-2 rounded-lg bg-[#17213B] text-white hover:bg-[#FF3B30] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
          <div className="relative h-14 rounded-xl bg-black/40 overflow-hidden">
            {timelinePrograms.map((p) => {
              const s = new Date(p.start).getTime();
              const e = new Date(p.stop).getTime();
              const left = Math.max(0, ((s - timelineWindow.startMs) / (timelineWindow.endMs - timelineWindow.startMs)) * 100);
              const width = Math.max(4, Math.min(100 - left, ((e - s) / (timelineWindow.endMs - timelineWindow.startMs)) * 100));
              const isNow = nowMs >= s && nowMs < e;
              return (
                <div
                  key={`${p.start}-${p.title}`}
                  className={`absolute top-1 bottom-1 rounded-lg px-2 py-1.5 overflow-hidden text-[11px] leading-tight ${
                    isNow ? 'bg-[#286BFF] text-white font-bold' : 'bg-white/[0.07] text-white/80'
                  }`}
                  style={{ left: `${left}%`, width: `${width}%` }}
                  title={`${programTitleText(p)} · ${formatEPGTime(p.start)}–${formatEPGTime(p.stop)}`}
                >
                  <span className="block truncate">{programTitleText(p)}</span>
                  <span className="block text-[10px] opacity-70 tabular-nums">
                    {formatEPGTime(p.start)}–{formatEPGTime(p.stop)}
                  </span>
                </div>
              );
            })}
            {!timelinePrograms.length && (
              <div className="absolute inset-0 flex items-center justify-center text-xs text-[#8E9BB8]">
                Sem programação neste intervalo.
              </div>
            )}
            <div className="absolute top-0 bottom-0 w-0.5 bg-[#16D9C0]" style={{ left: `${timelineNowPct}%` }} />
          </div>
          <p className="text-[11px] text-[#8E9BB8] mt-2">← → muda o horário · ↑ ↓ fecha a linha do tempo · G abre a grade completa</p>
        </div>
      )}

      {/* Lista de canais (painel lateral, estilo TiviMate) */}
      {overlay === 'channels' && isLive && (
        <div className="absolute left-0 top-0 bottom-0 z-30 w-[340px] max-w-[88vw] bg-[#080B16]/97 backdrop-blur border-r border-white/10 flex flex-col">
          <div className="flex items-center justify-between px-4 pt-4 pb-2">
            <h3 className="font-display text-base font-extrabold text-white">Canais</h3>
            <button
              type="button"
              onClick={() => setOverlay('none')}
              aria-label="Fechar lista de canais"
              className="p-2 rounded-lg bg-[#17213B] text-white hover:bg-[#FF3B30] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex gap-2 px-4 pb-3 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => setListCategory(null)}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap cursor-pointer ${
                listCategory === null ? 'bg-[#286BFF] text-white' : 'bg-[#11182A] text-[#8E9BB8] hover:text-white'
              }`}
            >
              Todos
            </button>
            <button
              type="button"
              onClick={() => setListCategory('__fav__')}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap cursor-pointer ${
                listCategory === '__fav__' ? 'bg-[#286BFF] text-white' : 'bg-[#11182A] text-[#8E9BB8] hover:text-white'
              }`}
            >
              Favoritos
            </button>
            {(categories || []).map((cat) => (
              <button
                key={String(cat.category_id)}
                type="button"
                onClick={() => setListCategory(String(cat.category_id))}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap cursor-pointer ${
                  listCategory === String(cat.category_id)
                    ? 'bg-[#286BFF] text-white'
                    : 'bg-[#11182A] text-[#8E9BB8] hover:text-white'
                }`}
              >
                {cat.category_name}
              </button>
            ))}
          </div>
          <div ref={listRef} className="flex-1 overflow-y-auto sants-scroll px-2 pb-4" role="listbox" aria-label="Lista de canais">
            {!listChannels.length && (
              <p className="text-sm text-[#8E9BB8] px-2 py-4">Nenhum canal nesta categoria.</p>
            )}
            {listChannels.map((ch, idx) => {
              const id = itemId(ch);
              const isCurrent = id === itemId(item);
              const isFocused = idx === listFocus;
              const program = listEpg.get(id);
              return (
                <button
                  key={id || ch.name}
                  type="button"
                  data-row={idx}
                  role="option"
                  aria-selected={isCurrent}
                  onClick={() => playListChannel(ch)}
                  onMouseEnter={() => setListFocus(idx)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left cursor-pointer ${
                    isCurrent
                      ? 'bg-[#286BFF]/20 border border-[#286BFF]/50'
                      : isFocused
                        ? 'bg-white/[0.07]'
                        : 'hover:bg-white/[0.04]'
                  }`}
                >
                  <span className="w-7 text-right text-xs font-bold text-[#8E9BB8] tabular-nums shrink-0">
                    {(channels?.findIndex((c) => itemId(c) === id) ?? -1) + 1}
                  </span>
                  <span className="w-9 h-9 rounded-lg bg-[#17213B] overflow-hidden shrink-0 flex items-center justify-center">
                    {itemImg(ch) ? (
                      <MediaImage src={itemImg(ch)} alt={itemName(ch)} kind="canais" className="w-full h-full object-cover" />
                    ) : (
                      <Tv className="w-4 h-4 text-[#8E9BB8]" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="block text-[13px] font-semibold text-white truncate">{itemName(ch)}</span>
                      {isCurrent && <span className="w-2 h-2 rounded-full bg-[#16D9C0] animate-pulse shrink-0" />}
                    </span>
                    <span className="block text-[11px] text-[#8E9BB8] truncate">{program || 'Sem programação'}</span>
                  </span>
                </button>
              );
            })}
          </div>
          <p className="text-[11px] text-[#8E9BB8] px-4 pb-3">↑ ↓ navega · Enter reproduz · Esc fecha · digite o número do canal</p>
        </div>
      )}

      {/* Guia EPG completa dentro do player (o vídeo continua por baixo) */}
      {overlay === 'guide' && isLive && (
        <div className="absolute inset-0 z-30 bg-black/70 flex items-end sm:items-center justify-center p-0 sm:p-6">
          <div className="w-full max-w-5xl max-h-[82%] bg-[#080B16] border border-white/10 rounded-t-3xl sm:rounded-3xl flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-4 sm:px-5 py-3 border-b border-white/[0.08]">
              <h3 className="font-display text-base font-extrabold text-white">Grade de canais · EPG</h3>
              <button
                type="button"
                onClick={() => setOverlay('none')}
                aria-label="Fechar guia"
                className="p-2 rounded-lg bg-[#17213B] text-white hover:bg-[#FF3B30] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div id="player-guide-panel" className="overflow-y-auto sants-scroll px-4 sm:px-5 py-4">
              <LiveTVGuide
                channels={channels || []}
                categories={categories || []}
                epgMap={epgMap || {}}
                selectedChannelId={itemId(item)}
                onSelectChannel={(ch) => onSelectGuideChannel?.(ch)}
                onPlayChannel={(ch) => {
                  setOverlay('none');
                  if (itemId(ch) !== itemId(item)) onZapChannel?.(ch);
                }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Seletor de fontes */}
      {overlay === 'sources' && (
        <div className="absolute bottom-24 right-4 sm:right-6 z-30 w-[260px] bg-[#0B1220]/95 backdrop-blur border border-white/10 rounded-2xl p-2 shadow-[0_16px_40px_rgba(0,0,0,0.6)]">
          <div className="text-xs font-extrabold tracking-widest text-[#16D9C0] px-2 pt-1 pb-2">FONTES</div>
          {effectiveSources.map((s, idx) => (
            <button
              key={`${s.url}-${idx}`}
              type="button"
              onClick={() => switchSource(idx)}
              className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-left text-sm cursor-pointer ${
                idx === sourceIndex ? 'bg-[#286BFF] text-white font-bold' : 'text-white/85 hover:bg-white/[0.06]'
              }`}
            >
              <span className="truncate">{s.label || `Fonte ${idx + 1}`}</span>
              <span className="text-xs opacity-70 shrink-0">{s.quality || (s.kind === 'embed' ? 'Embed' : 'Vídeo')}</span>
            </button>
          ))}
        </div>
      )}

      {/* Erro: canal não iniciou (todas as fontes tentadas) */}
      {isStalled && sourceIndex + 1 >= effectiveSources.length && (
        <div className="absolute inset-0 z-40 bg-black/80 flex flex-col items-center justify-center gap-3 p-6 text-center">
          <AlertTriangle className="w-10 h-10 text-[#16D9C0]" />
          <div className="font-display font-bold text-white text-lg">Este canal não iniciou a transmissão</div>
          <p className="text-sm text-[#8E9BB8] max-w-md">
            {title} — a fonte não entregou imagem nem som por mais de 25 segundos.
            {effectiveSources.length <= 1
              ? ' Este conteúdo só tem 1 fonte cadastrada; não há outra para tentar automaticamente.'
              : ' Todas as fontes foram tentadas.'}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={retry}
              className="px-4 py-2.5 rounded-xl bg-[#286BFF] hover:bg-[#3B7BFF] text-white text-sm font-bold flex items-center gap-2 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" /> Tentar novamente
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl bg-[#17213B] hover:bg-white/10 text-white text-sm font-semibold cursor-pointer"
            >
              Fechar
            </button>
          </div>
        </div>
      )}
      {isStalled && sourceIndex + 1 < effectiveSources.length && (
        <div className="absolute inset-x-0 top-20 z-30 flex items-center justify-center pointer-events-none">
          <div className="text-sm text-white/80 bg-black/50 px-4 py-2 rounded-full">
            Fonte sem sinal — a tentar a próxima fonte…
          </div>
        </div>
      )}

      {/* Barra de controlo (pílula, estilo TiviMate) */}
      <div
        className={`absolute bottom-4 inset-x-4 sm:inset-x-6 z-20 transition-opacity duration-300 ${
          hudHidden ? 'opacity-0 pointer-events-none' : 'opacity-100'
        }`}
      >
        <div className="bg-[#0B1220]/90 backdrop-blur border border-white/10 rounded-2xl px-2 py-2 flex items-center gap-1 sm:gap-2">
          {isLive && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setOverlay((o) => (o === 'guide' ? 'none' : 'guide'));
                showControls();
              }}
              className="min-w-11 min-h-11 px-3 rounded-xl bg-[#286BFF] hover:bg-[#3B7BFF] text-white text-xs sm:text-sm font-bold flex items-center gap-2 cursor-pointer"
            >
              <LayoutGrid className="w-5 h-5" />
              <span className="hidden md:inline">Grade EPG</span>
            </button>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              togglePlay();
            }}
            aria-label={isPlaying ? 'Pausar' : 'Reproduzir'}
            className="min-w-11 min-h-11 p-2.5 rounded-xl bg-[#17213B] hover:bg-white/10 text-white cursor-pointer"
          >
            {isPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5" />}
          </button>
          {isLive ? (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  zap(1);
                }}
                aria-label="Canal seguinte"
                disabled={channelIndex < 0}
                className="min-w-11 min-h-11 p-2.5 rounded-xl bg-[#17213B] hover:bg-white/10 text-white disabled:opacity-40 cursor-pointer"
              >
                <ChevronUp className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  zap(-1);
                }}
                aria-label="Canal anterior"
                disabled={channelIndex < 0}
                className="min-w-11 min-h-11 p-2.5 rounded-xl bg-[#17213B] hover:bg-white/10 text-white disabled:opacity-40 cursor-pointer"
              >
                <ChevronDown className="w-5 h-5" />
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  seekBy(-10);
                }}
                aria-label="Recuar 10 segundos"
                className="min-w-11 min-h-11 p-2.5 rounded-xl bg-[#17213B] hover:bg-white/10 text-white cursor-pointer"
              >
                <SkipBack className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  seekBy(10);
                }}
                aria-label="Avançar 10 segundos"
                className="min-w-11 min-h-11 p-2.5 rounded-xl bg-[#17213B] hover:bg-white/10 text-white cursor-pointer"
              >
                <SkipForward className="w-5 h-5" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              toggleMute();
            }}
            aria-label={isMuted ? 'Ativar som' : 'Silenciar'}
            className="min-w-11 min-h-11 p-2.5 rounded-xl bg-[#17213B] hover:bg-white/10 text-white cursor-pointer"
          >
            {isMuted || volume === 0 ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
          </button>
          <input
            type="range"
            min={0}
            max={100}
            value={isMuted ? 0 : Math.round(volume * 100)}
            onChange={(e) => applyVolume(Number(e.target.value) / 100, false)}
            onClick={(e) => e.stopPropagation()}
            aria-label="Volume"
            className="w-20 sm:w-28 accent-[#286BFF] cursor-pointer"
          />
          <span className="hidden lg:block text-xs text-[#8E9BB8] tabular-nums px-1">
            {isLive ? (isPlaying ? 'AO VIVO' : 'Em pausa') : `${fmt(currentTime)} / ${fmt(duration)}`}
          </span>
          <div className="flex-1" />
          {isLive && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setOverlay((o) => (o === 'channels' ? 'none' : 'channels'));
                showControls();
              }}
              className="min-w-11 min-h-11 px-3 rounded-xl bg-[#17213B] hover:bg-white/10 text-white text-xs sm:text-sm font-semibold flex items-center gap-2 cursor-pointer"
            >
              <Tv className="w-5 h-5" />
              <span className="hidden md:inline">Canais</span>
            </button>
          )}
          {effectiveSources.length > 1 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setOverlay((o) => (o === 'sources' ? 'none' : 'sources'));
                showControls();
              }}
              className="min-w-11 min-h-11 px-3 rounded-xl bg-[#17213B] hover:bg-white/10 text-white text-xs sm:text-sm font-semibold cursor-pointer"
            >
              Fontes ({sourceIndex + 1}/{effectiveSources.length})
            </button>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              toggleFullscreen();
            }}
            aria-label={isFullscreen ? 'Sair do ecrã inteiro' : 'Ecrã inteiro'}
            className="min-w-11 min-h-11 p-2.5 rounded-xl bg-[#17213B] hover:bg-white/10 text-white cursor-pointer"
          >
            {isFullscreen ? <Minimize className="w-5 h-5" /> : <Maximize className="w-5 h-5" />}
          </button>
        </div>
      </div>
    </div>
  );
};
