// ---------------------------------------------------------------------------
// SantsTV+ — logos em falta no catálogo de canais
// O catalogo.txt não traz `logo:` para 5 canais (verificado no ficheiro
// real em 2026-12-09): 'TNT Sports 2', 'TNT Sports 3', 'TNT Sports 4',
// 'PRIME VIDEO 01' e 'ESTADIO TNT SPORT 02 PPV'. Sem isto, esses canais
// só mostravam o emblema de letras do MediaImage.
//
// Os URLs abaixo são os logos oficiais hospedados no Wikimedia Commons
// (hotlink permitido), verificados com curl em 2026-12-09 (HTTP 200):
//  - TNT Sports: "TNT Sports (2023) alt.svg" — texto quase branco (#f6f6f6)
//    + círculo magenta (#ff28ff), legível sobre o fundo escuro do app.
//    (A versão normal tem o texto em #14232d, invisível no fundo escuro.)
//  - Prime Video: "Prime Video logo (2024).svg" — azul #0779ff.
// Não inventar logos para outros canais: qualquer canal sem `logo:` e sem
// entrada aqui continua com o emblema de letras.
// ---------------------------------------------------------------------------

const TNT_SPORTS_LOGO =
  'https://upload.wikimedia.org/wikipedia/commons/a/a2/TNT_Sports_%282023%29_alt.svg';
const PRIME_VIDEO_LOGO =
  'https://upload.wikimedia.org/wikipedia/commons/9/90/Prime_Video_logo_%282024%29.svg';

function normalizeChannelName(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

const CHANNEL_LOGO_MAP: Record<string, string> = {
  'tnt-sports-2': TNT_SPORTS_LOGO,
  'tnt-sports-3': TNT_SPORTS_LOGO,
  'tnt-sports-4': TNT_SPORTS_LOGO,
  'estadio-tnt-sport-02-ppv': TNT_SPORTS_LOGO,
  'prime-video-01': PRIME_VIDEO_LOGO,
};

/**
 * Logo oficial para um canal que não traz `logo:` no catálogo.
 * Devolve '' quando o canal não está no mapa (não inventar logos).
 * Nota: 'Amazon Prime Video 01' é outro canal e JÁ tem logo no catálogo;
 * o mapa só cobre 'PRIME VIDEO 01'.
 */
export function channelLogoFor(name: string): string {
  return CHANNEL_LOGO_MAP[normalizeChannelName(name)] || '';
}
