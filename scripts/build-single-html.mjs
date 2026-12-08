import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');
const distAssetsDir = path.join(distDir, 'assets');
const publicDir = path.join(rootDir, 'public');

function findCompiledCss() {
  if (!fs.existsSync(distAssetsDir)) {
    return [];
  }
  return fs
    .readdirSync(distAssetsDir)
    .filter((file) => file.endsWith('.css'))
    .sort()
    .map((file) => fs.readFileSync(path.join(distAssetsDir, file), 'utf8'));
}

async function fetchFallbackResource(url) {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Accept: 'application/json, text/plain, */*',
        Referer: 'https://embedtv.cc/',
      },
    });
    clearTimeout(timeout);
    if (!res.ok) return null;
    const text = await res.text();
    const trimmed = text.trim();
    if (!trimmed || trimmed.startsWith('<')) return null;
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
}

let cssChunks = findCompiledCss();
if (!cssChunks.length) {
  execFileSync('npx', ['vite', 'build'], { cwd: rootDir, stdio: 'inherit' });
  cssChunks = findCompiledCss();
}

if (!cssChunks.length) {
  throw new Error('Nenhum CSS compilado encontrado em dist/assets/*.css');
}

const combinedCss = cssChunks.join('\n').replace(/<\/style/gi, '<\\/style');

const result = await esbuild.build({
  entryPoints: [path.join(rootDir, 'src', 'main.tsx')],
  bundle: true,
  write: false,
  format: 'iife',
  minify: true,
  platform: 'browser',
  // Alvo moderno: o alvo antigo ['es2020','chrome87','safari14'] fazia o
  // esbuild falhar com 673 erros ("Transforming destructuring ... is not
  // supported yet") nas dependências atuais (firebase 13 / hls.js), que
  // usam sintaxe que o esbuild não consegue rebaixar para safari14.
  // O bundle do Vite já só corre em navegadores/TVs modernos.
  target: ['es2022', 'chrome100', 'safari16'],
  jsx: 'automatic',
  define: {
    'import.meta.env.DEV': 'false',
    'import.meta.env.PROD': 'true',
    'import.meta.env.MODE': '"production"',
    'process.env.NODE_ENV': '"production"',
  },
  plugins: [
    {
      name: 'ignore-css-imports',
      setup(build) {
        build.onResolve({ filter: /\.css$/ }, () => ({
          path: 'ignored.css',
          namespace: 'ignore-css',
        }));
        build.onLoad({ filter: /.*/, namespace: 'ignore-css' }, () => ({
          contents: '',
          loader: 'js',
        }));
      },
    },
  ],
});

if (!result.outputFiles || !result.outputFiles.length) {
  throw new Error('esbuild não gerou arquivo de saída JavaScript');
}

const [fallbackChannels, fallbackEvents] = await Promise.all([
  fetchFallbackResource('https://embedtv.cc/api/channels'),
  fetchFallbackResource('https://embedtv.cc/api/events'),
]);

const fallbackObj = {};
if (fallbackChannels) fallbackObj.channels = fallbackChannels;
if (fallbackEvents) fallbackObj.events = fallbackEvents;

const fallbackScript =
  Object.keys(fallbackObj).length > 0
    ? `<script>window.__KAMUFLA_EMBEDTV_FALLBACK__=${JSON.stringify(fallbackObj).replace(/<\/script/gi, '<\\/script')};</script>`
    : '';

const bridgeDefaultUrl =
  process.env.KAMUFLA_AUTH_BRIDGE_URL ||
  'https://ais-pre-etcpr3id7sudduy4jvhm6j-691908371366.us-east1.run.app';
const bridgeScript = `<script>window.__KAMUFLA_AUTH_BRIDGE_URL__=${JSON.stringify(bridgeDefaultUrl)};</script>`;

const bundledJs = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');

const html = `<!doctype html>
<html lang="pt-BR" class="dark">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="theme-color" content="#080B16" />
    <title>SantsTV · Dark Neon Experience</title>
    <meta name="description" content="SantsTV — TV ao vivo estilo TiviMate, filmes, séries e esportes em Dark Neon." />
    <meta property="og:title" content="SantsTV · Dark Neon Experience" />
    <meta property="og:description" content="SantsTV — TV ao vivo estilo TiviMate, filmes, séries e esportes em Dark Neon." />
    <meta property="og:type" content="website" />
    <meta name="twitter:card" content="summary_large_image" />
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link href="https://fonts.googleapis.com/css2?family=DM+Sans:ital,opsz,wght@0,9..40,400..700;1,9..40,400..700&family=Plus+Jakarta+Sans:wght@500;600;700;800&display=swap" rel="stylesheet" />
    <style>${combinedCss}</style>
  </head>
  <body class="bg-[#080B16] text-[#F4F7FF] antialiased selection:bg-[#286BFF] selection:text-white overflow-hidden">
    <div id="root"></div>
    ${bridgeScript}
    ${fallbackScript}
    <script>${bundledJs}</script>
  </body>
</html>
`;

fs.mkdirSync(publicDir, { recursive: true });
fs.mkdirSync(distDir, { recursive: true });

const targets = [
  path.join(rootDir, 'SantsTV.html'),
  path.join(publicDir, 'SantsTV.html'),
  path.join(distDir, 'SantsTV.html'),
];

for (const target of targets) {
  fs.writeFileSync(target, html, 'utf8');
}

const kb = (Buffer.byteLength(html, 'utf8') / 1024).toFixed(1);
console.log(`SantsTV.html gerado com sucesso (${kb} KB) em:\n- ${targets.join('\n- ')}`);
