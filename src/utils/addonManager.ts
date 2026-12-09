import type {
  Category,
  KodiAddonConfig,
  KodiRepoAddonEntry,
  MediaItem,
  StremioAddonConfig,
  StremioCatalogDescriptor,
} from '../types/media';

const PRIVATE_HOST_REGEX =
  /^(localhost|0\.0\.0\.0|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+|169\.254\.\d+\.\d+|::1|\[::1\]|.*\.local)$/i;

export function isValidPublicHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (!host || PRIVATE_HOST_REGEX.test(host)) return false;
    return true;
  } catch {
    return false;
  }
}

export function normalizeStremioManifestUrl(rawInput: string): {
  manifestUrl: string;
  baseUrl: string;
} {
  let trimmed = String(rawInput || '').trim();
  if (!trimmed) {
    throw new Error('Informe a URL do addon Stremio.');
  }
  if (trimmed.startsWith('stremio://')) {
    trimmed = 'https://' + trimmed.slice('stremio://'.length);
  } else if (!/^https?:\/\//i.test(trimmed)) {
    trimmed = 'https://' + trimmed;
  }

  const parsed = new URL(trimmed);
  if (!isValidPublicHttpUrl(parsed.toString())) {
    throw new Error('URL inválida ou endereço privado não permitido.');
  }

  let pathname = parsed.pathname.replace(/\/+$/, '');
  if (!pathname.endsWith('/manifest.json')) {
    pathname = `${pathname}/manifest.json`;
  }
  parsed.pathname = pathname;
  parsed.search = '';
  parsed.hash = '';

  const manifestUrl = parsed.toString();
  const baseUrl = manifestUrl.replace(/\/manifest\.json$/i, '');
  return { manifestUrl, baseUrl };
}

export function parseStremioManifest(
  rawData: unknown,
  manifestUrl: string
): Omit<StremioAddonConfig, 'enabled' | 'addedAt'> {
  if (!rawData || typeof rawData !== 'object') {
    throw new Error('Manifesto Stremio inválido.');
  }
  const obj = rawData as Record<string, unknown>;
  const id = String(obj.id || '').trim();
  const name = String(obj.name || '').trim();
  if (!id || !name) {
    throw new Error('Manifesto Stremio sem id ou nome.');
  }

  const version = String(obj.version || '1.0.0').trim();
  const description = obj.description ? String(obj.description).trim() : '';
  const logo = obj.logo && typeof obj.logo === 'string' && /^https?:\/\//i.test(obj.logo) ? obj.logo : '';

  const types = Array.isArray(obj.types)
    ? obj.types.map((t) => String(t).trim()).filter(Boolean)
    : [];

  const resources = Array.isArray(obj.resources)
    ? obj.resources
        .map((r) => {
          if (typeof r === 'string') return r.trim();
          if (r && typeof r === 'object' && 'name' in r) return String((r as { name: unknown }).name).trim();
          return '';
        })
        .filter(Boolean)
    : [];

  const catalogs: StremioCatalogDescriptor[] = Array.isArray(obj.catalogs)
    ? obj.catalogs
        .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
        .map((c) => ({
          type: String(c.type || '').trim(),
          id: String(c.id || '').trim(),
          name: c.name ? String(c.name).trim() : undefined,
          extra: Array.isArray(c.extra)
            ? (c.extra as StremioCatalogDescriptor['extra'])
            : undefined,
        }))
        .filter((c) => Boolean(c.type && c.id))
    : [];

  return {
    id,
    name,
    version,
    description,
    logo,
    manifestUrl,
    baseUrl: manifestUrl.replace(/\/manifest\.json$/i, ''),
    types,
    resources,
    catalogs,
  };
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .trim();
}

function parseXmlAttributes(attrText: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const regex = /([a-zA-Z0-9_:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(attrText)) !== null) {
    attrs[m[1]] = decodeXmlEntities(m[2] ?? m[3] ?? '');
  }
  return attrs;
}

