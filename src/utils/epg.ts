import type { ChannelDBRecord, EPGProgram, EPGResult, MediaItem } from '../types/media';

export function b64DecodeUnicode(str: string | undefined | null): string {
  if (!str) return '';
  try {
    const binary = atob(str);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return str;
  }
}

export function normalizeChannelName(name: string | undefined | null): string {
  return String(name || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\b(fhd|uhd|4k|hd|sd|h265|hevc|br|pt)\b/gi, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function parseEPGDate(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number' || /^\d{9,13}$/.test(String(value).trim())) {
    const n = Number(value);
    if (!Number.isFinite(n)) return null;
    return Math.abs(n) < 1e12 ? n * 1000 : n;
  }
  const text = String(value).trim();

  // XMLTV: YYYYMMDDHHmmss [+-]HHMM (sem offset = UTC pela especificação)
  const xmltvMatch = text.match(
    /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(?:\s*([+-])(\d{2}):?(\d{2}))?$/
  );
  if (xmltvMatch) {
    const [, y, mo, d, h, mi, s, sign, oh, om] = xmltvMatch;
    const utc = Date.UTC(+y, +mo - 1, +d, +h, +mi, +s);
    if (!Number.isFinite(utc)) return null;
    if (!sign) return utc;
    const offsetMinutes = (+oh * 60 + +om) * (sign === '+' ? 1 : -1);
    if (Math.abs(offsetMinutes) > 14 * 60 || +om > 59 || +oh > 14) return null;
    return utc - offsetMinutes * 60000;
  }

  // ISO 8601
  const isoMatch = text.match(
    /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.(\d+))?(Z|[+-]\d{2}:?\d{2})?$/i
  );
  if (isoMatch) {
    const [, y, mo, d, h, mi, s = '0', fraction = '', zone] = isoMatch;
    const millis = Number((fraction + '000').slice(0, 3));
    const zonePart = zone
      ? zone.toUpperCase() === 'Z'
        ? 'Z'
        : zone.replace(/([+-]\d{2})(\d{2})$/, '$1:$2')
      : 'Z';
    const iso = `${y}-${mo}-${d}T${h}:${mi}:${s}.${String(millis).padStart(3, '0')}${zonePart}`;
    const parsed = Date.parse(iso);
    return Number.isFinite(parsed) ? parsed : null;
  }

  const parsed = Date.parse(text);
  return Number.isFinite(parsed) ? parsed : null;
}

