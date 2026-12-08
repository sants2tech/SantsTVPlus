// ---------------------------------------------------------------------------
// SantsTV+ — player modal com watchdog de arranque
// RECONSTRUÍDO (2026-12-08): este ficheiro veio com 0 bytes no export.
// Regras (skill iptv_streaming_site_build):
//  - watchdog armado em TODAS as aberturas, incluindo retoma automática;
//  - um player em pausa que nunca arrancou conta como parado (o temporizador
//    não pode ser reiniciado enquanto o vídeo está em pausa);
//  - após ~25 s sem imagem/som, tenta a próxima fonte quando existe;
//  - sem mais fontes, mostra erro com botão de repetição; fechar o player
//    desarma o erro;
//  - fontes http tocam dentro da página via /api/proxy (já reescrito em
//    resolveItemSources); não há ecrã de DNS nem de "página separada".
// ---------------------------------------------------------------------------

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import { AlertTriangle, ChevronLeft, ChevronRight, Maximize, Pause, Play, RotateCcw, Volume2, VolumeX, X } from 'lucide-react';
import type { EPGResult, MediaItem, MediaKind, StreamSource } from '../types/media';
import { getCurrentAndNextEPG, programTitleText } from '../utils/epg';
import { itemName } from '../utils/catalog';
import { proxyStreamUrl } from '../utils/streamProxy';

export const STALL_TIMEOUT_MS = 25000;

export interface PlayerModalProps {
  item: MediaItem;
  view: MediaKind;
  sources: StreamSource[];
  epg?: EPGResult | null;
  /** Episódio selecionado (séries): o player toca a sua primeira fonte. */
  episodeSources?: StreamSource[];
  onClose: () => void;
  onToggleFavorite?: (item: MediaItem, view: MediaKind) => void;
  onOpenGuide?: () => void;
  onProgress?: (seconds: number, duration: number) => void;
  onEnded?: () => void;
}

