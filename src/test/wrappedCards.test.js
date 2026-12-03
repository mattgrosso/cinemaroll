import { describe, it, expect } from 'vitest';
import {
  latestPerFilm,
  yearFingerprint,
  stuckHardest,
  placesOnScreen,
  erasOnScreen,
  theaterTrips,
  boxOfficeYear,
  hiddenGem,
  clubTwin,
  awardsBestPicture,
  filmPersonality,
  wrappedCards,
  money
} from '@/assets/javascript/wrapped.js';

// Wrapped (report 2026-12-02): Year in Review's findings as cards, plus new
// ones from the rest of the library's data. Each fact is null when there
// isn't enough to say something true, and its card then doesn't show.

const at = (month, day = 15) => new Date(2026, month, day, 20).getTime();

function viewing (id, { score = 7, month = 3, day = 15, rating = {}, movie = {}, releaseYear = 2020, runtime = 100 } = {}) {
  return {
    dbKey: `k${id}`,
    movie: { id, title: `Film ${id}`, poster_path: `/p${id}.jpg`, release_date: `${releaseYear}-06-15`, ...movie },
    at: at(month, day),
    year: 2026,
    day: `2026-${month + 1}-${day}`,
    score,
    runtime,
    releaseYear,
    rating: { calculatedTotal: score, ...rating }
  };
}

describe('latestPerFilm', () => {
  it('keeps one viewing per film, the latest', () => {
    const a = viewing(1, { month: 1, score: 6 });
    const b = viewing(1, { month: 5, score: 8 });
    expect(latestPerFilm([a, viewing(2), b]).map((v) => v.score)).toEqual([8, 7]);
  });
});

describe('yearFingerprint', () => {
  const norms = {
    love: { mean: 6, sd: 1 }, overall: { mean: 7, sd: 1 }, stickiness: { mean: 3, sd: 1 },
    story: { mean: 7, sd: 1 }, direction: { mean: 7, sd: 1 }, imagery: { mean: 7, sd: 1 },
    performance: { mean: 7, sd: 1 }, soundtrack: { mean: 7, sd: 1 }
  };
  const rated = (story, soundtrack) => ({ love: 6, overall: 7, stickiness: 3, story, direction: 7, imagery: 7, performance: 7, soundtrack });

  it('names the criterion the year ran highest and lowest against your norm', () => {
    const list = [1, 2, 3, 4, 5].map((id) => viewing(id, { rating: rated(9, 5) }));
    const print = yearFingerprint(list, norms);
    expect(print.high.key).toBe('story');
    expect(print.low.key).toBe('soundtrack');
  });

  it('says nothing on too few ratings, or when the year matched your norm', () => {
    expect(yearFingerprint([viewing(1, { rating: rated(9, 5) })], norms)).toBeNull();
    const flat = [1, 2, 3, 4, 5].map((id) => viewing(id, { rating: rated(7, 7) }));
    expect(yearFingerprint(flat, norms)).toBeNull();
  });

  it('leaves Letterboxd imports out (every criterion the same)', () => {
    const imported = [1, 2, 3, 4, 5].map((id) => viewing(id, { rating: { ...rated(9, 5), letterboxdStars: 4 } }));
    expect(yearFingerprint(imported, norms)).toBeNull();
  });
});

describe('stuckHardest', () => {
  it('picks the highest Stickiness given, score breaking ties', () => {
    const list = [
      viewing(1, { rating: { stickiness: 4 }, score: 9 }),
      viewing(2, { rating: { stickiness: 5 }, score: 7 }),
      viewing(3, { rating: { stickiness: 5 }, score: 8 }),
      viewing(4, { rating: {} })
    ];
    const result = stuckHardest(list);
    expect(result.viewing.movie.id).toBe(3);
    expect(result.stickiness).toBe(5);
  });

  it('never counts an unset Stickiness, and needs a few given', () => {
    expect(stuckHardest([viewing(1, { rating: { stickiness: 5 } }), viewing(2), viewing(3)])).toBeNull();
  });
});

