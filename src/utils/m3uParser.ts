// ---------------------------------------------------------------------------
// SantsTV+ — parser de lista m3u (Fonte da lista › Lista m3u)
// Formato: `#EXTINF:-1 tvg-id=".." tvg-name=".." tvg-logo=".." group-title="..",
// Nome do canal` seguido da URL na linha seguinte. Diretivas como
// #EXTVLCOPT são ignoradas; entradas sem URL são descartadas. Uma lista
// m3u só traz canais ao vivo (sem VOD nem EPG, salvo o que a própria
// lista trouxer em group-title/tvg-id).
// ---------------------------------------------------------------------------

import type { Category, MediaItem } from '../types/media';
import { slugifyName } from './santstvParser';

export interface M3uParseResult {
  channels: MediaItem[];
  categories: Category[];
}

function attrValue(line: string, attr: string): string {
  const match = line.match(new RegExp(`${attr}="([^"]*)"`, 'i'));
  return match ? match[1].trim() : '';
}

export function parseM3uList(m3uText: string, sourceName = 'Lista M3U'): M3uParseResult {
  const lines = String(m3uText || '').split(/\r?\n/);
  const channels: MediaItem[] = [];
  const catMap = new Map<string, Category>();

  const categoryFor = (group: string): Category => {
    const name = group || sourceName;
    const key = name.toLowerCase();
    let cat = catMap.get(key);
    if (!cat) {
      cat = {
        category_id: `m3u-${slugifyName(name) || 'geral'}`,
        category_name: name,
        parent_id: 0,
      };
      catMap.set(key, cat);
    }
    return cat;
  };

  let pending: { name: string; logo: string; group: string; tvgId: string } | null = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line === '#EXTM3U') continue;

    if (line.startsWith('#EXTINF:')) {
      const commaIdx = line.lastIndexOf(',');
      const afterComma = commaIdx >= 0 ? line.slice(commaIdx + 1).trim() : '';
      pending = {
        name: afterComma || attrValue(line, 'tvg-name') || '',
        logo: attrValue(line, 'tvg-logo'),
        group: attrValue(line, 'group-title'),
        tvgId: attrValue(line, 'tvg-id'),
      };
      continue;
    }

    // Qualquer outra diretiva (#EXTVLCOPT, #EXTGRP, ...) é ignorada sem
    // descartar o #EXTINF pendente.
    if (line.startsWith('#')) continue;

    if (!/^https?:\/\//i.test(line)) {
      // Linha sem URL: descarta a entrada pendente.
      pending = null;
      continue;
    }

    const meta = pending || { name: '', logo: '', group: '', tvgId: '' };
    pending = null;
    const cat = categoryFor(meta.group);
    const n = channels.length + 1;
    channels.push({
      stream_id: `m3u:ch:${n}`,
      name: meta.name || `Canal ${n}`,
      stream_type: 'live',
      stream_icon: meta.logo || undefined,
      stream_url: line,
      santstv_sources: [{ url: line, label: 'Lista M3U', kind: 'video' }],
      category_id: cat.category_id,
      category_name: cat.category_name,
      epg_slug: meta.tvgId || undefined,
      _view: 'canais',
      _srcType: 'tv',
      _srcId: `m3u:ch:${n}`,
    });
  }

  return { channels, categories: [...catMap.values()] };
}
