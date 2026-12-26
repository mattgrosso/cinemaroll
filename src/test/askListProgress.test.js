// What the Ask screen shows while an answer is made (Matt, 2026-12-26: "a little progress bar as it fills up,
// or at least ... a clear indication").
import { describe, it, expect } from 'vitest';
import { progressSteps, progressNow, progressFraction, expectedSeconds, describeAsk } from '@/assets/javascript/askListProgress.js';

const trace = [
  { search: 's1', asked: { keyword: 'twist ending', limit: 100 }, total: 8, shown: 8 },
  { count: 'c1', asked: { groupBy: 'director' }, total: 1585, groups: 1030, top: [] },
  { count: 'c2', asked: { medium: 'Theater', watchedFrom: '2026-01-01', watchedTo: '2026-12-31' }, total: 82, groups: null, top: [] },
  { details: ['Jaws', 'Heat', 'Alien'] },
  { titles: 1585, asked: {} },
  { titles: 289, asked: { genre: 'Thriller' } }
];

describe('progress while an answer is made', () => {
  it('says each lookup in plain words', () => {
    expect(progressSteps(trace)).toEqual([
      'Searched twist ending: 8 films',
      'Counted 1,585 films by director',
      'Added up 82 films (Theater, watched in 2026)',
      'Looked closely at Jaws and Heat and 1 more',
      'Read 1,585 titles',
      'Read 289 titles (Thriller)'
    ]);
    expect(progressSteps(undefined)).toEqual([]);
    expect(describeAsk({ award: 'mine', awardCategory: 'actress', awardYear: 1984 })).toBe('your own awards actress 1984');
    expect(describeAsk({ order: 'asc', limit: 10 })).toBe('your films');
  });

  it('says what it is doing now', () => {
    expect(progressNow([], { starting: true })).toBe('Sending your films');
    expect(progressNow([])).toBe('Reading your ask');
    expect(progressNow(trace.slice(0, 1))).toBe('Working out the answer');
    expect(progressNow(trace)).toBe('Choosing the films that fit');
  });

  it('the bar always moves, never finishes on its own and never goes back', () => {
    expect(progressFraction(0, [])).toBe(0);
    const early = progressFraction(5000, []);
    const later = progressFraction(14000, []);
    expect(later).toBeGreaterThan(early);
    expect(later).toBeGreaterThan(0.75);
    expect(progressFraction(10 * 60 * 1000, [])).toBeLessThan(1);
    // Reading every title makes the ask a longer one: the estimate grows, the bar stays where it was.
    expect(expectedSeconds(trace)).toBeGreaterThan(expectedSeconds([]) * 3);
    expect(progressFraction(14000, trace)).toBeLessThan(later);
    expect(progressFraction(14000, trace, later)).toBe(later);
  });
});
