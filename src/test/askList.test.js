// "Ask Claude for a list" (report 2026-12-21: "somebody's asking about my
// bottom 10 … I don't really know how I could filter down to that exactly").
// The device half answers Claude's searches from the library; these pin that
// the answers are the right films in the right order.
import { describe, it, expect } from 'vitest';
import { libraryRows, searchFilms, filterRows, libraryOverview, resolveList, answerTurn, sharedListUrl, matches, cleanRows } from '@/assets/javascript/askList.js';

const entry = (id, title, score, { year = 1990, director = 'Someone', cast = [], genres = ['Drama'], ratings = [{ date: '2024-05-15', medium: 'Streaming', tags: [] }], runtime = 100 } = {}) => ({
  dbKey: `k-${id}`,
  movie: {
    id,
    title,
    release_date: `${year}-06-15`,
    runtime,
    poster_path: `/p${id}.jpg`,
    genres: genres.map((name) => ({ name })),
    cast: cast.map((name) => ({ name })),
    crew: [{ name: director, job: 'Director' }]
  },
  ratings,
  score
});

const library = [
  entry(1, 'Heat', 9.1, { year: 1995, director: 'Michael Mann', genres: ['Crime'] }),
  entry(2, 'The Sting', 8.4, { year: 1973, cast: ['Paul Newman', 'Robert Redford'] }),
  entry(3, 'Cars 3', 3.2, { year: 2017, cast: ['Owen Wilson'], genres: ['Animation'] }),
  entry(4, 'Cool Hand Luke', 8.9, { year: 1967, cast: ['Paul Newman'], ratings: [{ date: '2021-03-10', medium: 'Theater', tags: [{ title: 'New to me' }] }, { date: '2025-02-12', medium: 'Blu-ray', tags: [] }] }),
  entry(5, 'Movie 43', 1.1, { year: 2013 }),
  entry(6, 'Mid', 6.5, { year: 2001 })
];
const ranks = new Map([...library].sort((a, b) => b.score - a.score).map((e, i) => [e.dbKey, i + 1]));
const rows = libraryRows(library, { scoreOf: (e) => e.score, rankOf: (e) => ranks.get(e.dbKey) });

describe('answering a search', () => {
  it('a bottom list is the lowest scores first', () => {
    const answer = searchFilms(rows, { sortBy: 'score', order: 'asc', limit: 3 });
    expect(answer.total).toBe(6);
    expect(answer.films.map((f) => f.title)).toEqual(['Movie 43', 'Cars 3', 'Mid']);
    expect(answer.films[0].rank).toBe(6);
  });

  it('finds a person by surname, best first', () => {
    const answer = searchFilms(rows, { person: 'newman', role: 'cast' });
    expect(answer.films.map((f) => f.title)).toEqual(['Cool Hand Luke', 'The Sting']);
  });

  it('a director is not a cast member', () => {
    expect(filterRows(rows, { person: 'Michael Mann', role: 'cast' })).toHaveLength(0);
    expect(filterRows(rows, { person: 'Michael Mann', role: 'director' }).map((r) => r.title)).toEqual(['Heat']);
  });

  it('a viewing filter needs one viewing that fits all of it', () => {
    expect(filterRows(rows, { medium: 'theater', watchedFrom: '2021-01-01', watchedTo: '2021-12-31' }).map((r) => r.title)).toEqual(['Cool Hand Luke']);
    expect(filterRows(rows, { medium: 'theater', watchedFrom: '2025-01-01' })).toHaveLength(0);
    expect(filterRows(rows, { tag: 'new to me' }).map((r) => r.title)).toEqual(['Cool Hand Luke']);
  });

  it('years, scores and watch counts bound the rows', () => {
    expect(filterRows(rows, { releaseYearFrom: 1960, releaseYearTo: 1979 }).map((r) => r.title).sort()).toEqual(['Cool Hand Luke', 'The Sting']);
    expect(filterRows(rows, { minScore: 9 }).map((r) => r.title)).toEqual(['Heat']);
    expect(filterRows(rows, { minWatches: 2 }).map((r) => r.title)).toEqual(['Cool Hand Luke']);
  });

  it('firstWatch holds the dates and tag to the first time he saw it', () => {
    const seen = (id, title, ratings) => entry(id, title, 5, { ratings });
    const some = libraryRows([
      seen(1, 'New this year', [{ date: '2026-02-02T12:00:00', medium: 'Theater', tags: [] }]),
      seen(2, 'Old friend', [{ date: '2019-01-01T12:00:00', medium: 'Streaming', tags: [] }, { date: '2026-03-03T12:00:00', medium: 'Theater', tags: [] }]),
      seen(3, 'Last year', [{ date: '2025-06-06T12:00:00', medium: 'Theater', tags: [] }])
    ], { scoreOf: (e) => e.score });
    const year = { watchedFrom: '2026-01-01', watchedTo: '2026-12-31' };
    expect(filterRows(some, year).map((r) => r.title).sort()).toEqual(['New this year', 'Old friend']);
    expect(filterRows(some, { ...year, firstWatch: true }).map((r) => r.title)).toEqual(['New this year']);
    // Sorted by when watched under a filter, a film sits at its viewing that fits.
    const mixed = libraryRows([
      seen(1, 'Theater in March, home in June', [{ date: '2026-03-03T12:00:00', medium: 'Theater', tags: [] }, { date: '2026-06-06T12:00:00', medium: 'Streaming', tags: [] }]),
      seen(2, 'Theater in April', [{ date: '2026-04-04T12:00:00', medium: 'Theater', tags: [] }])
    ], { scoreOf: (e) => e.score });
    expect(searchFilms(mixed, { medium: 'Theater', sortBy: 'watched', order: 'asc' }).films.map((r) => r.title)).toEqual(['Theater in March, home in June', 'Theater in April']);
    const brief = searchFilms(some, { title: 'Old friend' }).films[0];
    expect(brief).toMatchObject({ firstWatched: '2019-01-01', lastWatched: '2026-03-03' });
  });

  it('takes a search as it comes: numbers sent as text, junk dropped', () => {
    expect(searchFilms(rows, { minScore: '9', limit: '5', nonsense: { a: 1 }, title: 7 }).films.map((r) => r.title)).toEqual(['Heat']);
    expect(searchFilms(rows, null).total).toBe(rows.length);
  });

  it('caps a page at 100 rows, reads on with offset, and keeps each row short', () => {
    const many = libraryRows(Array.from({ length: 90 }, (_, i) => entry(100 + i, `Film ${i}`, i / 10)), { scoreOf: (e) => e.score });
    const answer = searchFilms(many, { limit: 500 });
    expect(answer.total).toBe(90);
    expect(answer.films).toHaveLength(90);
    const more = Array.from({ length: 150 }, (_, i) => ({ ...many[0], id: 5000 + i }));
    expect(searchFilms(more, { limit: 500 }).films).toHaveLength(100);
    const next = searchFilms(more, { limit: 100, offset: 100 });
    expect(next).toMatchObject({ total: 150, offset: 100 });
    expect(next.films).toHaveLength(50);
    expect(Object.keys(answer.films[0])).not.toContain('cast');
  });

  it('answers every search in a turn, by its id', () => {
    const turn = { role: 'assistant', content: [{ type: 'text', text: 'Looking' }, { type: 'tool_use', id: 'a', name: 'search_my_films', input: { minScore: 9 } }, { type: 'tool_use', id: 'b', name: 'search_my_films', input: { title: 'sting' } }] };
    const answer = answerTurn(rows, turn);
    expect(answer.role).toBe('user');
    expect(answer.content.map((c) => c.tool_use_id)).toEqual(['a', 'b']);
    expect(JSON.parse(answer.content[1].content).films[0].title).toBe('The Sting');
  });
});

