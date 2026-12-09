// SantsTV+ — Central de futebol (repositório FutebolAoVivo).
// Os dados vivem no repositório sants2tech/FutebolAoVivo e são publicados
// na branch `dados` (eventos.json) a cada 5 minutos pelo GitHub Actions,
// a partir da API Football-Data.org. O app lê o JSON publicado — nunca
// uma cópia congelada — para a aba ficar sempre atualizada.
// O repositório não fornece streams: `canais.json` está vazio e cada
// evento traz `channels: []` (só o nome da emissora, quando configurado).
// Por isso esta aba é uma central de partidas (ao vivo / em breve /
// resultados), sem player.
import { buildProxyUrl } from '../utils/streamProxy';
import { fetchText } from './streamingApi';

export const FUTEBOL_DATA_URL =
  'https://raw.githubusercontent.com/sants2tech/FutebolAoVivo/dados/eventos.json';
export const FUTEBOL_SOURCE_LABEL = 'Football-Data.org';
/** Intervalo de atualização da aba (igual ao eventos.html do repositório). */
export const FUTEBOL_REFRESH_MS = 60_000;

export interface FutebolTeam {
  name: string;
  crest: string;
}

export interface FutebolCompetition {
  name: string;
  code: string;
  emblem: string;
}

export interface FutebolChannel {
  nome: string;
  url?: string;
}

export type FutebolStatus = 'ao_vivo' | 'em_breve' | 'encerrado';

export interface FutebolEvento {
  id: string;
  competition: FutebolCompetition;
  home: FutebolTeam;
  away: FutebolTeam;
  status: FutebolStatus;
  statusOriginal?: string;
  minute: number | 'HT' | null;
  utcDate: string;
  score: { home: number | null; away: number | null };
  channels: FutebolChannel[];
}

export interface FutebolDados {
  atualizado: string | null;
  intervalo?: { de?: string; ate?: string };
  fonte: string;
  eventos: FutebolEvento[];
}

export interface FutebolSplit {
  live: FutebolEvento[];
  soon: FutebolEvento[];
  finished: FutebolEvento[];
}

const FUTEBOL_STATUSES: ReadonlySet<string> = new Set(['ao_vivo', 'em_breve', 'encerrado']);

function safeText(value: unknown, fallback = ''): string {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback;
}

function safeScore(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function safeTeam(value: unknown): FutebolTeam {
  const raw = (value ?? {}) as Record<string, unknown>;
  return { name: safeText(raw.name), crest: safeText(raw.crest) };
}

function safeCompetition(value: unknown): FutebolCompetition {
  const raw = (value ?? {}) as Record<string, unknown>;
  return {
    name: safeText(raw.name, 'Competição'),
    code: safeText(raw.code),
    emblem: safeText(raw.emblem),
  };
}

/** Normaliza um evento bruto; devolve null quando não dá para exibir. */
export function normalizeFutebolEvento(raw: unknown): FutebolEvento | null {
  if (!raw || typeof raw !== 'object') return null;
  const ev = raw as Record<string, unknown>;
  const status = safeText(ev.status);
  if (!FUTEBOL_STATUSES.has(status)) return null;
  const id = safeText(ev.id);
  const utcDate = safeText(ev.utcDate);
  const home = safeTeam(ev.home);
  const away = safeTeam(ev.away);
  if (!id || !utcDate || Number.isNaN(Date.parse(utcDate))) return null;
  if (!home.name && !away.name) return null;
  const scoreRaw = (ev.score ?? {}) as Record<string, unknown>;
  const channelsRaw = Array.isArray(ev.channels) ? ev.channels : [];
  const minuteRaw = ev.minute;
  const minute: number | 'HT' | null =
    minuteRaw === 'HT'
      ? 'HT'
      : typeof minuteRaw === 'number' && Number.isFinite(minuteRaw)
        ? minuteRaw
        : null;
  return {
    id,
    competition: safeCompetition(ev.competition),
    home,
    away,
    status: status as FutebolStatus,
    statusOriginal: safeText(ev.statusOriginal) || undefined,
    minute,
    utcDate,
    score: { home: safeScore(scoreRaw.home), away: safeScore(scoreRaw.away) },
    channels: channelsRaw
      .map((c) => {
        const ch = (c ?? {}) as Record<string, unknown>;
        const nome = safeText(ch.nome);
        if (!nome) return null;
        const url = safeText(ch.url);
        return url ? { nome, url } : { nome };
      })
      .filter((c): c is FutebolChannel => c !== null),
  };
}

/** Valida o JSON publicado; devolve null quando o formato é inválido. */
export function parseFutebolDados(raw: unknown): FutebolDados | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as Record<string, unknown>;
  if (!Array.isArray(data.eventos)) return null;
  const eventos = data.eventos
    .map((e) => normalizeFutebolEvento(e))
    .filter((e): e is FutebolEvento => e !== null);
  return {
    atualizado: safeText(data.atualizado) || null,
    intervalo:
      data.intervalo && typeof data.intervalo === 'object'
        ? {
            de: safeText((data.intervalo as Record<string, unknown>).de) || undefined,
            ate: safeText((data.intervalo as Record<string, unknown>).ate) || undefined,
          }
        : undefined,
    fonte: safeText(data.fonte, FUTEBOL_SOURCE_LABEL),
    eventos,
  };
}

