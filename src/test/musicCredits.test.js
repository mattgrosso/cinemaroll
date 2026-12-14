import { describe, it, expect } from 'vitest';
import {
  scorePeople,
  songPeople,
  gatherMusicPeople,
  soundtrackScore,
  soundtrackAverage,
  musicPersonScore
} from '@/assets/javascript/musicCredits.js';

// Real TMDB credits, trimmed to what storage keeps (checked 2026-12-14).
const pulpFiction = {
  id: 680,
  title: 'Pulp Fiction',
  musicCrewChecked: true,
  crew: [
    { job: 'Director', name: 'Quentin Tarantino' },
    { job: 'Music Supervisor', name: 'Karyn Rachtman' },
    { job: 'Music Supervisor', name: 'Kathy Nelson' }
  ]
};
const killBill = {
  id: 24,
  title: 'Kill Bill: Vol. 1',
  musicCrewChecked: true,
  crew: [
    { job: 'Director', name: 'Quentin Tarantino' },
    { job: 'Music', name: 'Tomoyasu Hotei' },
    { job: 'Music Supervisor', name: 'Mary Ramos' }
  ]
};
const starWars = {
  id: 11,
  title: 'Star Wars',
  musicCrewChecked: true,
  crew: [
    { job: 'Director', name: 'George Lucas' },
    { job: 'Original Music Composer', name: 'John Williams' },
    { job: 'Orchestrator', name: 'Alexander Courage' }
  ]
};

describe('scorePeople', () => {
  it('names whoever wrote the score, including a plain "Music" credit', () => {
    expect(scorePeople(starWars)).toEqual(['John Williams', 'Alexander Courage']);
    expect(scorePeople(killBill)).toEqual(['Tomoyasu Hotei']);
  });

  it('never names a music supervisor', () => {
    expect(scorePeople(pulpFiction)).toEqual([]);
  });
});

describe('songPeople', () => {
  it('names the music supervisors, and the director of a film with no score', () => {
    expect(songPeople(pulpFiction)).toEqual(['Karyn Rachtman', 'Kathy Nelson', 'Quentin Tarantino']);
  });

  it('leaves the director out when the film has a score', () => {
    expect(songPeople(killBill)).toEqual(['Mary Ramos']);
    expect(songPeople(starWars)).toEqual([]);
  });

  it('leaves the director out until the film\'s music credits have been fetched', () => {
    // Before the backfill, "Music" was trimmed from storage, so a scored film
    // looked score-less; the director rule must not trust that.
    const unchecked = { ...killBill, musicCrewChecked: undefined, crew: [killBill.crew[0]] };
    expect(songPeople(unchecked)).toEqual([]);
  });
});

describe('gatherMusicPeople', () => {
  const entries = [pulpFiction, killBill, starWars].map((movie) => ({ movie, ratings: [{}] }));

  it('puts Tarantino in Songs for his score-less films only', () => {
    const tarantino = gatherMusicPeople(entries, 'songs').find((p) => p.name === 'Quentin Tarantino');
    expect(tarantino.entries.map((e) => e.movie.title)).toEqual(['Pulp Fiction']);
  });

  it('lists the score writers for Score', () => {
    expect(gatherMusicPeople(entries, 'score').map((p) => p.name).sort())
      .toEqual(['Alexander Courage', 'John Williams', 'Tomoyasu Hotei']);
  });

  it('counts a film once for someone with two credits on it', () => {
    const doubled = { ...starWars, crew: [...starWars.crew, { job: 'Music', name: 'John Williams' }] };
    const williams = gatherMusicPeople([{ movie: doubled }], 'score').find((p) => p.name === 'John Williams');
    expect(williams.entries).toHaveLength(1);
  });
});

describe('soundtrack scoring', () => {
  it('reads the Soundtrack criterion, and nothing from a Letterboxd import', () => {
    expect(soundtrackScore({ soundtrack: '9' })).toBe(9);
    expect(soundtrackScore({ soundtrack: 9, importedFrom: 'letterboxd' })).toBeNull();
    expect(soundtrackScore(null)).toBeNull();
  });

  it('ranks people by Soundtrack, not the overall score', () => {
    const ratings = new Map();
    const entry = (title, soundtrack, calculatedTotal) => {
      const e = { movie: { id: title, title } };
      ratings.set(e, { soundtrack, calculatedTotal });
      return e;
    };
    const getRatingFn = (e) => ratings.get(e);
    const greatMusic = { entries: [entry('A', 10, 5), entry('B', 10, 5)] };
    const greatFilms = { entries: [entry('C', 4, 10), entry('D', 4, 10)] };
    const average = soundtrackAverage([...greatMusic.entries, ...greatFilms.entries], getRatingFn);
    expect(average).toBe(7);
    expect(musicPersonScore(greatMusic, getRatingFn, average))
      .toBeGreaterThan(musicPersonScore(greatFilms, getRatingFn, average));
  });
});
