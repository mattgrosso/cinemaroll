import { describe, it, expect } from 'vitest';
import { mount } from '@vue/test-utils';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import WallHole from '../components/WallHole.vue';

// Report 2026-12-26: a big poster that doesn't fit where it comes up moves on
// to where it does, and the hole it leaves says which film it is for.
describe('a hole in the poster wall', () => {
  const movie = { title: 'Moulin Rouge!', release_date: '2001-05-18' };
  const caption = (hole, score = 9.0213) => mount(WallHole, { props: { hole: { row: 1, col: 3, rows: 1, film: 2, caption: true, ...hole }, movie, score } });

  it('a caption with room shows the film\'s score, title and year, where the hole is', () => {
    const li = caption({ cols: 2 }).find('li');
    expect(li.classes()).toEqual(expect.arrayContaining(['wall-hole', 'wall-caption', 'wall-caption-roomy', 'wall-caption-top']));
    expect(li.find('.wall-caption-score').text()).toBe('9.02');
    expect(li.find('.wall-caption-title').text()).toBe('Moulin Rouge!');
    expect(li.find('.wall-caption-year').text()).toBe('2001');
    expect(li.attributes('style')).toContain('grid-column: 3 / span 2');
    expect(li.attributes('style')).toContain('grid-row: 1 / span 1');
  });

  it('one cell: below 9 the score is not gold, and a narrow tile hides the title', () => {
    const li = caption({ cols: 1 }, 7.8).find('li');
    expect(li.find('.wall-caption-score').text()).toBe('7.80');
    expect(li.classes()).not.toContain('wall-caption-top');
    expect(li.classes()).not.toContain('wall-caption-roomy');
    const scss = readFileSync(resolve(__dirname, '../assets/scss/duo.scss'), 'utf8');
    expect(scss).toMatch(/html\.duo \.home \.wall-caption-words \{\s*@container \(max-width: 110px\) \{\s*\.wall-caption-title,\s*\.wall-caption-year \{\s*display: none;/);
  });

  it('a hole that is not the caption is a plain tile', () => {
    const li = caption({ cols: 3, caption: false }).find('li');
    expect(li.text()).toBe('');
    expect(li.classes()).not.toContain('wall-caption');
  });

  it('Home draws each film\'s holes just before it, on both walls', () => {
    const home = readFileSync(resolve(__dirname, '../components/Home.vue'), 'utf8');
    expect(home.match(/<WallHole\s+v-for="hole in duoHolesBefore\(/g)).toHaveLength(2);
    const scss = readFileSync(resolve(__dirname, '../assets/scss/duo.scss'), 'utf8');
    expect(scss).toMatch(/html\.duo \.home ul\.grid-layout\.duo-mosaic > li\.wall-hole \{/);
  });
});
