// ---------------------------------------------------------------------------
// SantsTV+ — player estilo TiviMate (ecrã inteiro, HUD com auto-ocultação)
// REESCRITO (2026-12-08): o player anterior era um cartão centrado
// (max-w-5xl) sem lista de canais, sem zapping e sem guia dentro do
// player. Este segue o HUD das capturas do export (r1-tivimate-overlay,
// r1-live-fullscreen, r3-player-hud): vídeo em ecrã inteiro, barra
// superior só com informação (AO VIVO + canal + relógio, sem botões),
// cartão de info "CH n · NO AR AGORA" com progresso do programa, e
// barra de controlo em pílula só com ícones padronizados (Grade EPG,
// play/pausa, subir/descer de canal, Favoritas, Fontes, Faixa de áudio,
// Legenda, Mini Player como último ícone).
// Regras (skill iptv_streaming_site_build) mantidas:
//  - watchdog armado em TODAS as aberturas, incluindo retoma automática
//    e em cada zapping; pausa que nunca arrancou conta como parado; o
//    watchdog arma-se no início de loadSource, antes de video.play(),
//    para um play() pendurado nunca deixar o player sem watchdog;
//  - erro fatal (hls.js, erro nativo do <video> ou resolução falhada):
//    repete-se a mesma fonte uma vez após ~3 s ("A tentar novamente…")
//    — a repetição de uma fonte https direta vai pelo /api/proxy, que
//    resolve o DNS no servidor e reescreve os segmentos contra a URL
//    final (o direto bloqueado no espectador com o proxy a funcionar é
//    o caso mais comum) — depois troca-se para a próxima fonte quando
//    existe; sem mais fontes, o cartão de erro só aparece após ~8 s
//    desde a primeira tentativa — nunca instantâneo, nunca silêncio
//    de 25 s;
//  - após ~25 s sem imagem/som, o watchdog tenta a próxima fonte;
//  - sem mais fontes, mostra erro com botão de repetição; fechar o
//    player desarma o erro;
//  - fontes http tocam dentro da página via /api/proxy; sem ecrã de
//    DNS nem de "página separada".
// Atalhos (captura de teclado, antes da navegação espacial global):
//  - Cima/Baixo: mudar de canal (ao vivo) · Esquerda/Direita: mover o foco
//    entre os botões do HUD (ao vivo) / recuar-avançar 10 s (VOD)
//  - Enter: abrir a grade única (ao vivo) / play-pausa (VOD)
//  - 0-9 + Enter: saltar para o número do canal · G: grade única (canais+EPG)
//  - F: ecrã inteiro · Voltar/Esc: gerido pelo App (um só dono): fecha a
//    grade ou um popover, depois o player. A barra superior NÃO tem
//    botões: fechar o player é só pelo botão Voltar (o App fecha o
//    player quando não há overlay aberto; em fullscreen real o navegador
//    consome o primeiro Esc, é preciso um segundo Voltar).
//    O player NÃO tem controlo de volume: o vídeo toca sempre no volume
//    normal (volume = 1 ao carregar cada fonte).
//  - Faixas de áudio e legendas: lidas do HLS (hls.js) ou, sem HLS, das
//    listas nativas do vídeo; nunca se inventam faixas — sem faixas, o
//    botão fica desativado.
// ---------------------------------------------------------------------------

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  AlertTriangle,
  AudioLines,
  Captions,
  ChevronDown,
  ChevronUp,
  Heart,
  Layers,
  LayoutGrid,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Tv,
  X,
} from 'lucide-react';
import type { Category, EPGProgram, EPGResult, MediaItem, MediaKind, StreamSource } from '../types/media';
import { elapsedProgramPercent, formatEPGTime, getCurrentAndNextEPG, programTitleText } from '../utils/epg';
import { itemId, itemImg, itemName } from '../utils/catalog';
import {
  buildProxyUrl,
  extractProxiedUrl,
  isBlockedPlaceholderUrl,
  isHttpsUrl,
  needsProxyForSource,
  proxySourceUrl,
} from '../utils/streamProxy';
import { makeNestedPathLoader } from '../utils/hlsLoader';
import {
  audioTrackLanguageName,
  createAudioProbe,
  pickNextAudioTrack,
  waitForAudibleAudio,
  type AudioProbe,
} from '../utils/audioSilence';
import { startVideoPlayback } from '../utils/videoAutoplay';
import { serverKeyForSource } from '../utils/servers';
import { MediaImage } from './MediaImage';
import { LiveTVGuide } from './LiveTVGuide';

export const STALL_TIMEOUT_MS = 25000;
const HUD_HIDE_MS = 4000;
// Erro ao carregar: antes de declarar uma fonte morta, tenta-se a mesma
// fonte mais uma vez após um pequeno atraso, e o cartão de erro só
// aparece depois de um período mínimo desde a primeira tentativa da
// fonte — um canal que arranca devagar (20-30 s de ecrã preto em testes
// ao vivo) nunca pode ser declarado morto ao fim de 1 s por uma falha
// transitória. O cartão não é instantâneo nem volta ao silêncio de 25 s.
const RETRY_DELAY_MS = 3000;
const MIN_CARD_DELAY_MS = 8000;
const EMBED_RESOLVE_TIMEOUT_MS = 10000;

/** Overlays do player: a grade única (canais + EPG juntos) e os popovers
 *  de fontes, faixa de áudio e legenda. Não há lista de canais separada
 *  nem faixa de linha do tempo: a Grade EPG (LiveTVGuide) já mostra
 *  canais e programação juntos. */
export type PlayerOverlay = 'none' | 'guide' | 'sources' | 'audio' | 'subtitles';

/** Uma faixa de áudio ou de legenda, tal como o stream a anuncia. */
export interface PlayerTrack {
  id: number;
  name: string;
}

/** Lista nativa de faixas de áudio do vídeo (a API existe em tempo de
 *  execução, mas não está nos tipos DOM desta versão do TS). */
interface NativeAudioTrackList {
  readonly length: number;
  [index: number]: { enabled: boolean; label: string; language: string } | undefined;
}

