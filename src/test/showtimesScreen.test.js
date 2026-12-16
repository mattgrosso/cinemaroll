import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { showtimeLabel } from '../components/ShowtimesScreen.vue';
import { posterQuery, titleWithYear } from '../utils/posterLookup.js';
import { theaterHref, opensInNewTab, ALAMO_APP_LINK } from '../assets/javascript/theaterLinks.js';

// The Showtimes screen (2026-09-28) is a read-only view of the board the
// push sweep publishes. These pin the wiring that would otherwise fail
// silently: the route, the Insights card, the store read, and the fact
// that the screen never writes the board.
const read = (path) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');

describe('Showtimes screen wiring', () => {
  // Moved from the Insights directory to the Watchlist (2026-09-29): both
  // answer "what should I go and see".
  it('is routed under the Watchlist and linked from it', () => {
    const router = read('../router/index.js');
    expect(router).toMatch(/path: '\/showtimes',[\s\S]*?parent: '\/watchlist'/);
    const watchlist = read('../components/WatchlistScreen.vue');
    expect(watchlist).toContain("$router?.push?.('/showtimes')");
    expect(watchlist).toContain("dispatch('loadTheaterBoard')");
    expect(read('../components/Insights.vue')).not.toContain('/showtimes');
  });

  it('reads the board the sweep writes, and only reads it', () => {
    const store = read('../store/index.js');
    expect(store).toContain('`${root}/theaters/board`');
    const lambda = read('../../aws-lambda/push-notify.js');
    expect(lambda).toContain('/theaters/board`');
    const screen = read('../components/ShowtimesScreen.vue');
    expect(screen).not.toMatch(/\bset\(|\bupdate\(/);
    // Dismissals go through the store, to their own node, never the board.
    expect(screen).toContain("dispatch('dismissListing'");
    expect(store).toContain('`theaters/dismissed/${theaterKey}/${slug}`');
    // Reminders likewise: the screen chooses the time, the store writes it,
    // the sweep sends it.
    expect(screen).toContain("dispatch('remindListing'");
    expect(store).toContain('`theaters/reminders/${theaterKey}/${slug}`');
    expect(lambda).toContain('/theaters/reminders`');
    // A film starting today is held for its last showing (2026-10-23), so
    // the swipe hands the picker the board's last showing and the reminder
    // carries it for the push to name.
    expect(screen).toContain('reminderTimeFor(item.firstShowTime, Date.now(), { lastShowTime: item.lastShowTime })');
    expect(screen).toMatch(/lastChance: true, lastShowTime: item\.lastShowTime/);
    // A week's snooze past today's showings (2026-10-23) drops the gone date,
    // so the push says "On the board" instead of naming a day already past.
    expect(screen).toContain('firstShowTime: choice.snooze ? null : item.firstShowTime');
    // A notification lands on this screen, never on a theater's site.
    const cadence = read('../../aws-lambda/pushCadence.js');
    expect(cadence).toMatch(/navigate: `\/showtimes\?focus=/);
    expect(cadence).not.toMatch(/navigate: entry\.url|navigate: reminder\.url/);
    expect(screen).toContain('query?.focus');
  });

  // Anyone's theaters (2026-09-30). The setup is reached from the screen,
  // saves the list where the sweep reads it, and asks for the board at once.
  it('lets anyone pick and rank their own theaters', () => {
    const router = read('../router/index.js');
    expect(router).toMatch(/path: '\/showtimes\/theaters',[\s\S]*?component: ShowtimesSetup[\s\S]*?parent: '\/showtimes'/);
    const screen = read('../components/ShowtimesScreen.vue');
    expect(screen.match(/\$router\.push\('\/showtimes\/theaters'\)/g)).toHaveLength(2);
    const store = read('../store/index.js');
    expect(store).toContain('`${root}/theaters/follow`');
    const lambda = read('../../aws-lambda/push-notify.js');
    expect(lambda).toContain('/theaters/follow`');
    expect(lambda).toContain("path.endsWith('/theaters/near')");
    expect(lambda).toContain("path.endsWith('/theaters/refresh')");
    const setup = read('../components/ShowtimesSetup.vue');
    expect(setup).toContain("dispatch('saveTheaterFollow'");
    expect(setup).toContain('refreshTheaterBoard()');
    expect(read('../utils/push.js')).toMatch(/postToPushApi\('\/theaters\/near'[\s\S]*postToPushApi\('\/theaters\/refresh'/);
  });

  // Matt, 2026-09-29: "I don't really know where AMC Hoffman Center is. You
  // should just remove that from my list."
  it('no longer sweeps AMC Hoffman Center', () => {
    const lambda = read('../../aws-lambda/push-notify.js');
    expect(lambda).not.toMatch(/viaCinemaclock\('imax-amc-hoffman'/);
    expect(lambda).toMatch(/viaCinemaclock\('imax-amc-tysons'/);
  });

  it('labels a showing on the cinema clock without a timezone getting a say', () => {
    expect(showtimeLabel('2026-10-02T15:20:00')).toBe('Fri Oct 2, 3:20 PM');
    expect(showtimeLabel('2026-10-26')).toBe('Mon Oct 26');
    expect(showtimeLabel('2026-10-31T00:05:00')).toBe('Sat Oct 31, 12:05 AM');
    expect(showtimeLabel(null)).toBe('');
  });

  it('asks TMDB for the film, not the format note or the event suffix', () => {
    expect(posterQuery('HALLOWEEN (1978) in 35mm')).toEqual({ query: 'HALLOWEEN', year: 1978 });
    expect(posterQuery("DON'T PLAY WITH FIRE - New Restoration")).toEqual({ query: "DON'T PLAY WITH FIRE", year: null });
    expect(posterQuery('Dune: Part Three (Advance Screening)', 2026)).toEqual({ query: 'Dune: Part Three', year: 2026 });
    expect(posterQuery('Avengers: Endgame', 2019).year).toBe(2019);
    expect(posterQuery('').query).toBe('');
  });

  it('lists the year, but never twice ("sometimes it\'s in the title … let\'s not duplicate")', () => {
    expect(titleWithYear('Beetlejuice', 1988)).toBe('Beetlejuice (1988)');
    expect(titleWithYear('Halloween (1978)', 1978)).toBe('Halloween (1978)');
    expect(titleWithYear('Sabrina – 1954', 1954)).toBe('Sabrina – 1954');
    expect(titleWithYear('Street Fighter (2026)', 2026)).toBe('Street Fighter (2026)');
    expect(titleWithYear('Blade Runner 2049', 2017)).toBe('Blade Runner 2049');
    expect(titleWithYear('Terminator 2: Judgment Day', 1991)).toBe('Terminator 2: Judgment Day (1991)');
    expect(titleWithYear('Tenet', null)).toBe('Tenet');
  });
});

describe('Showtimes links', () => {
  const alamo = { key: 'alamo-bryant-street', url: 'https://drafthouse.com/dc-metro-area/theater/dc-bryant-street' };
  const afi = { key: 'afi-silver', url: 'https://silver.afi.com/now-playing/' };

  it('opens the Alamo app, with nothing attached ("I just need it to open")', () => {
    expect(ALAMO_APP_LINK).toBe('shortcuts://run-shortcut?name=Open%20Alamo');
    expect(theaterHref(alamo, null, { alamoApp: true })).toBe(ALAMO_APP_LINK);
    expect(theaterHref(alamo, { url: 'https://drafthouse.com/dc-metro-area/show/x?cinemaId=1101' }, { alamoApp: true })).toBe(ALAMO_APP_LINK);
    // The Shortcut is on Matt's phone only; anyone else's Alamo is a web link.
    expect(theaterHref(alamo)).toBe(alamo.url);
    expect(theaterHref({ key: 'alamo-drafthouse-south-lamar', url: 'https://g/x' }, { url: 'https://g/film' })).toBe('https://g/film');
    const screen = read('../components/ShowtimesScreen.vue');
    expect(screen).toMatch(/alamoApp \(\) \{ return this\.\$store\.state\.databaseTopKey === 'mattgrosso-gmail-com'/);
    // An app link in a new tab would leave a blank one behind.
    expect(opensInNewTab(ALAMO_APP_LINK)).toBe(false);
  });

  it('leaves every other theater on its own site, in a new tab', () => {
    expect(theaterHref(afi, { url: 'https://silver.afi.com/movies/detail/1' })).toBe('https://silver.afi.com/movies/detail/1');
    expect(theaterHref(afi, {})).toBe(afi.url);
    expect(theaterHref(afi)).toBe(afi.url);
    expect(theaterHref({ key: 'x' })).toBe(null);
    expect(opensInNewTab(afi.url)).toBe(true);
  });

  it('routes both the posters and the theater heading through it', () => {
    const screen = read('../components/ShowtimesScreen.vue');
    expect(screen).toContain(':href="hrefFor(theater, item)"');
    expect(screen).toContain(':href="hrefFor(theater)"');
    expect(screen).not.toMatch(/:href="item\.url|:href="theater\.url/);
  });
});

// Matt, 2026-09-29: the three pills at the top wrapped onto two lines on a
// phone; "streamline that down to one line". Pin the no-wrap row and the
// short visible labels, with the long wording kept for screen readers.
describe('Showtimes controls row', () => {
  const screen = read('../components/ShowtimesScreen.vue');
  const controls = screen.slice(screen.indexOf('<div class="st-controls">'), screen.indexOf('</div>', screen.indexOf('<div class="st-controls">')));
  const css = (selector) => screen.slice(screen.indexOf(`\n${selector} {`), screen.indexOf('\n}', screen.indexOf(`\n${selector} {`)));

  it('never wraps, and the pills share the width with 40px taps', () => {
    expect(css('.st-controls')).toContain('flex-wrap: nowrap');
    const toggle = css('.st-toggle');
    expect(toggle).toContain('flex: 1 1 0');
    expect(toggle).toContain('white-space: nowrap');
    expect(toggle).toContain('min-height: 40px');
  });

  it('keeps visible labels short and the long wording in aria-label', () => {
    const labels = [...controls.matchAll(/<span>([^<]*)<\/span>/g)].map((m) => m[1].trim());
    expect(labels).toEqual(['Unique', '{{ dismissedCount }}', '{{ ticketsCount }}', '{{ waitingCount }}']);
    expect(controls).toContain('aria-label="Only films no better theater has"');
    expect(controls).not.toContain('st-updated');
  });
});

