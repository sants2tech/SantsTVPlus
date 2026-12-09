import test from 'node:test';
import assert from 'node:assert/strict';
import {
  dedupeEPGPrograms,
  elapsedProgramPercent,
  getCurrentAndNextEPG,
  normalizeChannelName,
  parseEPGDate,
  parseEPGJSON,
  remainingProgramPercent,
  resolveChannelEPG,
} from './epg';
import type { ChannelDBRecord } from '../types/media';

test('normalizeChannelName strips accents, quality suffixes, and punctuation', () => {
  assert.equal(normalizeChannelName('Globo SP FHD'), 'globo sp');
  assert.equal(normalizeChannelName('Telecine Action 4K'), 'telecine action');
  assert.equal(normalizeChannelName('Band News HD'), 'band news');
});

test('parseEPGDate parses XMLTV, ISO 8601, and Unix timestamps', () => {
  const xmltvUtc = parseEPGDate('20261119120000 +0000');
  assert.equal(xmltvUtc, Date.UTC(2026, 10, 19, 12, 0, 0));

  const xmltvBr = parseEPGDate('20261119090000 -0300');
  assert.equal(xmltvBr, Date.UTC(2026, 10, 19, 12, 0, 0));

  const iso = parseEPGDate('2026-11-19T12:00:00Z');
  assert.equal(iso, Date.UTC(2026, 10, 19, 12, 0, 0));

  const sec = parseEPGDate(1700000000);
  assert.equal(sec, 1700000000 * 1000);
});

test('getCurrentAndNextEPG finds active and upcoming programs', () => {
  const now = Date.UTC(2026, 10, 19, 12, 30, 0);
  const res = getCurrentAndNextEPG(
    {
      source: 'test',
      programs: [
        { start: '2026-11-19T11:00:00Z', stop: '2026-11-19T12:00:00Z', title: 'Anterior' },
        { start: '2026-11-19T12:00:00Z', stop: '2026-11-19T13:00:00Z', title: 'Atual' },
        { start: '2026-11-19T13:00:00Z', stop: '2026-11-19T14:00:00Z', title: 'Próximo' },
      ],
    },
    now
  );
  assert.equal(res.current?.title, 'Atual');
  assert.equal(res.next?.title, 'Próximo');
  assert.equal(elapsedProgramPercent(res.current, now), 50);
  assert.equal(remainingProgramPercent(res.current, now), 50);
});

test('parseEPGJSON indexes by id and normalized channel name without overlapping duplicates', () => {
  const parsed = parseEPGJSON({
    channel_names: { '101': 'SporTV HD', '102': 'SporTV FHD' },
    channels: {
      '101': [
        { start: '2026-11-19T13:00:00Z', stop: '2026-11-19T14:00:00Z', title: 'Jogo 2' },
        { start: '2026-11-19T12:00:00Z', stop: '2026-11-19T13:00:00Z', title: 'Jogo 1' },
      ],
      '102': [
        { start: '2026-11-19T12:00:00Z', stop: '2026-11-19T13:05:00Z', title: 'Jogo 1 Duplicado' },
      ],
    },
  });
  assert.equal(parsed['id:101'][0].title, 'Jogo 1');
  assert.equal(parsed['sportv'].length, 2);
  assert.equal(parsed['sportv'][1].title, 'Jogo 2');
});

test('dedupeEPGPrograms removes overlapping alias duplicates and invalid intervals', () => {
  const out = dedupeEPGPrograms([
    { start: '2026-11-19T12:00:00Z', stop: '2026-11-19T12:30:00Z', title: 'Alvinnn!!! E os Esquilos' },
    { start: '2026-11-19T12:00:00Z', stop: '2026-11-19T12:31:00Z', title: 'Alvinnn!!! E Os Esquilos' },
    { start: '2026-11-19T12:30:00Z', stop: '2026-11-19T13:00:00Z', title: 'Miraculous' },
  ]);
  assert.equal(out.length, 2);
  assert.equal(out[0].title, 'Alvinnn!!! E os Esquilos');
  assert.equal(out[1].title, 'Miraculous');
});

test('resolveChannelEPG resolves epgIds and aliases from channel DB', () => {
  const db = new Map<string, ChannelDBRecord>([
    [
      'ch-1',
      {
        id: 'ch-1',
        name: 'ESPN Brasil',
        epg_id: 'espn.br',
        aliases: ['ESPN HD', 'ESPN 1'],
      },
    ],
  ]);
  const resolved = resolveChannelEPG({ stream_id: 'ch-1', name: 'ESPN Brasil HD' }, db);
  assert.deepEqual(resolved.epgIds, ['espn.br', 'ch-1']);
  assert.ok(resolved.candidates.includes('espn brasil'));
  assert.ok(resolved.candidates.includes('espn'));
});

test('parseEPGJSON parses embedtv.cc epg_all array format and infers stop times', () => {
  const parsed = parseEPGJSON([
    {
      id: 'ae',
      data: [
        {
          title: 'Trato Feito',
          desc: null,
          start_date: '2026-11-19T12:00:00-03:00',
        },
        {
          title: 'Quem Dá Mais?',
          desc: 'Leilão de depósitos',
          start_date: '2026-11-19T13:30:00-03:00',
        },
      ],
    },
  ]);

  const list = parsed['id:ae'];
  assert.ok(list);
  assert.equal(list.length, 2);
  assert.equal(list[0].title, 'Trato Feito');
  assert.equal(list[0].desc, '');
  assert.equal(parseEPGDate(list[0].start), Date.UTC(2026, 10, 19, 15, 0, 0));
  assert.equal(parseEPGDate(list[0].stop), Date.UTC(2026, 10, 19, 16, 30, 0));

  assert.equal(list[1].title, 'Quem Dá Mais?');
  assert.equal(list[1].desc, 'Leilão de depósitos');
  // Last entry without next start defaults to +60 min
  assert.equal(parseEPGDate(list[1].stop), Date.UTC(2026, 10, 19, 17, 30, 0));
});

test('parseEPGJSON parses SantsTV { g: { slug: [[startSec, stopSec, title, desc]] } } format', () => {
  const t1 = Math.floor(Date.UTC(2026, 11, 8, 15, 0, 0) / 1000);
  const t2 = Math.floor(Date.UTC(2026, 11, 8, 16, 0, 0) / 1000);
  const parsed = parseEPGJSON({
    v: 1,
    gerado: t1,
    g: {
      'band-news': [[t1, t2, 'Jornal BandNews', 'Notícias ao vivo']],
      'globo-sp': [[t1, t2, 'Jornal Hoje', 'Edição SP']],
    },
  });

  assert.equal(parsed['id:band-news']?.[0].title, 'Jornal BandNews');
  assert.equal(parsed['band news']?.[0].title, 'Jornal BandNews');
  assert.equal(parsed['bandnews']?.[0].title, 'Jornal BandNews');
  assert.equal(parsed['id:globo-sp']?.[0].title, 'Jornal Hoje');
  assert.equal(parsed['globo sp']?.[0].desc, 'Edição SP');
});
