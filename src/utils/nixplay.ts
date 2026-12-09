// ---------------------------------------------------------------------------
// SantsTV+ — URLs determinísticas do NixPlay por id do TMDB.
// Igual à prioridade #1 do `/api/stream` do Saimo-Site (functions/api/
// stream.ts: `buscarNoCatalogo`/`testarNixplay`): o endereço do vídeo é
// construído a partir do id do TMDB, sem depender de o shard trazer o
// token `18:`/`19:` — por isso um filme ou episódio que na lista só tem
// fontes http bloqueadas pode existir no NixPlay com o mesmo id.
// As bases são as mesmas do `indice.txt` público do catálogo (bases 18
// para filmes e 19 para séries); nada aqui é credencial do Saimo — o
// utilizador e a senha do caminho (`saimo-vods`/`221097`) fazem parte
// do endereço público das bases, como no próprio `indice.txt`.
// ---------------------------------------------------------------------------

/** Base pública do NixPlay para filmes (base 18 do indice.txt). */
export const NIXPLAY_MOVIE_BASE = 'https://nixplay.lat/movie/saimo-vods/221097/';
/** Base pública do NixPlay para séries (base 19 do indice.txt). */
export const NIXPLAY_SERIES_BASE = 'https://nixplay.lat/series/saimo-vods/221097/';

export type NixplayVersion = 'dub' | 'leg';

/** `https://nixplay.lat/movie/saimo-vods/221097/<tmdbId>.mp4` (+`?lang=leg`). */
export function nixplayMovieUrl(
  tmdbId: string | number,
  versao: NixplayVersion = 'dub'
): string {
  const id = String(tmdbId).trim();
  return `${NIXPLAY_MOVIE_BASE}${id}.mp4${versao === 'leg' ? '?lang=leg' : ''}`;
}

/** `https://nixplay.lat/series/saimo-vods/221097/<tmdbId>/<s>/<e>.mp4`. */
export function nixplaySeriesUrl(
  tmdbId: string | number,
  season: string | number,
  episode: string | number,
  versao: NixplayVersion = 'dub'
): string {
  const id = String(tmdbId).trim();
  const s = String(season).trim();
  const e = String(episode).trim();
  return `${NIXPLAY_SERIES_BASE}${id}/${s}/${e}.mp4${versao === 'leg' ? '?lang=leg' : ''}`;
}

export type NixplayFetch = (
  url: string,
  init?: { headers?: Record<string, string>; redirect?: string }
) => Promise<{
  ok: boolean;
  status: number;
  url?: string;
  headers: { get(name: string): string | null };
}>;

/**
 * Testa se a URL determinística do NixPlay tem vídeo real (igual a
 * `testarNixplay` do Saimo): o NixPlay responde 302 para o R2 quando o
 * vídeo existe, ou 200 com o texto "ERRO: Vídeo não encontrado..." quando
 * não existe. Verdadeiro quando o conteúdo é vídeo (ou o destino final é
 * o R2); falso quando é a página de erro. Falha de rede devolve
 * verdadeiro (fail-open): o player tenta na mesma e o watchdog decide.
 */
export async function probeNixplayUrl(
  url: string,
  fetchImpl: NixplayFetch = globalThis.fetch as NixplayFetch
): Promise<boolean> {
  try {
    const res = await fetchImpl(url, {
      headers: { Range: 'bytes=0-1023', 'User-Agent': 'Mozilla/5.0' },
      redirect: 'follow',
    });
    if (!res.ok) return false;
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (contentType.includes('video/') || contentType.includes('octet-stream')) return true;
    const finalUrl = String((res as { url?: string }).url || url).toLowerCase();
    if (
      finalUrl.includes('.r2.cloudflarestorage.com/') ||
      finalUrl.includes('hubby-dmca.com')
    ) {
      return true;
    }
    return false;
  } catch {
    return true;
  }
}
