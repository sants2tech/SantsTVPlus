import React, { useRef, useState } from 'react';
import {
  Blocks,
  Check,
  Link2,
  PackagePlus,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  Tv,
  Upload,
} from 'lucide-react';
import type {
  KodiAddonConfig,
  KodiRepoAddonEntry,
  ListSourcesConfig,
  StremioAddonConfig,
} from '../types/media';
import {
  buildKodiAddonFromRepoEntry,
  extractKodiZipArchive,
  isValidPublicHttpUrl,
  parseKodiXml,
  parseM3UPlaylist,
} from '../utils/addonManager';
import {
  inspectKodiSourceUrl,
  validateAndFetchStremioAddon,
} from '../services/streamingApi';
import { DEFAULT_SANTSTV_CHANNELS_URL, DEFAULT_SANTSTV_VOD_URL } from '../utils/santstvParser';

interface AddonsViewProps {
  listSources: ListSourcesConfig;
  stremioAddons: StremioAddonConfig[];
  kodiAddons: KodiAddonConfig[];
  stats: {
    channelsCount: number;
    moviesCount: number;
    seriesCount: number;
  };
  onSaveListSources: (cfg: ListSourcesConfig) => void;
  onAddStremioAddon: (addon: StremioAddonConfig) => void;
  onToggleStremioAddon: (id: string) => void;
  onRemoveStremioAddon: (id: string) => void;
  onAddKodiAddon: (addon: KodiAddonConfig) => void;
  onUpdateKodiPlaylistUrl: (id: string, playlistUrl: string) => void;
  onToggleKodiAddon: (id: string) => void;
  onRemoveKodiAddon: (id: string) => void;
}

type AddonTab = 'listas' | 'stremio' | 'kodi';

