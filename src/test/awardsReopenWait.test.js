import { describe, it, expect } from 'vitest';
import { awardsYearNeedsInput, awardsYearReopensAt, loggedAtFromKey, AWARDS_REOPEN_DELAY_MS } from '@/assets/javascript/personalAwards.js';
import { buildPushDigest } from '@/assets/javascript/pushDigest.js';
import { appBadgeCount } from '@/assets/javascript/appBadge.js';
import { dueFromDigest } from '../../aws-lambda/pushCadence.js';

// Matt, 2026-11-28: a film added to a finished awards year reopened it at
// once; "I would prefer it if it didn't … until the next day", then "A year
// that first reaches ten can happen right away. Later additions should wait
// 24hrs not just all pile up at midnight."
const HOUR = 60 * 60 * 1000;
const NOW = new Date('2026-11-28T12:00:00Z').getTime();
const getRating = () => ({ calculatedTotal: 8 });
const onlyAwards = { stickiness: false, tiebreak: false };

const film = (id, loggedAt, ratedAt = loggedAt) => ({
  dbKey: `${loggedAt}-0000-Movie-${id}`,
  movie: { id, title: `Movie ${id}`, release_date: '1997-06-01', runtime: 120 },
  ratings: [{ date: ratedAt }]
});

const listed = [1, 2, 3].map((id) => film(id, NOW - 60 * 24 * HOUR));
const finished = {
  completed: true,
  lastUpdated: NOW - 30 * 24 * HOUR,
  availableMovieIds: listed.map((e) => e.movie.id)
};
const settings = { awardsYearThreshold: 3, personalAwards: { 1997: finished } };

describe('a finished awards year waits 24 hours after a new film', () => {
  it('reads the logged-at time from the entry key', () => {
    expect(loggedAtFromKey(`${NOW}-abc-Title`)).toBe(NOW);
    expect(loggedAtFromKey('no-timestamp')).toBeNull();
  });

  it('a year reaching the threshold for the first time shows at once', () => {
    const fresh = [1, 2, 3].map((id) => film(id, NOW - HOUR));
    expect(awardsYearNeedsInput(1997, undefined, fresh, NOW)).toBe(true);
  });

  it('a new film stays hidden at 23 hours and reopens the year at 24', () => {
    const added = film(9, NOW - 23 * HOUR);
    expect(awardsYearNeedsInput(1997, finished, [...listed, added], NOW)).toBe(false);
    expect(awardsYearNeedsInput(1997, finished, [...listed, added], NOW + HOUR)).toBe(true);
  });

  it('counts from when it was logged, not the viewing date', () => {
    const backdated = film(9, NOW - HOUR, NOW - 10 * 24 * HOUR);
    expect(awardsYearNeedsInput(1997, finished, [...listed, backdated], NOW)).toBe(false);
  });

  it('each film has its own clock; the earliest mark decides', () => {
    const first = film(9, NOW - 20 * HOUR);
    const second = film(10, NOW - 2 * HOUR);
    const entries = [...listed, first, second];
    expect(awardsYearReopensAt(1997, finished, entries, NOW)).toBe(NOW - 20 * HOUR + AWARDS_REOPEN_DELAY_MS);
    expect(awardsYearNeedsInput(1997, finished, entries, NOW + 4 * HOUR)).toBe(true);
    expect(awardsYearReopensAt(1997, finished, entries, NOW + 4 * HOUR)).toBeNull();
  });

  it('the badge and the push count the year once its 24 hours pass, with the app closed', () => {
    const entries = [...listed, film(9, NOW - 23 * HOUR)];
    const digest = buildPushDigest({ entries, settings, getRating, now: NOW });
    expect(digest.awards.years).toEqual([]);
    expect(digest.awards.upcoming).toEqual([{ year: 1997, at: NOW + HOUR }]);

    expect(appBadgeCount(digest, onlyAwards, NOW + HOUR - 1)).toBe(0);
    expect(appBadgeCount(digest, onlyAwards, NOW + HOUR)).toBe(1);
    expect(dueFromDigest(digest, onlyAwards, NOW + HOUR - 1).awardYears).toEqual([]);
    expect(dueFromDigest(digest, onlyAwards, NOW + HOUR).awardYears).toEqual([1997]);
  });
});
