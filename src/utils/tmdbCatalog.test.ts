import test from 'node:test';
import assert from 'node:assert/strict';
import { mapDiscoverItem, releasesWindow8Months } from '../../api/discover';
import { pickCertification } from '../../api/certification';
import {
  attachTmdbMeta,
  certificationBadgeClass,
  certificationLabel,
  intersectDiscoverWithLocal,
  isLancamentosCategoryId,
  isTmdbCategoryId,
  matchLocalItem,
  buildLocalTitleIndex,
  normalizeTmdbTitle,
  tmdbGenreCategoryId,
  tmdbGenreIdFromCategoryId,
  tmdbTitleScore,
  type TmdbDiscoverItem,
} from './tmdbCatalog';
import type { MediaItem } from '../types/media';

function discoverItem(partial: Partial<TmdbDiscoverItem>): TmdbDiscoverItem {
  return {
    tmdbId: 1,
    title: 'Matrix',
    year: '1999',
    releaseDate: '1999-03-31',
    poster: 'https://image.tmdb.org/t/p/w500/x.jpg',
    genreIds: [28],
    genres: ['Ação'],
    voteAverage: 8.2,
    overview: 'Um hacker descobre a verdade.',
    ...partial,
  };
}

function localItem(partial: Partial<MediaItem>): MediaItem {
  return {
    id: 'santstv-filme:matrix-1999',
    stream_id: 'santstv-filme:matrix-1999',
    name: 'Matrix',
    year: '1999',
    stream_type: 'movie',
    _view: 'filmes',
    ...partial,
  };
}

test('releasesWindow8Months: janela de 8 meses até hoje, em ordem', () => {
  const { gte, lte } = releasesWindow8Months(new Date('2026-12-09T12:00:00Z'));
  assert.equal(gte, '2026-04-09');
  assert.equal(lte, '2026-12-09');
  const { gte: g2, lte: l2 } = releasesWindow8Months(new Date('2026-03-15T00:00:00Z'));
  assert.equal(g2, '2025-07-15');
  assert.equal(l2, '2026-03-15');
});

test('normalizeTmdbTitle e tmdbTitleScore: mesmo critério do /api/poster', () => {
  assert.equal(normalizeTmdbTitle('The Matrix'), 'matrix');
  assert.equal(normalizeTmdbTitle('A Origem'), 'origem');
  assert.equal(tmdbTitleScore('Matrix', 'The Matrix'), 1);
  assert.ok(tmdbTitleScore('A Origem', 'Origem') >= 0.6);
  assert.ok(tmdbTitleScore('Breaking Bad', 'Breaking Dad') < 0.6);
  assert.equal(tmdbTitleScore('Matrix', 'Titanic'), 0);
});

test('matchLocalItem: casa por título+ano, rejeita ano diferente e título diferente', () => {
  const index = buildLocalTitleIndex([
    localItem({}),
    localItem({ id: 'santstv-filme:titanic-1997', name: 'Titanic', year: '1997' }),
  ]);
  const hit = matchLocalItem(discoverItem({}), index);
  assert.equal(hit?.name, 'Matrix');
  assert.equal(matchLocalItem(discoverItem({ year: '2003' }), index), null);
  assert.equal(matchLocalItem(discoverItem({ title: 'Avatar' }), index), null);
  assert.equal(matchLocalItem(discoverItem({ title: '' }), index), null);
});

