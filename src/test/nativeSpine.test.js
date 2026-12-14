import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import { spineSignedIn, spineSlots } from '../components/NativeSpine.vue';
import { spine, setSpine, clearSpine, cleanItems, SPINE_SLOTS, setSearchClearer, clearSearch } from '../utils/spine.js';
import { GAME_BANDS, gameBands } from '../components/games/GameHowTo.vue';
import { GAMES } from '../assets/javascript/games/gameList.js';

// The phone's column as the navigation, inside the iOS shell on the Duo
// (Matt, 2026-12-10: "use that right-hand bar as navigation on whatever
// content we're looking at … the colors are always there … common buttons
// should stay in the same spots"). Nobody else's browser ever draws it.
const css = fs.readFileSync('src/assets/scss/duo.scss', 'utf8');
const act = () => {};

describe('the column\'s bands', () => {
  beforeEach(() => { const reset = {}; setSpine(reset, []); clearSpine(reset); });

  it('a screen publishes at most six; the seventh band is always the way back', () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ id: `t${i}`, label: 'T', action: act }));
    expect(cleanItems(many)).toHaveLength(SPINE_SLOTS);
    const back = { id: 'back', action: act };
    const slots = spineSlots(cleanItems(many), back);
    expect(slots).toHaveLength(7);
    expect(slots[6]).toBe(back);
  });

  it('a gap holds its band, so a button keeps its place', () => {
    const slots = spineSlots(cleanItems([{ id: 'a', action: act }, null, { id: 'c', action: act }]), { id: 'back', action: act });
    expect(slots.map((slot) => slot.id || null)).toEqual(['a', null, 'c', null, null, null, 'back']);
  });

  it('only the screen that put buttons up can take them down', () => {
    const first = {};
    const second = {};
    setSpine(first, [{ id: 'a', action: act }]);
    setSpine(second, [{ id: 'b', action: act }]);
    clearSpine(first);
    expect(spine.items[0].id).toBe('b');
    clearSpine(second);
    expect(spine.items).toEqual([]);
  });

  it('shows nothing to move around in before there is an account', () => {
    expect(spineSignedIn({ path: '/games', dbLoaded: false })).toBe(false);
    expect(spineSignedIn({ path: '/login', dbLoaded: true })).toBe(false);
    expect(spineSignedIn({ path: '/native-signin', dbLoaded: true })).toBe(false);
    expect(spineSignedIn({ path: '/movie/603', dbLoaded: true })).toBe(true);
  });

  it('the seven bands are the rainbow bar\'s seven colours, in its order', () => {
    const home = fs.readFileSync('src/components/Home.vue', 'utf8');
    ['settings', 'games', 'count', 'insights', 'club', 'watchlist', 'sort'].forEach((chip, index) => {
      const mine = new RegExp(`spine-band-${index} \\{ background: (#[0-9a-f]{6})`, 'i').exec(css)?.[1].toLowerCase();
      const theirs = new RegExp(`&\\.chip-${chip} \\{\\s*background-color: (#[0-9a-f]{6})`, 'i').exec(home)?.[1].toLowerCase();
      expect(mine, chip).toBe(theirs);
    });
  });

  it('the tabbed screens publish their tabs and their own tab rows are not drawn', () => {
    for (const [file, row] of [['FilmClubScreen', '.fc-tabs'], ['WatchlistScreen', '.wl-tabs'], ['Insights', '.insights-tabs']]) {
      const source = fs.readFileSync(`src/components/${file}.vue`, 'utf8');
      expect(source, file).toContain('spineMixin');
      expect(source, file).toContain('spineButtons ()');
      expect(css).toContain(`html.duo-native ${row}`);
    }
  });

  it('there is no header in the shell; search is one band across the top of Home, and the column keeps its bands', () => {
    expect(css).toMatch(/html\.duo-native \.header \{\s*display: none !important;/);
    const rule = (selector) => css.slice(css.indexOf(selector), css.indexOf('}', css.indexOf(selector)));
    expect(rule('html.duo-native .home #quick-links-accordion {')).toContain('position: fixed');
    // The box and the chips are IN the page, stuck to its top: not floating
    // over the posters, and not in the column (Matt, in turn: "overlapping
    // the posters in an awkward and broken looking place"; "the chips don't
    // really fit"; "years interfere"; "no obvious way to clear it").
    const band = rule('html.duo-native .home .search-bar,\nhtml.duo-native .home .active-filters-section {');
    expect(band).toContain('position: sticky');
    expect(css).not.toContain('--spine-filters');
    expect(css).not.toMatch(/html\.duo-native \.home \.active-filters-section \{[^}]*width: var\(--duo-column\)/);
    // Hidden until there is something to show.
    // No height, but still there, so the box can take focus in the tap.
    expect(rule('html.duo-native .home .search-bar {')).toContain('max-height: 0;');
    expect(rule('html.duo-native .home .search-bar {')).not.toContain('display: none');
    expect(css).toContain('html.duo-native .home.home-has-text .search-bar');
    // A year is the row of years on its own line (Matt, 2026-12-12: "I don't
    // like the year stepper. I miss my list of years"), the year that is on
    // comes off with a tap, and one Clear takes everything off.
    expect(rule('html.duo-native .home .active-filters-section .year-scroller {')).toContain('flex: 1 1 100%');
    expect(rule('html.duo-native .home .active-filters-section .year-scroller-pill {')).toContain('min-height: 40px');
    // The tap-to-top strip stays in the air above the band, never over the
    // years, or a swipe on them lands on the strip (report 2026-12-14).
    // Without a shell height it is App.vue's 40.
    const strip = Number(rule('html.duo-native .scroll-to-top-trigger {').match(/\sheight: (\d+)px/)?.[1] ?? 40);
    expect(strip).toBeLessThanOrEqual(parseInt(rule('html.duo-native .home .active-filters-section {\n  border-bottom').match(/padding: (\d+)px/)[1], 10));
    const home = fs.readFileSync('src/components/Home.vue', 'utf8');
    expect(home).not.toContain('year-stepper');
    expect(home).toContain('year === activeYearChipValue ? removeYearChips() : selectYear(year)');
    expect(home).toMatch(/class="band-clear" @click="clearAllFilters"/);
    // Outside the shell none of the band's parts are drawn.
    expect(home).toMatch(/\.search-clear,\n\.band-clear \{\n {2}display: none;/);
  });

  it('with something searched, the column\'s search button clears it, and says so with its icon', () => {
    let cleared = 0;
    expect(clearSearch()).toBe(false);
    setSearchClearer(() => { cleared += 1; });
    expect(clearSearch()).toBe(true);
    expect(cleared).toBe(1);
    setSearchClearer(null);
    const source = fs.readFileSync('src/components/NativeSpine.vue', 'utf8');
    expect(source).toContain('clearsSearch () { return this.onHome && this.queryActive; }');
    expect(source).toMatch(/if \(this\.clearsSearch && clearSearch\(\)\)/);
    // The magnifier, struck through corner to corner (the line is the button's ::after).
    expect(source).toContain("!clearsSearch && searchOpen ? 'bi-x-lg' : 'bi-search'");
    const strike = css.slice(css.indexOf('html.duo-native .native-spine-search.spine-search-live::after {'));
    expect(strike.slice(0, strike.indexOf('}'))).toContain('rotate(-45deg)');
    const home = fs.readFileSync('src/components/Home.vue', 'utf8');
    expect(home).toContain('setSearchClearer(() => this.clearAllFilters())');
    // Put away, the band takes nothing, so the posters keep their air at the top.
    expect(css).not.toMatch(/html\.duo-native\.duo-folded \.home > \.search-bar:first-child/);
    expect(css).toContain('html.duo-native.duo-folded .home.home-has-query > .search-bar');
  });

  it('Settings and Search arrive at Home as ?spine=, which Home reads', () => {
    const home = fs.readFileSync('src/components/Home.vue', 'utf8');
    expect(home).toContain("'$route.query.spine'");
    expect(home).toContain("'home-search-open': spineSearchOpen");
  });
});