export const AddonsView: React.FC<AddonsViewProps> = ({
  listSources,
  stremioAddons,
  kodiAddons,
  stats,
  onSaveListSources,
  onAddStremioAddon,
  onToggleStremioAddon,
  onRemoveStremioAddon,
  onAddKodiAddon,
  onUpdateKodiPlaylistUrl,
  onToggleKodiAddon,
  onRemoveKodiAddon,
}) => {
  const [activeTab, setActiveTab] = useState<AddonTab>('listas');

  // Listas SantsTV state
  const [channelsUrlInput, setChannelsUrlInput] = useState(listSources.channelsUrl);
  const [vodUrlInput, setVodUrlInput] = useState(listSources.vodUrl);

  // Stremio state
  const [stremioInput, setStremioInput] = useState('');
  const [stremioLoading, setStremioLoading] = useState(false);

  // Kodi state
  const [kodiUrlInput, setKodiUrlInput] = useState('');
  const [kodiLoading, setKodiLoading] = useState(false);
  const [repoPreview, setRepoPreview] = useState<{
    sourceUrl: string;
    entries: KodiRepoAddonEntry[];
  } | null>(null);
  const [editingKodiFeedId, setEditingKodiFeedId] = useState<string | null>(null);
  const [kodiFeedDraft, setKodiFeedDraft] = useState('');
  const kodiFileInputRef = useRef<HTMLInputElement>(null);

  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const handleSaveLists = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidPublicHttpUrl(channelsUrlInput) || !isValidPublicHttpUrl(vodUrlInput)) {
      setFeedback({ type: 'err', text: 'Informe URLs públicas http:// ou https:// válidas.' });
      return;
    }
    onSaveListSources({
      channelsUrl: channelsUrlInput.trim(),
      vodUrl: vodUrlInput.trim(),
    });
    setFeedback({ type: 'ok', text: 'Fontes SantsTV atualizadas e recarregando catálogo.' });
  };

  const handleResetLists = () => {
    setChannelsUrlInput(DEFAULT_SANTSTV_CHANNELS_URL);
    setVodUrlInput(DEFAULT_SANTSTV_VOD_URL);
    onSaveListSources({
      channelsUrl: DEFAULT_SANTSTV_CHANNELS_URL,
      vodUrl: DEFAULT_SANTSTV_VOD_URL,
    });
    setFeedback({ type: 'ok', text: 'Fontes padrão SantsTV restauradas.' });
  };

  const handleInstallStremio = async (rawUrl: string) => {
    setFeedback(null);
    setStremioLoading(true);
    try {
      const cfg = await validateAndFetchStremioAddon(rawUrl);
      onAddStremioAddon(cfg);
      setStremioInput('');
      setFeedback({
        type: 'ok',
        text: `Addon Stremio "${cfg.name}" (v${cfg.version}) instalado e ativado.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Não foi possível validar o manifesto Stremio.',
      });
    } finally {
      setStremioLoading(false);
    }
  };

  const handleInstallKodiUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setKodiLoading(true);
    setRepoPreview(null);
    try {
      const result = await inspectKodiSourceUrl(kodiUrlInput);
      if (result.kind === 'repository') {
        setRepoPreview({ sourceUrl: result.sourceUrl, entries: result.entries });
        setFeedback({
          type: 'ok',
          text: `Repositório Kodi carregado com ${result.entries.length} addons. Escolha abaixo para instalar.`,
        });
      } else {
        onAddKodiAddon(result.addon);
        setKodiUrlInput('');
        setFeedback({
          type: 'ok',
          text: `Addon Kodi "${result.addon.name}" instalado com sucesso.`,
        });
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Falha ao importar URL Kodi.',
      });
    } finally {
      setKodiLoading(false);
    }
  };

  const handleKodiFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setFeedback(null);
    setKodiLoading(true);
    try {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.zip')) {
        const buffer = await file.arrayBuffer();
        const extracted = await extractKodiZipArchive(buffer);
        let parsedEntry: KodiRepoAddonEntry | null = null;
        if (extracted.addonXml) {
          parsedEntry = parseKodiXml(extracted.addonXml).addons[0] || null;
        }
        const m3uStats = extracted.playlistText
          ? parseM3UPlaylist(extracted.playlistText, parsedEntry?.name || file.name, parsedEntry?.id || file.name)
          : null;
        const count = (m3uStats?.channels.length || 0) + (m3uStats?.movies.length || 0);

        const addon: KodiAddonConfig = {
          id: parsedEntry?.id || `kodi.zip.${Date.now()}`,
          name: parsedEntry?.name || file.name.replace(/\.zip$/i, ''),
          version: parsedEntry?.version || '1.0.0',
          providerName: parsedEntry?.providerName || 'Arquivo ZIP',
          summary: parsedEntry?.summary || (count ? `${count} itens M3U extraídos do pacote` : 'Pacote Kodi ZIP'),
          description: parsedEntry?.description,
          sourceKind: 'zip',
          embeddedPlaylist: extracted.playlistText || undefined,
          extensionPoints: parsedEntry?.extensionPoints || ['xbmc.addon'],
          channelsCount: count,
          enabled: true,
          addedAt: Date.now(),
        };
        onAddKodiAddon(addon);
        setFeedback({
          type: 'ok',
          text: `Pacote ZIP "${addon.name}" instalado${count ? ` (${count} streams extraídos)` : ''}.`,
        });
      } else if (lower.endsWith('.xml')) {
        const text = await file.text();
        const parsed = parseKodiXml(text);
        if (parsed.kind === 'repository') {
          setRepoPreview({ sourceUrl: '', entries: parsed.addons });
          setFeedback({
            type: 'ok',
            text: `XML de repositório com ${parsed.addons.length} addons pronto para instalação.`,
          });
        } else {
          const addon = buildKodiAddonFromRepoEntry(parsed.addons[0]);
          onAddKodiAddon(addon);
          setFeedback({ type: 'ok', text: `Addon Kodi "${addon.name}" instalado via XML.` });
        }
      } else {
        const text = await file.text();
        const addonName = file.name.replace(/\.(m3u8?|txt)$/i, '');
        const addonId = `kodi.m3u.${Date.now()}`;
        const parsed = parseM3UPlaylist(text, addonName, addonId);
        const total = parsed.channels.length + parsed.movies.length;
        if (!total) {
          throw new Error('O arquivo selecionado não contém streams válidos.');
        }
        onAddKodiAddon({
          id: addonId,
          name: addonName,
          version: '1.0.0',
          providerName: 'Playlist local',
          summary: `${parsed.channels.length} canais e ${parsed.movies.length} VODs`,
          sourceKind: 'm3u',
          embeddedPlaylist: text,
          extensionPoints: ['xbmc.pvrclient', 'iptv.m3u'],
          channelsCount: total,
          enabled: true,
          addedAt: Date.now(),
        });
        setFeedback({ type: 'ok', text: `Playlist "${addonName}" importada (${total} itens).` });
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Falha ao ler arquivo Kodi.',
      });
    } finally {
      setKodiLoading(false);
    }
  };

  const cinemetaAlreadyAdded = stremioAddons.some((a) =>
    a.manifestUrl.includes('v3-cinemeta.strem.io')
  );

  return (
    <section
      className="h-full flex flex-col overflow-hidden bg-[#080B16]"
      aria-label="Addons e Listas"
    >
      {/* Pinned Header */}
      <div className="shrink-0 px-4 sm:px-6 lg:px-8 pt-5 pb-3 border-b border-white/[0.06] bg-[#080B16]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-extrabold text-[#F4F7FF] tracking-tight">
              Addons e Listas
            </h1>
            <p className="text-xs text-[#8E9BB8] mt-0.5">
              Configure fontes SantsTV e instale addons do Stremio ou Kodi diretamente no app.
            </p>
          </div>
          <div className="text-xs text-[#8E9BB8] tabular-nums">
            {stats.channelsCount} canais · {stats.moviesCount} filmes · {stats.seriesCount} séries
          </div>
        </div>

        {/* Tab Bar */}
        <div className="flex items-center gap-2 pt-3 overflow-x-auto no-scrollbar" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'listas'}
            onClick={() => {
              setActiveTab('listas');
              setFeedback(null);
            }}
            className={`px-4 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-2 ${
              activeTab === 'listas'
                ? 'bg-[#286BFF] border-[#286BFF] text-white shadow-[0_4px_14px_rgba(40,107,255,0.35)]'
                : 'bg-[#11182A] border-white/[0.07] text-[#8E9BB8] hover:text-white'
            }`}
          >
            <Tv className="w-3.5 h-3.5" />
            <span>Listas SantsTV</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'stremio'}
            onClick={() => {
              setActiveTab('stremio');
              setFeedback(null);
            }}
            className={`px-4 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-2 ${
              activeTab === 'stremio'
                ? 'bg-[#286BFF] border-[#286BFF] text-white shadow-[0_4px_14px_rgba(40,107,255,0.35)]'
                : 'bg-[#11182A] border-white/[0.07] text-[#8E9BB8] hover:text-white'
            }`}
          >
            <Blocks className="w-3.5 h-3.5" />
            <span>Addons Stremio ({stremioAddons.length})</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'kodi'}
            onClick={() => {
              setActiveTab('kodi');
              setFeedback(null);
            }}
            className={`px-4 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-2 ${
              activeTab === 'kodi'
                ? 'bg-[#286BFF] border-[#286BFF] text-white shadow-[0_4px_14px_rgba(40,107,255,0.35)]'
                : 'bg-[#11182A] border-white/[0.07] text-[#8E9BB8] hover:text-white'
            }`}
          >
            <PackagePlus className="w-3.5 h-3.5" />
            <span>Addons Kodi ({kodiAddons.length})</span>
          </button>
        </div>
      </div>

      {/* Internal Scroll Area */}
      <div className="flex-1 min-h-0 overflow-y-auto sants-scroll px-4 sm:px-6 lg:px-8 py-5">
        <div className="max-w-3xl space-y-4">
          {feedback && (
            <div
              role="status"
              className={`px-4 py-3 rounded-xl text-xs font-semibold border ${
                feedback.type === 'err'
                  ? 'bg-rose-500/15 border-rose-500/40 text-rose-200'
                  : 'bg-[#16D9C0]/15 border-[#16D9C0]/40 text-[#16D9C0]'
              }`}
            >
              {feedback.text}
            </div>
          )}

          {/* TAB 1: LISTAS SANTSTV */}
          {activeTab === 'listas' && (
            <form
              onSubmit={handleSaveLists}
              className="p-5 rounded-2xl bg-[#11182A] border border-white/[0.08] space-y-4"
            >
              <div>
                <h2 className="font-display text-base font-bold text-white">
                  Fontes Principais (Canais, EPG, Filmes e Séries)
                </h2>
                <p className="text-xs text-[#8E9BB8] mt-1">
                  Conectado por padrão às listas SantsTV com grade EPG e catálogo completo de filmes e séries.
                </p>
              </div>

              <div>
                <label
                  htmlFor="santstv-channels-url"
                  className="block text-xs font-semibold text-[#C8D2EA] mb-1.5"
                >
                  Lista de Canais ao Vivo &amp; EPG
                </label>
                <input
                  id="santstv-channels-url"
                  type="url"
                  value={channelsUrlInput}
                  onChange={(e) => setChannelsUrlInput(e.target.value)}
                  placeholder="https://canais-saimo.pages.dev/"
                  className="w-full h-10 px-3.5 rounded-xl bg-[#080B16] border border-white/15 text-sm text-white outline-none focus:border-[#286BFF]"
                />
              </div>

              <div>
                <label
                  htmlFor="santstv-vod-url"
                  className="block text-xs font-semibold text-[#C8D2EA] mb-1.5"
                >
                  Lista de Filmes e Séries
                </label>
                <input
                  id="santstv-vod-url"
                  type="url"
                  value={vodUrlInput}
                  onChange={(e) => setVodUrlInput(e.target.value)}
                  placeholder="https://filmes-saimo.pages.dev/"
                  className="w-full h-10 px-3.5 rounded-xl bg-[#080B16] border border-white/15 text-sm text-white outline-none focus:border-[#286BFF]"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="submit"
                  className="h-10 px-5 rounded-xl bg-[#286BFF] hover:bg-[#3A7BFF] text-white text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Salvar e recarregar</span>
                </button>
                <button
                  type="button"
                  onClick={handleResetLists}
                  className="h-10 px-4 rounded-xl bg-[#17213B] hover:bg-[#212F54] text-[#C8D2EA] hover:text-white text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Restaurar padrão SantsTV</span>
                </button>
              </div>
            </form>
          )}

          {/* TAB 2: ADDONS STREMIO */}
          {activeTab === 'stremio' && (
            <>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleInstallStremio(stremioInput);
                }}
                className="p-5 rounded-2xl bg-[#11182A] border border-white/[0.08] space-y-3"
              >
                <div>
                  <h2 className="font-display text-base font-bold text-white">
                    Adicionar Addon Stremio
                  </h2>
                  <p className="text-xs text-[#8E9BB8] mt-1">
                    Cole a URL do manifesto (<span className="text-white">manifest.json</span> ou{' '}
                    <span className="text-white">stremio://</span>). Os catálogos e streams ativos aparecem no app e no player.
                  </p>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={stremioInput}
                    onChange={(e) => setStremioInput(e.target.value)}
                    placeholder="https://addon.exemplo/manifest.json"
                    aria-label="URL do addon Stremio"
                    className="flex-1 h-10 px-3.5 rounded-xl bg-[#080B16] border border-white/15 text-sm text-white outline-none focus:border-[#286BFF]"
                  />
                  <button
                    type="submit"
                    disabled={stremioLoading || !stremioInput.trim()}
                    className="h-10 px-5 rounded-xl bg-[#286BFF] hover:bg-[#3A7BFF] disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer shrink-0"
                  >
                    <Plus className="w-4 h-4" />
                    <span>{stremioLoading ? 'Validando...' : 'Adicionar Addon'}</span>
                  </button>
                </div>

                {!cinemetaAlreadyAdded && (
                  <div className="pt-1">
                    <button
                      type="button"
                      disabled={stremioLoading}
                      onClick={() => void handleInstallStremio('https://v3-cinemeta.strem.io/manifest.json')}
                      className="text-xs font-semibold text-[#16D9C0] hover:underline flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Instalar Cinemeta Oficial (Stremio)</span>
                    </button>
                  </div>
                )}
              </form>

              <div className="space-y-2.5">
                {stremioAddons.length === 0 ? (
                  <div className="p-6 rounded-2xl bg-[#11182A] border border-white/[0.06] text-center text-xs text-[#8E9BB8]">
                    Nenhum addon Stremio instalado ainda.
                  </div>
                ) : (
                  stremioAddons.map((addon) => (
                    <div
                      key={addon.id}
                      className="p-4 rounded-2xl bg-[#11182A] border border-white/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="w-11 h-11 rounded-xl bg-[#17213B] border border-white/10 flex items-center justify-center shrink-0 overflow-hidden">
                          {addon.logo ? (
                            <img
                              src={addon.logo}
                              alt={addon.name}
                              className="w-full h-full object-contain p-1"
                              referrerPolicy="no-referrer"
                            />
                          ) : (
                            <Blocks className="w-5 h-5 text-[#286BFF]" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-bold text-white truncate">{addon.name}</span>
                            <span className="text-[11px] text-[#8E9BB8] tabular-nums">v{addon.version}</span>
                          </div>
                          {addon.description && (
                            <p className="text-xs text-[#8E9BB8] line-clamp-2 mt-0.5">{addon.description}</p>
                          )}
                          <div className="text-[11px] text-[#16D9C0] mt-1 truncate">
                            {[
                              addon.catalogs.length ? `${addon.catalogs.length} catálogos` : '',
                              addon.resources.includes('stream') ? 'Streams' : '',
                              addon.resources.includes('meta') ? 'Metadados' : '',
                            ]
                              .filter(Boolean)
                              .join(' · ') || 'Addon Stremio'}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2.5 shrink-0 self-end sm:self-center">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={addon.enabled}
                          aria-label={`Ativar ou desativar ${addon.name}`}
                          onClick={() => onToggleStremioAddon(addon.id)}
                          className={`w-11 h-6 rounded-full transition-colors p-0.5 cursor-pointer ${
                            addon.enabled ? 'bg-[#286BFF]' : 'bg-white/15'
                          }`}
                        >
                          <span
                            className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                              addon.enabled ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveStremioAddon(addon.id)}
                          aria-label={`Remover ${addon.name}`}
                          className="w-9 h-9 rounded-xl bg-white/[0.06] hover:bg-rose-500/20 text-[#8E9BB8] hover:text-rose-300 flex items-center justify-center transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </>
          )}

          {/* TAB 3: ADDONS KODI */}
          {activeTab === 'kodi' && (
            <>
              <div className="p-5 rounded-2xl bg-[#11182A] border border-white/[0.08] space-y-3">
                <div>
                  <h2 className="font-display text-base font-bold text-white">
                    Adicionar Addon ou Repositório Kodi
                  </h2>
                  <p className="text-xs text-[#8E9BB8] mt-1">
                    Importe uma URL (<span className="text-white">addons.xml</span>,{' '}
                    <span className="text-white">addon.xml</span> ou playlist <span className="text-white">.m3u</span>) ou envie um arquivo{' '}
                    <span className="text-white">.zip / .xml / .m3u</span> do dispositivo.
                  </p>
                </div>

                <form onSubmit={handleInstallKodiUrl} className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={kodiUrlInput}
                    onChange={(e) => setKodiUrlInput(e.target.value)}
                    placeholder="https://repositorio.exemplo/addons.xml ou lista.m3u"
                    aria-label="URL do addon ou repositório Kodi"
                    className="flex-1 h-10 px-3.5 rounded-xl bg-[#080B16] border border-white/15 text-sm text-white outline-none focus:border-[#286BFF]"
                  />
                  <button
                    type="submit"
                    disabled={kodiLoading || !kodiUrlInput.trim()}
                    className="h-10 px-5 rounded-xl bg-[#286BFF] hover:bg-[#3A7BFF] disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer shrink-0"
                  >
                    <Plus className="w-4 h-4" />
                    <span>{kodiLoading ? 'Lendo...' : 'Importar URL'}</span>
                  </button>
                </form>

                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <input
                    ref={kodiFileInputRef}
                    type="file"
                    accept=".zip,.xml,.m3u,.m3u8,.txt"
                    onChange={handleKodiFileUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={kodiLoading}
                    onClick={() => kodiFileInputRef.current?.click()}
                    className="h-9 px-4 rounded-xl bg-[#17213B] hover:bg-[#212F54] border border-white/10 text-xs font-semibold text-white flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5 text-[#16D9C0]" />
                    <span>Enviar arquivo .zip / .xml / .m3u</span>
                  </button>
                </div>
              </div>

              {/* Repository Picker */}
              {repoPreview && (
                <div className="p-4 rounded-2xl bg-[#11182A] border border-[#286BFF]/40 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display text-sm font-bold text-white">
                      Addons encontrados no repositório ({repoPreview.entries.length})
                    </h3>
                    <button
                      type="button"
                      onClick={() => setRepoPreview(null)}
                      className="text-xs text-[#8E9BB8] hover:text-white cursor-pointer"
                    >
                      Fechar
                    </button>
                  </div>
                  <div className="max-h-64 overflow-y-auto sants-scroll divide-y divide-white/[0.06] pr-1">
                    {repoPreview.entries.map((entry) => {
                      const installed = kodiAddons.some((k) => k.id === entry.id);
                      return (
                        <div key={entry.id} className="py-2.5 flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-white truncate">
                              {entry.name} <span className="text-[#8E9BB8] font-normal">v{entry.version}</span>
                            </div>
                            <div className="text-[11px] text-[#8E9BB8] truncate">
                              {entry.id}
                              {entry.providerName ? ` · ${entry.providerName}` : ''}
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={installed}
                            onClick={() => {
                              onAddKodiAddon(buildKodiAddonFromRepoEntry(entry, repoPreview.sourceUrl));
                              setFeedback({
                                type: 'ok',
                                text: `Addon "${entry.name}" adicionado à sua lista Kodi.`,
                              });
                            }}
                            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold shrink-0 cursor-pointer flex items-center gap-1 ${
                              installed
                                ? 'bg-[#16D9C0]/20 text-[#16D9C0]'
                                : 'bg-[#286BFF] hover:bg-[#3A7BFF] text-white'
                            }`}
                          >
                            {installed ? (
                              <>
                                <Check className="w-3.5 h-3.5" />
                                <span>Instalado</span>
                              </>
                            ) : (
                              <span>Instalar</span>
                            )}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Installed Kodi Addons */}
              <div className="space-y-2.5">
                {kodiAddons.length === 0 ? (
                  <div className="p-6 rounded-2xl bg-[#11182A] border border-white/[0.06] text-center text-xs text-[#8E9BB8]">
                    Nenhum addon Kodi instalado ainda.
                  </div>
                ) : (
                  kodiAddons.map((kodi) => {
                    const hasFeed = Boolean(kodi.playlistUrl || kodi.embeddedPlaylist);
                    const isEditingFeed = editingKodiFeedId === kodi.id;

                    return (
                      <div
                        key={kodi.id}
                        className="p-4 rounded-2xl bg-[#11182A] border border-white/[0.08] space-y-2.5"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="flex items-start gap-3 min-w-0">
                            <div className="w-11 h-11 rounded-xl bg-[#17213B] border border-white/10 flex items-center justify-center shrink-0">
                              <PackagePlus className="w-5 h-5 text-[#8B5CFF]" />
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-sm font-bold text-white truncate">{kodi.name}</span>
                                <span className="text-[11px] text-[#8E9BB8] tabular-nums">
                                  v{kodi.version}
                                </span>
                              </div>
                              <div className="text-[11px] text-[#8E9BB8] truncate mt-0.5">
                                {kodi.id}
                                {kodi.providerName ? ` · ${kodi.providerName}` : ''}
                              </div>
                              {kodi.summary && (
                                <p className="text-xs text-[#C8D2EA] mt-1 line-clamp-2">{kodi.summary}</p>
                              )}
                              <div className="text-[11px] mt-1 text-[#16D9C0]">
                                {hasFeed
                                  ? `Feed M3U ativo${kodi.channelsCount ? ` · ${kodi.channelsCount} itens` : ''}`
                                  : 'Metadados Kodi (vincule um feed .m3u para reproduzir canais/VOD)'}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingKodiFeedId(isEditingFeed ? null : kodi.id);
                                setKodiFeedDraft(kodi.playlistUrl || '');
                              }}
                              className="px-3 h-9 rounded-xl bg-[#17213B] hover:bg-[#212F54] text-xs font-semibold text-[#C8D2EA] hover:text-white flex items-center gap-1.5 cursor-pointer"
                            >
                              <Link2 className="w-3.5 h-3.5" />
                              <span>{hasFeed ? 'Editar feed' : 'Vincular feed M3U'}</span>
                            </button>

                            <button
                              type="button"
                              role="switch"
                              aria-checked={kodi.enabled}
                              aria-label={`Ativar ou desativar ${kodi.name}`}
                              onClick={() => onToggleKodiAddon(kodi.id)}
                              className={`w-11 h-6 rounded-full transition-colors p-0.5 cursor-pointer ${
                                kodi.enabled ? 'bg-[#286BFF]' : 'bg-white/15'
                              }`}
                            >
                              <span
                                className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                                  kodi.enabled ? 'translate-x-5' : 'translate-x-0'
                                }`}
                              />
                            </button>

                            <button
                              type="button"
                              onClick={() => onRemoveKodiAddon(kodi.id)}
                              aria-label={`Remover ${kodi.name}`}
                              className="w-9 h-9 rounded-xl bg-white/[0.06] hover:bg-rose-500/20 text-[#8E9BB8] hover:text-rose-300 flex items-center justify-center transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        {isEditingFeed && (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              if (kodiFeedDraft.trim() && !isValidPublicHttpUrl(kodiFeedDraft.trim())) {
                                setFeedback({ type: 'err', text: 'URL do feed M3U inválida.' });
                                return;
                              }
                              onUpdateKodiPlaylistUrl(kodi.id, kodiFeedDraft.trim());
                              setEditingKodiFeedId(null);
                              setFeedback({
                                type: 'ok',
                                text: `Feed M3U atualizado para "${kodi.name}".`,
                              });
                            }}
                            className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-white/[0.06]"
                          >
                            <input
                              type="url"
                              value={kodiFeedDraft}
                              onChange={(e) => setKodiFeedDraft(e.target.value)}
                              placeholder="https://exemplo.com/lista.m3u"
                              aria-label="URL do feed M3U vinculado"
                              className="flex-1 h-9 px-3 rounded-xl bg-[#080B16] border border-white/15 text-xs text-white outline-none focus:border-[#286BFF]"
                            />
                            <button
                              type="submit"
                              className="h-9 px-4 rounded-xl bg-[#286BFF] hover:bg-[#3A7BFF] text-white text-xs font-semibold cursor-pointer"
                            >
                              Salvar feed
                            </button>
                          </form>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
};
