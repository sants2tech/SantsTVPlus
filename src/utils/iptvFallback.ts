import type { Category, EPGProgram, MediaItem } from '../types/media';
import { normalizeChannelName } from './epg';

const PUBLIC_HLS_TEST_A = 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8';
const PUBLIC_HLS_TEST_B = 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8';

export type SportModality =
  | 'Todos'
  | 'Futebol'
  | 'UFC'
  | 'Basquete'
  | 'Tênis'
  | 'Fórmula 1'
  | 'Vôlei';

export const SPORT_MODALITIES: SportModality[] = [
  'Todos',
  'Futebol',
  'UFC',
  'Basquete',
  'Tênis',
  'Fórmula 1',
  'Vôlei',
];

export function classifySportModality(item: MediaItem): Exclude<SportModality, 'Todos'> {
  const hay = `${item.name || ''} ${item.title || ''} ${item.category_name || ''} ${
    item.event_meta?.league || ''
  }`.toLowerCase();

  if (/\b(ufc|mma|combate|boxe|lutas?|bellator|pfl)\b/.test(hay)) return 'UFC';
  if (/\b(nba|nbb|basquete|basketball|lakers|celtics|warriors)\b/.test(hay)) return 'Basquete';
  if (/\b(t[êe]nis|tennis|atp|wta|wimbledon|roland garros|us open)\b/.test(hay)) return 'Tênis';
  if (/\b(f[óo]rmula\s*1|f1|gp|moto\s*gp|stock\s*car|nascar|automobilismo)\b/.test(hay)) {
    return 'Fórmula 1';
  }
  if (/\b(v[ôo]lei|volley|superliga|liga das na[çc][õo]es)\b/.test(hay)) return 'Vôlei';
  return 'Futebol';
}

export interface EpgTimeWindow {
  startMs: number;
  endMs: number;
  slots: Array<{ timestampMs: number; label: string }>;
}