describe('the finished list', () => {
  it('keeps the order Claude gave and drops ids not in the library', () => {
    const list = resolveList(rows, { title: 'My bottom 2', intro: 'Lowest first.', films: [{ id: 5, note: 'the worst' }, { id: 999, note: 'made up' }, { id: 3, note: '' }] });
    expect(list.films.map((f) => f.title)).toEqual(['Movie 43', 'Cars 3']);
    expect(list.films[0]).toMatchObject({ dbKey: 'k-5', poster: '/p5.jpg', score: 1.1, note: 'the worst' });
  });

  it('the link names the list, never the account', () => {
    expect(sharedListUrl('abcDEF123_-x')).toBe('https://www.cinemaroll.org/list/abcDEF123_-x');
  });
});

describe('the overview sent with the ask', () => {
  it('counts the library and names its mediums and tags', () => {
    const overview = libraryOverview(rows);
    expect(overview.films).toBe(6);
    expect(overview.releasedFrom).toBe(1967);
    expect(overview.mediums).toContain('Theater');
    expect(overview.tags).toEqual(['New to me']);
  });
});

describe('matching words', () => {
  it('folds accents and roman numerals', () => {
    expect(matches('amelie', 'Amélie')).toBe(true);
    expect(matches('godfather part 2', 'The Godfather Part II')).toBe(true);
    expect(matches('newman', 'Robert Redford')).toBe(false);
  });
});

// 2026-12-22: the server answers the searches from a copy of these rows, so
// what the phone sends must search the same, and a bad row must not break it.
describe('the rows the server gets', () => {
  it('search the same as the phone\'s own, without the account keys', () => {
    const sent = cleanRows(JSON.parse(JSON.stringify(rows)));
    expect(sent.some((row) => 'dbKey' in row)).toBe(false);
    for (const q of [{ sortBy: 'score', order: 'asc', limit: 3 }, { person: 'newman' }, { medium: 'theater' }, { genre: 'crime' }]) {
      expect(searchFilms(sent, q)).toEqual(searchFilms(rows, q));
    }
  });

  it('a malformed row is dropped or mended, never thrown on', () => {
    const sent = cleanRows([null, { id: 'x', title: 'No id' }, { id: 7, title: 'Bare' }, { id: 8, title: 'Odd', cast: 'not a list', viewings: [null, { tags: [1, 'kept'] }], crew: [{ job: 5, name: 'N' }, {}] }]);
    expect(sent.map((row) => row.title)).toEqual(['Bare', 'Odd']);
    expect(sent[1].cast).toEqual([]);
    expect(sent[1].viewings).toEqual([{ date: null, medium: null, tags: ['kept'] }]);
    expect(sent[1].crew).toEqual([{ job: '', name: 'N' }]);
    expect(() => searchFilms(sent, { person: 'n', medium: 'x', minWatches: 1 })).not.toThrow();
  });
});