describe('placesOnScreen and erasOnScreen', () => {
  const paris = { name: 'Paris', type: 'narrative' };
  const shotInRome = { name: 'Rome', type: 'filming' };

  it('ranks where stories were SET, not where they were filmed', () => {
    const list = [
      viewing(1, { movie: { locations: [paris, shotInRome] } }),
      viewing(2, { movie: { locations: [paris] } }),
      viewing(3, { movie: { locations: [shotInRome] } })
    ];
    const places = placesOnScreen(list);
    expect(places.top.name).toBe('Paris');
    expect(places.top.count).toBe(2);
    expect(places.places).toBe(1);
  });

  it('a rewatch does not count a place twice', () => {
    const list = [viewing(1, { month: 1, movie: { locations: [paris] } }), viewing(1, { month: 4, movie: { locations: [paris] } })];
    expect(placesOnScreen(list)).toBeNull();
  });

  it('finds the decade most visited on screen', () => {
    const seventies = { keywords: [{ name: '1970s' }] };
    const list = [
      viewing(1, { movie: seventies, releaseYear: 1997 }),
      viewing(2, { movie: seventies, releaseYear: 2010 }),
      viewing(3, { movie: { keywords: [{ name: '19th century' }] }, releaseYear: 2005 })
    ];
    const eras = erasOnScreen(list);
    expect(eras.top.label).toBe('1970s');
    expect(eras.deepest.bucket.label).toBe('19th century');
    expect(eras.past).toBe(3);
  });
});

describe('theaterTrips', () => {
  it('counts viewings marked Theater, and the best of them', () => {
    const list = [
      viewing(1, { rating: { medium: 'Theater' }, score: 8 }),
      viewing(2, { rating: { medium: 'theater' }, score: 9 }),
      viewing(3, { rating: { medium: 'Streaming' } })
    ];
    const trips = theaterTrips(list);
    expect(trips.count).toBe(2);
    expect(trips.minutes).toBe(200);
    expect(trips.best.movie.id).toBe(2);
  });

  it('is null with no theater trips', () => {
    expect(theaterTrips([viewing(1)])).toBeNull();
  });
});

describe('boxOfficeYear', () => {
  const index = { 1: { d: 500e6 }, 2: { d: 20e6 }, 3: { d: 90e6 }, 4: { d: 1e6 }, 5: { d: 3e6 } };
  const list = [1, 2, 3, 4, 5, 6].map((id) => viewing(id, { movie: { revenue: 999e6 } }));

  it('adds up the archive domestic grosses, biggest and smallest', () => {
    const money = boxOfficeYear(list, index);
    expect(money.total).toBe(614e6);
    expect(money.biggest.viewing.movie.id).toBe(1);
    expect(money.smallest.viewing.movie.id).toBe(4);
  });

  it('waits for the archive rather than mixing in TMDB numbers', () => {
    expect(boxOfficeYear(list, null)).toBeNull();
  });
});

describe('hiddenGem', () => {
  it('takes the least-logged film among your best of the year', () => {
    const list = [9, 8.8, 7, 6, 5, 4, 3, 2].map((score, i) => viewing(i + 1, { score }));
    const films = { 1: { rating: 4, ratingCount: 900000 }, 2: { rating: 3.5, ratingCount: 4200 }, 3: { rating: 3, ratingCount: 10 } };
    const gem = hiddenGem(list, films);
    expect(gem.viewing.movie.id).toBe(2);
    expect(gem.crowd).toBe(4200);
  });

  it('is null when every top film is popular', () => {
    const list = [9, 8, 7, 6].map((score, i) => viewing(i + 1, { score }));
    expect(hiddenGem(list, { 1: { rating: 4, ratingCount: 900000 } })).toBeNull();
  });
});

describe('clubTwin', () => {
  const list = [1, 2, 3, 4, 5].map((id) => viewing(id, { score: 5 + id }));
  const ratings = (offset) => Object.fromEntries([1, 2, 3, 4, 5].map((id) => [String(id), { r: 5 + id + offset }]));

  it('is the friend whose scores ran closest on this year\'s films', () => {
    const twin = clubTwin(list, [
      { name: 'Seth', profile: { ratings: ratings(2) } },
      { name: 'Natalie', profile: { ratings: ratings(0.5) } },
      { name: 'Shelf only', profile: {} }
    ]);
    expect(twin.name).toBe('Natalie');
    expect(twin.gap).toBeCloseTo(0.5);
    expect(twin.bothLoved.viewing.movie.id).toBe(5);
  });

  it('needs enough films in common', () => {
    expect(clubTwin(list.slice(0, 3), [{ name: 'Seth', profile: { ratings: ratings(0) } }])).toBeNull();
  });
});

