// ---------------------------------------------------------------------------
// SantsTV+ — retomar séries e próximo episódio
// Guarda, por série, onde o utilizador parou (temporada, episódio e
// segundo exato) e resolve o episódio seguinte. Tudo dados reais do
// progresso de reprodução — nunca se inventa um episódio.
//
// O retomar é por dispositivo (localStorage, como o histórico): a chave
// guarda um mapa série -> retomar. Quando um episódio chega ao fim, o
// retomar avança para o episódio seguinte (ou é apagado, se era o último
// da série — aí Reproduzir volta a começar do início).
// ---------------------------------------------------------------------------

import type { SantsTVEpisode } from '../types/media';

/** Onde o utilizador parou numa série. */
export interface SeriesResume {
  season: string;
  episode: string;
  /** Segundo exato onde parou. */
  time: number;
  /** Duração do episódio em segundos (0 quando desconhecida). */
  duration: number;
  updatedAt: number;
}

/** Armazenamento mínimo (localStorage no app; mapa em memória nos testes). */
export interface ResumeStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** localStorage com guarda (sem janela ou bloqueado: não rebenta). */
export const localResumeStorage: ResumeStorage = {
  getItem(key: string): string | null {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return null;
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  setItem(key: string, value: string): void {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return;
      window.localStorage.setItem(key, value);
    } catch {
      // Quota cheia ou bloqueado: o retomar fica só nesta sessão.
    }
  },
  removeItem(key: string): void {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return;
      window.localStorage.removeItem(key);
    } catch {
      // Ignora.
    }
  },
};

function readAll(storage: ResumeStorage, key: string): Record<string, SeriesResume> {
  try {
    const raw = storage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, SeriesResume> = {};
    for (const [id, value] of Object.entries(parsed)) {
      if (!value || typeof value !== 'object') continue;
      const r = value as Partial<SeriesResume>;
      if (typeof r.season !== 'string' || typeof r.episode !== 'string') continue;
      const time = Number(r.time);
      const duration = Number(r.duration);
      if (!Number.isFinite(time) || time < 0) continue;
      out[id] = {
        season: r.season,
        episode: r.episode,
        time,
        duration: Number.isFinite(duration) && duration > 0 ? duration : 0,
        updatedAt: Number(r.updatedAt) || 0,
      };
    }
    return out;
  } catch {
    return {};
  }
}

function writeAll(storage: ResumeStorage, key: string, all: Record<string, SeriesResume>): void {
  try {
    storage.setItem(key, JSON.stringify(all));
  } catch {
    // Ignora (ver localResumeStorage).
  }
}

/** Retomar guardado de uma série, ou null quando nunca foi vista. */
export function loadSeriesResume(
  storage: ResumeStorage,
  key: string,
  seriesId: string
): SeriesResume | null {
  if (!seriesId) return null;
  return readAll(storage, key)[seriesId] || null;
}

export function saveSeriesResume(
  storage: ResumeStorage,
  key: string,
  seriesId: string,
  resume: SeriesResume
): void {
  if (!seriesId) return;
  const all = readAll(storage, key);
  all[seriesId] = { ...resume, updatedAt: Date.now() };
  writeAll(storage, key, all);
}

export function clearSeriesResume(storage: ResumeStorage, key: string, seriesId: string): void {
  if (!seriesId) return;
  const all = readAll(storage, key);
  if (!(seriesId in all)) return;
  delete all[seriesId];
  writeAll(storage, key, all);
}

/**
 * O episódio já estava praticamente no fim (últimos 15 s): retomar nele
 * seria tocar 15 s e acabar. Quem chama deve avançar para o seguinte.
 */
export function isResumeFinished(resume: SeriesResume | null | undefined): boolean {
  if (!resume) return false;
  return resume.time > 0 && resume.duration > 0 && resume.time >= resume.duration - 15;
}

function episodeNumber(ep: SantsTVEpisode): number {
  const n = Number(ep.episode);
  return Number.isFinite(n) ? n : 0;
}

function sortedSeasons(episodes: Record<string, SantsTVEpisode[]>): string[] {
  return Object.keys(episodes).sort((a, b) => Number(a) - Number(b));
}

/** Encontra um episódio pelo nº da temporada e do episódio. */
export function findEpisode(
  episodes: Record<string, SantsTVEpisode[]> | null | undefined,
  season: string,
  episode: string
): SantsTVEpisode | undefined {
  if (!episodes) return undefined;
  return (episodes[String(season)] || []).find((ep) => String(ep.episode) === String(episode));
}

/**
 * Primeiro episódio da primeira temporada: a menor temporada >= 1 (a
 * temporada 0 são os especiais — não é por aí que uma série começa) e o
 * menor episódio dela. Sem temporada >= 1, usa-se a menor que houver.
 */
export function firstEpisode(
  episodes: Record<string, SantsTVEpisode[]> | null | undefined
): SantsTVEpisode | undefined {
  if (!episodes) return undefined;
  const seasons = sortedSeasons(episodes);
  const firstSeason =
    seasons.find((s) => Number(s) >= 1) || seasons[0];
  if (!firstSeason) return undefined;
  const list = [...(episodes[firstSeason] || [])].sort(
    (a, b) => episodeNumber(a) - episodeNumber(b)
  );
  return list[0];
}

/**
 * Episódio seguinte: o próximo da mesma temporada, senão o primeiro da
 * temporada seguinte. Null quando é o último episódio da série.
 */
export function nextEpisode(
  episodes: Record<string, SantsTVEpisode[]> | null | undefined,
  season: string,
  episode: string
): SantsTVEpisode | null {
  if (!episodes) return null;
  const seasons = sortedSeasons(episodes);
  const seasonIdx = seasons.indexOf(String(season));
  if (seasonIdx < 0) return firstEpisode(episodes) || null;
  const list = [...(episodes[seasons[seasonIdx]] || [])].sort(
    (a, b) => episodeNumber(a) - episodeNumber(b)
  );
  const epIdx = list.findIndex((ep) => String(ep.episode) === String(episode));
  if (epIdx >= 0 && epIdx + 1 < list.length) return list[epIdx + 1];
  for (let i = seasonIdx + 1; i < seasons.length; i++) {
    const nextList = [...(episodes[seasons[i]] || [])].sort(
      (a, b) => episodeNumber(a) - episodeNumber(b)
    );
    if (nextList.length) return nextList[0];
  }
  return null;
}

/** "T1 E3" — rótulo curto de um episódio. */
export function episodeLabel(ep: SantsTVEpisode): string {
  return `T${ep.season} E${ep.episode}`;
}

/** "12:34" ou "1:02:03" — para o botão Continuar e o cartão do episódio. */
export function formatResumeTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** Chave estável da série para o mapa de retomar (id do catálogo). */
export function seriesResumeId(seriesId: string): string {
  return String(seriesId || '');
}

// Re-exported for tests that need a fresh in-memory store.
export function memoryResumeStorage(): ResumeStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key: string) => map.get(key) || null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
  };
}
