import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import {
  extractKodiZipArchive,
  isValidPublicHttpUrl,
  normalizeStremioManifestUrl,
  parseKodiXml,
  parseM3UPlaylist,
  parseStremioManifest,
} from './addonManager';

function buildMinimalZip(files: Array<{ name: string; content: string; compress?: boolean }>): Uint8Array {
  const localChunks: Buffer[] = [];
  const centralChunks: Buffer[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBuf = Buffer.from(file.name, 'utf8');
    const rawBuf = Buffer.from(file.content, 'utf8');
    const useDeflate = Boolean(file.compress);
    const dataBuf = useDeflate ? zlib.deflateRawSync(rawBuf) : rawBuf;
    const method = useDeflate ? 8 : 0;

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt32LE(0, 14);
    localHeader.writeUInt32LE(dataBuf.length, 18);
    localHeader.writeUInt32LE(rawBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt32LE(0, 16);
    centralHeader.writeUInt32LE(dataBuf.length, 20);
    centralHeader.writeUInt32LE(rawBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt32LE(offset, 42);

    localChunks.push(localHeader, nameBuf, dataBuf);
    centralChunks.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + dataBuf.length;
  }

  const centralSize = centralChunks.reduce((acc, b) => acc + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);

  return new Uint8Array(Buffer.concat([...localChunks, ...centralChunks, eocd]));
}

test('isValidPublicHttpUrl rejects loopback and private IP ranges', () => {
  assert.equal(isValidPublicHttpUrl('https://v3-cinemeta.strem.io/manifest.json'), true);
  assert.equal(isValidPublicHttpUrl('http://127.0.0.1:8080/manifest.json'), false);
  assert.equal(isValidPublicHttpUrl('http://192.168.1.10/addons.xml'), false);
  assert.equal(isValidPublicHttpUrl('http://10.0.0.5/list.m3u'), false);
  assert.equal(isValidPublicHttpUrl('http://localhost:3000/test'), false);
  assert.equal(isValidPublicHttpUrl('file:///etc/passwd'), false);
});

test('normalizeStremioManifestUrl handles stremio:// scheme and missing manifest.json', () => {
  const fromScheme = normalizeStremioManifestUrl('stremio://v3-cinemeta.strem.io/manifest.json');
  assert.equal(fromScheme.manifestUrl, 'https://v3-cinemeta.strem.io/manifest.json');
  assert.equal(fromScheme.baseUrl, 'https://v3-cinemeta.strem.io');

  const fromRoot = normalizeStremioManifestUrl('https://torrentio.strem.fun');
  assert.equal(fromRoot.manifestUrl, 'https://torrentio.strem.fun/manifest.json');
  assert.equal(fromRoot.baseUrl, 'https://torrentio.strem.fun');
});

test('parseStremioManifest normalizes object and string resources and catalogs', () => {
  const cfg = parseStremioManifest(
    {
      id: 'com.test.addon',
      name: 'Test Addon',
      version: '2.1.0',
      description: 'Addon de filmes',
      resources: ['catalog', { name: 'stream', types: ['movie'] }],
      types: ['movie', 'series'],
      catalogs: [{ type: 'movie', id: 'top', name: 'Populares' }],
    },
    'https://addon.test/manifest.json'
  );
  assert.equal(cfg.id, 'com.test.addon');
  assert.deepEqual(cfg.resources, ['catalog', 'stream']);
  assert.equal(cfg.catalogs.length, 1);
  assert.equal(cfg.baseUrl, 'https://addon.test');
});

test('parseKodiXml parses both single addon.xml and repository addons.xml', () => {
  const single = parseKodiXml(`
    <addon id="plugin.video.sants" name="Sants Kodi IPTV" version="1.2.3" provider-name="SantsTV">
      <extension point="xbmc.python.pluginsource" library="default.py" />
      <extension point="xbmc.addon.metadata">
        <summary>Canais e VOD no Kodi</summary>
        <description>Playlist integrada</description>
      </extension>
    </addon>
  `);
  assert.equal(single.kind, 'single');
  assert.equal(single.addons[0].id, 'plugin.video.sants');
  assert.equal(single.addons[0].providerName, 'SantsTV');
  assert.deepEqual(single.addons[0].extensionPoints, ['xbmc.python.pluginsource', 'xbmc.addon.metadata']);

  const repo = parseKodiXml(`
    <addons>
      <addon id="plugin.video.one" name="Repo Addon 1" version="1.0.0" provider-name="Dev1">
        <extension point="xbmc.python.pluginsource" />
      </addon>
      <addon id="plugin.video.two" name="Repo Addon 2" version="2.0.0" provider-name="Dev2">
        <extension point="xbmc.addon.metadata" />
      </addon>
    </addons>
  `);
  assert.equal(repo.kind, 'repository');
  assert.equal(repo.addons.length, 2);
});

test('parseM3UPlaylist separates live channels and VOD movies', () => {
  const m3u = `
#EXTM3U
#EXTINF:-1 tvg-id="espn" tvg-logo="https://img.test/espn.png" group-title="Esportes",ESPN Brasil
https://live.test/espn/index.m3u8
#EXTINF:-1 group-title="Filmes",Matrix (1999)
https://vod.test/matrix.mp4
`;
  const parsed = parseM3UPlaylist(m3u, 'Meu Kodi', 'plugin.video.meu');
  assert.equal(parsed.channels.length, 1);
  assert.equal(parsed.channels[0].name, 'ESPN Brasil');
  assert.equal(parsed.channels[0].epg_slug, 'espn');
  assert.equal(parsed.movies.length, 1);
  assert.equal(parsed.movies[0].name, 'Matrix (1999)');
});

test('extractKodiZipArchive extracts addon.xml and embedded M3U from deflated zip', async () => {
  const zipBytes = buildMinimalZip([
    {
      name: 'plugin.video.demo/addon.xml',
      content: '<addon id="plugin.video.demo" name="Demo Zip Addon" version="3.0.1" provider-name="DemoDev"><extension point="xbmc.python.pluginsource"/></addon>',
      compress: true,
    },
    {
      name: 'plugin.video.demo/playlist.m3u',
      content: '#EXTM3U\n#EXTINF:-1,Canal Zip\nhttps://live.test/zip.m3u8\n',
      compress: true,
    },
  ]);

  const extracted = await extractKodiZipArchive(zipBytes, (b) => new Uint8Array(zlib.inflateRawSync(b)));
  assert.ok(extracted.addonXml?.includes('plugin.video.demo'));
  assert.ok(extracted.playlistText?.includes('Canal Zip'));
});
