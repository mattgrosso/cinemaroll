import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { reactive } from 'vue';

vi.mock('@/utils/posterLookup.js', () => ({
  lookupFilm: vi.fn(() => Promise.resolve(null)),
  titleWithYear: (title, year) => (year ? `${title} (${year})` : title)
}));

// Report 2026-12-08: "when I'm done clearing or snoozing the posters on the
// Showtimes screen at the end, I end up scrolled down a little bit … I
// wanted to scroll back to the top." Emptying the board by hand returns to
// the top; arriving at an empty board, or filtering it empty, doesn't.

const board = () => ({
  updatedAt: Date.now(),
  theaters: [
    { key: 'alamo', name: 'Alamo', ok: true, listings: [
      { slug: 'heat', title: 'Heat', year: 1995, poster: 'p.jpg', firstShowTime: '2099-01-03T19:00:00' }
    ] },
    { key: 'imax', name: 'IMAX', ok: true, listings: [
      { slug: 'heat-imax', title: 'Heat (IMAX)', year: 1995, poster: 'p.jpg', firstShowTime: '2099-01-03T20:00:00', coveredBy: 'alamo' }
    ] }
  ]
});

describe('Showtimes: clearing the last card returns to the top', () => {
  let ShowtimesScreen;
  let state;
  let dispatch;
  let scrollTo;

  beforeEach(async () => {
    vi.useFakeTimers();
    ShowtimesScreen = (await import('@/components/ShowtimesScreen.vue')).default;
    state = reactive({ theaterBoard: board(), theaterFollow: null, theaterDismissed: {}, theaterReminders: {}, databaseTopKey: 'tester' });
    // The store writes the dismissal; here the mock does what it would.
    dispatch = vi.fn((name, args) => {
      if (name === 'dismissListing' && args && !args.restore) {
        state.theaterDismissed = { ...state.theaterDismissed, [args.theaterKey]: { ...(state.theaterDismissed[args.theaterKey] || {}), [args.slug]: Date.now() } };
      }
      if (name === 'remindListing' && args && args.reminder) {
        state.theaterReminders = { ...state.theaterReminders, [args.theaterKey]: { [args.slug]: args.reminder } };
      }
      return Promise.resolve();
    });
    scrollTo = vi.spyOn(window, 'scrollTo');
  });
  afterEach(() => {
    scrollTo.mockRestore();
    vi.useRealTimers();
  });

  async function mountScreen () {
    const wrapper = mount(ShowtimesScreen, {
      global: {
        mocks: { $store: { state, dispatch, commit: vi.fn() }, $route: { query: {}, path: '/showtimes' }, $router: { push: vi.fn(), replace: vi.fn(() => Promise.resolve()) } },
        stubs: { BackLink: true, SkeletonBlock: true }
      }
    });
    await flushPromises();
    return wrapper;
  }
  const toTop = () => scrollTo.mock.calls.filter(([arg]) => arg && arg.top === 0);

  it('dismissing the last card scrolls to the top, with an explicit behaviour', async () => {
    const wrapper = await mountScreen();
    expect(wrapper.find('.st-caught-up').exists()).toBe(false);
    await wrapper.find('[data-card="alamo/heat"] .st-dismiss').trigger('click');
    vi.advanceTimersByTime(200);
    await flushPromises();
    expect(wrapper.find('.st-caught-up').exists()).toBe(true);
    expect(toTop()).toEqual([[{ top: 0, behavior: 'smooth' }]]);
  });

  it('a reminder (left swipe) that empties the board does the same', async () => {
    const wrapper = await mountScreen();
    const card = wrapper.find('[data-card="alamo/heat"]');
    await card.trigger('touchstart', { touches: [{ clientX: 300, clientY: 100 }] });
    await card.trigger('touchmove', { touches: [{ clientX: 120, clientY: 102 }] });
    await card.trigger('touchend');
    vi.advanceTimersByTime(200);
    await flushPromises();
    expect(wrapper.find('.st-caught-up').exists()).toBe(true);
    expect(toTop()).toHaveLength(1);
  });

  it('opening a board that is already empty stays put', async () => {
    state.theaterDismissed = { alamo: { heat: 1 } };
    const wrapper = await mountScreen();
    expect(wrapper.find('.st-caught-up').exists()).toBe(true);
    expect(toTop()).toHaveLength(0);
  });

  it('a card taken off while others remain stays put', async () => {
    const wrapper = await mountScreen();
    await wrapper.find('.st-toggle').trigger('click'); // Unique off: the IMAX copy shows too
    await wrapper.find('[data-card="imax/heat-imax"] .st-dismiss').trigger('click');
    vi.advanceTimersByTime(200);
    await flushPromises();
    expect(wrapper.find('.st-caught-up').exists()).toBe(false);
    expect(toTop()).toHaveLength(0);
  });

  it('the board emptying with nothing cleared here (another device) stays put', async () => {
    const wrapper = await mountScreen();
    // The covered IMAX copy goes from elsewhere: nothing changes on screen.
    state.theaterDismissed = { imax: { 'heat-imax': 1 } };
    await flushPromises();
    vi.advanceTimersByTime(10000);
    // Nothing cleared recently; the board empties on its own (another device).
    state.theaterDismissed = { ...state.theaterDismissed, alamo: { heat: 1 } };
    await flushPromises();
    expect(wrapper.find('.st-caught-up').exists()).toBe(true);
    expect(toTop()).toHaveLength(0);
  });
});
