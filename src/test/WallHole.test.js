import { describe, it, expect } from 'vitest';
import { mount } from '@vue/test-utils';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import WallHole from '../components/WallHole.vue';
import { wallMarks } from '../assets/javascript/wallMarks.js';

// Report 2026-12-26: a big poster that doesn't fit where it comes up moves on
// to where it does, leaving a hole. Its score, title and year there "looks
// dumb"; then the film's own backdrop "just looks like some movies are listed
// twice" (2026-12-27). Now a hole is the page's black, saying the order's
// landmark (the month watched, the release year, the first letter) when it has one.
describe('a hole in the poster wall', () => {
  const hole = (extra) => ({ row: 1, col: 3, rows: 1, cols: 2, film: 2, caption: true, ...extra });

  it('a hole with a landmark says it, where the hole is, and has no picture', () => {
    const li = mount(WallHole, { props: { hole: hole({ mark: 'Dec 2026' }) } }).find('li');
    expect(li.classes()).toEqual(expect.arrayContaining(['wall-hole', 'wall-mark']));
    expect(li.text()).toBe('Dec 2026');
    expect(li.find('img').exists()).toBe(false);
    expect(li.attributes('style')).toContain('grid-column: 3 / span 2');
    expect(li.attributes('style')).toContain('grid-row: 1 / span 1');
  });

  it('a hole with nothing to say is empty', () => {
    const li = mount(WallHole, { props: { hole: hole() } }).find('li');
    expect(li.text()).toBe('');
    expect(li.classes()).not.toContain('wall-mark');
  });

  it('Home draws each film\'s holes just before it on both walls, with no backdrop, and passes the landmarks', () => {
    const home = readFileSync(resolve(__dirname, '../components/Home.vue'), 'utf8');
    expect(home.match(/<WallHole\s+v-for="hole in duoHolesBefore\(/g)).toHaveLength(2);
    expect(home).not.toMatch(/<WallHole[^>]*:backdrop=/);
    expect(home).toMatch(/wallMarks\(movies, this\.sortValue, this\.mostRecentRating\)/);
    const scss = readFileSync(resolve(__dirname, '../assets/scss/duo.scss'), 'utf8');
    expect(scss).toMatch(/html\.duo \.home ul\.grid-layout\.duo-mosaic > li\.wall-hole \{\s*background: transparent;/);
    expect(scss).not.toMatch(/wall-caption-backdrop/);
  });
});

describe('the landmarks a hole can say (wallMarks.js)', () => {
  const film = (title, release, date) => ({ movie: { title, release_date: release }, ratings: [{ date }] });
  const getRating = (result) => result.ratings[0];
  const list = [
    film('The Thing', '1982-06-25', String(Date.UTC(2026, 11, 20, 12))),
    film('2001: A Space Odyssey', '1968-04-02', '2026-11-03T12:00:00'),
    film('alien', '', null)
  ];
  it('date watched: the month and year of the viewing', () => {
    expect(wallMarks(list, 'watched', getRating)).toEqual(['Dec 2026', 'Nov 2026', '']);
  });
  it('release date: the year', () => {
    expect(wallMarks(list, 'release', getRating)).toEqual(['1982', '1968', '']);
  });
  it('title: the first letter, # for a number', () => {
    expect(wallMarks(list, 'title', getRating)).toEqual(['T', '#', 'A']);
  });
  it('any other order says nothing', () => {
    expect(wallMarks(list, 'rating', getRating)).toBe(null);
    expect(wallMarks(list, null, getRating)).toBe(null);
  });
});