export function formatEPGTime(value: string | number | null | undefined): string {
  const time = parseEPGDate(value);
  if (time === null) return '';
  const d = new Date(time);
  if (!Number.isFinite(d.getTime())) return '';
  try {
    const deviceTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone: deviceTimeZone || undefined,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(d);
  } catch {
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
}

export function programTitleText(program: EPGProgram | null | undefined): string {
  if (!program) return 'Programa';
  return program.isTimestamp ? b64DecodeUnicode(program.title) : String(program.title || 'Programa');
}

export function elapsedProgramPercent(program: EPGProgram | null | undefined, now = Date.now()): number | null {
  if (!program) return null;
  const start = parseEPGDate(program.start);
  const stop = parseEPGDate(program.stop);
  if (start === null || stop === null || stop <= start) return null;
  return Math.max(0, Math.min(100, Math.round(((now - start) / (stop - start)) * 100)));
}

export function remainingProgramPercent(program: EPGProgram | null | undefined, now = Date.now()): number | null {
  if (!program) return null;
  const start = parseEPGDate(program.start);
  const stop = parseEPGDate(program.stop);
  if (start === null || stop === null || stop <= start) return null;
  return Math.max(0, Math.min(100, Math.ceil(((stop - now) / (stop - start)) * 100)));
}

export function getCurrentAndNextEPG(
  result: EPGResult | null | undefined,
  currentTime = Date.now()
): { current: EPGProgram | null; next: EPGProgram | null } {
  if (!result || !Array.isArray(result.programs) || !result.programs.length) {
    return { current: null, next: null };
  }
  const ordered = result.programs
    .slice()
    .sort((a, b) => (parseEPGDate(a.start) ?? 0) - (parseEPGDate(b.start) ?? 0));

  let index = ordered.findIndex((program) => {
    const start = parseEPGDate(program.start);
    const stop = parseEPGDate(program.stop);
    return start !== null && stop !== null && start <= currentTime && currentTime < stop;
  });

  if (index < 0) {
    index = ordered.findIndex((program) => {
      const start = parseEPGDate(program.start);
      return start !== null && start > currentTime;
    });
  }

  if (index < 0) return { current: null, next: null };
  return { current: ordered[index], next: ordered[index + 1] || null };
}

export function dedupeEPGPrograms(programs: EPGProgram[]): EPGProgram[] {
  if (!Array.isArray(programs) || !programs.length) return [];
  const sorted = programs
    .slice()
    .sort((a, b) => (parseEPGDate(a.start) ?? 0) - (parseEPGDate(b.start) ?? 0));

  const deduped: EPGProgram[] = [];
  let lastStopMs = -Infinity;

  for (const prog of sorted) {
    const startMs = parseEPGDate(prog.start);
    const stopMs = parseEPGDate(prog.stop);
    if (startMs === null || stopMs === null || stopMs <= startMs) {
      continue;
    }

    // Ignore duplicate/overlapping entries from merged SD/HD aliases (over 60s overlap)
    if (startMs < lastStopMs - 60_000) {
      continue;
    }

    deduped.push(prog);
    if (stopMs > lastStopMs) {
      lastStopMs = stopMs;
    }
  }

  return deduped;
}

export function parseEPGJSON(data: unknown): Record<string, EPGProgram[]> {
  const epg: Record<string, EPGProgram[]> = {};
  if (!data || typeof data !== 'object') return epg;

  // Format 1: embedtv.cc/api/epg_all -> Array<{ id: string; data: Array<{ title?: string; desc?: string | null; start_date?: string }> }>
  if (Array.isArray(data)) {
    for (const entry of data as Array<{
      id?: string;
      name?: string;
      data?: Array<{ title?: string; desc?: string | null; start_date?: string; stop_date?: string; start?: string; stop?: string }>;
    }>) {
      if (!entry || !entry.id || !Array.isArray(entry.data) || !entry.data.length) continue;
      const channelId = String(entry.id).trim();
      const sorted = entry.data
        .map((item) => ({
          raw: item,
          startMs: parseEPGDate(item.start_date || item.start || ''),
        }))
        .filter((x): x is { raw: NonNullable<typeof entry.data>[number]; startMs: number } => x.startMs !== null)
        .sort((a, b) => a.startMs - b.startMs);

      if (!sorted.length) continue;

      const programs: EPGProgram[] = [];
      for (let i = 0; i < sorted.length; i++) {
        const cur = sorted[i];
        const next = sorted[i + 1];
        const explicitStopMs = parseEPGDate(cur.raw.stop_date || cur.raw.stop || '');
        const inferredStopMs = next && next.startMs > cur.startMs ? next.startMs : cur.startMs + 60 * 60 * 1000;
        const stopMs = explicitStopMs && explicitStopMs > cur.startMs ? explicitStopMs : inferredStopMs;

        programs.push({
          start: new Date(cur.startMs).toISOString(),
          stop: new Date(stopMs).toISOString(),
          title: String(cur.raw.title || 'Programa').trim() || 'Programa',
          desc: cur.raw.desc ? String(cur.raw.desc).trim() : '',
          isTimestamp: false,
        });
      }

      const deduped = dedupeEPGPrograms(programs);
      if (!deduped.length) continue;

      epg['id:' + channelId] = deduped;
      const nameKey = normalizeChannelName(entry.name || channelId);
      if (nameKey) {
        if (!epg[nameKey]) epg[nameKey] = [];
        epg[nameKey].push(...deduped);
      }
    }

    Object.keys(epg).forEach((key) => {
      epg[key] = dedupeEPGPrograms(epg[key]);
    });
    return epg;
  }

  // Format 1.5: epg.json do guia (formato do guia) -> { v: 1, gerado: number, g: Record<string, Array<[number, number, string, string]>> }
  if ('g' in data && (data as { g?: unknown }).g && typeof (data as { g?: unknown }).g === 'object') {
    const gMap = (data as { g: Record<string, unknown> }).g;
    Object.entries(gMap).forEach(([slug, entries]) => {
      if (!Array.isArray(entries) || !entries.length) return;
      const programs: EPGProgram[] = [];
      for (const tuple of entries) {
        if (!Array.isArray(tuple) || tuple.length < 3) continue;
        const startMs = parseEPGDate(tuple[0] as number | string);
        const stopMs = parseEPGDate(tuple[1] as number | string);
        if (startMs === null || stopMs === null || stopMs <= startMs) continue;
        programs.push({
          start: new Date(startMs).toISOString(),
          stop: new Date(stopMs).toISOString(),
          title: String(tuple[2] || 'Programa').trim() || 'Programa',
          desc: tuple[3] ? String(tuple[3]).trim() : '',
          isTimestamp: false,
        });
      }
      const deduped = dedupeEPGPrograms(programs);
      if (!deduped.length) return;
      epg['id:' + slug] = deduped;
      const spacedKey = normalizeChannelName(slug.replace(/-/g, ' '));
      if (spacedKey) {
        epg[spacedKey] = deduped;
        const compactKey = spacedKey.replace(/\s+/g, '');
        if (compactKey && compactKey !== spacedKey) {
          epg[compactKey] = deduped;
        }
      }
    });
    return epg;
  }

  // Format 2: Legacy { channel_names, channels } object
  const obj = data as {
    channel_names?: Record<string, string>;
    channels?: Record<string, Array<{ start?: string | number; stop?: string | number; title?: string; desc?: string }>>;
  };

  const names = obj.channel_names && typeof obj.channel_names === 'object' ? obj.channel_names : {};
  const channels = obj.channels && typeof obj.channels === 'object' ? obj.channels : {};

  Object.entries(channels).forEach(([channelId, programs]) => {
    if (!Array.isArray(programs) || !programs.length) return;
    const normalized: EPGProgram[] = dedupeEPGPrograms(
      programs.map((program) => ({
        start: String(program.start || ''),
        stop: String(program.stop || ''),
        title: String(program.title || 'Programa'),
        desc: String(program.desc || ''),
        isTimestamp: false,
      }))
    );

    if (!normalized.length) return;
    epg['id:' + String(channelId)] = normalized;

    const nameKey = normalizeChannelName(names[channelId] || '');
    if (nameKey) {
      if (!epg[nameKey]) epg[nameKey] = [];
      epg[nameKey].push(...normalized);
    }
  });

  Object.keys(epg).forEach((key) => {
    epg[key] = dedupeEPGPrograms(epg[key]);
  });

  return epg;
}

export function resolveChannelEPG(
  channel: MediaItem,
  channelDB: Map<string, ChannelDBRecord>
): { record: ChannelDBRecord | null; candidates: string[]; epgIds: string[] } {
  const chId = String(channel.stream_id ?? channel.series_id ?? channel.id ?? '');
  const chName = String(channel.name || channel.title || '');
  const dbChannel = channelDB.get(chId) || null;
  let record: ChannelDBRecord | null = dbChannel;

  if (!record && chName) {
    const normalized = normalizeChannelName(chName);
    for (const entry of channelDB.values()) {
      if (normalizeChannelName(entry.name) === normalized) {
        record = entry;
        break;
      }
      if (Array.isArray(entry.aliases) && entry.aliases.some((a) => normalizeChannelName(a) === normalized)) {
        record = entry;
        break;
      }
    }
  }

  const aliases = record && Array.isArray(record.aliases) ? record.aliases : [];
  const rawCandidates = [chName, ...aliases].map(normalizeChannelName).filter(Boolean);
  const compactCandidates = rawCandidates.map((c) => c.replace(/\s+/g, '')).filter(Boolean);
  const candidates = [...new Set([...rawCandidates, ...compactCandidates])];
  const epgIds: string[] = [];

  if (channel.epg_slug) {
    epgIds.push(channel.epg_slug);
  }
  if (record) {
    [
      record.epg_id,
      record.xmltv_id,
      ...(Array.isArray(record.epg_ids) ? record.epg_ids : []),
      ...(Array.isArray(record.epg_source_ids) ? record.epg_source_ids : []),
    ].forEach((id) => {
      if (id != null && String(id).trim()) epgIds.push(String(id).trim());
    });
  }
  if (chId) epgIds.push(chId);

  return {
    record,
    candidates,
    epgIds: [...new Set(epgIds)],
  };
}