export interface PlayerModalProps {
  item: MediaItem;
  view: MediaKind;
  sources: StreamSource[];
  epg?: EPGResult | null;
  /** Episódio selecionado (séries): o player toca a sua primeira fonte. */
  episodeSources?: StreamSource[];
  /** O título tinha fontes, mas todas caíram no filtro de servidores. */
  blockedByServerFilter?: boolean;
  /** O App já tentou o fallback Stremio por título e não encontrou nada. */
  stremioFallbackTried?: boolean;
  /** Lista visível de canais (para zapping e para a grade única). */
  channels?: MediaItem[];
  categories?: Category[];
  epgMap?: Record<string, EPGProgram[]>;
  favoriteIds?: string[];
  onClose: () => void;
  onToggleFavorite?: (item: MediaItem, view: MediaKind) => void;
  /** Mudar de canal sem desmontar o player (App: playItem). */
  onZapChannel?: (channel: MediaItem) => void;
  /** Canal selecionado no guia (App: setGuideChannel). */
  onSelectGuideChannel?: (channel: MediaItem) => void;
  /** Minimizar: fecha o ecrã inteiro e mantém o canal no MiniLivePlayer. */
  onMinimize?: (item: MediaItem) => void;
  /** O App é o único dono do botão Voltar: avisa-o quando a grade abre/fecha. */
  onOverlayChange?: (open: boolean) => void;
  /** Pedido do App para fechar a grade (botão Voltar com a grade aberta). */
  closeOverlayRequest?: number;
  onProgress?: (seconds: number, duration: number) => void;
  onEnded?: () => void;
  /** Retomar no segundo exato (séries): o vídeo salta para aqui ao carregar. */
  startAt?: number;
  /**
   * Próximo episódio (séries): o episódio acabou e o seguinte começa em
   * `secondsLeft` segundos, salvo cancelamento. Null = sem contagem.
   */
  nextUp?: {
    label: string;
    secondsLeft: number;
    onPlayNow: () => void;
    onCancel: () => void;
  } | null;
  /**
   * Fim da série: o episódio acabado era o último. Null = ainda há
   * episódios. O cartão oferece ver do início ou fechar.
   */
  seriesEnded?: { onReplayFromStart: () => void } | null;
  /**
   * Áudio silencioso: o vídeo anda mas nenhuma faixa de áudio produz
   * som (ex.: faixa predefinida AC-3, que o navegador não descodifica).
   * O App tenta os fallbacks por título (NixPlay/Stremio) sem as fontes
   * que falharam e devolve true se reabriu o player com outras fontes;
   * false quando não há nada — aí a fonte falha como as outras.
   */
  onSilentAudio?: (item: MediaItem, view: MediaKind, failedUrls: string[]) => Promise<boolean>;
}