export function computeEpgWindow(
  nowMs: number,
  offsetHours = 0,
  spanHours = 2,
  stepMinutes = 30
): EpgTimeWindow {
  const halfHourMs = 30 * 60 * 1000;
  const alignedNow = Math.floor(nowMs / halfHourMs) * halfHourMs;
  const startMs = alignedNow + offsetHours * 3600 * 1000;
  const endMs = startMs + spanHours * 3600 * 1000;
  const stepMs = stepMinutes * 60 * 1000;
  const count = Math.max(1, Math.round((endMs - startMs) / stepMs));

  const fmt = new Intl.DateTimeFormat('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });

  const slots = Array.from({ length: count }, (_, idx) => {
    const ts = startMs + idx * stepMs;
    return { timestampMs: ts, label: fmt.format(new Date(ts)) };
  });

  return { startMs, endMs, slots };
}

export function simplifyCategoryLabel(rawName: string): string {
  return String(rawName || '')
    .replace(/^(Filmes|Séries|Series|Canais)\s*\|\s*/i, '')
    .trim();
}

export const FALLBACK_CHANNEL_CATEGORIES: Category[] = [
  { category_id: 'abertos', category_name: 'Abertos', parent_id: 0 },
  { category_id: 'filmes', category_name: 'Filmes', parent_id: 0 },
  { category_id: 'esportes', category_name: 'Esportes', parent_id: 0 },
  { category_id: 'noticias', category_name: 'Notícias', parent_id: 0 },
  { category_id: 'infantil', category_name: 'Infantil', parent_id: 0 },
  { category_id: 'documentarios', category_name: 'Documentários', parent_id: 0 },
  { category_id: 'ppv', category_name: 'PPV', parent_id: 0 },
];

interface SeedChannelDef {
  id: string;
  number: number;
  name: string;
  categoryId: string;
  categoryName: string;
  streamUrl: string;
  shows: Array<{ title: string; desc: string }>;
}

const SEED_CHANNELS: SeedChannelDef[] = [
  {
    id: 'globo-hd',
    number: 1,
    name: 'Globo HD',
    categoryId: 'abertos',
    categoryName: 'Abertos',
    streamUrl: PUBLIC_HLS_TEST_A,
    shows: [
      { title: 'Jornal Nacional', desc: 'As principais notícias do Brasil e do mundo ao vivo.' },
      { title: 'Conversa com Bial', desc: 'Entrevistas e debates sobre cultura, ciência e atualidades.' },
      { title: 'Novela das Nove', desc: 'Capítulo inédito com drama, suspense e grandes viradas.' },
      { title: 'Cinema Especial', desc: 'Longa-metragem selecionado para a sessão noturna.' },
    ],
  },
  {
    id: 'sbt-hd',
    number: 2,
    name: 'SBT HD',
    categoryId: 'abertos',
    categoryName: 'Abertos',
    streamUrl: PUBLIC_HLS_TEST_B,
    shows: [
      { title: 'SBT Brasil', desc: 'Cobertura jornalística nacional e reportagens especiais.' },
      { title: 'A Praça é Nossa', desc: 'Os personagens clássicos e o humor da televisão brasileira.' },
      { title: 'Programa do Ratinho', desc: 'Entretenimento, auditório, música e quadros ao vivo.' },
      { title: 'Cine Espetacular', desc: 'Sessão de ação e aventura em alta definição.' },
    ],
  },
  {
    id: 'record-hd',
    number: 3,
    name: 'Record HD',
    categoryId: 'abertos',
    categoryName: 'Abertos',
    streamUrl: PUBLIC_HLS_TEST_A,
    shows: [
      { title: 'Cidade Alerta', desc: 'Reportagens em tempo real e cobertura das grandes cidades.' },
      { title: 'Jornal da Record', desc: 'Destaques políticos, econômicos e internacionais do dia.' },
      { title: 'Super Tela', desc: 'Filme de suspense e ação para encerrar a noite.' },
      { title: 'Repórter Record Investigação', desc: 'Documentário investigativo especial.' },
    ],
  },
  {
    id: 'band-hd',
    number: 4,
    name: 'Band HD',
    categoryId: 'abertos',
    categoryName: 'Abertos',
    streamUrl: PUBLIC_HLS_TEST_B,
    shows: [
      { title: 'Brasil Urgente', desc: 'Notícias ao vivo, trânsito e acontecimentos pelo país.' },
      { title: 'Jogo Aberto', desc: 'Debate esportivo, gols da rodada e bastidores do futebol.' },
      { title: 'Jornal da Band', desc: 'Análise completa dos fatos do Brasil e do mundo.' },
      { title: 'MasterChef Brasil', desc: 'Competição gastronômica com provas eliminatórias.' },
    ],
  },
  {
    id: 'sportv-hd',
    number: 5,
    name: 'SporTV HD',
    categoryId: 'esportes',
    categoryName: 'Esportes',
    streamUrl: PUBLIC_HLS_TEST_A,
    shows: [
      { title: 'Troca de Passes', desc: 'Análise tática dos jogos do Brasileirão e Libertadores.' },
      { title: 'Futebol Ao Vivo · Série A', desc: 'Transmissão completa com pré-jogo e comentários.' },
      { title: 'Redação SporTV', desc: 'As manchetes esportivas da manhã e entrevistas.' },
      { title: 'Tá na Área', desc: 'Giro completo pelas principais ligas internacionais.' },
    ],
  },
  {
    id: 'espn-hd',
    number: 6,
    name: 'ESPN Brasil HD',
    categoryId: 'esportes',
    categoryName: 'Esportes',
    streamUrl: PUBLIC_HLS_TEST_B,
    shows: [
      { title: 'SportsCenter', desc: 'Resumo diário da Champions League, Premier League e NBA.' },
      { title: 'Linha de Passe', desc: 'Mesa redonda sobre os principais clássicos da rodada.' },
      { title: 'NBA Ao Vivo', desc: 'Confronto da conferência leste em quadra.' },
      { title: 'Bate-Bola Debate', desc: 'Análises e mercado da bola ao vivo.' },
    ],
  },
  {
    id: 'combate-ufc',
    number: 7,
    name: 'Combate · UFC',
    categoryId: 'ppv',
    categoryName: 'PPV',
    streamUrl: PUBLIC_HLS_TEST_A,
    shows: [
      { title: 'UFC Fight Night · Card Principal', desc: 'Disputa de cinturão e lutas preliminares.' },
      { title: 'Mundo da Luta', desc: 'Entrevistas nos bastidores do octógono e pesagem oficial.' },
      { title: 'Melhores Nocautes', desc: 'Compilação histórica das maiores finalizações.' },
      { title: 'Revista Combate', desc: 'Agenda completa de eventos de MMA e boxe.' },
    ],
  },
  {
    id: 'premiere-clubes',
    number: 8,
    name: 'Premiere Clubes',
    categoryId: 'ppv',
    categoryName: 'PPV',
    streamUrl: PUBLIC_HLS_TEST_B,
    shows: [
      { title: 'Flamengo x Palmeiras · Pré-Jogo', desc: 'Escalações confirmadas direto do estádio.' },
      { title: 'Brasileirão Ao Vivo', desc: 'Transmissão exclusiva em 1080p sem intervalos.' },
      { title: 'Pós-Jogo Premiere', desc: 'Coletiva dos técnicos e melhores momentos.' },
      { title: 'Compacto da Rodada', desc: 'Todos os gols e lances polêmicos da semana.' },
    ],
  },
  {
    id: 'telecine-premium',
    number: 9,
    name: 'Telecine Premium',
    categoryId: 'filmes',
    categoryName: 'Filmes',
    streamUrl: PUBLIC_HLS_TEST_A,
    shows: [
      { title: 'John Wick 4: Baba Yaga', desc: 'Ação coreografada em Paris, Berlim e Osaka.' },
      { title: 'Top Gun: Maverick', desc: 'Pilotos de elite enfrentam missão impossível.' },
      { title: 'Oppenheimer', desc: 'Drama histórico dirigido por Christopher Nolan.' },
      { title: 'Deadpool & Wolverine', desc: 'Aventura de ação e comédia em multiverso.' },
    ],
  },
  {
    id: 'hbo-hd',
    number: 10,
    name: 'HBO HD',
    categoryId: 'filmes',
    categoryName: 'Filmes',
    streamUrl: PUBLIC_HLS_TEST_B,
    shows: [
      { title: 'The Last of Us · T1 Ep. 5', desc: 'Jornada de sobrevivência em mundo pós-apocalíptico.' },
      { title: 'House of the Dragon', desc: 'Disputa pelo Trono de Ferro em Westeros.' },
      { title: 'Duna: Parte Dois', desc: 'Épico de ficção científica no deserto de Arrakis.' },
      { title: 'Batman', desc: 'Investigação sombria nas ruas de Gotham.' },
    ],
  },
  {
    id: 'cnn-brasil',
    number: 11,
    name: 'CNN Brasil HD',
    categoryId: 'noticias',
    categoryName: 'Notícias',
    streamUrl: PUBLIC_HLS_TEST_A,
    shows: [
      { title: 'CNN Prime Time', desc: 'Análise aprofundada da economia e política.' },
      { title: 'WW · William Waack', desc: 'Debate sobre geopolítica e mercados globais.' },
      { title: 'CNN 360°', desc: 'Cobertura em tempo real dos fatos do dia.' },
      { title: 'Jornal da CNN', desc: 'Resumo noturno com correspondentes internacionais.' },
    ],
  },
  {
    id: 'discovery-hd',
    number: 12,
    name: 'Discovery Channel',
    categoryId: 'documentarios',
    categoryName: 'Documentários',
    streamUrl: PUBLIC_HLS_TEST_B,
    shows: [
      { title: 'Planeta Terra III', desc: 'Exploração dos habitats mais extremos do mundo.' },
      { title: 'Febre do Ouro', desc: 'Engenharia e mineração extrema no Alasca.' },
      { title: 'Largados e Pelados', desc: 'Desafio de sobrevivência na selva amazônica.' },
      { title: 'Como Funciona', desc: 'Bastidores da tecnologia industrial moderna.' },
    ],
  },
  {
    id: 'cartoon-hd',
    number: 13,
    name: 'Cartoon Network',
    categoryId: 'infantil',
    categoryName: 'Infantil',
    streamUrl: PUBLIC_HLS_TEST_A,
    shows: [
      { title: 'O Incrível Mundo de Gumball', desc: 'Comédia animada com aventuras em Elmore.' },
      { title: 'Hora de Aventura', desc: 'Finn e Jake exploram a Terra de Ooo.' },
      { title: 'Os Jovens Titãs em Ação', desc: 'Missões divertidas na Torre Titã.' },
      { title: 'Ben 10', desc: 'Transformações alienígenas contra vilões galácticos.' },
    ],
  },
];

export function getFallbackChannels(): { categories: Category[]; items: MediaItem[] } {
  const items: MediaItem[] = SEED_CHANNELS.map((ch) => ({
    stream_id: ch.id,
    id: ch.id,
    channel_number: ch.number,
    name: ch.name,
    stream_type: 'live',
    stream_icon: '',
    stream_url: ch.streamUrl,
    embed_players: [ch.streamUrl],
    category_id: ch.categoryId,
    category_ids: [ch.categoryId],
    category_name: ch.categoryName,
    _view: 'canais',
  }));

  return {
    categories: FALLBACK_CHANNEL_CATEGORIES.slice(),
    items,
  };
}

export function getFallbackEvents(nowMs = Date.now()): MediaItem[] {
  const baseHour = Math.floor(nowMs / (60 * 60 * 1000)) * (60 * 60 * 1000);
  const fmtIso = (offsetMinutes: number) =>
    new Date(baseHour + offsetMinutes * 60 * 1000).toISOString();

  return [
    {
      stream_id: 'event:flamengo-palmeiras',
      id: 'event:flamengo-palmeiras',
      name: 'Flamengo x Palmeiras',
      stream_type: 'live',
      stream_url: PUBLIC_HLS_TEST_A,
      embed_players: [PUBLIC_HLS_TEST_A, PUBLIC_HLS_TEST_B],
      category_id: 'events',
      category_ids: ['events'],
      category_name: 'Brasileirão Série A · Futebol',
      event_meta: {
        league: 'Brasileirão Série A',
        homeName: 'Flamengo',
        awayName: 'Palmeiras',
        timeStart: fmtIso(-25),
        timeEnd: fmtIso(95),
      },
      _view: 'canais',
    },
    {
      stream_id: 'event:real-barca',
      id: 'event:real-barca',
      name: 'Real Madrid x Barcelona',
      stream_type: 'live',
      stream_url: PUBLIC_HLS_TEST_B,
      embed_players: [PUBLIC_HLS_TEST_B, PUBLIC_HLS_TEST_A],
      category_id: 'events',
      category_ids: ['events'],
      category_name: 'LaLiga · El Clásico · Futebol',
      event_meta: {
        league: 'LaLiga · Futebol',
        homeName: 'Real Madrid',
        awayName: 'Barcelona',
        timeStart: fmtIso(60),
        timeEnd: fmtIso(180),
      },
      _view: 'canais',
    },
    {
      stream_id: 'event:brasil-argentina',
      id: 'event:brasil-argentina',
      name: 'Brasil x Argentina',
      stream_type: 'live',
      stream_url: PUBLIC_HLS_TEST_A,
      embed_players: [PUBLIC_HLS_TEST_A],
      category_id: 'events',
      category_ids: ['events'],
      category_name: 'Eliminatórias · Futebol',
      event_meta: {
        league: 'Eliminatórias Sul-Americanas',
        homeName: 'Brasil',
        awayName: 'Argentina',
        timeStart: fmtIso(180),
        timeEnd: fmtIso(300),
      },
      _view: 'canais',
    },
    {
      stream_id: 'event:ufc-main',
      id: 'event:ufc-main',
      name: 'UFC Fight Night · Card Principal',
      stream_type: 'live',
      stream_url: PUBLIC_HLS_TEST_B,
      embed_players: [PUBLIC_HLS_TEST_B],
      category_id: 'events',
      category_ids: ['events'],
      category_name: 'UFC · MMA Ao Vivo',
      event_meta: {
        league: 'UFC · MMA',
        homeName: 'Poatan',
        awayName: 'Ankalaev',
        timeStart: fmtIso(0),
        timeEnd: fmtIso(150),
      },
      _view: 'canais',
    },
    {
      stream_id: 'event:nba-finals',
      id: 'event:nba-finals',
      name: 'Celtics x Lakers · NBA',
      stream_type: 'live',
      stream_url: PUBLIC_HLS_TEST_A,
      embed_players: [PUBLIC_HLS_TEST_A],
      category_id: 'events',
      category_ids: ['events'],
      category_name: 'NBA · Basquete',
      event_meta: {
        league: 'NBA · Basquete',
        homeName: 'Celtics',
        awayName: 'Lakers',
        timeStart: fmtIso(120),
        timeEnd: fmtIso(240),
      },
      _view: 'canais',
    },
    {
      stream_id: 'event:f1-interlagos',
      id: 'event:f1-interlagos',
      name: 'GP de São Paulo · Fórmula 1',
      stream_type: 'live',
      stream_url: PUBLIC_HLS_TEST_B,
      embed_players: [PUBLIC_HLS_TEST_B],
      category_id: 'events',
      category_ids: ['events'],
      category_name: 'Fórmula 1 · Corrida Principal',
      event_meta: {
        league: 'Fórmula 1',
        timeStart: fmtIso(240),
        timeEnd: fmtIso(360),
      },
      _view: 'canais',
    },
    {
      stream_id: 'event:atp-finals',
      id: 'event:atp-finals',
      name: 'Alcaraz x Sinner · ATP Tour',
      stream_type: 'live',
      stream_url: PUBLIC_HLS_TEST_A,
      embed_players: [PUBLIC_HLS_TEST_A],
      category_id: 'events',
      category_ids: ['events'],
      category_name: 'ATP Masters · Tênis',
      event_meta: {
        league: 'ATP Tour · Tênis',
        homeName: 'Alcaraz',
        awayName: 'Sinner',
        timeStart: fmtIso(90),
        timeEnd: fmtIso(210),
      },
      _view: 'canais',
    },
    {
      stream_id: 'event:volei-superliga',
      id: 'event:volei-superliga',
      name: 'Brasil x Itália · Liga de Vôlei',
      stream_type: 'live',
      stream_url: PUBLIC_HLS_TEST_B,
      embed_players: [PUBLIC_HLS_TEST_B],
      category_id: 'events',
      category_ids: ['events'],
      category_name: 'Vôlei · Seleção Brasileira',
      event_meta: {
        league: 'Liga das Nações · Vôlei',
        homeName: 'Brasil',
        awayName: 'Itália',
        timeStart: fmtIso(30),
        timeEnd: fmtIso(150),
      },
      _view: 'canais',
    },
  ];
}

export function buildFallbackEPGMap(nowMs = Date.now()): Record<string, EPGProgram[]> {
  const halfHourMs = 30 * 60 * 1000;
  const anchor = Math.floor(nowMs / halfHourMs) * halfHourMs - 60 * 60 * 1000;
  const epg: Record<string, EPGProgram[]> = {};

  for (const ch of SEED_CHANNELS) {
    const programs: EPGProgram[] = [];
    // Build 12 consecutive 45-to-60-minute blocks around current time
    let cursor = anchor;
    for (let i = 0; i < 12; i++) {
      const slot = ch.shows[i % ch.shows.length];
      const durMs = (i % 2 === 0 ? 60 : 45) * 60 * 1000;
      programs.push({
        start: new Date(cursor).toISOString(),
        stop: new Date(cursor + durMs).toISOString(),
        title: slot.title,
        desc: slot.desc,
        isTimestamp: false,
      });
      cursor += durMs;
    }
    epg[`id:${ch.id}`] = programs;
    const norm = normalizeChannelName(ch.name);
    if (norm) {
      epg[norm] = programs;
    }
  }

  return epg;
}
