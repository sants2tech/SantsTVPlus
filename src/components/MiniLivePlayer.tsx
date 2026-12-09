// ---------------------------------------------------------------------------
// SantsTV+ — mini player ao vivo (ancorado, sem tapar o guia)
// RECONSTRUÍDO (2026-12-08): este ficheiro veio com 0 bytes no export.
// Toca o canal selecionado no guia em miniatura; fontes http passam
// pelo proxy (resolveItemSources). Sem watchdog completo aqui: se o fluxo
// não arrancar em ~25 s mostra "sem sinal" com botão para abrir o player.
// ---------------------------------------------------------------------------

import React, { useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import { Maximize2, Volume2, VolumeX, X } from 'lucide-react';
import type { MediaItem } from '../types/media';
import { itemName } from '../utils/catalog';
import { extractProxiedUrl, proxyStreamUrl } from '../utils/streamProxy';

export interface MiniLivePlayerProps {
  channel: MediaItem;
  /** URL já resolvida (primeira fonte). Se omitida, usa stream_url/embed. */
  playUrl?: string;
  onExpand: () => void;
  onClose: () => void;
}

export const MiniLivePlayer: React.FC<MiniLivePlayerProps> = ({
  channel,
  playUrl,
  onExpand,
  onClose,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const [noSignal, setNoSignal] = useState(false);
  const [isMuted, setIsMuted] = useState(true);

  const url =
    playUrl ||
    channel.stream_url ||
    (channel.embed_players && channel.embed_players[0]) ||
    '';

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !url) {
      setNoSignal(true);
      return;
    }
    setNoSignal(false);
    const finalUrl = proxyStreamUrl(url);
    let cancelled = false;
    const stallTimer = window.setTimeout(() => {
      if (!cancelled) setNoSignal(true);
    }, 25000);
    const onPlaying = () => {
      window.clearTimeout(stallTimer);
      setNoSignal(false);
    };
    video.addEventListener('playing', onPlaying);
    try {
      // A URL do proxy pode terminar em `&ref=`/`&ua=` (fonte protegida):
      // testar o `.m3u8` na URL original, não na do proxy.
      const underlying = extractProxiedUrl(finalUrl) || finalUrl;
      if (/\.m3u8(\?|$)/i.test(underlying) && Hls.isSupported()) {
        const hls = new Hls({ maxBufferLength: 15 });
        hlsRef.current = hls;
        hls.loadSource(finalUrl);
        hls.attachMedia(video);
      } else {
        video.src = finalUrl;
      }
      void video.play().catch(() => undefined);
    } catch {
      setNoSignal(true);
    }
    return () => {
      cancelled = true;
      window.clearTimeout(stallTimer);
      video.removeEventListener('playing', onPlaying);
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [url]);

  return (
    <div className="fixed bottom-20 md:bottom-6 right-3 sm:right-5 z-40 w-[280px] sm:w-[320px] bg-[#11182A] border border-white/10 rounded-2xl overflow-hidden shadow-[0_16px_40px_rgba(0,0,0,0.6)]">
      <div className="flex items-center justify-between gap-2 px-3 py-2">
        <div className="min-w-0">
          <div className="text-[13px] font-bold text-white truncate flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[#FF3B30] animate-pulse shrink-0" />
            {itemName(channel)}
          </div>
          <div className="text-[11px] text-[#8E9BB8] truncate">Ao vivo · mini player</div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button type="button" onClick={() => setIsMuted((m) => !m)} aria-label={isMuted ? 'Ativar som' : 'Silenciar'} className="p-1.5 rounded-lg bg-[#17213B] hover:bg-white/10 text-white cursor-pointer">
            {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
          <button type="button" onClick={onExpand} aria-label="Abrir player completo" className="p-1.5 rounded-lg bg-[#17213B] hover:bg-[#286BFF] text-white cursor-pointer">
            <Maximize2 className="w-4 h-4" />
          </button>
          <button type="button" onClick={onClose} aria-label="Fechar mini player" className="p-1.5 rounded-lg bg-[#17213B] hover:bg-white/10 text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
      <div className="relative bg-black aspect-video">
        <video
          ref={videoRef}
          className="w-full h-full"
          playsInline
          autoPlay
          muted={isMuted}
          onClick={onExpand}
        />
        {noSignal && (
          <button
            type="button"
            onClick={onExpand}
            className="absolute inset-0 bg-black/70 text-white text-xs font-semibold px-4 cursor-pointer"
          >
            Sem sinal desta fonte — toque para abrir o player e tentar outra fonte.
          </button>
        )}
      </div>
    </div>
  );
};