export const PlayerModal: React.FC<PlayerModalProps> = ({
  item,
  view,
  sources,
  epg,
  episodeSources,
  blockedByServerFilter,
  stremioFallbackTried,
  channels,
  categories,
  epgMap,
  favoriteIds,
  onClose,
  onToggleFavorite,
  onZapChannel,
  onSelectGuideChannel,
  onMinimize,
  onOverlayChange,
  closeOverlayRequest,
  onProgress,
  onEnded,
  startAt,
  nextUp,
  seriesEnded,
  onSilentAudio,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const [sourceIndex, setSourceIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isStalled, setIsStalled] = useState(false);
  const [resolvingEmbed, setResolvingEmbed] = useState(false);
  const [status, setStatus] = useState('A ligar…');
  // Arranque com som bloqueado pelo autoplay do navegador: o vídeo está
  // a tocar silenciado (o utilizador ativa o som com um toque) e o
  // watchdog NÃO pode declarar a fonte parada por causa disso.
  const [mutedAutoplay, setMutedAutoplay] = useState(false);
  // Nem silenciado arrancou: o player espera por um toque do utilizador
  // ("Toque para reproduzir") e o watchdog NÃO dispara entretanto.
  const [needsGesture, setNeedsGesture] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  // Faixas de áudio e legendas do stream atual (lidas do HLS ou das
  // listas nativas do vídeo; -1 = nenhuma selecionada / legendas off).
  const [audioTracks, setAudioTracks] = useState<PlayerTrack[]>([]);
  const [selectedAudioTrack, setSelectedAudioTrack] = useState(-1);
  const [subtitleTracks, setSubtitleTracks] = useState<PlayerTrack[]>([]);
  const [selectedSubtitleTrack, setSelectedSubtitleTrack] = useState(-1);

  // HUD / overlays
  const [controlsVisible, setControlsVisible] = useState(true);
  const [overlay, setOverlay] = useState<PlayerOverlay>('none');
  const [numberBuffer, setNumberBuffer] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Estado do watchdog — refs para não reiniciar o temporizador a cada render.
  const openedAtRef = useRef<number>(Date.now());
  const startedRef = useRef(false);
  const lastAdvanceRef = useRef<number>(Date.now());
  const lastTimeRef = useRef(0);
  const stallTimerRef = useRef<number | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const numberTimerRef = useRef<number | null>(null);
  const retryTimerRef = useRef<number | null>(null);
  const cardTimerRef = useRef<number | null>(null);
  // Tentativa da fonte atual: índice, nº da tentativa e se a repetição
  // já foi usada; firstAttemptAtRef marca a primeira tentativa da fonte
  // (período mínimo até ao cartão de erro); failureHandledRef evita que
  // a mesma falha conte duas vezes (ex.: erro do hls.js + erro nativo
  // do <video> para a mesma fonte). `proxyTried` marca que esta fonte já
  // foi tentada pelo proxy (ver loadSource): uma fonte https direta que
  // falha tenta-se uma vez pelo proxy antes de se passar à próxima.
  const attemptRef = useRef({ index: -1, attempt: 0, retried: false, proxyTried: false });
  const firstAttemptAtRef = useRef(0);
  const failureHandledRef = useRef({ index: -1, attempt: -1 });
  // Deteção de áudio silencioso (faixa AC-3 sem som): sonda Web Audio
  // ligada ao elemento (uma só por player) e guarda de "uma vez por
  // fonte" para a verificação não se repetir a cada render.
  const audioProbeRef = useRef<AudioProbe | null>(null);
  const silenceCheckedRef = useRef(false);
  const audioNoticeTimerRef = useRef<number | null>(null);
  const [audioNotice, setAudioNotice] = useState<string | null>(null);
  // Refs para a verificação assíncrona de silêncio não ler estado velho.
  const sourceIndexRef = useRef(0);
  const audioTracksRef = useRef<PlayerTrack[]>([]);
  const selectedAudioTrackRef = useRef(-1);
  const effectiveSourcesRef = useRef<StreamSource[]>([]);
  const itemRef = useRef(item);
  itemRef.current = item;
  const onSilentAudioRef = useRef(onSilentAudio);
  onSilentAudioRef.current = onSilentAudio;
  useEffect(() => {
    sourceIndexRef.current = sourceIndex;
  }, [sourceIndex]);
  useEffect(() => {
    audioTracksRef.current = audioTracks;
  }, [audioTracks]);
  useEffect(() => {
    selectedAudioTrackRef.current = selectedAudioTrack;
  }, [selectedAudioTrack]);
  // A sonda Web Audio morre com o player (não com a fonte: fica ligada
  // ao elemento e reutiliza-se em todas as fontes).
  useEffect(
    () => () => {
      audioProbeRef.current?.dispose();
      audioProbeRef.current = null;
      if (audioNoticeTimerRef.current !== null) {
        window.clearTimeout(audioNoticeTimerRef.current);
        audioNoticeTimerRef.current = null;
      }
    },
    []
  );
  // Encaminhador: handleSourceFailure é definido depois de loadSource
  // (depende dele), mas loadSource já precisa de o chamar nos handlers
  // de erro — o ref é preenchido logo a seguir a loadSource.
  const handleSourceFailureRef = useRef<(index: number) => void>(() => undefined);
  const progressRef = useRef(onProgress);
  progressRef.current = onProgress;

  const isLive = view === 'canais';
  const rawSources = episodeSources?.length ? episodeSources : sources;
  // Fontes que já apontam para o placeholder de bloqueio nunca chegam
  // a ser tentadas: não há vídeo nenhum nelas, só o clip de bloqueio.
  const effectiveSources = useMemo(
    () => rawSources.filter((s) => !isBlockedPlaceholderUrl(s.url)),
    [rawSources]
  );
  // Todas as fontes do título já vinham como placeholder de bloqueio
  // (URL no host do fornecedor ou a terminar em bloqueado.mp4): o filtro
  // acima removeu-as a todas. O proxy também rejeita estas fontes com
  // 502 — é ele que deteta o bloqueio na URL final (depois dos redirects).
  const allBlocked = rawSources.length > 0 && effectiveSources.length === 0;
  const currentSource = effectiveSources[sourceIndex] || effectiveSources[0];
  useEffect(() => {
    effectiveSourcesRef.current = effectiveSources;
  }, [effectiveSources]);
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
  const hudHiddenRef = useRef(false);
  hudHiddenRef.current = !controlsVisible;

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

  // Limpa os temporizadores da repetição / do cartão de erro.
  const clearFailureTimers = useCallback(() => {
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    if (cardTimerRef.current !== null) {
      window.clearTimeout(cardTimerRef.current);
      cardTimerRef.current = null;
    }
  }, []);

  // --- Faixas de áudio e legendas (reais, do stream) -----------------------
  // Lê as faixas do HLS quando há hls.js, senão das listas nativas do
  // vídeo. Nunca inventa faixas: sem faixas no stream, as listas ficam
  // vazias e os botões ficam desativados.
  const refreshTracks = useCallback(() => {
    const hls = hlsRef.current;
    if (hls) {
      const audio = hls.audioTracks.map((t, i) => ({
        id: i,
        name: t.name || t.lang || `Áudio ${i + 1}`,
      }));
      setAudioTracks(audio);
      setSelectedAudioTrack(audio.length ? hls.audioTrack : -1);
      const subs = hls.subtitleTracks.map((t, i) => ({
        id: i,
        name: t.name || t.lang || `Legenda ${i + 1}`,
      }));
      setSubtitleTracks(subs);
      setSelectedSubtitleTrack(subs.length ? hls.subtitleTrack : -1);
      return;
    }
    const video = videoRef.current;
    if (!video) return;
    // audioTracks não está nos tipos DOM desta versão do TS: aceder por
    // cast (existe em tempo de execução nos browsers com a API).
    const aList = (video as unknown as { audioTracks?: NativeAudioTrackList }).audioTracks;
    if (aList && aList.length) {
      const audio: PlayerTrack[] = [];
      let sel = -1;
      for (let i = 0; i < aList.length; i++) {
        const t = aList[i];
        audio.push({ id: i, name: (t && (t.label || t.language)) || `Áudio ${i + 1}` });
        if (t?.enabled) sel = i;
      }
      setAudioTracks(audio);
      setSelectedAudioTrack(sel);
    } else {
      setAudioTracks([]);
      setSelectedAudioTrack(-1);
    }
    const tList = video.textTracks;
    if (tList && tList.length) {
      const subs = Array.from(tList).map((t, i) => ({
        id: i,
        name: t.label || t.language || `Legenda ${i + 1}`,
      }));
      setSubtitleTracks(subs);
      setSelectedSubtitleTrack(subs.findIndex((_, i) => tList[i]?.mode === 'showing'));
    } else {
      setSubtitleTracks([]);
      setSelectedSubtitleTrack(-1);
    }
  }, []);

  const selectAudioTrack = useCallback((index: number) => {
    const hls = hlsRef.current;
    if (hls) {
      hls.audioTrack = index;
      setSelectedAudioTrack(index);
      return;
    }
    const list = (videoRef.current as unknown as { audioTracks?: NativeAudioTrackList } | null)?.audioTracks;
    if (!list) return;
    for (let i = 0; i < list.length; i++) {
      const t = list[i];
      if (t) t.enabled = i === index;
    }
    setSelectedAudioTrack(index);
  }, []);

  const selectSubtitleTrack = useCallback((index: number) => {
    const hls = hlsRef.current;
    if (hls) {
      // -1 desliga a legenda no hls.js.
      hls.subtitleTrack = index;
      hls.subtitleDisplay = index >= 0;
      setSelectedSubtitleTrack(index);
      return;
    }
    const list = videoRef.current?.textTracks;
    if (!list) return;
    for (let i = 0; i < list.length; i++) {
      const t = list[i];
      if (t) t.mode = i === index ? 'showing' : 'disabled';
    }
    setSelectedSubtitleTrack(index);
  }, []);

  /**
   * Uma fonte https direta pode ser tentada pelo proxy quando o direto
   * falha: o proxy da própria origem resolve o DNS no servidor, segue
   * os redirecionamentos (lixe g3→g8) e reescreve os segmentos contra a
   * URL final — e vários CDNs recusam o IP do espectador (datacenter do
   * navegador de teste) ou o ISP dele bloqueia o nome do CDN, enquanto
   * o proxy (Vercel) é servido na mesma. Fontes http e protegidas já vão
   * pelo proxy; essas nunca são "diretas", por isso ficam de fora.
   */
  const canTryProxy = useCallback((source: StreamSource | undefined): boolean => {
    if (!source) return false;
    return isHttpsUrl(source.url) && !needsProxyForSource(source);
  }, []);

  /**
   * Áudio silencioso (faixa AC-3 que o navegador não descodifica):
   * corre uma vez por fonte, depois de o vídeo arrancar. Se o vídeo anda,
   * há faixa de áudio e o som está ligado, mas o nível fica a zero
   * durante a janela, tenta-se a próxima faixa de áudio (ex.: AAC em
   * inglês) e mede-se outra vez; sem nenhuma faixa com som, pede-se ao
   * App os fallbacks por título (NixPlay/Stremio) e, sem eles, a fonte
   * falha como as outras (próxima fonte / cartão de erro). Nunca falha
   * uma fonte por silêncio quando o som está desligado, o vídeo está em
   * pausa, ou não há faixas de áudio — nesses casos não há o que medir.
   */
  const checkAudioSilence = useCallback(
    async (index: number): Promise<void> => {
      if (silenceCheckedRef.current) return;
      silenceCheckedRef.current = true;
      const video = videoRef.current;
      if (!video) return;
      // Deixar o arranque assentar (o som pode demorar a chegar).
      await new Promise((r) => setTimeout(r, 4000));
      if (index !== sourceIndexRef.current || !videoRef.current) return;
      // Som desligado de propósito (autoplay silenciado à espera de um
      // toque): esperar até 10 s pelo toque que o liga; sem toque, não
      // há medição — o utilizador está a ver silenciado por opção.
      for (let waited = 0; waited < 10000; waited += 500) {
        if (index !== sourceIndexRef.current) return;
        if (!video.muted && video.volume > 0 && !video.paused) break;
        if (waited >= 9500) return;
        await new Promise((r) => setTimeout(r, 500));
      }
      if (video.paused || video.ended) return;
      refreshTracks();
      const tracks = audioTracksRef.current;
      if (!tracks.length) return;
      let probe = audioProbeRef.current;
      if (!probe) {
        probe = createAudioProbe(video);
        audioProbeRef.current = probe;
      }
      if (!probe) return;
      const tried = new Set<number>([selectedAudioTrackRef.current]);
      let result = await waitForAudibleAudio(probe);
      while (result === 'silent') {
        if (index !== sourceIndexRef.current) return;
        const next = pickNextAudioTrack(selectedAudioTrackRef.current, tracks.length, tried);
        if (next === null) break;
        tried.add(next);
        selectAudioTrack(next);
        const lang = audioTrackLanguageName(tracks[next]?.name || '');
        setAudioNotice(
          `A tocar o áudio em ${lang} — a faixa anterior usa um formato que este navegador não reproduz.`
        );
        if (audioNoticeTimerRef.current !== null) window.clearTimeout(audioNoticeTimerRef.current);
        audioNoticeTimerRef.current = window.setTimeout(() => setAudioNotice(null), 8000);
        await new Promise((r) => setTimeout(r, 1500));
        if (index !== sourceIndexRef.current) return;
        result = await waitForAudibleAudio(probe, { windowMs: 3000 });
      }
      if (result === 'silent') {
        setAudioNotice(null);
        const failedUrl = effectiveSourcesRef.current[index]?.url;
        const replaced = await onSilentAudioRef.current?.(
          itemRef.current,
          view,
          failedUrl ? [failedUrl] : []
        );
        if (!replaced) handleSourceFailureRef.current(index);
      }
    },
    [refreshTracks, selectAudioTrack, view]
  );

  const loadSource = useCallback(
    async (index: number, viaProxy = false) => {
      const video = videoRef.current;
      const source = effectiveSources[index];
      if (!video || !source) return;
      disarmWatchdog();
      clearFailureTimers();
      // Nova tentativa da fonte: se o índice mudou, reinicia o contador
      // de tentativas e o relógio do período mínimo do cartão de erro.
      // Uma repetição (mesmo índice) mantém retried=true. `proxyTried`
      // marca que esta fonte já foi tentada pelo proxy.
      if (attemptRef.current.index !== index) {
        attemptRef.current = { index, attempt: 0, retried: false, proxyTried: viaProxy };
        firstAttemptAtRef.current = Date.now();
      } else if (viaProxy) {
        attemptRef.current.proxyTried = true;
      }
      attemptRef.current.attempt += 1;
      setIsStalled(false);
      setMutedAutoplay(false);
      setNeedsGesture(false);
      // Nova fonte, nova verificação de silêncio (uma vez por fonte).
      silenceCheckedRef.current = false;
      setAudioNotice(null);
      if (audioNoticeTimerRef.current !== null) {
        window.clearTimeout(audioNoticeTimerRef.current);
        audioNoticeTimerRef.current = null;
      }
      setStatus('A ligar…');
      startedRef.current = false;
      openedAtRef.current = Date.now();
      lastAdvanceRef.current = Date.now();
      lastTimeRef.current = 0;
      setCurrentTime(0);
      setDuration(0);
      // Nova fonte, novas faixas: limpar as da fonte anterior.
      setAudioTracks([]);
      setSelectedAudioTrack(-1);
      setSubtitleTracks([]);
      setSelectedSubtitleTrack(-1);
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      // O watchdog arma-se JÁ aqui, antes da resolução do embed e antes
      // de video.play(): um play() que fica pendurado (stream lento) ou
      // uma resolução que nunca responde não pode deixar o player sem
      // watchdog — era assim que o VOD ficava preso em "A ligar…".
      armWatchdog();

      let playUrl = source.url;
      if (source.kind === 'embed') {
        // Página de embed: resolve para HLS direto no servidor.
        setResolvingEmbed(true);
        const embedController = new AbortController();
        const embedTimeout = window.setTimeout(
          () => embedController.abort(),
          EMBED_RESOLVE_TIMEOUT_MS
        );
        try {
          const res = await fetch(`/api/embedtv/resolve?url=${encodeURIComponent(source.url)}`, {
            signal: embedController.signal,
          });
          const data = (await res.json()) as { hlsUrl?: string | null };
          if (data.hlsUrl) playUrl = data.hlsUrl;
          else throw new Error('sem HLS');
        } catch {
          // Falha na resolução (inclui timeout): trata-se como falha da
          // fonte — repete uma vez, depois próxima fonte ou cartão.
          handleSourceFailureRef.current(index);
          return;
        } finally {
          window.clearTimeout(embedTimeout);
          setResolvingEmbed(false);
        }
      }
      // Fonte protegida (https com referer/agente) passa pelo proxy COM
      // os cabeçalhos — o navegador não envia Referer próprio ao CDN.
      // proxySourceUrl é idempotente: fontes que já chegam como URL do
      // proxy (resolveItemSources no App) passam como estão, e fontes
      // que chegam cruas (episódios de séries) são encaminhadas aqui.
      // Para embeds, a URL resolvida herda os cabeçalhos da fonte.
      // `viaProxy` (repetição de uma fonte direta que falhou): a mesma
      // fonte é pedida ao /api/proxy, que resolve o DNS no servidor,
      // segue os redirecionamentos e reescreve os segmentos contra a
      // URL final — é o que salva o canal quando o direto é bloqueado
      // (IP de datacenter, DNS do ISP) e o proxy não é.
      playUrl = viaProxy
        ? buildProxyUrl(playUrl, '', { referer: source.referer, userAgent: source.userAgent })
        : proxySourceUrl(
            source.kind === 'embed'
              ? { url: playUrl, referer: source.referer, userAgent: source.userAgent }
              : source
          );

      // Sem controlo de volume no player: o vídeo toca sempre no volume
      // normal (o volume padrão do navegador já é 1; forçamos aqui para o
      // caso de o elemento ter ficado silenciado noutro contexto).
      video.volume = 1;
      video.muted = false;

      // A URL do proxy pode terminar em `&ref=`/`&ua=` (fonte protegida):
      // testar o `.m3u8` na URL original, não na do proxy.
      const hlsCandidate = extractProxiedUrl(playUrl) || playUrl;
      const isHls =
        /\.m3u8(\?|$)/i.test(hlsCandidate) || /\.m3u8(\?|$)/i.test(source.url);
      // Sem preflight: o proxy já rejeita fontes bloqueadas com 502
      // (o <video> dispara onError e a lógica de repetição/próxima fonte
      // trata disso), e um preflight antes de video.src atrasava o
      // arranque até 8 s com o relógio do watchdog já a correr — era
      // esse atraso que empurrava arranques lentos para o cartão de erro.
      try {
        if (isHls && Hls.isSupported()) {
          // Direto: carregador com a correção da pasta dos segmentos
          // (igual ao Saimo): playlists de proxy de terceiros guardam os
          // segmentos na pasta do parâmetro `url=`. Pelo proxy usa-se o
          // carregador padrão — o proxy já reescreve os segmentos.
          const hls = new Hls({
            maxBufferLength: 30,
            ...(viaProxy ? {} : { loader: makeNestedPathLoader(playUrl) }),
          });
          hlsRef.current = hls;
          hls.loadSource(playUrl);
          hls.attachMedia(video);
          hls.on(Hls.Events.ERROR, (_e, data) => {
            if (!data.fatal) return;
            // Erro de uma instância já destruída (zapping/troca anterior).
            if (hlsRef.current !== hls) return;
            // Erro fatal: repetir a mesma fonte uma vez, depois trocar
            // para a próxima ou mostrar o cartão (nunca instantâneo) —
            // ver handleSourceFailure.
            handleSourceFailureRef.current(index);
          });
          // As faixas de áudio/legenda chegam com o manifesto (e podem
          // chegar depois do arranque): atualizar a lista sempre que mudar.
          hls.on(Hls.Events.MANIFEST_PARSED, refreshTracks);
          hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, refreshTracks);
          hls.on(Hls.Events.AUDIO_TRACK_SWITCHED, refreshTracks);
          hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, refreshTracks);
          hls.on(Hls.Events.SUBTITLE_TRACK_SWITCH, refreshTracks);
        } else {
          video.src = playUrl;
        }
        // Arranque com a política de autoplay do navegador (ver
        // src/utils/videoAutoplay.ts): play() com som pode ser rejeitado
        // sem gesto do utilizador — isso NÃO é fonte morta. O arranque
        // silenciado deixa a imagem andar (o watchdog fica satisfeito) e
        // o som ativa-se com um toque; se nem silenciado arrancar, o
        // player espera pelo gesto e o watchdog é desarmado entretanto,
        // em vez de declarar a fonte parada e mostrar o cartão de erro.
        const playback = await startVideoPlayback(video);
        if (playback.started && playback.muted) {
          setMutedAutoplay(true);
          setStatus('');
        } else if (!playback.started && playback.needsGesture) {
          setNeedsGesture(true);
          disarmWatchdog();
          setStatus('Toque para reproduzir.');
        }
        if (playback.started) {
          // Vídeo a andar: verificar se alguma faixa de áudio produz
          // som — uma faixa AC-3 sem som não dispara erro nenhum
          // sozinha, e o vídeo ficava mudo para sempre.
          void checkAudioSilence(index);
        }
        // play() rejeitado por outro motivo (rede/decodificação): o
        // onError do <video> / watchdog tratam como antes.
      } catch {
        // Falha na preparação (ex.: construtor do hls.js): trata-se como
        // falha da fonte, com repetição e cartão como nos outros erros.
        handleSourceFailureRef.current(index);
      }
    },
    [armWatchdog, checkAudioSilence, clearFailureTimers, disarmWatchdog, effectiveSources, refreshTracks]
  );

  // --- Falha de uma fonte: repetir, trocar ou mostrar o erro ------------
  // Um erro fatal (hls.js, erro nativo do <video> ou resolução de embed
  // falhada) nunca mostra o cartão de imediato:
  //  1) repete-se a MESMA fonte uma vez, após ~3 s ("A tentar novamente…");
  //  2) esgotada a repetição, troca-se já para a próxima fonte, se houver
  //     (mesmo caminho do watchdog: setIsStalled avança a fonte);
  //  3) sem mais fontes, o cartão só aparece após o período mínimo desde
  //     a primeira tentativa da fonte (~8 s no total para uma fonte única
  //     mesmo morta — não 0 s, nem o silêncio antigo de 25 s).
  // O estado (texto) fica sempre visível: nunca há ecrã preto silencioso.
  const handleSourceFailure = useCallback(
    (index: number) => {
      // Falha de uma tentativa que já não é a atual (ex.: resolução de
      // embed da fonte anterior a falhar depois de o utilizador mudar de
      // canal): ignora-se, para não recarregar a fonte errada.
      if (index !== sourceIndex) return;
      const attempt = attemptRef.current;
      // A mesma falha não conta duas vezes (hls.js + <video> no mesmo
      // arranque): só a primeira chama decide o que fazer.
      if (
        failureHandledRef.current.index === index &&
        failureHandledRef.current.attempt === attempt.attempt &&
        attempt.index === index
      ) {
        return;
      }
      failureHandledRef.current = { index, attempt: attempt.attempt };
      if (attempt.index !== index || !attempt.retried) {
        attemptRef.current = {
          index,
          attempt: attempt.attempt,
          retried: true,
          proxyTried: attempt.proxyTried,
        };
        setStatus('A tentar novamente…');
        // A repetição de uma fonte https direta que falhou vai pelo
        // proxy (o direto bloqueado no espectador com o proxy a
        // funcionar é o caso mais comum: IP de datacenter, DNS do ISP).
        // Sem proxy elegível, repete-se direto como antes.
        const useProxy = canTryProxy(effectiveSources[index]) && !attempt.proxyTried;
        if (useProxy) attemptRef.current.proxyTried = true;
        if (retryTimerRef.current !== null) window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = window.setTimeout(() => {
          retryTimerRef.current = null;
          void loadSource(index, useProxy);
        }, RETRY_DELAY_MS);
        return;
      }
      if (index + 1 < effectiveSources.length) {
        setStatus('Sem sinal desta fonte.');
        setIsStalled(true);
        return;
      }
      const elapsed = Date.now() - firstAttemptAtRef.current;
      const remaining = MIN_CARD_DELAY_MS - elapsed;
      const showCard = () => {
        cardTimerRef.current = null;
        setIsStalled(true);
        setStatus('Erro ao carregar o fluxo.');
      };
      if (remaining > 0) {
        setStatus('A tentar novamente…');
        if (cardTimerRef.current !== null) window.clearTimeout(cardTimerRef.current);
        cardTimerRef.current = window.setTimeout(showCard, remaining);
      } else {
        showCard();
      }
    },
    [canTryProxy, effectiveSources, loadSource, sourceIndex]
  );

  useEffect(() => {
    handleSourceFailureRef.current = handleSourceFailure;
  }, [handleSourceFailure]);

  // Arma o watchdog em todas as aberturas e em cada zapping (o efeito corre
  // quando o item muda; o player NÃO é desmontado). Sem nenhuma fonte,
  // mostra logo o cartão de erro em vez de ficar preto.
  useEffect(() => {
    if (!effectiveSources.length) {
      setIsStalled(true);
      setStatus(
        blockedByServerFilter
          ? 'Nenhum servidor ativo para este título. Ative um servidor em Configurações › Servidores.'
          : allBlocked
            ? 'As fontes deste título estão bloqueadas pelo fornecedor.'
            : 'Nenhuma fonte disponível para este conteúdo.'
      );
      return;
    }
    setSourceIndex(0);
    setOverlay('none');
    showControls(6000);
    void loadSource(0);
    return () => {
      disarmWatchdog();
      clearFailureTimers();
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item, view]);

  // Quando o watchdog dispara: uma fonte https direta parada tenta-se
  // primeiro pelo proxy (a mesma fonte, outro caminho); só sem proxy
  // elegível — ou já tentado — se troca para a próxima fonte.
  useEffect(() => {
    if (!isStalled) return;
    const source = effectiveSources[sourceIndex];
    if (source && canTryProxy(source) && !attemptRef.current.proxyTried) {
      attemptRef.current.proxyTried = true;
      setIsStalled(false);
      void loadSource(sourceIndex, true);
      return;
    }
    if (sourceIndex + 1 < effectiveSources.length) {
      const next = sourceIndex + 1;
      setSourceIndex(next);
      void loadSource(next);
    }
  }, [canTryProxy, effectiveSources, isStalled, loadSource, sourceIndex]);

  // --- Ações do player -------------------------------------------------------
  const retry = useCallback(() => {
    clearFailureTimers();
    setMutedAutoplay(false);
    setNeedsGesture(false);
    // Repetição manual: a fonte ganha uma nova tentativa + repetição.
    attemptRef.current = { index: sourceIndex, attempt: 0, retried: false, proxyTried: false };
    setIsStalled(false);
    void loadSource(sourceIndex);
  }, [clearFailureTimers, loadSource, sourceIndex]);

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
    // Arranque silenciado por causa do autoplay: o primeiro toque ativa
    // o som (em vez de pausar o vídeo que já está a tocar).
    if (mutedAutoplay) {
      video.muted = false;
      setMutedAutoplay(false);
      if (video.paused) void video.play().catch(() => undefined);
      showControls();
      return;
    }
    if (video.paused) void video.play().catch(() => undefined);
    else video.pause();
    showControls();
  }, [showControls, mutedAutoplay]);

  // Arranque silenciado (igual ao MoviePlayer do Saimo): assim que o
  // utilizador clicar, tocar ou apertar qualquer tecla — em qualquer
  // lugar, não só no vídeo — o som volta. O ouvinte é de uma só vez e
  // é limpo quando o estado muda ou o player fecha.
  useEffect(() => {
    if (!mutedAutoplay) return;
    const unmute = () => {
      const video = videoRef.current;
      if (video) video.muted = false;
      setMutedAutoplay(false);
    };
    window.addEventListener('click', unmute, { once: true, capture: true });
    window.addEventListener('keydown', unmute, { once: true, capture: true });
    window.addEventListener('touchstart', unmute, { once: true, capture: true });
    return () => {
      window.removeEventListener('click', unmute, true);
      window.removeEventListener('keydown', unmute, true);
      window.removeEventListener('touchstart', unmute, true);
    };
  }, [mutedAutoplay]);

  // Toque no overlay "Toque para reproduzir": é um gesto do utilizador,
  // por isso o play() com som já é permitido — e o watchdog volta a
  // armar, porque o vídeo passa a ter de andar.
  const playFromGesture = useCallback(async () => {
    const video = videoRef.current;
    if (!video) return;
    setNeedsGesture(false);
    setMutedAutoplay(false);
    video.muted = false;
    armWatchdog();
    try {
      await video.play();
    } catch {
      // Ainda bloqueado (WebView restritiva): arrancar silenciado para
      // a imagem andar, ou voltar a pedir o gesto.
      const playback = await startVideoPlayback(video);
      if (playback.started && playback.muted) setMutedAutoplay(true);
      else if (!playback.started) setNeedsGesture(true);
    }
  }, [armWatchdog]);

  const seekBy = useCallback(
    (deltaSeconds: number) => {
      const video = videoRef.current;
      if (!video || !Number.isFinite(video.duration)) return;
      video.currentTime = Math.max(0, Math.min(video.duration, video.currentTime + deltaSeconds));
      showControls();
    },
    [showControls]
  );

  const toggleFullscreen = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else void container.requestFullscreen?.().catch(() => undefined);
    showControls();
  }, [showControls]);

  // O player abre em ecrã inteiro real: pede fullscreen ao abrir (só na
  // primeira montagem, não em cada zapping). Se o navegador bloquear o
  // pedido (a abertura não veio de um gesto do utilizador, p. ex. retoma
  // automática), o pedido falha em silêncio e o layout fixo inset-0
  // continua a ocupar o ecrã todo; o botão de ecrã inteiro fica disponível.
  const requestedFullscreenRef = useRef(false);
  useEffect(() => {
    if (requestedFullscreenRef.current) return;
    requestedFullscreenRef.current = true;
    const container = containerRef.current;
    if (container && !document.fullscreenElement) {
      void container.requestFullscreen?.().catch(() => undefined);
    }
    return () => {
      if (document.fullscreenElement === container) {
        void document.exitFullscreen().catch(() => undefined);
      }
    };
    // Só na montagem: sair do player (fechar/minimizar) sai do fullscreen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A grade abre/fecha: avisar o App (dono único do botão Voltar) e, ao
  // abrir, pôr o foco no botão de fechar da grade para o controlo remoto.
  useEffect(() => {
    onOverlayChange?.(overlay !== 'none');
    if (overlay === 'guide') {
      window.setTimeout(() => {
        document.getElementById('player-guide-close')?.focus({ preventScroll: true });
      }, 0);
    }
  }, [overlay, onOverlayChange]);

  // Pedido do App (botão Voltar com a grade aberta): fechar a grade.
  const lastCloseRequestRef = useRef(0);
  useEffect(() => {
    if (!closeOverlayRequest || closeOverlayRequest === lastCloseRequestRef.current) return;
    lastCloseRequestRef.current = closeOverlayRequest;
    setOverlay('none');
  }, [closeOverlayRequest]);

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

      // Voltar/Esc: NÃO é tratado aqui — o App é o único dono do botão
      // Voltar (fecha a grade, depois o player). Se este handler o
      // tratasse também, o fecho disparava duas vezes.
      if (inField) return;

      const key = e.key;
      const isArrow = key === 'ArrowUp' || key === 'ArrowDown' || key === 'ArrowLeft' || key === 'ArrowRight';

      if (isArrow) {
        // Com um overlay aberto (grade ou fontes), as setas NÃO são do
        // player: deixam passar para a navegação espacial global, que move
        // o foco entre os botões do overlay. Sem overlay, Cima/Baixo fazem
        // zapping (ao vivo); Esquerda/Direita movem o foco do HUD — se o
        // HUD estiver escondido, a primeira seta só o mostra.
        if (overlayRefForKeys.current !== 'none') return;
        showControls();
        if (isLive && (key === 'ArrowUp' || key === 'ArrowDown')) {
          e.preventDefault();
          e.stopPropagation();
          zapRef.current(key === 'ArrowUp' ? 1 : -1);
          return;
        }
        if (!isLive && (key === 'ArrowLeft' || key === 'ArrowRight')) {
          e.preventDefault();
          e.stopPropagation();
          seekBy(key === 'ArrowLeft' ? -10 : 10);
          return;
        }
        // Esquerda/Direita ao vivo e Cima/Baixo em VOD: foco espacial.
        // Com o HUD escondido, a seta só o revelou (acima); sem travar a
        // navegação global, o foco iria para um botão invisível — por isso,
        // nesse caso, consumimos a tecla sem navegar.
        if (hudHiddenRef.current) {
          e.preventDefault();
          e.stopPropagation();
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
        // Com overlay aberto, o Enter é do botão focado (clique nativo) ou
        // da navegação global: não o intercetar aqui.
        if (overlayRefForKeys.current !== 'none') return;
        if (tag === 'BUTTON') return; // clique nativo do botão focado
        e.preventDefault();
        e.stopPropagation();
        if (isLive) setOverlay('guide');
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
    onClose,
    seekBy,
    showControls,
    toggleFullscreen,
    togglePlay,
    zapToNumber,
  ]);

  useEffect(
    () => () => {
      if (numberTimerRef.current !== null) window.clearTimeout(numberTimerRef.current);
    },
    []
  );

  // Retomar no segundo exato (séries): aplica-se uma só vez, quando a
  // duração já é conhecida (metadados ou primeiro timeupdate). Não se
  // mexe no tempo se o utilizador já procurou, nem se o retomar cai nos
  // últimos 10 s (aí começa do início — senão acabava logo).
  const startAtRef = useRef(startAt ?? 0);
  const startAtAppliedRef = useRef(false);
  useEffect(() => {
    startAtRef.current = startAt ?? 0;
    startAtAppliedRef.current = false;
  }, [startAt]);

  const applyStartAt = useCallback(() => {
    const video = videoRef.current;
    const target = startAtRef.current;
    if (!video || startAtAppliedRef.current || !target || target <= 0) return;
    if (!Number.isFinite(video.duration) || video.duration <= 0) return;
    if (target >= video.duration - 10) return;
    if (video.currentTime > 1) return;
    try {
      video.currentTime = Math.min(target, video.duration - 1);
      startAtAppliedRef.current = true;
    } catch {
      // Alguns streams não deixam procurar antes de carregar: o próximo
      // timeupdate volta a tentar.
    }
  }, []);

  const onTimeUpdate = () => {
    const video = videoRef.current;
    if (!video) return;
    applyStartAt();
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
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onLoadedMetadata={() => {
          refreshTracks();
          applyStartAt();
        }}
        onTimeUpdate={onTimeUpdate}
        onEnded={() => onEnded?.()}
        onError={() => {
          // Erro nativo do <video> (mp4 sem hls.js: 502/404/DNS do proxy
          // ou da fonte). Sem isto, o VOD falhado ficava preso em
          // "A ligar…" para sempre — o watchdog só arrancava depois de
          // video.play() e nada ouvia o erro. Só conta antes de arrancar;
          // a meio da reprodução o watchdog trata da paragem.
          if (startedRef.current) return;
          handleSourceFailureRef.current(sourceIndex);
        }}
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

      {/* Autoplay com som bloqueado: espera por um toque do utilizador.
          O watchdog está desarmado aqui — isto NÃO é uma fonte morta. */}
      {needsGesture && !isStalled && (
        <button
          type="button"
          onClick={playFromGesture}
          className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 bg-black/60 text-white cursor-pointer"
          aria-label="Toque para reproduzir"
        >
          <Play className="w-16 h-16" />
          <span className="font-display font-bold text-lg">Toque para reproduzir</span>
          <span className="text-sm text-white/70 px-6 text-center">
            O navegador bloqueou a reprodução automática com som.
          </span>
        </button>
      )}

      {/* Faixa de áudio trocada porque a anterior não produzia som
          (ex.: AC-3 que o navegador não descodifica). Não bloqueia toques. */}
      {audioNotice && !isStalled && (
        <div className="absolute bottom-24 inset-x-0 z-20 flex justify-center pointer-events-none">
          <div className="text-sm text-white/90 bg-black/60 px-4 py-2 rounded-full">{audioNotice}</div>
        </div>
      )}

      {/* A tocar silenciado por causa do autoplay: um toque no vídeo
          (ou no botão de play) ativa o som. Não bloqueia toques. */}
      {mutedAutoplay && !isStalled && (
        <div className="absolute bottom-24 inset-x-0 z-20 flex justify-center pointer-events-none">
          <div className="text-sm text-white/90 bg-black/60 px-4 py-2 rounded-full">
            Som desligado — toque no vídeo para ativar o som
          </div>
        </div>
      )}

      {/* Próximo episódio (séries): contagem decrescente com cancelar.
          O vídeo já acabou (último fotograma); nada fica preso — o
          utilizador pode ver já, cancelar, ou deixar a contagem acabar. */}
      {nextUp && !seriesEnded && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/70 px-6">
          <div className="w-full max-w-md rounded-2xl bg-[#11182A] border border-white/10 p-6 text-center space-y-3">
            <p className="text-xs font-bold tracking-widest text-[#16D9C0]">A SEGUIR</p>
            <p className="font-display text-xl font-extrabold text-white">{nextUp.label}</p>
            <p className="text-sm text-[#8E9BB8]">
              Próximo episódio em {nextUp.secondsLeft} segundo{nextUp.secondsLeft === 1 ? '' : 's'}
            </p>
            <div className="flex gap-2 justify-center pt-1">
              <button
                type="button"
                onClick={nextUp.onPlayNow}
                className="px-5 py-2.5 rounded-xl bg-[#286BFF] hover:bg-[#3B7BFF] text-white text-sm font-bold cursor-pointer"
              >
                Reproduzir agora
              </button>
              <button
                type="button"
                onClick={nextUp.onCancel}
                className="px-5 py-2.5 rounded-xl bg-[#17213B] hover:bg-white/10 text-white text-sm font-semibold cursor-pointer"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Fim da série: o episódio acabado era o último. Não há loop nem
          erro — ver do início ou fechar. */}
      {seriesEnded && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/70 px-6">
          <div className="w-full max-w-md rounded-2xl bg-[#11182A] border border-white/10 p-6 text-center space-y-3">
            <p className="text-xs font-bold tracking-widest text-[#16D9C0]">FIM DA SÉRIE</p>
            <p className="font-display text-xl font-extrabold text-white">
              Você assistiu ao último episódio.
            </p>
            <div className="flex gap-2 justify-center pt-1">
              <button
                type="button"
                onClick={seriesEnded.onReplayFromStart}
                className="px-5 py-2.5 rounded-xl bg-[#286BFF] hover:bg-[#3B7BFF] text-white text-sm font-bold cursor-pointer"
              >
                Assistir do início
              </button>
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2.5 rounded-xl bg-[#17213B] hover:bg-white/10 text-white text-sm font-semibold cursor-pointer"
              >
                Fechar
              </button>
            </div>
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
          {/* Barra superior só com informação — sem botões: fechar o
              player é pelo botão Voltar (o App é o único dono), e o
              fullscreen é automático ao abrir (tecla F alterna). */}
          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden sm:block text-sm font-semibold text-white/80 tabular-nums px-2">{clock}</span>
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

      {/* Guia EPG completa dentro do player (o vídeo continua por baixo) */}
      {overlay === 'guide' && isLive && (
        <div className="absolute inset-0 z-30 bg-black/70 flex items-end sm:items-center justify-center p-0 sm:p-6">
          <div className="w-full max-w-5xl max-h-[82%] bg-[#080B16] border border-white/10 rounded-t-3xl sm:rounded-3xl flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-4 sm:px-5 py-3 border-b border-white/[0.08]">
              <h3 className="font-display text-base font-extrabold text-white">Grade de canais · EPG</h3>
              <button
                type="button"
                id="player-guide-close"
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
          {effectiveSources.map((s, idx) => {
            const serverName = s.kind === 'embed' ? null : serverKeyForSource(s);
            return (
              <button
                key={`${s.url}-${idx}`}
                type="button"
                onClick={() => switchSource(idx)}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-left text-sm cursor-pointer ${
                  idx === sourceIndex ? 'bg-[#286BFF] text-white font-bold' : 'text-white/85 hover:bg-white/[0.06]'
                }`}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{s.label || `Fonte ${idx + 1}`}</span>
                  {serverName && (
                    <span className="block truncate text-[11px] font-normal opacity-60">
                      Servidor: {serverName}
                    </span>
                  )}
                </span>
                <span className="text-xs opacity-70 shrink-0">
                  {s.quality || (s.kind === 'embed' ? 'Embed' : 'Vídeo')}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Seletor de faixa de áudio (só faixas reais do stream) */}
      {overlay === 'audio' && (
        <div className="absolute bottom-24 right-4 sm:right-6 z-30 w-[260px] bg-[#0B1220]/95 backdrop-blur border border-white/10 rounded-2xl p-2 shadow-[0_16px_40px_rgba(0,0,0,0.6)]">
          <div className="text-xs font-extrabold tracking-widest text-[#16D9C0] px-2 pt-1 pb-2">FAIXA DE ÁUDIO</div>
          {audioTracks.length <= 1 ? (
            <p className="px-3 py-2.5 text-sm text-white/70">Apenas uma faixa de áudio disponível.</p>
          ) : (
            audioTracks.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => selectAudioTrack(t.id)}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-left text-sm cursor-pointer ${
                  t.id === selectedAudioTrack ? 'bg-[#286BFF] text-white font-bold' : 'text-white/85 hover:bg-white/[0.06]'
                }`}
              >
                <span className="truncate">{t.name}</span>
                {t.id === selectedAudioTrack && <span className="text-xs shrink-0">✓</span>}
              </button>
            ))
          )}
        </div>
      )}

      {/* Seletor de legenda (só faixas reais do stream) */}
      {overlay === 'subtitles' && (
        <div className="absolute bottom-24 right-4 sm:right-6 z-30 w-[260px] bg-[#0B1220]/95 backdrop-blur border border-white/10 rounded-2xl p-2 shadow-[0_16px_40px_rgba(0,0,0,0.6)]">
          <div className="text-xs font-extrabold tracking-widest text-[#16D9C0] px-2 pt-1 pb-2">LEGENDA</div>
          {subtitleTracks.length === 0 ? (
            <p className="px-3 py-2.5 text-sm text-white/70">Sem legendas disponíveis.</p>
          ) : (
            <>
              <button
                type="button"
                onClick={() => selectSubtitleTrack(-1)}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-left text-sm cursor-pointer ${
                  selectedSubtitleTrack < 0 ? 'bg-[#286BFF] text-white font-bold' : 'text-white/85 hover:bg-white/[0.06]'
                }`}
              >
                <span className="truncate">Desativada</span>
                {selectedSubtitleTrack < 0 && <span className="text-xs shrink-0">✓</span>}
              </button>
              {subtitleTracks.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => selectSubtitleTrack(t.id)}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-left text-sm cursor-pointer ${
                    t.id === selectedSubtitleTrack ? 'bg-[#286BFF] text-white font-bold' : 'text-white/85 hover:bg-white/[0.06]'
                  }`}
                >
                  <span className="truncate">{t.name}</span>
                  {t.id === selectedSubtitleTrack && <span className="text-xs shrink-0">✓</span>}
                </button>
              ))}
            </>
          )}
        </div>
      )}

      {/* Erro: canal não iniciou (todas as fontes tentadas) */}
      {isStalled && sourceIndex + 1 >= effectiveSources.length && (
        <div className="absolute inset-0 z-40 bg-black/80 flex flex-col items-center justify-center gap-3 p-6 text-center">
          <AlertTriangle className="w-10 h-10 text-[#16D9C0]" />
          <div className="font-display font-bold text-white text-lg">
            {isLive ? 'Este canal não iniciou a transmissão' : 'Este título não iniciou a reprodução'}
          </div>
          <p className="text-sm text-[#8E9BB8] max-w-md">
            {allBlocked ? (
              <>
                {title} — todas as fontes deste título foram bloqueadas pelo fornecedor dos vídeos.
                {stremioFallbackTried
                  ? ' Os addons Stremio ativos também não têm este título.'
                  : ' Adicione um addon Stremio em Configurações › Fonte da lista para tentar por aí.'}
              </>
            ) : blockedByServerFilter ? (
              <>
                {title} — todas as fontes deste título estão em servidores desligados. Ative um
                servidor em Configurações › Servidores para voltar a tocar.
              </>
            ) : (
              <>
                {title} — a fonte não entregou imagem nem som.
                {effectiveSources.length <= 1
                  ? ' Este conteúdo só tem 1 fonte cadastrada; não há outra para tentar automaticamente.'
                  : ' Todas as fontes foram tentadas.'}
              </>
            )}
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
          <span className="hidden lg:block text-xs text-[#8E9BB8] tabular-nums px-1">
            {isLive ? (isPlaying ? 'AO VIVO' : 'Em pausa') : `${fmt(currentTime)} / ${fmt(duration)}`}
          </span>
          <div className="flex-1" />
          {/* Botões de ícone padronizados (44 px, mesmo fundo/hover): */}
          {onToggleFavorite && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleFavorite(item, view);
              }}
              aria-label={isFavorite ? 'Remover da Minha lista' : 'Guardar na Minha lista'}
              className="min-w-11 min-h-11 p-2.5 rounded-xl bg-[#17213B] hover:bg-white/10 text-white cursor-pointer"
            >
              <Heart className={`w-5 h-5 ${isFavorite ? 'fill-[#FF3B30] text-[#FF3B30]' : ''}`} />
            </button>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setOverlay((o) => (o === 'sources' ? 'none' : 'sources'));
              showControls();
            }}
            disabled={effectiveSources.length <= 1}
            aria-label={
              effectiveSources.length > 1
                ? `Troca de fonte (Fonte ${sourceIndex + 1} de ${effectiveSources.length})`
                : 'Troca de fonte (só 1 fonte disponível)'
            }
            className={`min-w-11 min-h-11 p-2.5 rounded-xl text-white cursor-pointer ${
              overlay === 'sources' ? 'bg-[#286BFF]' : 'bg-[#17213B] hover:bg-white/10'
            } disabled:opacity-40 disabled:cursor-not-allowed`}
          >
            <Layers className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              refreshTracks();
              setOverlay((o) => (o === 'audio' ? 'none' : 'audio'));
              showControls();
            }}
            disabled={audioTracks.length <= 1}
            aria-label={
              audioTracks.length > 1
                ? 'Faixa de áudio'
                : 'Faixa de áudio (apenas uma faixa disponível)'
            }
            className={`min-w-11 min-h-11 p-2.5 rounded-xl text-white cursor-pointer ${
              overlay === 'audio' ? 'bg-[#286BFF]' : 'bg-[#17213B] hover:bg-white/10'
            } disabled:opacity-40 disabled:cursor-not-allowed`}
          >
            <AudioLines className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              refreshTracks();
              setOverlay((o) => (o === 'subtitles' ? 'none' : 'subtitles'));
              showControls();
            }}
            disabled={subtitleTracks.length === 0}
            aria-label={
              subtitleTracks.length > 0
                ? 'Legenda'
                : 'Legenda (sem legendas disponíveis)'
            }
            className={`min-w-11 min-h-11 p-2.5 rounded-xl cursor-pointer ${
              overlay === 'subtitles' || selectedSubtitleTrack >= 0
                ? 'bg-[#286BFF] text-white'
                : 'bg-[#17213B] hover:bg-white/10 text-white'
            } disabled:opacity-40 disabled:cursor-not-allowed`}
          >
            <Captions className="w-5 h-5" />
          </button>
          {isLive && onMinimize && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onMinimize(item);
              }}
              aria-label="Mini Player"
              className="min-w-11 min-h-11 p-2.5 rounded-xl bg-[#17213B] hover:bg-white/10 text-white cursor-pointer"
            >
              <PictureInPicture2 className="w-5 h-5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