test('intersectDiscoverWithLocal: só locais, na ordem do TMDB, com metadados', () => {
  const locals = [
    localItem({}),
    localItem({
      id: 'santstv-filme:titanic-1997',
      stream_id: 'santstv-filme:titanic-1997',
      name: 'Titanic',
      year: '1997',
    }),
  ];
  const out = intersectDiscoverWithLocal(
    [
      discoverItem({ tmdbId: 2, title: 'Titanic', year: '1997', voteAverage: 7.8 }),
      discoverItem({ tmdbId: 3, title: 'Avatar', year: '2009' }),
      discoverItem({ tmdbId: 1, title: 'Matrix', year: '1999' }),
      discoverItem({ tmdbId: 1, title: 'Matrix', year: '1999' }),
    ],
    locals
  );
  // Avatar não existe localmente: fora. Matrix duplicado: uma vez só.
  assert.deepEqual(
    out.map((i) => i.name),
    ['Titanic', 'Matrix']
  );
  const matrix = out.find((i) => i.name === 'Matrix');
  assert.equal(matrix?._tmdbId, 1);
  assert.equal(matrix?.rating, 8.2);
  assert.deepEqual(matrix?.genres, ['Ação']);
  assert.ok(matrix?.cover?.includes('image.tmdb.org'));
  assert.equal(matrix?.overview, 'Um hacker descobre a verdade.');
});

test('attachTmdbMeta não apaga dados locais que já existam', () => {
  const item = localItem({ cover: 'https://local/capa.jpg', rating: 9, genres: ['Ficção'] });
  const out = attachTmdbMeta(item, discoverItem({}));
  assert.equal(out.cover, 'https://local/capa.jpg');
  assert.equal(out.rating, 9);
  assert.deepEqual(out.genres, ['Ficção']);
  assert.equal(out._tmdbId, 1);
});

test('pickCertification: BR primeiro, senão US, senão null', () => {
  assert.equal(
    pickCertification([
      ['US', 'PG-13'],
      ['BR', '14'],
    ]),
    '14'
  );
  assert.equal(
    pickCertification([
      ['US', 'R'],
      ['FR', '16'],
    ]),
    'R'
  );
  assert.equal(pickCertification([['BR', '']]), null);
  assert.equal(pickCertification([]), null);
  assert.equal(pickCertification([['BR', 'L']]), 'L');
});

test('mapDiscoverItem: mapeia campos e nomes de géneros, rejeita sem id/título', () => {
  const names = new Map([
    [28, 'Ação'],
    [12, 'Aventura'],
  ]);
  const mapped = mapDiscoverItem(
    {
      id: 603,
      title: 'Matrix',
      release_date: '1999-03-31',
      poster_path: '/x.jpg',
      genre_ids: [28, 12, 999],
      vote_average: 8.2,
      overview: 'Sinopse.',
    },
    names
  );
  assert.equal(mapped?.tmdbId, 603);
  assert.equal(mapped?.year, '1999');
  assert.equal(mapped?.poster, 'https://image.tmdb.org/t/p/w500/x.jpg');
  assert.deepEqual(mapped?.genres, ['Ação', 'Aventura']);
  assert.equal(mapped?.voteAverage, 8.2);
  assert.equal(mapDiscoverItem({ title: 'Sem id' }, names), null);
  assert.equal(mapDiscoverItem({ id: 5 }, names), null);
});

test('ids de categoria TMDB: ida e volta', () => {
  assert.equal(tmdbGenreCategoryId(28), 'tmdb:genre:28');
  assert.equal(tmdbGenreIdFromCategoryId('tmdb:genre:28'), 28);
  assert.equal(tmdbGenreIdFromCategoryId('tmdb:genre:abc'), 0);
  assert.equal(tmdbGenreIdFromCategoryId('cat-kids'), 0);
  assert.equal(isTmdbCategoryId('tmdb:lancamentos'), true);
  assert.equal(isTmdbCategoryId('cat-kids'), false);
  assert.equal(isLancamentosCategoryId('tmdb:lancamentos'), true);
  assert.equal(isLancamentosCategoryId('tmdb:genre:28'), false);
});

test('certificationBadgeClass: cores do padrão brasileiro', () => {
  assert.match(certificationBadgeClass('L'), /16A34A/);
  assert.match(certificationBadgeClass('12'), /CA8A04/);
  assert.match(certificationBadgeClass('18'), /7F1D1D/);
  assert.match(certificationBadgeClass('TV-MA'), /17213B/);
  assert.equal(certificationLabel(' 12 '), '12');
});
