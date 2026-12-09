// ---------------------------------------------------------------------------
// SantsTV+ — escolha de servidores (2026-12-09)
// Um "servidor" é o serviço que entrega o stream (o domínio de registo da
// URL da fonte: lixe.net, redecanaisby.cv, cloudfront, ...). A lista é
// SEMPRE derivada do catálogo carregado — nunca fixa em código — e o
// utilizador pode ligar/desligar cada servidor, todos ou só um, em
// Configurações › Servidores. Só as fontes dos servidores ativos são
// usadas na reprodução (canais, filmes e episódios de séries).
//
// Persistência: guarda-se apenas o conjunto dos DESLIGADOS
// ('santstv-disabled-servers-v1'). Sem nada guardado, tudo está ligado
// (comportamento atual, sem mudança para quem nunca mexeu); um servidor
// novo que apareça num catálogo futuro fica ligado por omissão.
// ---------------------------------------------------------------------------

import type { MediaItem, StreamSource } from '../types/media';
import { extractProxiedUrl } from './streamProxy';

export const DISABLED_SERVERS_KEY = 'santstv-disabled-servers-v1';

/** Um servidor derivado do catálogo real. */
export interface ServerInfo {
  /** Chave estável do servidor (domínio amigável, ex.: "lixe.net"). */
  key: string;
  /** Nome de host mais comum deste servidor (ex.: "live.lixe.net"). */
  host: string;
  /** Canais que têm pelo menos uma fonte neste servidor. */
  channels: number;
  /** Total de fontes neste servidor. */
  sources: number;
}

const TWO_PART_SUFFIXES = new Set([
  'com',
  'net',
  'org',
  'gov',
  'edu',
  'co',
  'tv',
  'me',
  'io',
]);

function isIpHost(host: string): boolean {
  return /^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(':');
}

function isHexHashLabel(label: string): boolean {
  return label.length >= 16 && /^[0-9a-f]+$/i.test(label);
}

/**
 * Domínio amigável de um nome de host: tira `www.`, subdomínios de hash
 * (ex.: o hash da CloudFront) e fica com o domínio de registo
 * (ex.: "live.lixe.net" -> "lixe.net", "eitvplay.appmembers.com.br" ->
 * "appmembers.com.br", "dfr80qz435crc.cloudfront.net" -> "cloudfront.net").
 * Devolve null quando não dá para derivar (host vazio).
 */
export function friendlyServerKey(hostname: string): string | null {
  const host = String(hostname || '')
    .trim()
    .toLowerCase()
    .replace(/:\d+$/, '')
    .replace(/^www\./, '');
  if (!host) return null;
  if (isIpHost(host)) return host;
  let labels = host.split('.').filter(Boolean);
  if (!labels.length) return null;
  // Subdomínio de hash (um só uso, ex.: CloudFront) não identifica o serviço.
  if (labels.length > 2 && isHexHashLabel(labels[0])) labels = labels.slice(1);
  if (labels.some((l) => l.includes('cloudfront'))) return 'cloudfront';
  if (labels.length <= 2) return labels.join('.');
  const last = labels[labels.length - 1];
  const secondLast = labels[labels.length - 2];
  // Sufixos de duas partes (ex.: .com.br): o domínio é o 3º rótulo.
  if (last.length === 2 && TWO_PART_SUFFIXES.has(secondLast)) {
    return labels.slice(-3).join('.');
  }
  return labels.slice(-2).join('.');
}

/**
 * Chave do servidor de uma URL de stream. Devolve null para URLs
 * inválidas, relativas ou sem host (essas fontes nunca são filtradas:
 * não se pode atribuir um servidor a elas).
 */
export function serverKeyForUrl(rawUrl: string | null | undefined): string | null {
  const url = String(rawUrl || '').trim();
  if (!url) return null;
  try {
    return friendlyServerKey(new URL(url).hostname);
  } catch {
    return null;
  }
}

/**
 * Chave do servidor de uma fonte de reprodução. URLs que já passaram
 * pelo proxy (/api/proxy?url=...) são desembrulhadas primeiro, para a
 * chave ser a do servidor real e não a do próprio site.
 */