describe('a game\'s bands', () => {
  const handlers = { howTo: act, stats: act };

  it('every game has its bands', () => {
    for (const game of GAMES) expect(GAME_BANDS[game.path], game.path).toBeTruthy();
  });

  it('keeps New round, How to and Stats in the same places in every game', () => {
    for (const path of Object.keys(GAME_BANDS)) {
      const ids = gameBands(path, {}, handlers).map((band) => band?.id || null);
      expect(ids[0], path).toBe('new');
      expect(ids[1], path).toBe('howto');
      expect(ids[4], path).toBe('stats');
    }
  });

  it('New round is dead while a round is in play, and never starts one then', () => {
    let started = 0;
    const game = { target: {}, status: 'playing', startNewRound: () => { started += 1; } };
    const mid = gameBands('/games/poster-zoom', game, handlers)[0];
    expect(mid.disabled).toBe(true);
    mid.action();
    expect(started).toBe(0);
    game.status = 'won';
    const after = gameBands('/games/poster-zoom', game, handlers)[0];
    expect(after.disabled).toBe(false);
    after.action();
    expect(started).toBe(1);
  });

  it('giving up is never a band: the column sits under the thumb', () => {
    const source = fs.readFileSync('src/components/games/GameHowTo.vue', 'utf8');
    const table = source.slice(source.indexOf('export const GAME_BANDS'), source.indexOf('export function gameBands'));
    expect(table).not.toMatch(/giveUp|revealPath|revealPoster/);
  });

  it('the helper band shows only mid-round', () => {
    const playing = { pair: {}, status: 'playing', giveHint: act };
    expect(gameBands('/games/six-degrees', playing, handlers)[2].label).toBe('Hint');
    expect(gameBands('/games/six-degrees', { pair: {}, status: 'won' }, handlers)[2]).toBeNull();
  });
});