function extractFirstTagText(block: string, tagName: string): string {
  const regex = new RegExp(`<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const match = block.match(regex);
  if (!match) return '';
  return decodeXmlEntities(match[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1'));
}

function parseSingleKodiAddonBlock(
  attrsText: string,
  innerXml: string
): KodiRepoAddonEntry | null {
  const attrs = parseXmlAttributes(attrsText);
  const id = attrs.id || '';
  const name = attrs.name || id;
  if (!id) return null;

  const version = attrs.version || '1.0.0';
  const providerName = attrs['provider-name'] || '';

  const extPoints: string[] = [];
  const extRegex = /<extension\s+([^>]+)>/gi;
  let extMatch: RegExpExecArray | null;
  while ((extMatch = extRegex.exec(innerXml)) !== null) {
    const extAttrs = parseXmlAttributes(extMatch[1]);
    if (extAttrs.point) extPoints.push(extAttrs.point);
  }

  const summary =
    extractFirstTagText(innerXml, 'summary') ||
    extractFirstTagText(innerXml, 'description');
  const description = extractFirstTagText(innerXml, 'description') || summary;
  const iconText = extractFirstTagText(innerXml, 'icon');

  return {
    id,
    name,
    version,
    providerName,
    summary,
    description,
    iconUrl: /^https?:\/\//i.test(iconText) ? iconText : undefined,
    extensionPoints: [...new Set(extPoints)],
  };
}

export function parseKodiXml(xmlText: string): {
  kind: 'single' | 'repository';
  addons: KodiRepoAddonEntry[];
} {
  const text = String(xmlText || '');
  const addonRegex = /<addon\s+([^>]+)>([\s\S]*?)<\/addon>/gi;
  const addons: KodiRepoAddonEntry[] = [];
  let match: RegExpExecArray | null;

  while ((match = addonRegex.exec(text)) !== null) {
    const parsed = parseSingleKodiAddonBlock(match[1], match[2]);
    if (parsed) addons.push(parsed);
  }

  if (!addons.length) {
    throw new Error('XML inválido: nenhuma tag <addon id="..."> encontrada.');
  }

  const isRepo = /<addons[\s>]/i.test(text) || addons.length > 1;
  return {
    kind: isRepo ? 'repository' : 'single',
    addons,
  };
}

export function parseM3UPlaylist(
  m3uText: string,
  addonName: string,
  addonId: string
): {
  channelsCategories: Category[];
  channels: MediaItem[];
  vodCategories: Category[];
  movies: MediaItem[];
} {
  const lines = String(m3uText || '').split(/\r?\n/);
  const channels: MediaItem[] = [];
  const movies: MediaItem[] = [];
  const chCatMap = new Map<string, Category>();
  const vodCatMap = new Map<string, Category>();

  let pendingMeta: {
    name: string;
    logo: string;
    group: string;
    tvgId: string;
  } | null = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line === '#EXTM3U') continue;

    if (line.startsWith('#EXTINF:')) {
      const logoMatch = line.match(/tvg-logo="([^"]*)"/i);
      const groupMatch = line.match(/group-title="([^"]*)"/i);
      const idMatch = line.match(/tvg-id="([^"]*)"/i);
      const commaIdx = line.lastIndexOf(',');
      const rawName = commaIdx >= 0 ? line.slice(commaIdx + 1).trim() : '';

      pendingMeta = {
        name: rawName || `Canal ${channels.length + movies.length + 1}`,
        logo: logoMatch?.[1] || '',
        group: groupMatch?.[1] || addonName,
        tvgId: idMatch?.[1] || '',
      };
      continue;
    }

    if (line.startsWith('#')) continue;

    if (/^https?:\/\//i.test(line)) {
      const meta = pendingMeta || {
        name: `${addonName} #${channels.length + 1}`,
        logo: '',
        group: addonName,
        tvgId: '',
      };
      pendingMeta = null;

      const isVod =
        /\.(mp4|mkv|avi|mov|webm)(?:\?|$)/i.test(line) ||
        /\/movie\/|filmes?|vod/i.test(`${meta.group} ${line}`);

      if (isVod) {
        const catName = meta.group || addonName;
        let cat = vodCatMap.get(catName.toLowerCase());
        if (!cat) {
          cat = {
            category_id: `kodi-${addonId}-vod-${vodCatMap.size + 1}`,
            category_name: `${addonName} · ${catName}`,
            parent_id: 0,
          };
          vodCatMap.set(catName.toLowerCase(), cat);
        }
        movies.push({
          stream_id: `kodi:${addonId}:mv:${movies.length + 1}`,
          name: meta.name,
          stream_icon: meta.logo,
          stream_url: line,
          santstv_sources: [{ url: line, label: `Kodi · ${addonName}`, kind: 'video' }],
          category_id: cat.category_id,
          category_name: cat.category_name,
          addon_id: addonId,
          addon_name: addonName,
          container_extension: 'mp4',
          _view: 'filmes',
        });
      } else {
        const catName = meta.group || addonName;
        let cat = chCatMap.get(catName.toLowerCase());
        if (!cat) {
          cat = {
            category_id: `kodi-${addonId}-ch-${chCatMap.size + 1}`,
            category_name: `${addonName} · ${catName}`,
            parent_id: 0,
          };
          chCatMap.set(catName.toLowerCase(), cat);
        }
        channels.push({
          stream_id: `kodi:${addonId}:ch:${channels.length + 1}`,
          channel_number: 800 + channels.length + 1,
          name: meta.name,
          stream_type: 'live',
          stream_icon: meta.logo,
          stream_url: line,
          santstv_sources: [{ url: line, label: `Kodi · ${addonName}`, kind: 'video' }],
          category_id: cat.category_id,
          category_name: cat.category_name,
          epg_slug: meta.tvgId || undefined,
          addon_id: addonId,
          addon_name: addonName,
          _view: 'canais',
        });
      }
    }
  }

  return {
    channelsCategories: Array.from(chCatMap.values()),
    channels,
    vodCategories: Array.from(vodCatMap.values()),
    movies,
  };
}

