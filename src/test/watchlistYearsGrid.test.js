import { describe, it, expect } from 'vitest';
import { mount } from '@vue/test-utils';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import WatchlistRow from '@/components/WatchlistRow.vue';

// Report (Matt, 2026-12-11, folded Duo, in the iOS shell): "On the watchlist
// page under years, the posters are all too small and way up at the top of my
// phone. We should use the space better." The Years row is now a wall of
// posters in the shell only; everywhere else it stays the sideways row.
const read = (path) => readFileSync(join(process.cwd(), path), 'utf8');
const screen = read('src/components/WatchlistScreen.vue');
const duoCss = read('src/assets/scss/duo.scss').replace(/\/\*[\s\S]*?\*\//g, '');

// Every rule in duo.scss whose selector mentions the grid.
const gridRules = [...duoCss.matchAll(/([^{}]+)\{([^}]*)\}/g)]
  .filter(([, selector]) => selector.includes('watchlist-row-grid'))
  .map(([, selector, body]) => ({ selector: selector.trim(), body }));

const item = { key: 'a', title: 'A Film', poster: 'https://image.tmdb.org/t/p/w342/a.jpg', metaLines: ['7.9'], source: { id: 1 } };
const stubs = { SendToHat: true };

describe('Watchlist Years as a wall in the shell', () => {
  it('marks a row as a grid only when asked', () => {
    const plain = mount(WatchlistRow, { props: { items: [item] }, global: { stubs } });
    expect(plain.find('.watchlist-row-grid').exists()).toBe(false);
    const grid = mount(WatchlistRow, { props: { items: [item], grid: true }, global: { stubs } });
    expect(grid.find('.watchlist-row-wrapper.watchlist-row-grid').exists()).toBe(true);
  });

  it('turns the grid on for the Years row and no other', () => {
    const rows = [...screen.matchAll(/<WatchlistRow\b[^>]*>/g)].map((m) => m[0]);
    const gridRows = rows.filter((tag) => /\sgrid\s/.test(tag));
    expect(gridRows).toHaveLength(1);
    expect(gridRows[0]).toContain('selectedYearMovies');
  });

  // It began in the shell; since 2026-12-12 it is every screen's ("Watch list
  // years as a poster wall, that's a good change").
  it('lays the grid out on every screen: two across on a phone, as many as fit when wide', () => {
    expect(gridRules.length).toBeGreaterThan(0);
    for (const { selector } of gridRules) {
      for (const part of selector.split(',')) expect(part.trim()).toMatch(/^html\.duo(-open)?\s/);
    }
    const base = gridRules.find((r) => !r.selector.includes('duo-open') && /display:\s*grid/.test(r.body));
    expect(base.body).toMatch(/grid-template-columns:\s*repeat\(2,/);
    const open = gridRules.find((r) => r.selector.startsWith('html.duo-open'));
    expect(open.body).toMatch(/grid-template-columns:\s*repeat\(auto-fill, minmax\(170px, 1fr\)\)/);
  });

  it('keeps every poster the same 2:3 shape so a line of them lines up', () => {
    const shape = gridRules.find((r) => /aspect-ratio:\s*2 \/ 3/.test(r.body));
    expect(shape.selector).toContain('.watchlist-poster');
    expect(shape.body).toMatch(/height:\s*auto/);
  });
});
