// ---------------------------------------------------------------------------
// SantsTV+ — deteção de áudio silencioso (faixa de áudio que o navegador
// não consegue descodificar).
//
// Caso real (2026-12-09, teste em navegador real): "Pedido de Casamento"
// toca vídeo sem erro, o tempo avança, mas não sai som nenhum — o ficheiro
// mp4 do NixPlay tem DUAS faixas de áudio: a primeira (predefinida, em
// português, a dublagem) é AC-3 (Dolby Digital), que o Chrome/Android não
// descodifica, e a segunda (inglês, original) é AAC. O <video> escolhe a
// faixa predefinida, falha a descodificação em silêncio e nunca avisa:
// nem onError, nem watchdog — o vídeo "toca" mudo. O mesmo acontece com
// HLS/TS com faixa AC-3. A única forma de saber, em JS, é medir o som
// que sai do elemento: se o vídeo anda, há faixa de áudio, o som está
// ligado, e o nível fica a zero durante segundos, a faixa ativa não
// produz som — então tenta-se a próxima faixa e, sem nenhuma a funcionar,
// a fonte falha como as outras (próxima fonte / fallback).
//
// A medição usa Web Audio (AnalyserNode) sobre o elemento: não se lê o
// codec (o navegador não o expõe em video.audioTracks), mede-se a saída.
// ---------------------------------------------------------------------------

/** RMS (0..1) de amostras de domínio de tempo (bytes 0..255, 128 = zero). */
export function computeRms(samples: ArrayLike<number>): number {
  let sum = 0;
  const n = samples.length;
  if (!n) return 0;
  for (let i = 0; i < n; i++) {
    const v = (Number(samples[i]) - 128) / 128;
    sum += v * v;
  }
  return Math.sqrt(sum / n);
}

/** Próxima faixa de áudio ainda não tentada (a circular), ou null. */
export function pickNextAudioTrack(
  current: number,
  count: number,
  tried: ReadonlySet<number>
): number | null {
  if (count <= 1) return null;
  for (let step = 1; step < count; step++) {
    const next = (current + step) % count;
    if (!tried.has(next)) return next;
  }
  return null;
}

/** Nome legível de um código de língua de faixa de áudio (por/eng/...). */
export function audioTrackLanguageName(codeOrLabel: string): string {
  const code = String(codeOrLabel || '').trim().toLowerCase();
  const known: Record<string, string> = {
    por: 'português',
    pt: 'português',
    'pt-br': 'português',
    eng: 'inglês',
    en: 'inglês',
    spa: 'espanhol',
    es: 'espanhol',
    fre: 'francês',
    fr: 'francês',
    ger: 'alemão',
    de: 'alemão',
    ita: 'italiano',
    it: 'italiano',
    jpn: 'japonês',
    ja: 'japonês',
  };
  return known[code] || codeOrLabel;
}

/** Sonda de nível de áudio de um <video> (Web Audio sobre o elemento). */
export interface AudioProbe {
  /** RMS 0..1 do áudio neste instante (0 = silêncio). */
  sample(): number;
  /** Verdadeiro enquanto o vídeo está a andar (tempo a avançar). */
  isAdvancing(): boolean;
  /** Verdadeiro quando o som está audível (não silenciado, volume > 0). */
  isAudible(): boolean;
  dispose(): void;
}

/**
 * Cria a sonda para um <video>. Devolve null quando o Web Audio não está
 * disponível (navegador sem AudioContext) ou a ligação falha. A sonda
 * fica ligada ao ELEMENTO, não à fonte: cria-se uma vez por player e
 * reutiliza-se em todas as fontes; dispõe-se ao fechar o player. Criar
 * uma segunda MediaElementSource para o mesmo elemento lança — por isso
 * o chamador guarda a sonda num ref e nunca cria duas.
 */
export function createAudioProbe(
  video: HTMLVideoElement
): AudioProbe | null {
  try {
    const w = window as unknown as {
      AudioContext?: typeof AudioContext;
      webkitAudioContext?: typeof AudioContext;
    };
    const AC = w.AudioContext || w.webkitAudioContext;
    if (!AC) return null;
    const ctx = new AC();
    const src = ctx.createMediaElementSource(video);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    src.connect(analyser);
    analyser.connect(ctx.destination);
    const data = new Uint8Array(analyser.fftSize);
    let lastTime = video.currentTime;
    let advanced = 0;
    return {
      sample(): number {
        analyser.getByteTimeDomainData(data);
        return computeRms(data);
      },
      isAdvancing(): boolean {
        const t = video.currentTime;
        if (t > lastTime) {
          advanced += t - lastTime;
          lastTime = t;
        }
        return !video.paused && !video.ended && advanced > 0;
      },
      isAudible(): boolean {
        return !video.muted && video.volume > 0;
      },
      dispose(): void {
        try {
          src.disconnect();
        } catch {
          // Já desligado.
        }
        try {
          analyser.disconnect();
        } catch {
          // Já desligado.
        }
        try {
          void ctx.close();
        } catch {
          // Já fechado.
        }
      },
    };
  } catch {
    return null;
  }
}

export type AudioCheckResult = 'audible' | 'silent' | 'unknown';

export interface AudioCheckOptions {
  /** Janela total de medição (ms). Padrão 5000. */
  windowMs?: number;
  /** Intervalo entre amostras (ms). Padrão 500. */
  sampleEveryMs?: number;
  /** RMS abaixo disto conta como silêncio. Padrão 0.008. */
  threshold?: number;
  /** Espera injetável (testes). Padrão setTimeout real. */
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Mede o som durante a janela: 'audible' assim que uma amostra passa o
 * limiar; 'silent' se a janela acaba sem som audível e o vídeo andou
 * pelo menos 1 s; 'unknown' se o som está desligado, o vídeo parou, ou
 * não andou tempo suficiente para decidir (pausa longa, início lento).
 * Nunca lança.
 */
export async function waitForAudibleAudio(
  probe: AudioProbe,
  opts: AudioCheckOptions = {}
): Promise<AudioCheckResult> {
  const windowMs = opts.windowMs ?? 5000;
  const stepMs = opts.sampleEveryMs ?? 500;
  const threshold = opts.threshold ?? 0.008;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const startedAt = Date.now();
  let advancedSeen = false;
  try {
    for (;;) {
      if (!probe.isAudible()) return 'unknown';
      if (probe.isAdvancing()) advancedSeen = true;
      const level = probe.sample();
      if (level > threshold) return 'audible';
      if (Date.now() - startedAt >= windowMs) {
        return advancedSeen ? 'silent' : 'unknown';
      }
      await sleep(stepMs);
    }
  } catch {
    return 'unknown';
  }
}
