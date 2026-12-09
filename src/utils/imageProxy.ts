// ---------------------------------------------------------------------------
// SantsTV+ — ajudantes de URL de imagem (logos/capas)
// - upgradeImageUrlToHttps: evita mixed-content (http:// numa página https).
// - buildWeservUrl: reencaminha uma imagem pelo proxy images.weserv.nl —
//   usado pelo MediaImage como segunda tentativa quando o host original
//   bloqueia hotlinking ou falha; só depois disso se mostra o fallback.
// ---------------------------------------------------------------------------

/** http:// -> https:// (restantes URLs passam tal como estão). */
export function upgradeImageUrlToHttps(raw: string): string {
  const url = String(raw || '').trim();
  if (/^http:\/\//i.test(url)) return `https://${url.slice('http://'.length)}`;
  return url;
}

/**
 * URL do proxy weserv para uma imagem. O weserv espera o URL sem esquema
 * (ex.: images.weserv.nl/?url=exemplo.com/logo.png).
 */
export function buildWeservUrl(raw: string): string {
  const noScheme = String(raw || '')
    .trim()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//i, '');
  return `https://images.weserv.nl/?url=${encodeURIComponent(noScheme)}`;
}