describe('awardsBestPicture', () => {
  it('expands the year\'s Best Picture winner from the library', () => {
    const library = [{ movie: { id: 7, title: 'Winner' } }];
    const awards = { 2026: { categories: { bestPicture: { winner: { type: 'movie', movieId: 7 }, nominees: [{}, {}, {}] } } } };
    expect(awardsBestPicture(awards, 2026, library)).toEqual({ movie: library[0].movie, nominees: 3 });
    expect(awardsBestPicture(awards, 2025, library)).toBeNull();
  });
});

describe('filmPersonality', () => {
  it('reads the year the same way every time', () => {
    const list = Array.from({ length: 20 }, (unused, i) => viewing(i + 1, { releaseYear: 1975 }));
    const personality = filmPersonality({ viewings: list, year: 2026, firstTimeCount: 20, topGenre: 'Horror', averageDelta: 0.5 });
    expect(personality.title).toBe('The Time-Travelling Explorer');
    expect(personality.line).toBe('20 films, mostly from the 1970s, with a soft spot for horror, and a generous hand with scores.');
  });

  it('a big-screen year beats every other habit', () => {
    const list = Array.from({ length: 10 }, (unused, i) => viewing(i + 1, { releaseYear: 2026 }));
    const theater = { count: 5, share: 0.5 };
    expect(filmPersonality({ viewings: list, year: 2026, firstTimeCount: 10, theater, currentShare: 100 }).title)
      .toBe('The Up-to-the-Minute Big-Screen Regular');
  });
});

describe('wrappedCards', () => {
  it('is nothing for an empty year', () => {
    expect(wrappedCards({ year: 2026, viewings: [] })).toEqual([]);
  });

  it('opens with the year and closes on the personality, skipping cards with no fact', () => {
    const cards = wrappedCards({
      year: 2026,
      viewings: [viewing(1), viewing(2)],
      days: 2,
      minutes: 200,
      personality: { title: 'The Wide-Ranging Film Lover', line: '2 films.' }
    });
    expect(cards[0]).toMatchObject({ key: 'intro', big: '2026', headline: '2 films on 2 days.' });
    expect(cards.at(-1)).toMatchObject({ key: 'personality', big: 'The Wide-Ranging Film Lover', final: true });
    expect(cards.map((card) => card.key)).toEqual(['intro', 'personality']);
  });

  it('tells each new finding when there is one', () => {
    const v = viewing(1);
    const cards = wrappedCards({
      year: 2026,
      viewings: [v],
      sticky: { viewing: v, stickiness: 5 },
      theater: { count: 3, minutes: 360, best: v },
      twin: { name: 'Natalie', gap: 0.42, shared: [1, 2, 3, 4, 5], bothLoved: { viewing: v } },
      gem: { viewing: v, crowd: 4200 },
      awards: { movie: v.movie, nominees: 5 },
      awardsName: 'The Groskers'
    });
    const byKey = Object.fromEntries(cards.map((card) => [card.key, card]));
    expect(byKey.sticky.headline).toBe('Film 1 stayed with you hardest.');
    expect(byKey.theater.headline).toBe('trips to the theater, 6 hours on the big screen.');
    expect(byKey.twin.headline).toBe('5 films you both rated, 0.4 points apart on average.');
    expect(byKey.gem.headline).toContain('only 4,200 people');
    expect(byKey.awards.kicker).toBe('The Groskers, films of 2026');
  });
});

describe('money', () => {
  it('reads like a headline', () => {
    expect(money(2.34e9)).toBe('$2.3 billion');
    expect(money(84.4e6)).toBe('$84 million');
    expect(money(310000)).toBe('$310,000');
  });
});