export const PlayerModal: React.FC<PlayerModalProps> = ({
  item,
  view,
  sources,
  epg,
  episodeSources,
  onClose,
  onToggleFavorite,
  onOpenGuide,
  onProgress,
  onEnded,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const [sourceIndex, setSourceIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [isStalled, setIsStalled] = useState(false);
  const [resolvingEmbed, setResolvingEmbed] = useState(false);
  const [status, setStatus] = useState('A ligar…');
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  // Estado do watchdog — refs para não reiniciar o temporizador a cada render.
  const openedAtRef = useRef<number>(Date.now());
  const startedRef = useRef(false);
  const lastAdvanceRef = useRef<number>(Date.now());
  const lastTimeRef = useRef(0);
  const stallTimerRef = useRef<number | null>(null);
  const progressRef = useRef(onProgress);
  progressRef.current = onProgress;

  const effectiveSources = useMemo(
    () => (episodeSources?.length ? episodeSources : sources),
    [episodeSources, sources]
  );
  const currentSource = effectiveSources[sourceIndex] || effectiveSources[0];
  const title = itemName(item);
  const { current: currentProgram } = getCurrentAndNextEPG(epg);

  const armWatchdog = useCallback(() => {
    if (stallTimerRef.current !== null) window.clearInterval(stallTimerRef.current);
    stallTimerRef.current = window.setInterval(() => {
      const video = videoRef.current;
      if (!video || startedRef.current && !video.paused && video.currentTime > lastTimeRef.current) {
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

  // Arma o watchdog em todas as aberturas (o efeito corre ao montar).
  // Sem nenhuma fonte, mostra logo o cartão de erro em vez de ficar preto.
  useEffect(() => {
    if (!effectiveSources.length) {
      setIsStalled(true);
      setStatus('Nenhuma fonte disponível para este conteúdo.');
      return;
    }
    setSourceIndex(0);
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

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if ((e.key === 'g' || e.key === 'G') && onOpenGuide) onOpenGuide();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, onOpenGuide]);

  const retry = useCallback(() => {
    setIsStalled(false);
    void loadSource(sourceIndex);
  }, [loadSource, sourceIndex]);

  const switchSource = useCallback(
    (delta: number) => {
      const next =
        (sourceIndex + delta + effectiveSources.length) % effectiveSources.length;
      setSourceIndex(next);
      void loadSource(next);
    },
    [effectiveSources.length, loadSource, sourceIndex]
  );

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) void video.play().catch(() => undefined);
    else video.pause();
  }, []);

  const toggleFullscreen = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else void video.requestFullscreen?.().catch(() => undefined);
  }, []);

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

  return (
    <div
      className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-2 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`A reproduzir: ${title}`}
    >
      <div className="relative w-full max-w-5xl bg-[#11182A] border border-white/10 rounded-2xl overflow-hidden">
        <div className="flex items-center justify-between gap-2 px-4 py-3">
          <div className="min-w-0">
            <div className="font-display font-bold text-white truncate">{title}</div>
            <div className="text-xs text-[#8E9BB8] truncate">
              {currentProgram ? programTitleText(currentProgram) : view === 'canais' ? 'Ao vivo' : 'SantsTV+'}
              {currentSource?.label ? ` · ${currentSource.label}` : ''}
              {effectiveSources.length > 1 ? ` · Fonte ${sourceIndex + 1}/${effectiveSources.length}` : ''}
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {onOpenGuide && (
              <button type="button" onClick={onOpenGuide} className="px-3 py-2 rounded-xl bg-[#17213B] hover:bg-[#286BFF] text-white text-xs font-semibold cursor-pointer">
                Abrir grade
              </button>
            )}
            <button type="button" onClick={onClose} aria-label="Fechar player" className="p-2 rounded-xl bg-[#17213B] hover:bg-[#286BFF] text-white cursor-pointer">
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="relative bg-black aspect-video">
          <video
            ref={videoRef}
            className="w-full h-full"
            controls={false}
            playsInline
            autoPlay
            muted={isMuted}
            onPlay={() => setIsPlaying(true)}
            onPause={() => setIsPlaying(false)}
            onTimeUpdate={onTimeUpdate}
            onEnded={() => onEnded?.()}
            onClick={togglePlay}
          />
          {!startedRef.current && !isStalled && (
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <div className="text-sm text-white/80 bg-black/50 px-4 py-2 rounded-full">
                {resolvingEmbed ? 'A resolver a fonte…' : status}
              </div>
            </div>
          )}
          {isStalled && sourceIndex + 1 >= effectiveSources.length && (
            <div className="absolute inset-0 bg-black/80 flex flex-col items-center justify-center gap-3 p-6 text-center">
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
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <div className="text-sm text-white/80 bg-black/50 px-4 py-2 rounded-full">
                Fonte sem sinal — a tentar a próxima fonte…
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 px-4 py-3">
          <button type="button" onClick={togglePlay} aria-label={isPlaying ? 'Pausar' : 'Reproduzir'} className="p-2.5 rounded-xl bg-[#286BFF] hover:bg-[#3B7BFF] text-white cursor-pointer">
            {isPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5" />}
          </button>
          <button
            type="button"
            onClick={() => setIsMuted((m) => !m)}
            aria-label={isMuted ? 'Ativar som' : 'Silenciar'}
            className="p-2.5 rounded-xl bg-[#17213B] hover:bg-white/10 text-white cursor-pointer"
          >
            {isMuted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
          </button>
          <span className="text-xs text-[#8E9BB8] tabular-nums">
            {fmt(currentTime)} / {fmt(duration)}
          </span>
          <div className="flex-1" />
          {effectiveSources.length > 1 && (
            <>
              <button type="button" onClick={() => switchSource(-1)} aria-label="Fonte anterior" className="p-2.5 rounded-xl bg-[#17213B] hover:bg-white/10 text-white cursor-pointer">
                <ChevronLeft className="w-5 h-5" />
              </button>
              <span className="text-xs text-[#8E9BB8]">Fonte {sourceIndex + 1}/{effectiveSources.length}</span>
              <button type="button" onClick={() => switchSource(1)} aria-label="Próxima fonte" className="p-2.5 rounded-xl bg-[#17213B] hover:bg-white/10 text-white cursor-pointer">
                <ChevronRight className="w-5 h-5" />
              </button>
            </>
          )}
          {onToggleFavorite && (
            <button
              type="button"
              onClick={() => onToggleFavorite(item, view)}
              className="px-3 py-2 rounded-xl bg-[#17213B] hover:bg-white/10 text-white text-xs font-semibold cursor-pointer"
            >
              Minha lista
            </button>
          )}
          <button type="button" onClick={toggleFullscreen} aria-label="Ecrã inteiro" className="p-2.5 rounded-xl bg-[#17213B] hover:bg-white/10 text-white cursor-pointer">
            <Maximize className="w-5 h-5" />
          </button>
        </div>
      </div>
    </div>
  );
};
