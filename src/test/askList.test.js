// "Ask Claude for a list" (report 2026-12-21: "somebody's asking about my
// bottom 10 … I don't really know how I could filter down to that exactly").
// The device half answers Claude's searches from the library; these pin that
// the answers are the right films in the right order.
import { describe, it, expect } from 'vitest';
import { libraryRows, filmAwards, searchFilms, countFilms, filterRows, libraryOverview, resolveList, answerTurn, sharedListUrl, matches, cleanRows } from '@/assets/javascript/askList.js';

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

  // Matt, 2026-12-26: "I really want to be able to just ask it anything about my entire database".
  describe('the whole database', () => {
    const film = (id, title, extra = {}) => ({ dbKey: `k${id}`, score: 5, movie: { id, title, release_date: '1995-06-01', runtime: 120, budget: 1000000, crew: [{ job: 'Director', name: 'Someone' }], cast: [{ name: 'An Actor' }], genres: [{ name: 'Drama' }], locations: [{ name: 'Paris', type: 'narrative' }, { name: 'Prague', type: 'filming' }], periods: [{ name: 'the war', start: 1942, end: 1944 }] }, ratings: [{ date: '2023-03-03T12:00:00', medium: 'Theater', tags: [], love: '6', soundtrack: '4', stickiness: 2 }, { date: '2025-05-05T12:00:00', medium: 'Streaming', tags: [], love: '9', soundtrack: '8', stickiness: 4 }], ...extra });
    const entries = [film(1, 'One'), film(2, 'Two', { ratings: [{ date: '2025-01-01T12:00:00', medium: 'Theater', tags: [], love: '3', soundtrack: '10' }] })];
    const awards = filmAwards(entries, {
      academy: [{ tmdb: '1', year: 1995, category: 'Best Picture', isWinner: '1', names: [{ name: 'A Producer' }] }, { tmdb: '999', year: 1995, category: 'Best Picture', isWinner: '0', names: [] }],
      mine: {
        wins: [{ year: 1995, categoryKey: 'bestActress', expanded: { name: 'Jane Doe', movieId: 2, movie: { id: 2 } } }],
        nominations: [{ year: 1995, categoryKey: 'bestActress', expanded: { name: 'Jane Doe', movieId: 2, movie: { id: 2 } } }, { year: 1995, categoryKey: 'custom-needle-drop', expanded: { movie: { id: 1 } } }]
      },
      categoryNames: { bestActress: 'Best Actress' },
      awardsName: 'The Groskers',
      otherOf: (movie) => (movie.id === 1 ? { wins: [{ ceremony: 'Golden Globe Awards', category: 'Best Drama', year: 1995 }], nominations: [] } : { wins: [], nominations: [] })
    });
    const full = cleanRows(libraryRows(entries, { scoreOf: (e) => e.score, viewingScoresOf: (e) => e.ratings.map((r) => Number(r.love)), awardsOf: (e) => awards.get(e.movie.id) || [] }));

    it('a row carries each viewing\'s scores, places, story years, money and awards', () => {
      expect(full[0].viewings[0]).toEqual({ date: '2023-03-03', medium: 'Theater', tags: [], score: 6, cat: { love: 6, soundtrack: 4, stickiness: 2 } });
      // The film's category scores are its latest viewing's.
      expect(full[0].cat).toEqual({ love: 9, soundtrack: 8, stickiness: 4 });
      expect(full[0]).toMatchObject({ budget: 1000000, setIn: ['Paris'], filmedIn: ['Prague'], periods: [{ name: 'the war', start: 1942, end: 1944 }] });
      expect(full[0].awards).toEqual([
        { by: 'oscars', year: 1995, category: 'Best Picture', won: true, who: ['A Producer'] },
        { by: 'mine', as: 'The Groskers', year: 1995, category: 'needle-drop', won: false, who: [] },
        { by: 'golden globes', year: 1995, category: 'Best Drama', won: true, who: [] }
      ]);
      // A winner is stored among the nominees too: one award, not two.
      expect(full[1].awards).toEqual([{ by: 'mine', as: 'The Groskers', year: 1995, category: 'Best Actress', won: true, who: ['Jane Doe'] }]);
    });

    it('filters on them', () => {
      const titles = (q) => filterRows(full, q).map((r) => r.title);
      expect(titles({ scoreOn: 'soundtrack', minScore: 9 })).toEqual(['Two']);
      expect(titles({ award: 'mine', awardResult: 'won' })).toEqual(['Two']);
      expect(titles({ award: 'mine', awardResult: 'nominated' })).toEqual(['One']);
      expect(titles({ awardPerson: 'jane doe' })).toEqual(['Two']);
      expect(titles({ award: 'oscars', awardCategory: 'picture' })).toEqual(['One']);
      expect(titles({ setIn: 'paris' })).toEqual(['One', 'Two']);
      expect(titles({ storyYearFrom: 1950 })).toEqual([]);
      expect(titles({ storyYearFrom: 1940, storyYearTo: 1943 })).toEqual(['One', 'Two']);
      expect(titles({ maxWatches: 1 })).toEqual(['Two']);
      // His score rose from 6 to 9 between the two viewings of One.
      expect(titles({ rescored: 'higher' })).toEqual(['One']);
      expect(titles({ rescored: 'lower' })).toEqual([]);
      expect(searchFilms(full, { rescored: 'any', sortBy: 'scoreChange' }).films[0]).toMatchObject({ firstScore: 6, latestScore: 9, scoreChange: 3 });
      expect(titles({ minBudget: 2000000 })).toEqual([]);
    });

    it('counts films in groups, and viewings for the viewing kinds', () => {
      expect(countFilms(full, {}).all).toMatchObject({ films: 2, viewings: 3, averageScore: 5, hours: 4, hoursCountingEveryViewing: 6 });
      const byYear = countFilms(full, { groupBy: 'watchYear' });
      expect(byYear.groups.map((g) => [g.name, g.films, g.viewings])).toEqual([['2023', 1, 1], ['2025', 2, 2]]);
      const theater = countFilms(full, { groupBy: 'watchYear', medium: 'Theater' });
      expect(theater.groups.map((g) => [g.name, g.viewings])).toEqual([['2023', 1], ['2025', 1]]);
      expect(countFilms(full, { groupBy: 'awardGiver' }).groups.map((g) => g.name).sort()).toEqual(['The Groskers', 'golden globes', 'oscars']);
      expect(countFilms(full, { groupBy: 'director', minFilms: 2 }).groups).toEqual([{ name: 'Someone', films: 2, averageScore: 5, hours: 4, best: 'One (1995)' }]);
      expect(countFilms(full, { groupBy: 'nonsense' }).error).toMatch(/groupBy/);
    });

    it('says what the copy carries, so nothing is promised that isn\'t there', () => {
      expect(libraryOverview(full)).toMatchObject({ has: { categoryScores: true, scoreOfEachViewing: true, budgets: 2, filmsWithPlaces: 2, awards: { oscars: 1, mine: 2, 'golden globes': 1 } }, hisOwnAwardsAreCalled: 'The Groskers' });
      // Rows from an app still on the old version carry none of it.
      expect(libraryOverview(rows).has).toMatchObject({ categoryScores: false, scoreOfEachViewing: false, awards: {} });
    });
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
