// SantsTV+ — retomar séries e próximo episódio
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearSeriesResume,
  episodeLabel,
  findEpisode,
  firstEpisode,
  formatResumeTime,
  isResumeFinished,
  loadSeriesResume,
  memoryResumeStorage,
  nextEpisode,
  saveSeriesResume,
  type SeriesResume,
} from './seriesResume';
import type { SantsTVEpisode } from '../types/media';

const EPS: Record<string, SantsTVEpisode[]> = {
  '0': [{ season: '0', episode: '1' }],
  '1': [
    { season: '1', episode: '1' },
    { season: '1', episode: '2' },
    { season: '1', episode: '3' },
  ],
  '2': [
    { season: '2', episode: '1' },
    { season: '2', episode: '2' },
  ],
  '10': [{ season: '10', episode: '1' }],
};

test('firstEpisode salta os especiais (T0) e devolve T1 E1', () => {
  assert.deepEqual(firstEpisode(EPS), { season: '1', episode: '1' });
  assert.deepEqual(firstEpisode({ '0': [{ season: '0', episode: '2' }] }), {
    season: '0',
    episode: '2',
  });
  assert.equal(firstEpisode({}), undefined);
  assert.equal(firstEpisode(null), undefined);
});

test('nextEpisode a meio da temporada avança um episódio', () => {
  assert.deepEqual(nextEpisode(EPS, '1', '1'), { season: '1', episode: '2' });
});

test('nextEpisode no fim da temporada salta para a seguinte', () => {
  assert.deepEqual(nextEpisode(EPS, '1', '3'), { season: '2', episode: '1' });
  // Ordenação numérica das temporadas: da T2 vai para a T10, não para "T10" por ordem de texto.
  assert.deepEqual(nextEpisode(EPS, '2', '2'), { season: '10', episode: '1' });
});

test('nextEpisode no último episódio da série devolve null', () => {
  assert.equal(nextEpisode(EPS, '10', '1'), null);
  // Temporada inexistente (retomar velho): volta ao primeiro episódio.
  assert.deepEqual(nextEpisode(EPS, '9', '9'), { season: '1', episode: '1' });
});

test('findEpisode encontra por temporada e episódio', () => {
  assert.deepEqual(findEpisode(EPS, '2', '2'), { season: '2', episode: '2' });
  assert.equal(findEpisode(EPS, '3', '1'), undefined);
});

test('isResumeFinished: últimos 15 s contam como terminado', () => {
  const base: SeriesResume = { season: '1', episode: '2', time: 100, duration: 1000, updatedAt: 0 };
  assert.equal(isResumeFinished(base), false);
  assert.equal(isResumeFinished({ ...base, time: 990 }), true);
  assert.equal(isResumeFinished({ ...base, time: 985 }), true);
  assert.equal(isResumeFinished({ ...base, duration: 0 }), false);
  assert.equal(isResumeFinished(null), false);
});

test('formatResumeTime: 12:34 e 1:02:03', () => {
  assert.equal(formatResumeTime(754), '12:34');
  assert.equal(formatResumeTime(3723), '1:02:03');
  assert.equal(formatResumeTime(0), '00:00');
  assert.equal(formatResumeTime(NaN), '00:00');
});

test('episodeLabel: T1 E3', () => {
  assert.equal(episodeLabel({ season: '1', episode: '3' }), 'T1 E3');
});

test('guardar/carregar/apagar retomar (armazenamento em memória)', () => {
  const store = memoryResumeStorage();
  const key = 'santstv-series-resume-v1';
  assert.equal(loadSeriesResume(store, key, 'serie-1'), null);
  const resume: SeriesResume = { season: '2', episode: '1', time: 754, duration: 3000, updatedAt: 0 };
  saveSeriesResume(store, key, 'serie-1', resume);
  const loaded = loadSeriesResume(store, key, 'serie-1');
  assert.equal(loaded?.season, '2');
  assert.equal(loaded?.episode, '1');
  assert.equal(loaded?.time, 754);
  assert.equal(loaded?.duration, 3000);
  assert.equal(typeof loaded?.updatedAt, 'number');
  // Outra série não é afetada.
  assert.equal(loadSeriesResume(store, key, 'serie-2'), null);
  saveSeriesResume(store, key, 'serie-1', { ...resume, time: 800 });
  assert.equal(loadSeriesResume(store, key, 'serie-1')?.time, 800);
  clearSeriesResume(store, key, 'serie-1');
  assert.equal(loadSeriesResume(store, key, 'serie-1'), null);
});

test('retomar corrompido ou inválido é ignorado sem rebentar', () => {
  const store = memoryResumeStorage();
  store.setItem('k', 'isto não é json');
  assert.equal(loadSeriesResume(store, 'k', 'x'), null);
  store.setItem('k', JSON.stringify({ x: { season: 1, episode: '1', time: -5 } }));
  assert.equal(loadSeriesResume(store, 'k', 'x'), null);
});