export interface ExtractedKodiZip {
  addonXml: string | null;
  playlistText: string | null;
  files: string[];
}

export async function extractKodiZipArchive(
  buffer: ArrayBuffer | Uint8Array,
  inflateRawFn?: (bytes: Uint8Array) => Promise<Uint8Array> | Uint8Array
): Promise<ExtractedKodiZip> {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // Locate End of Central Directory (EOCD: 0x06054b50)
  let eocdOffset = -1;
  const minOffset = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('Arquivo .zip inválido (assinatura ZIP ausente).');
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  const decoder = new TextDecoder('utf-8');

  let addonXml: string | null = null;
  let playlistText: string | null = null;
  const files: string[] = [];

  const decompressEntry = async (method: number, compBytes: Uint8Array): Promise<Uint8Array> => {
    if (method === 0) return compBytes;
    if (method === 8) {
      if (inflateRawFn) {
        return await inflateRawFn(compBytes);
      }
      if (typeof DecompressionStream !== 'undefined') {
        const ds = new DecompressionStream('deflate-raw');
        const writer = ds.writable.getWriter();
        const safeCopy = new Uint8Array(compBytes);
        await writer.write(safeCopy);
        await writer.close();
        const decompressed = await new Response(ds.readable).arrayBuffer();
        return new Uint8Array(decompressed);
      }
    }
    throw new Error(`Método de compressão ZIP não suportado (${method}).`);
  };

  let ptr = cdOffset;
  for (let i = 0; i < totalEntries && ptr + 46 <= bytes.length; i++) {
    if (view.getUint32(ptr, true) !== 0x02014b50) break;

    const method = view.getUint16(ptr + 10, true);
    const compSize = view.getUint32(ptr + 20, true);
    const nameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localHeaderOffset = view.getUint32(ptr + 42, true);

    const fileName = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
    ptr += 46 + nameLen + extraLen + commentLen;
    files.push(fileName);

    const isAddonXml = /(?:^|\/)addon\.xml$/i.test(fileName);
    const isPlaylist = /\.(m3u8?|txt)$/i.test(fileName) && !/changelog|license|readme/i.test(fileName);
    if (!isAddonXml && !isPlaylist) continue;

    if (localHeaderOffset + 30 > bytes.length || view.getUint32(localHeaderOffset, true) !== 0x04034b50) {
      continue;
    }
    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const compBytes = bytes.subarray(dataStart, dataStart + compSize);
    const rawContent = decoder.decode(await decompressEntry(method, compBytes));

    if (isAddonXml && !addonXml) {
      addonXml = rawContent;
    } else if (isPlaylist && !playlistText && /#EXTM3U/i.test(rawContent)) {
      playlistText = rawContent;
    }
  }

  return { addonXml, playlistText, files };
}

export function buildKodiAddonFromRepoEntry(
  entry: KodiRepoAddonEntry,
  sourceUrl?: string
): KodiAddonConfig {
  return {
    id: entry.id,
    name: entry.name,
    version: entry.version,
    providerName: entry.providerName,
    summary: entry.summary,
    description: entry.description,
    sourceKind: sourceUrl ? 'url' : 'xml',
    sourceUrl,
    extensionPoints: entry.extensionPoints,
    enabled: true,
    addedAt: Date.now(),
  };
}