const byDateAsc = (a: FutebolEvento, b: FutebolEvento) =>
  Date.parse(a.utcDate) - Date.parse(b.utcDate);
const byDateDesc = (a: FutebolEvento, b: FutebolEvento) =>
  Date.parse(b.utcDate) - Date.parse(a.utcDate);

/** Separa os eventos como o eventos.html do repositório. */
export function splitFutebolEventos(eventos: FutebolEvento[]): FutebolSplit {
  return {
    live: eventos.filter((e) => e.status === 'ao_vivo').sort(byDateAsc),
    soon: eventos.filter((e) => e.status === 'em_breve').sort(byDateAsc),
    finished: eventos.filter((e) => e.status === 'encerrado').sort(byDateDesc).slice(0, 12),
  };
}

/** Partida em destaque: a primeira ao vivo, senão a próxima a começar. */
export function featuredFutebolEvento(eventos: FutebolEvento[]): FutebolEvento | null {
  const { live, soon } = splitFutebolEventos(eventos);
  return live[0] || soon[0] || null;
}

/** Rótulo do minuto/estado, como no eventos.html do repositório. */
export function formatFutebolMinute(evento: FutebolEvento): string {
  if (evento.status === 'ao_vivo') {
    if (evento.minute === 'HT') return 'INTERVALO';
    if (typeof evento.minute === 'number') return `${evento.minute}'`;
    return 'AO VIVO';
  }
  return formatFutebolDate(evento.utcDate);
}

/** Data/hora pt-BR (dd/mm hh:mm); fallback quando a data é inválida. */
export function formatFutebolDate(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return 'Horário não informado';
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

/** URL do JSON com cache-buster de 5 minutos (igual ao catálogo Saimo). */
export function futebolDataUrl(now = Date.now()): string {
  return `${FUTEBOL_DATA_URL}?v=${Math.floor(now / 300000)}`;
}

export type FutebolFetcher = (url: string) => Promise<string>;

/**
 * Busca os eventos ao vivo: tenta o raw.githubusercontent direto e, se
 * falhar, o /api/proxy do próprio app. Lança erro quando nenhum responde
 * ou o formato é inválido.
 */
export async function fetchFutebolDados(
  fetcher: FutebolFetcher = fetchText
): Promise<FutebolDados> {
  const candidates = [
    futebolDataUrl(),
    buildProxyUrl(futebolDataUrl()),
  ];
  let lastError: unknown = null;
  for (const url of candidates) {
    try {
      const text = await fetcher(url);
      const parsed = parseFutebolDados(JSON.parse(text));
      if (!parsed) throw new Error('Formato de dados inválido');
      return parsed;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Falha ao buscar partidas');
}

/** Cache curto em memória para não refazer a busca ao trocar de aba. */
let cachedFutebol: { at: number; data: FutebolDados } | null = null;

export function clearFutebolCache(): void {
  cachedFutebol = null;
}

export async function getFutebolDados(
  fetcher: FutebolFetcher = fetchText,
  now = Date.now()
): Promise<FutebolDados> {
  if (cachedFutebol && now - cachedFutebol.at < FUTEBOL_REFRESH_MS) {
    return cachedFutebol.data;
  }
  const data = await fetchFutebolDados(fetcher);
  cachedFutebol = { at: now, data };
  return data;
}
