import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { SPINE_ITEMS, spineShown, spineItems } from '../components/NativeSpine.vue';

// The rainbow on every screen but Home, inside the iOS shell on the Duo
// (Matt, 2026-12-10: "it would be cool if we had that rainbow over there all
// the time"). Nobody else's browser ever draws it.
describe('the shell\'s rainbow on other screens', () => {
  it('is only ever shown inside the shell, signed in, away from Home', () => {
    expect(spineShown({ native: false, path: '/games', dbLoaded: true })).toBe(false);
    expect(spineShown({ native: true, path: '/games', dbLoaded: false })).toBe(false);
    expect(spineShown({ native: true, path: '/', dbLoaded: true })).toBe(false);
    expect(spineShown({ native: true, path: '/login', dbLoaded: true })).toBe(false);
    expect(spineShown({ native: true, path: '/native-signin', dbLoaded: true })).toBe(false);
    expect(spineShown({ native: true, path: '/games/wordle', dbLoaded: true })).toBe(true);
    expect(spineShown({ native: true, path: '/movie/603', dbLoaded: true })).toBe(true);
  });

  it('keeps the bar\'s seven colours in the bar\'s order', () => {
    expect(SPINE_ITEMS.map((item) => item.id)).toEqual(['settings', 'games', 'home', 'insights', 'club', 'watchlist', 'search']);
    const css = fs.readFileSync('src/assets/scss/duo.scss', 'utf8');
    const home = fs.readFileSync('src/components/Home.vue', 'utf8');
    const pairs = { settings: 'settings', games: 'games', home: 'count', insights: 'insights', club: 'club', watchlist: 'watchlist', search: 'sort' };
    for (const [spine, chip] of Object.entries(pairs)) {
      const mine = new RegExp(`spine-${spine} \\{ background: (#[0-9a-f]{6})`, 'i').exec(css)?.[1].toLowerCase();
      const theirs = new RegExp(`&\\.chip-${chip} \\{\\s*background-color: (#[0-9a-f]{6})`, 'i').exec(home)?.[1].toLowerCase();
      expect(mine, spine).toBe(theirs);
    }
  });

  it('marks the section you are in, sub-screens included', () => {
    const current = (path) => spineItems(path).filter((item) => item.current).map((item) => item.id);
    expect(current('/games/wordle')).toEqual(['games']);
    expect(current('/film-club/abc')).toEqual(['club']);
    expect(current('/showtimes')).toEqual(['watchlist']);
    expect(current('/movie/603')).toEqual([]);
  });

  it('sends Settings and Search to Home, which opens them', () => {
    const to = (id) => SPINE_ITEMS.find((item) => item.id === id).to;
    expect(to('settings')).toEqual({ path: '/', query: { spine: 'settings' } });
    expect(to('search')).toEqual({ path: '/', query: { spine: 'search' } });
    const home = fs.readFileSync('src/components/Home.vue', 'utf8');
    expect(home).toContain("'$route.query.spine'");
  });
});