export function serverKeyForSource(source: { url?: string | null } | null | undefined): string | null {
  if (!source?.url) return null;
  const original = extractProxiedUrl(source.url) || source.url;
  return serverKeyForUrl(original);
}

/** Nome de host (completo) de uma URL; null quando não há host. */
export function hostnameForUrl(rawUrl: string | null | undefined): string | null {
  const url = String(rawUrl || '').trim();
  if (!url) return null;
  try {
    return new URL(url).hostname.toLowerCase() || null;
  } catch {
    return null;
  }
}

/** Fontes de vídeo de um item (exclui páginas de embed: o servidor do
 * stream só se conhece depois de resolver o embed). */
function videoSourcesOf(item: MediaItem): StreamSource[] {
  const out: StreamSource[] = [];
  if (Array.isArray(item.santstv_sources)) {
    for (const s of item.santstv_sources) {
      if (s?.url && s.kind !== 'embed') out.push(s);
    }
  }
  if (!out.length && item.stream_url) {
    out.push({ url: item.stream_url, kind: 'video' });
  }
  return out;
}

/**
 * Deriva a lista de servidores dos itens carregados (canais + filmes +
 * séries). Ordenada por nº de canais (desc), nº de fontes (desc), nome.
 */
export function deriveServers(items: Array<MediaItem | null | undefined>): ServerInfo[] {
  const byKey = new Map<string, { hostCounts: Map<string, number>; channels: number; sources: number }>();
  for (const item of items) {
    if (!item) continue;
    const keysThisItem = new Set<string>();
    for (const s of videoSourcesOf(item)) {
      const key = serverKeyForSource(s);
      if (!key) continue;
      const host = hostnameForUrl(extractProxiedUrl(s.url) || s.url) || key;
      let entry = byKey.get(key);
      if (!entry) {
        entry = { hostCounts: new Map(), channels: 0, sources: 0 };
        byKey.set(key, entry);
      }
      entry.sources += 1;
      entry.hostCounts.set(host, (entry.hostCounts.get(host) || 0) + 1);
      keysThisItem.add(key);
    }
    for (const key of keysThisItem) {
      const entry = byKey.get(key);
      if (entry) entry.channels += 1;
    }
  }
  return [...byKey.entries()]
    .map(([key, entry]) => {
      let host = key;
      let best = 0;
      for (const [h, n] of entry.hostCounts) {
        if (n > best) {
          best = n;
          host = h;
        }
      }
      return { key, host, channels: entry.channels, sources: entry.sources };
    })
    .sort((a, b) => b.channels - a.channels || b.sources - a.sources || a.key.localeCompare(b.key));
}

/**
 * Filtra fontes pelos servidores desligados. Fontes de embed e fontes
 * sem servidor atribuível passam sempre (não se pode decidir por elas).
 */
export function filterSourcesByServers(
  sources: StreamSource[] | null | undefined,
  disabledServers: ReadonlySet<string> | null | undefined
): StreamSource[] {
  const list = Array.isArray(sources) ? sources : [];
  if (!disabledServers || disabledServers.size === 0) return list;
  return list.filter((s) => {
    if (!s || s.kind === 'embed') return true;
    const key = serverKeyForSource(s);
    return !key || !disabledServers.has(key);
  });
}

/** Verdadeiro quando o servidor está ativo (não está no conjunto dos desligados). */
export function isServerEnabled(key: string, disabledServers: ReadonlySet<string> | null | undefined): boolean {
  return !disabledServers || !disabledServers.has(key);
}

/** Lê o conjunto dos servidores desligados (vazio = tudo ligado). */
export function loadDisabledServers(): Set<string> {
  try {
    if (typeof localStorage === 'undefined') return new Set();
    const raw = localStorage.getItem(DISABLED_SERVERS_KEY);
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((v): v is string => typeof v === 'string' && v.length > 0));
  } catch {
    return new Set();
  }
}

/** Guarda o conjunto dos servidores desligados. */
export function saveDisabledServers(disabled: ReadonlySet<string>): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(DISABLED_SERVERS_KEY, JSON.stringify([...disabled]));
  } catch {
    // Ignora erros de quota/armazenamento.
  }
}
