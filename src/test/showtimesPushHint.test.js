import { describe, it, expect, vi, beforeEach } from 'vitest';
import { parseListingsTag, showtimesPushCount, isListingsTagFor } from '@/assets/javascript/showtimesPushHint.js';
import pushCadence from '../../aws-lambda/pushCadence.js';

// Report 2026-12-18: the icon said 3 and Home's Watchlist button said
// nothing, because its count waited ~6.5s on a board read after the phone had
// been put away. The "New showtimes" push still on the phone carries its film
// count in its tag (the only part the iOS shell shows the page), and the
// button shows it at once.

describe('the count in a listings push tag', () => {
  it('reads the number and the first slug, and an old tag counts one', () => {
    expect(parseListingsTag('listings3-dune-part-three')).toEqual({ count: 3, slug: 'dune-part-three' });
    expect(parseListingsTag('listings-faust')).toEqual({ count: 1, slug: 'faust' });
    expect(parseListingsTag('remind-alamo-faust-123')).toBeNull();
    expect(parseListingsTag('')).toBeNull();
  });

  it('adds up every listings push still showing, ignoring the rest', () => {
    expect(showtimesPushCount(['listings3-a', 'stickiness', 'listings2-b', 'remind-x-y-1'])).toBe(5);
    expect(showtimesPushCount(null)).toBe(0);
  });

  it('finds the push a dismissed film led, whatever its count', () => {
    expect(isListingsTagFor('listings4-faust', 'faust')).toBe(true);
    expect(isListingsTagFor('listings-faust', 'faust')).toBe(true);
    expect(isListingsTagFor('listings4-faust-2', 'faust')).toBe(false);
  });

  it('is the tag the push sender writes', () => {
    const [m] = pushCadence.composeListingMessages([
      { slug: 'a', title: 'A' }, { slug: 'b', title: 'B' }, { slug: 'c', title: 'C' }, { slug: 'a2', title: 'A' }
    ]);
    expect(parseListingsTag(m.tag)).toEqual({ count: 3, slug: 'a' });
  });
});

vi.mock('axios');
vi.mock('@sentry/vue');
let resolveBoard;
const getMock = vi.fn();
vi.mock('firebase/database', () => ({
  serverTimestamp: () => ({ '.sv': 'timestamp' }),
  getDatabase: vi.fn(() => ({})),
  ref: vi.fn((db, path) => path),
  onValue: vi.fn(),
  set: vi.fn(() => Promise.resolve()),
  update: vi.fn(() => Promise.resolve()),
  query: vi.fn((target) => target),
  orderByChild: vi.fn(),
  startAt: vi.fn(),
  get: (...args) => getMock(...args)
}));
vi.mock('firebase/app', () => ({ initializeApp: vi.fn(() => ({})) }));
vi.mock('@/utils/pendingWriteQueue.js', () => ({
  listPendingWrites: vi.fn(() => Promise.resolve([])),
  removePendingWrite: vi.fn(),
  updatePendingWrite: vi.fn(),
  enqueueWrite: vi.fn((entry) => Promise.resolve({ id: 'queued-id', ...entry }))
}));
vi.mock('@/utils/offlineStore.js', () => ({
  loadSnapshot: vi.fn(() => Promise.resolve(null)),
  saveSnapshot: vi.fn()
}));

// Three films found after the last visit (seenAt 1).
const BOARD = { theaters: [{ key: 'alamo', listings: ['a', 'b', 'c'].map((slug) => ({ slug, title: slug, firstSeenAt: 5 })) }] };

describe('Home\'s Watchlist count on coming forward', () => {
  let store;
  beforeEach(async () => {
    vi.resetModules();
    localStorage.removeItem('showtimesSeenAt');
    getMock.mockReset();
    // The board read hangs until the test lets it answer (the ~6.5s).
    getMock.mockImplementation((path) => new Promise((resolve) => {
      const answer = () => resolve({
        exists: () => path.endsWith('/theaters/board') || path.endsWith('/theaters/seenAt'),
        val: () => (path.endsWith('/theaters/board') ? BOARD : path.endsWith('/theaters/seenAt') ? 1 : null)
      });
      if (path.endsWith('/theaters/board')) resolveBoard = answer; else answer();
    }));
    navigator.setAppBadge = vi.fn(() => Promise.resolve());
    store = (await import('@/store/index.js')).default;
    store.commit('setDatabaseTopKey', 'someone-example-com');
    store.state.isOnline = true;
    store.state.settingsLoaded = true;
    store.state.dbLoaded = true;
    store.commit('setPushPrefs', { showtimes: true });
    // What this device knew before the phone went away: nothing new.
    store.commit('setTheaterBoard', { theaters: [] });
    store.commit('setTheaterDismissed', {});
    store.commit('setShowtimesSeenAt', 1);
    store.state.theaterBoardLoadedAt = Date.now() - 42 * 60 * 1000; // read 42 minutes ago, as in the report
  });

  it('shows the push\'s count before the board read answers, then the board\'s', async () => {
    const since = Date.now() + 1;
    const badge = store.dispatch('refreshAppBadge', { cameForward: true });
    await store.dispatch('noteShowtimesPushes', { tags: ['listings3-a'], since });
    // The board read is still out: the button already says 3.
    expect(store.getters.showtimesBadgeCount).toBe(3);
    resolveBoard();
    await badge;
    await new Promise((resolve) => setTimeout(resolve, 0));
    // The board says 3 too, and the push's number is no longer added.
    expect(store.getters.showtimesBadgeCount).toBe(3);
    expect(store.state.lastBadge.boardMs).toBeGreaterThanOrEqual(0);
  });

  it('two signals on one return share one board read', async () => {
    const one = store.dispatch('refreshAppBadge', { cameForward: true });
    const two = store.dispatch('refreshAppBadge', { cameForward: true });
    await new Promise((resolve) => setTimeout(resolve, 0));
    resolveBoard();
    await Promise.all([one, two]);
    expect(getMock.mock.calls.filter(([p]) => p.endsWith('/theaters/board'))).toHaveLength(1);
  });

  it('a board read since coming forward already knows the films: the push adds nothing', async () => {
    const since = Date.now() - 1000;
    store.state.theaterBoardLoadedAt = Date.now();
    await store.dispatch('noteShowtimesPushes', { tags: ['listings3-a'], since });
    expect(store.getters.showtimesBadgeCount).toBe(0);
  });
});
