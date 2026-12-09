// SantsTV+ — Central de futebol (repositório FutebolAoVivo).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FUTEBOL_DATA_URL,
  clearFutebolCache,
  featuredFutebolEvento,
  fetchFutebolDados,
  formatFutebolDate,
  formatFutebolMinute,
  futebolDataUrl,
  getFutebolDados,
  normalizeFutebolEvento,
  parseFutebolDados,
  splitFutebolEventos,
  type FutebolEvento,
} from '../services/futebolApi';

const RAW_EVENT = {
  id: '575414',
  competition: { name: 'UEFA Champions League', code: 'CL', emblem: 'https://crests.football-data.org/CL.png' },
  home: { name: 'Viking', crest: 'https://crests.football-data.org/5720.png' },
  away: { name: 'Feyenoord', crest: 'https://crests.football-data.org/675.png' },
  status: 'encerrado',
  statusOriginal: 'FINISHED',
  minute: null,
  utcDate: '2026-12-08T17:45:00Z',
  score: { home: 3, away: 2 },
  channels: [],
};

function makeEvent(overrides: Partial<FutebolEvento> = {}): FutebolEvento {
  return {
    id: '1',
    competition: { name: 'Brasileirão Série A', code: 'BSA', emblem: '' },
    home: { name: 'Flamengo', crest: '' },
    away: { name: 'Palmeiras', crest: '' },
    status: 'ao_vivo',
    minute: 67,
    utcDate: '2026-12-09T20:00:00Z',
    score: { home: 1, away: 0 },
    channels: [],
    ...overrides,
  };
}

test('normalizeFutebolEvento aceita o formato real do dados/eventos.json', () => {
  const ev = normalizeFutebolEvento(RAW_EVENT);
  assert.ok(ev);
  assert.equal(ev?.id, '575414');
  assert.equal(ev?.status, 'encerrado');
  assert.equal(ev?.score.home, 3);
  assert.equal(ev?.score.away, 2);
  assert.equal(ev?.competition.code, 'CL');
  assert.deepEqual(ev?.channels, []);
});

test('normalizeFutebolEvento rejeita status desconhecido e evento sem data', () => {
  assert.equal(normalizeFutebolEvento({ ...RAW_EVENT, status: 'adiado' }), null);
  assert.equal(normalizeFutebolEvento({ ...RAW_EVENT, utcDate: 'não-data' }), null);
  assert.equal(normalizeFutebolEvento(null), null);
  assert.equal(normalizeFutebolEvento('texto'), null);
});

test('parseFutebolDados valida o formato e rejeita JSON sem eventos', () => {
  const parsed = parseFutebolDados({ atualizado: '2026-12-09T19:11:30Z', fonte: 'Football-Data.org', eventos: [RAW_EVENT] });
  assert.ok(parsed);
  assert.equal(parsed?.eventos.length, 1);
  assert.equal(parsed?.fonte, 'Football-Data.org');
  assert.equal(parseFutebolDados({ atualizado: null }), null);
  assert.equal(parseFutebolDados({ eventos: 'não-lista' }), null);
});

test('splitFutebolEventos separa e ordena como o eventos.html', () => {
  const live1 = makeEvent({ id: 'l1', utcDate: '2026-12-09T18:00:00Z' });
  const live2 = makeEvent({ id: 'l2', utcDate: '2026-12-09T17:00:00Z' });
  const soon = makeEvent({ id: 's1', status: 'em_breve', minute: null, score: { home: null, away: null }, utcDate: '2026-12-09T21:00:00Z' });
  const done1 = makeEvent({ id: 'f1', status: 'encerrado', minute: null, utcDate: '2026-12-08T20:00:00Z' });
  const done2 = makeEvent({ id: 'f2', status: 'encerrado', minute: null, utcDate: '2026-12-08T17:45:00Z' });
  const split = splitFutebolEventos([live1, done1, soon, live2, done2]);
  assert.deepEqual(split.live.map((e) => e.id), ['l2', 'l1']);
  assert.deepEqual(split.soon.map((e) => e.id), ['s1']);
  assert.deepEqual(split.finished.map((e) => e.id), ['f1', 'f2']);
});

test('featuredFutebolEvento prefere ao vivo e cai para o próximo jogo', () => {
  const live = makeEvent({ id: 'l1' });
  const soon = makeEvent({ id: 's1', status: 'em_breve', minute: null, score: { home: null, away: null } });
  assert.equal(featuredFutebolEvento([soon, live])?.id, 'l1');
  assert.equal(featuredFutebolEvento([soon])?.id, 's1');
  assert.equal(featuredFutebolEvento([]), null);
});

test('formatFutebolMinute mostra minuto, INTERVALO e AO VIVO', () => {
  assert.equal(formatFutebolMinute(makeEvent({ minute: 86 })), "86'");
  assert.equal(formatFutebolMinute(makeEvent({ minute: 'HT' })), 'INTERVALO');
  assert.equal(formatFutebolMinute(makeEvent({ minute: null })), 'AO VIVO');
});

test('formatFutebolDate formata pt-BR e trata data inválida', () => {
  assert.match(formatFutebolDate('2026-12-09T20:00:00Z'), /09\/12/);
  assert.equal(formatFutebolDate('não-data'), 'Horário não informado');
});

test('futebolDataUrl usa o JSON publicado na branch dados com cache-buster', () => {
  const url = futebolDataUrl(Date.parse('2026-12-09T19:11:30Z'));
  assert.ok(url.startsWith(FUTEBOL_DATA_URL));
  assert.match(url, /\?v=\d+$/);
});

test('fetchFutebolDados tenta o raw direto e cai para o /api/proxy', async () => {
  const payload = JSON.stringify({ atualizado: '2026-12-09T19:11:30Z', fonte: 'Football-Data.org', eventos: [RAW_EVENT] });
  const seen: string[] = [];
  const fetcher = async (url: string) => {
    seen.push(url);
    if (url.startsWith(FUTEBOL_DATA_URL)) throw new Error('rede direta falhou');
    return payload;
  };
  const data = await fetchFutebolDados(fetcher);
  assert.equal(data.eventos.length, 1);
  assert.equal(seen.length, 2);
  assert.ok(seen[1].includes('/api/proxy?url='));
  assert.ok(seen[1].includes(encodeURIComponent(FUTEBOL_DATA_URL)));
});

test('fetchFutebolDados lança erro quando tudo falha ou o formato é inválido', async () => {
  await assert.rejects(() => fetchFutebolDados(async () => { throw new Error('sem rede'); }));
  await assert.rejects(() => fetchFutebolDados(async () => '{"eventos":"não-lista"}'));
});

test('getFutebolDados usa o cache por 60 s e refaz depois', async () => {
  clearFutebolCache();
  let calls = 0;
  const payload = JSON.stringify({ atualizado: null, fonte: 'Football-Data.org', eventos: [] });
  const fetcher = async () => { calls += 1; return payload; };
  await getFutebolDados(fetcher, 1000);
  await getFutebolDados(fetcher, 1000 + 30_000);
  assert.equal(calls, 1);
  await getFutebolDados(fetcher, 1000 + 61_000);
  assert.equal(calls, 2);
  clearFutebolCache();
});
