import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { reactive } from 'vue';
import { listingTitleKeys, libraryTitleIndex, matchListing, viewingsLabel } from '@/assets/javascript/showtimesLibrary.js';

// Workbench idea Matt took (2026-11-29): a film on the Showtimes board that is
// already in the library shows your score (and "seen 3×" for a rewatch), and
// tapping it opens the film's page rather than the theater's ticket page.

const lookupFilm = vi.fn(() => new Promise(() => {}));
vi.mock('@/utils/posterLookup.js', () => ({
  lookupFilm: (...args) => lookupFilm(...args),
  titleWithYear: (title, year) => (year ? `${title} (${year})` : title)
}));
vi.mock('@/assets/javascript/GetRating.js', () => ({
  getRating: (entry) => ({ calculatedTotal: entry.testScore })
}));

const film = (id, title, date, score, viewings = 1, extra = {}) => ({
  movie: { id, title, release_date: date, ...extra },
  ratings: Array.from({ length: viewings }, () => ({ rating: {} })),
  testScore: score
});

const SAMURAI = film(346, 'Seven Samurai', '1954-04-26', 9.1234, 3, { original_title: '七人の侍' });
const NOSFERATU_1922 = film(653, 'Nosferatu', '1922-03-04', 8.5);
const HEAT = film(949, 'Heat', '1995-12-15', 8.8);
const MANHUNTER = film(11454, 'Manhunter', '1986-08-15', 7.9);
const LIBRARY = [SAMURAI, NOSFERATU_1922, HEAT, MANHUNTER];

describe('matching a listing to the library', () => {
  const library = libraryTitleIndex(LIBRARY);

  it('takes a theater\'s event words off the title', () => {
    expect(listingTitleKeys('Seven Samurai 70th Anniversary')).toContain('seven samurai');
    expect(listingTitleKeys('Manhunter: The Final Cut')).toContain('manhunter');
    expect(listingTitleKeys('HEAT (1995) in 35mm')).toEqual(['heat']);
    expect(listingTitleKeys('Heat w/ Thief')).toContain('heat');
    // A title that merely contains the word keeps it.
    expect(listingTitleKeys('The Anniversary Party')).toEqual(['the anniversary party']);
  });

  it('matches by title and year, and a year must agree', () => {
    expect(matchListing(library, { title: 'Seven Samurai 70th Anniversary', year: 1954 })).toBe(SAMURAI);
    expect(matchListing(library, { title: 'Manhunter: The Final Cut', year: 1986 })).toBe(MANHUNTER);
    expect(matchListing(library, { title: 'HEAT (1995) in 35mm' })).toBe(HEAT);
    // The 2024 remake is not the 1922 film you rated.
    expect(matchListing(library, { title: 'Nosferatu', year: 2024 })).toBeNull();
    expect(matchListing(library, { title: 'Nosferatu', year: 1922 })).toBe(NOSFERATU_1922);
    expect(matchListing(library, { title: 'Wicked: For Good', year: 2025 })).toBeNull();
  });

  it('with no year, only a title the library holds once counts', () => {
    expect(matchListing(library, { title: 'Heat' })).toBe(HEAT);
    const twice = libraryTitleIndex([NOSFERATU_1922, film(426063, 'Nosferatu', '2024-12-25', 7)]);
    expect(matchListing(twice, { title: 'Nosferatu' })).toBeNull();
  });

  it('a TMDB id from the poster lookup wins outright', () => {
    expect(matchListing(library, { title: 'Shichinin no samurai', year: null, tmdbId: 346 })).toBe(SAMURAI);
  });

  it('builds the index once per library array', () => {
    expect(libraryTitleIndex(LIBRARY)).toBe(libraryTitleIndex(LIBRARY));
  });

  it('says how often only for a rewatch', () => {
    expect(viewingsLabel(1)).toBe('');
    expect(viewingsLabel(3)).toBe('seen 3×');
  });
});

describe('your score on the Showtimes screen', () => {
  let ShowtimesScreen;
  let push;
  const BOARD = {
    updatedAt: Date.now(),
    theaters: [
      { key: 'alamo', name: 'Alamo', ok: true, listings: [
        { slug: 'samurai', title: 'Seven Samurai 70th Anniversary', year: 1954, poster: 'p1', url: 'https://tickets/samurai', firstShowTime: '2026-12-01T19:00' },
        { slug: 'nosferatu', title: 'Nosferatu', year: 2024, poster: 'p2', url: 'https://tickets/nos', firstShowTime: '2026-12-02T19:00' },
        { slug: 'heat', title: 'Heat', poster: 'p3', url: 'https://tickets/heat', firstShowTime: '2026-12-03T19:00' }
      ] }
    ]
  };

  beforeEach(async () => {
    ShowtimesScreen = (await import('@/components/ShowtimesScreen.vue')).default;
    push = vi.fn();
    lookupFilm.mockClear();
  });

  async function mountScreen () {
    const state = reactive({ theaterBoard: BOARD, theaterFollow: null, theaterDismissed: {}, theaterReminders: {}, databaseTopKey: 'tester' });
    const wrapper = mount(ShowtimesScreen, {
      global: {
        mocks: {
          $store: { state, getters: { allMoviesAsArray: LIBRARY }, dispatch: vi.fn(() => Promise.resolve()), commit: vi.fn() },
          $route: { query: {}, path: '/showtimes' },
          $router: { push, replace: vi.fn(() => Promise.resolve()) }
        },
        stubs: { BackLink: true, SkeletonBlock: true }
      }
    });
    await flushPromises();
    return wrapper;
  }

  it('shows your score and rewatches on a film you have logged, and not on a remake', async () => {
    const wrapper = await mountScreen();
    const samurai = wrapper.find('[data-card="alamo/samurai"] .st-yours');
    expect(samurai.exists()).toBe(true);
    expect(samurai.text()).toBe('You 9.12 · seen 3×');
    expect(wrapper.find('[data-card="alamo/nosferatu"] .st-yours').exists()).toBe(false);
  });

  it('waits for the year lookup before matching a title with no year', async () => {
    // Heat has no year on the board and its lookup never answers here.
    const wrapper = await mountScreen();
    expect(lookupFilm).toHaveBeenCalledWith('Heat', undefined);
    expect(wrapper.find('[data-card="alamo/heat"] .st-yours').exists()).toBe(false);
  });

  it('tapping it opens the film\'s page, outside the ticket link', async () => {
    const wrapper = await mountScreen();
    const tag = wrapper.find('[data-card="alamo/samurai"] .st-yours');
    expect(tag.element.tagName).toBe('BUTTON');
    expect(tag.element.closest('a')).toBeNull();
    await tag.trigger('click');
    expect(push).toHaveBeenCalledWith('/movie/346');
  });
});
