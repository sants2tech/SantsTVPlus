# SantsTV+

TV ao vivo, filmes, séries e esportes — interface Dark Neon Experience
(`#080B16` / `#11182A` / `#286BFF` / `#16D9C0` / `#8B5CFF`), com guia EPG,
player HLS com watchdog de arranque e addons Stremio/Kodi adicionados pelo
utilizador. Nome de exibição: **SantsTV+**. Repositório previsto (público):
**sants2tech/SantsTVPlus** (o GitHub não aceita `+` no nome do repositório).

> Origem: export do AI Studio (app
> https://ai.studio/apps/2f69f081-eddb-487a-8a8d-7eb2937e02d2, nome interno
> "KamuflaTV+"). Os exports vieram com ficheiros nucleares a 0 bytes; os
> ficheiros em falta foram reconstruídos localmente a partir do código
> intacto — ver `MANIFEST-v2.md` e os cabeçalhos `RECONSTRUÍDO` no código.

## Correr localmente

```bash
npm install
npm run dev      # servidor Express em http://localhost:3000 (Vite + /api/*)
npm run build    # vite build + ficheiro único SantsTV.html
npm run preview  # serve dist/ (estático, sem /api/*)
npm test         # testes dos utils (tsx --test)
npm run lint     # tsc --noEmit
```

## Fontes de catálogo (só dados reais)

- **SantsTV** (padrão): canais em `https://canais-saimo.pages.dev/`
  (`catalogo.txt`), VOD em `https://filmes-saimo.pages.dev/` (`indice.txt`,
  `categorias.txt`, shards por letra), EPG em `epg.json`. As URLs podem ser
  alteradas em Addons → Listas.
- **EmbedTV** (`/api/embedtv/channels`, `/events`, `/epg_all`) como
  complemento de canais/eventos ao vivo.
- **Fallback local** (13 canais de teste) só quando SantsTV e EmbedTV não
  respondem.
- **Addons**: zero pré-instalados. O utilizador adiciona addons Stremio por
  URL de manifesto e addons Kodi (repositório, addon único, ZIP ou M3U).

## Player e proxy

- Watchdog de arranque (~25 s) em todas as aberturas, incluindo retoma
  automática: pausa sem arranque conta como parado; sem sinal, tenta a
  próxima fonte; sem mais fontes, mostra erro com repetição.
- Fontes **http** tocam dentro da página https através do proxy do servidor
  (`/api/proxy`, que reescreve os segmentos da playlist para URLs https do
  proxy). Não há ecrã de DNS 1.1.1.1 nem ecrã de "página separada".
  Na Vercel o proxy e o EmbedTV são funções serverless em `api/`; localmente
  são rotas do `server.ts` (Express).

## Deploy na Vercel

- `vercel.json`: `npm run build`, output `dist/`, framework Vite.
- As funções `api/proxy.ts`, `api/embedtv/[resource].ts` e
  `api/embedtv/resolve.ts` servem as rotas `/api/*` em produção.
- `SantsTV.html` (ficheiro único, ~1,7 MB) é gerado pelo build em
  `dist/SantsTV.html` e também pode ser descarregado nas Configurações.

## Posters de filmes e séries (`/api/poster`)

Os shards VOD do catálogo não trazem poster nenhum. O site procura o poster
em `/api/poster?title=...&year=...&kind=movie|tv` (função serverless, sem
chave no código):

- **TMDB** (melhor casamento, títulos em português): só quando a variável
  `TMDB_API_KEY` está definida. Na Vercel: projeto → **Settings →
  Environment Variables** → criar `TMDB_API_KEY` com a chave da conta em
  [themoviedb.org](https://www.themoviedb.org/) (gratuita) → **Redeploy**.
  Sem a chave, o site continua a funcionar com as fontes gratuitas abaixo.
- **Filmes sem TMDB:** iTunes Search API (sem chave).
- **Séries sem TMDB:** TVMaze (sem chave).

Só se procura o poster dos itens que estão no ecrã (página atual, carrossel,
detalhe), no máximo 4 pedidos em simultâneo; os resultados ficam em cache
(memória + localStorage, 500). Quando nada casa (título e ano têm de casar),
o cartão de título mantém-se — nunca se mostra um poster errado.

## Logos de canais

O `MediaImage` tenta o URL original (http→https), depois o proxy
`images.weserv.nl` e só depois o emblema de letras. Os 5 canais sem `logo:`
no catálogo (TNT Sports 2/3/4, ESTADIO TNT SPORT 02 PPV, PRIME VIDEO 01)
usam logos oficiais do Wikimedia Commons (ver `src/utils/channelLogos.ts`).

## Atenção antes de publicar (repositório público)

- **`firebase-applet-config.json` veio no export do AI Studio** (projeto
  `excellent-legend-c03js`, com `apiKey` de app web Firebase). Chaves de app
  web Firebase não são segredos de servidor, mas a configuração identifica
  o projeto Firebase do applet — rever/remover ou trocar pelo projeto
  próprio antes de publicar.
- **Não há outras credenciais no repo**: `GEMINI_API_KEY` só existe como
  placeholder em `.env.example`. Não reutilizar chaves TMDB/VOD embutidas
  noutros projetos.
- Ficheiros binários/artefactos fora do snapshot de texto: `favicon.ico`,
  `public/favicon.ico`, `.aistudio/` (screenshots do AI Studio),
  `archive/aistudio/` (HTML único antigo do KamuflaTV, PDF e poster do
  design) — ver o relatório de reconstrução.

## Estrutura

```
src/App.tsx                  shell (navegação, catálogos, auth, player)
src/components/              vistas intactas + PlayerModal/LiveTVGuide/
                             DetailModal/MiniLivePlayer reconstruídos
src/services/streamingApi.ts SantsTV + EmbedTV + addons (reconstruído)
src/utils/santstvParser.ts     parser SantsTV (reconstruído, testes intactos)
src/utils/streamProxy.ts     ajudante http->https (reconstruído)
api/                         funções serverless Vercel (/api/*)
server.ts                    Express p/ dev local (EmbedTV + proxy)
scripts/build-single-html.mjs gera SantsTV.html (ficheiro único)
```
