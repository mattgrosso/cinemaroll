import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { reactive } from 'vue';
import WatchlistScreen from '@/components/WatchlistScreen.vue';
import axios from 'axios';
import { clearRuntimeCache } from '@/assets/javascript/suggestionFilters.js';
import { forgetPeople } from '@/utils/personIdCache.js';
import { forgetWatchlistLookups } from '@/assets/javascript/watchlistLookups.js';

vi.mock('axios', () => ({ default: { get: vi.fn() } }));
// Names resolve into a per-device cache now; each case starts with it empty.
beforeEach(() => forgetPeople());
// So do filmographies and recommendations (watchlistLookups.js).
beforeEach(() => forgetWatchlistLookups());
const postToAi = vi.hoisted(() => vi.fn());
vi.mock('@/utils/aiRequest.js', () => ({ postToAi }));
vi.mock('@/assets/javascript/GetRating.js', () => ({
  getRating: vi.fn((entry) => ({ calculatedTotal: entry.ratings[0]?.calculatedTotal }))
}));

// Looked-up runtimes are kept for the session; no test should inherit another's.
beforeEach(() => clearRuntimeCache());

const YEARS = 365.25 * 24 * 3600 * 1000;
const yearsAgo = (y) => Date.now() - y * YEARS;

function entry (id, title, { rating = 8.5, watched = yearsAgo(6), crew = [], cast = [] } = {}) {
  return {
    dbKey: `key-${id}`,
    movie: { id, title, poster_path: '/p.jpg', crew, cast },
    ratings: [{ calculatedTotal: rating, date: watched }]
  };
}

// Two loved movies each from two directors and two actors, so all four
// clear favoritePeople's minMovies threshold — and each people row clears
// MIN_PEOPLE_PER_SECTION (a row built on one name doesn't render).
function library () {
  const dir = [{ job: 'Director', name: 'Fave Director' }, { job: 'Director', name: 'Second Director' }];
  const cast = [{ name: 'Fave Actor' }, { name: 'Second Actor' }];
  return [
    entry(1, 'Old Favorite A', { crew: dir, cast }),
    entry(2, 'Old Favorite B', { crew: dir, cast }),
    entry(3, 'Recent One', { watched: yearsAgo(0.1) })
  ];
}

function tmdbImpl (url) {
  if (url.includes('/recommendations')) {
    return Promise.resolve({
      data: {
        results: [
          { id: 95, title: 'Similar Pick', release_date: '2021-06-15', vote_count: 8000, vote_average: 8.0 },
          { id: 1, title: 'Already Rated', release_date: '2010-06-15', vote_count: 9000, vote_average: 8.4 }
        ]
      }
    });
  }
  if (url.includes('/search/person')) {
    // TMDB always returns a gender (1 female, 2 male, 0 unspecified), and the
    // performer rows are split on it — a mock without one made every gendered
    // row come back empty.
    return Promise.resolve({ data: { results: [{ id: 777, gender: 2 }] } });
  }
  if (url.includes('/person/777/movie_credits')) {
    return Promise.resolve({
      data: {
        crew: [
          { id: 90, title: 'Unseen Gem', job: 'Director', release_date: '2018-06-15', vote_count: 5000, vote_average: 8.1 },
          { id: 1, title: 'Already Rated', job: 'Director', release_date: '2010-06-15', vote_count: 9000, vote_average: 8.4 }
        ],
        cast: [
          { id: 91, title: 'Unseen Performance', order: 1, release_date: '2019-06-15', vote_count: 4000, vote_average: 7.9 },
          { id: 92, title: 'Deep Cameo', order: 40, release_date: '2019-06-15', vote_count: 4000, vote_average: 7.9 }
        ]
      }
    });
  }
  return Promise.reject(new Error(`unexpected url ${url}`));
}

function factory ({ isOnline = true, movies = library(), dispatch = vi.fn(), movieHatMovieIds = {}, movieHatContentsComplete = true, linkedMovieHats = [], state = {}, showtimesBadgeCount = 0, filmClubProfiles, route } = {}) {
  const pushSpy = vi.fn();
  const replaceSpy = vi.fn();
  const commitSpy = vi.fn();
  const wrapper = mount(WatchlistScreen, {
    global: {
      mocks: {
        $store: {
          state: { isOnline, movieHatMovieIds, movieHatContentsComplete, ...state },
          getters: { allMoviesAsArray: movies, linkedMovieHats, showtimesBadgeCount, filmClubProfiles },
          commit: commitSpy,
          dispatch
        },
        $router: { push: pushSpy, replace: replaceSpy },
        ...(route ? { $route: route } : {})
      }
    }
  });
  return { wrapper, pushSpy, replaceSpy, commitSpy, dispatch };
}

// Cards are poster-only now, so a card's accessible name is where the title
// lives (Matt, 2026-08-16: "posters are better than text").
const cardNames = (wrapper) => wrapper.findAll('.watchlist-card').map((card) => card.attributes('aria-label'));

describe('WatchlistScreen (request: watchlists from my ratings + movies to consider rewatching)', () => {
  beforeEach(() => {
    axios.get.mockReset();
    axios.get.mockImplementation(tmdbImpl);
  });

  // Sentry N+1 (2026-10-08): the same favourite names were searched on
  // every open. A name resolved once is remembered across visits.
  it('asks TMDB who a person is once per device, not once per visit', async () => {
    factory();
    await flushPromises();
    const searches = () => axios.get.mock.calls.filter(([url]) => url.includes('/search/person')).length;
    expect(searches()).toBeGreaterThan(0);

    axios.get.mockClear();
    const { wrapper } = factory();
    await flushPromises();
    expect(searches()).toBe(0);
    // And the rows are still built — from the remembered id's credits.
    expect(wrapper.text()).toContain('Based on Fave Director');
  });

  it('shows loved-but-long-unwatched movies in the rewatch row, and not recent ones', async () => {
    const { wrapper } = factory();
    await flushPromises();

    // Posters carry the identity now, so the title is the image's alt text
    // rather than a caption under it (Matt, 2026-08-16: "posters are better
    // than text").
    const names = cardNames(wrapper);
    expect(names).toContain('Old Favorite A');
    expect(names).not.toContain('Recent One');
  });

  it('tapping a rewatch card opens that movie', async () => {
    const { wrapper, pushSpy } = factory();
    await flushPromises();

    // Rewatch is no longer the first row on its tab: it sits under For You's.
    const rewatch = wrapper.findAll('.watchlist-section').find((section) => section.find('.section-title').text() === 'Worth a rewatch');
    await rewatch.find('.watchlist-card').trigger('click');
    expect(pushSpy).toHaveBeenCalledWith(expect.stringMatching(/^\/movie\//));
  });

  it('builds the director and actor sections from TMDB, excluding rated movies and deep cameos', async () => {
    const { wrapper } = factory();
    await flushPromises();

    const text = wrapper.text();
    expect(text).toContain('From directors you love');
    expect(text).toContain('Based on Fave Director');

    const names = cardNames(wrapper);
    expect(names).toContain('Unseen Gem');
    expect(names).toContain('Unseen Performance');
    expect(names).not.toContain('Already Rated');
    expect(names).not.toContain('Deep Cameo');
  });

  it('pools TMDB recommendations from your top-rated movies into "More like your favorites"', async () => {
    const { wrapper } = factory();
    await flushPromises();

    expect(wrapper.text()).toContain('More like your favorites');

    const names = cardNames(wrapper);
    expect(names).toContain('Similar Pick');
    expect(names).not.toContain('Already Rated');
  });

  // Bug report, 2026-08-20: "If a movie is presented in a watchlist or in film
  // club and it's one that I have not yet rated then... just clicking the
  // poster should pull up some kind of a summary of the movie so that I can
  // investigate further." These rows suggest films you HAVEN'T seen, so
  // dropping straight into the rating flow only made sense if you had.
  it('opens a summary for an unrated suggestion instead of jumping into rating', async () => {
    const { wrapper, pushSpy, commitSpy } = factory();
    await flushPromises();

    const card = wrapper.findAll('.watchlist-card')
      .find((candidate) => candidate.attributes('aria-label') === 'Unseen Gem');
    await card.trigger('click');

    expect(wrapper.vm.previewing).toMatchObject({ id: 90, title: 'Unseen Gem' });
    expect(commitSpy).not.toHaveBeenCalledWith('setMovieToRate', expect.anything());
    expect(pushSpy).not.toHaveBeenCalledWith('/rate-movie');
  });

  it('still hands off to the rating flow from inside the summary', async () => {
    const { wrapper, pushSpy, commitSpy } = factory();
    await flushPromises();

    const card = wrapper.findAll('.watchlist-card')
      .find((candidate) => candidate.attributes('aria-label') === 'Unseen Gem');
    await card.trigger('click');
    // What MoviePreview emits when "I've seen it — rate it" is pressed.
    wrapper.vm.rateFromPreview(wrapper.vm.previewing.source);

    expect(commitSpy).toHaveBeenCalledWith('setMovieToRate', expect.objectContaining({ id: 90 }));
    expect(pushSpy).toHaveBeenCalledWith('/rate-movie');
    // And the sheet closes on the way out, rather than sitting over the
    // rating screen it just navigated to.
    expect(wrapper.vm.previewing).toBeNull();
  });

  // The rewatch and "another shot" rows are films you HAVE rated, so their
  // posters still go where they always did: your own detail page, which is
  // richer than anything a summary sheet could show.
  it('leaves an already-rated row going straight to its detail page', async () => {
    const { wrapper, pushSpy } = factory();
    await flushPromises();

    const card = wrapper.findAll('.watchlist-card')
      .find((candidate) => candidate.attributes('aria-label') === 'Old Favorite A');
    await card.trigger('click');

    expect(pushSpy).toHaveBeenCalledWith(expect.stringMatching(/^\/movie\//));
    expect(wrapper.vm.previewing).toBeNull();
  });

  it('offline: keeps the rewatch list, hides the TMDB sections, says why, and fetches nothing', async () => {
    const { wrapper } = factory({ isOnline: false });
    await flushPromises();

    expect(wrapper.findAll('.watchlist-card').length).toBeGreaterThan(0);
    expect(wrapper.text()).not.toContain('From directors you love');
    expect(wrapper.find('.watchlist-offline-note').exists()).toBe(true);
    expect(axios.get).not.toHaveBeenCalled();
  });

  it('a failed person lookup degrades to the other people instead of erroring the screen', async () => {
    axios.get.mockImplementation((url) => {
      if (url.includes('/search/person') && url.includes('Fave%20Director')) {
        return Promise.reject(new Error('network'));
      }
      return tmdbImpl(url);
    });
    const { wrapper } = factory();
    await flushPromises();

    expect(wrapper.text()).toContain('Unseen Perfor'); // actor section still built (grid truncates)
  });
});

// The learning loop is best-effort bookkeeping that runs after the lists are
// already on screen. It used to be two bare awaits in a row, so when
// reconciling threw — it was handed a Set where it expected an array, on
// every visit after the first — recording never ran again either, and the
// whole loop silently froze.
describe('WatchlistScreen learning loop', () => {
  beforeEach(() => {
    axios.get.mockReset();
    axios.get.mockImplementation(tmdbImpl);
  });

  it('hands reconcile the rated ids and then records what it showed', async () => {
    const { dispatch } = factory();
    await flushPromises();

    const actions = dispatch.mock.calls.map(([action]) => action);
    expect(actions).toContain('reconcileWatchlistLearning');
    expect(actions).toContain('recordWatchlistSuggestions');

    // Whatever shape it is, reconcile has to be able to iterate it.
    const [, rated] = dispatch.mock.calls.find(([a]) => a === 'reconcileWatchlistLearning');
    expect(() => Array.from(rated)).not.toThrow();
  });

  it('still records suggestions when reconciling blows up', async () => {
    const dispatch = vi.fn((action) => {
      if (action === 'reconcileWatchlistLearning') return Promise.reject(new Error('boom'));
      return Promise.resolve();
    });
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});

    factory({ dispatch });
    await flushPromises();

    expect(dispatch.mock.calls.map(([action]) => action)).toContain('recordWatchlistSuggestions');
    expect(errors).toHaveBeenCalled();
    errors.mockRestore();
  });

  it('does not fail the page when recording blows up', async () => {
    const dispatch = vi.fn((action) => (
      action === 'recordWatchlistSuggestions'
        ? Promise.reject(new Error('boom'))
        : Promise.resolve()
    ));
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});

    const { wrapper } = factory({ dispatch });
    await flushPromises();

    // The lists are assigned before the learning loop runs, so they survive.
    expect(wrapper.findAll('.watchlist-card').length).toBeGreaterThan(0);
    errors.mockRestore();
  });
});

// Bug report 2026-10-08: "I'm still only seeing two movies listed under the
// watch list for directors you love." A big library has seen nearly all of
// its top five directors' films, so the row walks on down the list.
describe('the directors row fills itself from further down the list', () => {
  const ranked = Array.from({ length: 12 }, (_, i) => `Director ${i}`);
  function directorLibrary () {
    return ranked.flatMap((name, i) => [0, 1].map((n) =>
      entry(1000 + i * 2 + n, `${name} film ${n}`, { rating: 9 - i * 0.2, crew: [{ job: 'Director', name }] })));
  }
  const idFor = (url) => 500 + ranked.findIndex((name) => url.endsWith(`query=${encodeURIComponent(name)}`));

  beforeEach(() => {
    axios.get.mockReset();
    axios.get.mockImplementation((url) => {
      if (url.includes('/search/person')) return Promise.resolve({ data: { results: [{ id: idFor(url), gender: 2 }] } });
      const credit = url.match(/\/person\/(\d+)\/movie_credits/);
      if (credit) {
        const i = Number(credit[1]) - 500;
        // The top five: only the films already rated. The sixth: plenty unseen.
        const crew = i === 5
          ? Array.from({ length: 14 }, (_, n) => ({ id: 3000 + n, title: `Unseen ${n}`, job: 'Director', release_date: '2015-06-15', vote_count: 5000, vote_average: 7.5 }))
          : [{ id: 1000 + i * 2, title: 'Seen', job: 'Director', release_date: '2010-06-15', vote_count: 5000, vote_average: 8 }];
        return Promise.resolve({ data: { crew, cast: [] } });
      }
      return tmdbImpl(url);
    });
  });

  it('adds the next director when the top five have nothing left to suggest', async () => {
    const { wrapper } = factory({ movies: directorLibrary() });
    await flushPromises();

    expect(wrapper.vm.showing(wrapper.vm.directorMovies)).toHaveLength(12);
    expect(wrapper.vm.directorNames.map((p) => p.name)).toEqual(ranked.slice(0, 10));
    expect(wrapper.text()).toContain('Director 5');
  });

  it('stops walking once the row is full', async () => {
    const { wrapper } = factory({ movies: directorLibrary() });
    await flushPromises();

    // Twelve in the pool; the second step of five filled the row, so the
    // last two were never looked up.
    const looked = axios.get.mock.calls.map(([url]) => url).filter((url) => url.includes('/search/person'));
    expect(looked).toHaveLength(10);
    expect(wrapper.vm.directorNames).toHaveLength(10);
  });
});

// "There should be a separate one for actors and actresses, and a third one
// for actors and actresses combined who I like more than most people."
// (2026-08-17) The library doesn't store gender — storedEntry.js trims it —
// so it comes from the same /search/person call the credits lookup already
// makes, and the id is reused rather than searched for twice.
describe('WatchlistScreen performer sections', () => {
  beforeEach(() => {
    axios.get.mockReset();
    axios.get.mockImplementation(tmdbImpl);
  });

  it('splits performers by the gender TMDB reports', async () => {
    axios.get.mockImplementation((url) => {
      if (url.includes('/search/person')) {
        const female = url.includes('Fave%20Actor');
        return Promise.resolve({ data: { results: [{ id: 777, gender: female ? 1 : 2 }] } });
      }
      return tmdbImpl(url);
    });

    const { wrapper } = factory();
    await flushPromises();

    // Non-empty first: `every` on an empty array passes vacuously and would
    // have let a broken split through.
    expect(wrapper.vm.actressNames.map((p) => p.name)).toEqual(['Fave Actor']);
    expect(wrapper.vm.actressNames.every((p) => p.gender === 1)).toBe(true);
    expect(wrapper.vm.actorNames.map((p) => p.name)).toEqual(['Second Actor']);
  });

  // Bug report (2026-09-13): "the actresses you loved one is just based
  // entirely on [Julianne] Moore. That's not enough information to build a
  // whole list out of." One name is a filmography, not a watchlist.
  it('does not show a people row built on a single name', async () => {
    axios.get.mockImplementation((url) => {
      if (url.includes('/search/person')) {
        const female = url.includes('Fave%20Actor');
        return Promise.resolve({ data: { results: [{ id: 777, gender: female ? 1 : 2 }] } });
      }
      return tmdbImpl(url);
    });

    const { wrapper } = factory();
    await flushPromises();

    expect(wrapper.vm.actressNames).toHaveLength(1);
    expect(wrapper.text()).not.toContain('From actresses you love');
    expect(wrapper.text()).not.toContain('From actors you love');
  });

  // "...let's rethink these so they are more broadly applicable or derived
  // from a broader base of information." The top of the performer list was
  // twelve names, split by gender — a library whose top twelve held one
  // woman got a one-woman row. Now the list is walked, in rank order, until
  // both rows are full.
  it('keeps walking down the performer list until both rows have five names', async () => {
    // Twelve actors ranked above the first actress, all with enough films.
    const cast = Array.from({ length: 12 }, (_, i) => ({ name: `Man ${i}` }))
      .concat(Array.from({ length: 5 }, (_, i) => ({ name: `Woman ${i}` })));
    // castDepth is 5 per film, so spread the names over several films.
    const films = [];
    for (let i = 0; i < cast.length; i += 5) {
      const slice = cast.slice(i, i + 5);
      films.push(entry(100 + i, `Film ${i} A`, { cast: slice }));
      films.push(entry(200 + i, `Film ${i} B`, { cast: slice }));
    }
    axios.get.mockImplementation((url) => {
      if (url.includes('/search/person')) {
        const female = url.includes('Woman');
        return Promise.resolve({ data: { results: [{ id: 777, gender: female ? 1 : 2 }] } });
      }
      return tmdbImpl(url);
    });

    const { wrapper } = factory({ movies: films });
    await flushPromises();

    expect(wrapper.vm.actorNames).toHaveLength(5);
    expect(wrapper.vm.actressNames).toHaveLength(5);
    expect(wrapper.vm.actressNames.every((p) => p.name.startsWith('Woman'))).toBe(true);
    expect(wrapper.text()).toContain('From actresses you love');
  });

  it('stops looking people up once both rows are full', async () => {
    // Twenty performers, alternating, so the first batch of eight already
    // holds four of each — the second batch fills both rows and the rest
    // are never looked up.
    const cast = Array.from({ length: 20 }, (_, i) => ({ name: i % 2 ? `Woman ${i}` : `Man ${i}` }));
    const films = [];
    for (let i = 0; i < cast.length; i += 5) {
      const slice = cast.slice(i, i + 5);
      films.push(entry(100 + i, `Film ${i} A`, { cast: slice }));
      films.push(entry(200 + i, `Film ${i} B`, { cast: slice }));
    }
    axios.get.mockImplementation((url) => {
      if (url.includes('/search/person')) {
        return Promise.resolve({ data: { results: [{ id: 777, gender: url.includes('Woman') ? 1 : 2 }] } });
      }
      return tmdbImpl(url);
    });

    factory({ movies: films });
    await flushPromises();

    const lookedUp = axios.get.mock.calls
      .map(([url]) => url)
      .filter((url) => url.includes('/search/person') && (url.includes('Man') || url.includes('Woman')));
    // Two batches of eight, not all twenty.
    expect(lookedUp).toHaveLength(16);
  });

  // TMDB reports 0 for "not specified", and such a person belongs in neither
  // row. The row simply doesn't render rather than showing them wrongly.
  it('leaves ungendered people out of both gendered rows', async () => {
    axios.get.mockImplementation((url) => {
      if (url.includes('/search/person')) {
        return Promise.resolve({ data: { results: [{ id: 777, gender: 0 }] } });
      }
      return tmdbImpl(url);
    });

    const { wrapper } = factory();
    await flushPromises();

    expect(wrapper.vm.actressNames).toEqual([]);
    expect(wrapper.vm.actorNames).toEqual([]);
    expect(wrapper.text()).not.toContain('From actresses you love');
  });

  it('reuses the id it resolved instead of searching for the same name twice', async () => {
    const { wrapper } = factory();
    await flushPromises();

    const searches = axios.get.mock.calls
      .map(([url]) => url)
      .filter((url) => url.includes('/search/person') && url.includes('Fave%20Actor'));

    // One in the gender pass; the credits lookup takes the id from it.
    expect(searches).toHaveLength(1);
    expect(wrapper.vm.actorNames.every((p) => p.id === 777)).toBe(true);
  });
});


// Bug report, 2026-08-19: "In any watchlist, if a movie is already present in
// one of my hats, it should not appear as a suggestion so that includes the
// rewatch watchlist. That includes any recommendations we have who includes
// all the years anything where we have a watchlist if I've already put it in a
// hat I don't need to be suggested that movie anymore."
describe('films already in a hat are not suggested again', () => {
  beforeEach(() => {
    axios.get.mockReset();
    axios.get.mockImplementation(tmdbImpl);
  });

  it('drops a hatted film from the rewatch row', async () => {
    const before = factory({});
    await flushPromises();
    expect(cardNames(before.wrapper)).toContain('Old Favorite A');

    // Same library, but that film is now sitting in a hat.
    const after = factory({ movieHatMovieIds: { 1: true } });
    await flushPromises();

    expect(cardNames(after.wrapper)).not.toContain('Old Favorite A');
    // The rest of the row is untouched.
    expect(cardNames(after.wrapper)).toContain('Old Favorite B');
  });

  it('drops a hatted film from the TMDB-derived rows too', async () => {
    const before = factory({});
    await flushPromises();
    expect(cardNames(before.wrapper)).toContain('Similar Pick');

    // 95 is the recommendation's TMDB id, not a library dbKey — the rule has
    // to work on raw TMDB results as well as rated entries.
    const after = factory({ movieHatMovieIds: { 95: true } });
    await flushPromises();

    expect(cardNames(after.wrapper)).not.toContain('Similar Pick');
  });

  // Bug report 2026-09-20: "some of these lists are empty like it says from
  // directors you love and it says zero of 13 watched but there's just
  // nothing there". Every one of the row's twelve was in a hat, and the hat
  // filter ran after the cap.
  it('a hatted film at the top of a full row is replaced by the next candidate, not left as a gap', async () => {
    const crew = Array.from({ length: 13 }, (_, i) => ({
      id: 200 + i, title: `Director Film ${i}`, job: 'Director', release_date: '2015-06-15', vote_count: 9000 - i * 10, vote_average: 8
    }));
    axios.get.mockImplementation((url) => (
      url.includes('/person/777/movie_credits')
        ? Promise.resolve({ data: { crew, cast: [] } })
        : tmdbImpl(url)
    ));

    const { wrapper } = factory({ movieHatMovieIds: { 200: true } });
    await flushPromises();

    const names = cardNames(wrapper);
    expect(names).not.toContain('Director Film 0');
    expect(names).toContain('Director Film 12');
    expect(names.filter((name) => name.startsWith('Director Film'))).toHaveLength(12);
  });

  it('loads the hat contents itself rather than waiting for a button to mount', () => {
    const dispatch = vi.fn();
    factory({ dispatch });

    expect(dispatch).toHaveBeenCalledWith('ensureMovieHatContents');
  });

  // Bug report 2026-09-29: hatted films were still being suggested. When a
  // hat couldn't be read the rows can't know, so the screen says so.
  it("says so when it couldn't check every hat", async () => {
    const { wrapper } = factory({ movieHatContentsComplete: false, linkedMovieHats: [{ title: 'Just Matt', dbKey: 'k1' }] });
    await flushPromises();

    expect(wrapper.find('.hat-check-note').exists()).toBe(true);
  });

  // Sentry, 2026-10-22: when the reason is the Movie Hat sign-in, the note
  // says so and offers the fix rather than a vague "couldn't check".
  it('names the Movie Hat sign-in as the reason, with a button to connect', async () => {
    const { wrapper } = factory({
      movieHatContentsComplete: false,
      linkedMovieHats: [{ title: 'Just Matt', dbKey: 'k1' }],
      state: { movieHatAccessError: { reason: 'not-connected', email: null } }
    });
    await flushPromises();

    const banner = wrapper.find('.hat-access');
    expect(banner.text()).toContain("isn't signed in to Movie Hat");
    expect(banner.find('.hat-access-btn').text()).toBe('Connect Movie Hat');
    expect(wrapper.find('.hat-check-note').exists()).toBe(false);
  });

  it('stays quiet when every hat was read, or there are no hats', async () => {
    const read = factory({ linkedMovieHats: [{ title: 'Just Matt', dbKey: 'k1' }] });
    const none = factory({ movieHatContentsComplete: false });
    await flushPromises();

    expect(read.wrapper.find('.hat-check-note').exists()).toBe(false);
    expect(none.wrapper.find('.hat-check-note').exists()).toBe(false);
  });

  it('suggests everything as normal when no hats hold anything', async () => {
    const { wrapper } = factory({ movieHatMovieIds: {} });
    await flushPromises();

    expect(cardNames(wrapper)).toContain('Old Favorite A');
  });
});

// Bug report, 2026-08-19: "How did you choose which years to include in the
// get it to 10 watchlist... it seems like an arbitrary number of lists. Maybe
// there's a way to combine those into a single list with like a year selector
// above it... and then, if you could see on each one of those selectors, how
// close we actually are so I can look at any given year."
// Bug report 2026-10-26: "When I'm going through a watch list and I tap X on
// items, sometimes it seems like it totally reevaluates the whole list and
// then rearranges things." The row is a day-seeded 12 of the top 24, and one
// X used to reshuffle it. Now the films left of the X stay put.
describe('an X only changes the row to the right of it', () => {
  beforeEach(() => {
    axios.get.mockReset();
    const crew = Array.from({ length: 30 }, (_, i) => ({
      id: 400 + i, title: `Pool Film ${i}`, job: 'Director', release_date: '2015-06-15', vote_count: 9000 - i * 100, vote_average: 8
    }));
    axios.get.mockImplementation((url) => (
      url.includes('/person/777/movie_credits')
        ? Promise.resolve({ data: { crew, cast: [] } })
        : tmdbImpl(url)
    ));
  });

  it('keeps the earlier posters in place and adds the replacement at the end', async () => {
    const state = reactive({ isOnline: true, movieHatMovieIds: {}, movieHatContentsComplete: true, settings: { watchlistPunts: {} } });
    const dispatch = vi.fn((action, payload) => {
      if (action === 'writeDurably') state.settings.watchlistPunts[payload.path.split('/').pop()] = payload.value;
    });
    const wrapper = mount(WatchlistScreen, {
      global: {
        mocks: {
          $store: { state, getters: { allMoviesAsArray: library(), linkedMovieHats: [], showtimesBadgeCount: 0 }, commit: vi.fn(), dispatch },
          $router: { push: vi.fn(), replace: vi.fn() }
        }
      }
    });
    await flushPromises();

    const rowNames = () => cardNames(wrapper).filter((name) => name.startsWith('Pool Film'));
    const before = rowNames();
    expect(before).toHaveLength(12);

    const fifth = wrapper.findAll('.watchlist-card').find((card) => card.attributes('aria-label') === before[4]);
    await fifth.find('.punt-btn').trigger('click');
    await flushPromises();

    const after = rowNames();
    expect(after).toHaveLength(12);
    expect(after).not.toContain(before[4]);
    expect(after.slice(0, 11)).toEqual([...before.slice(0, 4), ...before.slice(5)]);
  });
});

describe('the "get a year to 10" picker', () => {
  // 1997 needs 1 more, 2003 needs 3, 1962 needs 9. Under the old rules 1962
  // was dropped outright (beyond a reach of 4).
  const yearMovie = (id, year) => ({
    dbKey: `y${id}`,
    movie: { id, title: `M${id}`, poster_path: '/p.jpg', release_date: `${year}-06-15`, runtime: 100, crew: [], cast: [] },
    ratings: [{ calculatedTotal: 7, date: yearsAgo(6) }]
  });

  const yearLibrary = () => [
    ...Array.from({ length: 9 }, (_, i) => yearMovie(i + 1, 1997)),
    ...Array.from({ length: 7 }, (_, i) => yearMovie(100 + i, 2003)),
    yearMovie(200, 1962)
  ];

  // Each year's discover call answers with a film named for the year asked
  // for, so which year is on screen is unambiguous.
  const discoverImpl = (url) => {
    const match = url.match(/primary_release_year=(\d{4})/);
    if (match) {
      return Promise.resolve({
        data: {
          results: [
            { id: Number(`9${match[1]}`), title: `Pick from ${match[1]}`, poster_path: '/p.jpg', release_date: `${match[1]}-03-10`, vote_count: 5000, vote_average: 8.2 }
          ]
        }
      });
    }
    return tmdbImpl(url);
  };

  const yearsAsked = () => axios.get.mock.calls
    .map(([url]) => url.match(/primary_release_year=(\d{4})/)?.[1])
    .filter(Boolean);

  beforeEach(() => {
    axios.get.mockReset();
    axios.get.mockImplementation(discoverImpl);
  });

  it('offers every unfinished year in one selector, each labelled with how far off it is', async () => {
    const { wrapper } = factory({ movies: yearLibrary() });
    await flushPromises();

    const tabs = wrapper.findAll('.year-tab');
    expect(tabs.map((tab) => tab.find('.year-tab-year').text())).toEqual(['1997', '2003', '1962']);
    expect(tabs.map((tab) => tab.find('.year-tab-gap').text())).toEqual(['1 to go', '3 to go', '9 to go']);

    // One section, not one per year — the whole point of the report.
    expect(wrapper.findAll('.year-picker')).toHaveLength(1);
    expect(wrapper.text()).toContain('Get a year to 10');
  });

  it('opens on the closest-to-done year and fetches only that one', async () => {
    const { wrapper } = factory({ movies: yearLibrary() });
    await flushPromises();

    expect(wrapper.find('.year-tab.active .year-tab-year').text()).toBe('1997');
    expect(yearsAsked()).toEqual(['1997']);
    expect(cardNames(wrapper)).toContain('Pick from 1997');
    expect(cardNames(wrapper)).not.toContain('Pick from 2003');
  });

  it('tapping another year swaps the list to that year, fetching it on demand', async () => {
    const { wrapper } = factory({ movies: yearLibrary() });
    await flushPromises();

    await wrapper.findAll('.year-tab')[2].trigger('click');
    await flushPromises();

    expect(wrapper.find('.year-tab.active .year-tab-year').text()).toBe('1962');
    expect(yearsAsked()).toEqual(['1997', '1962']);
    expect(cardNames(wrapper)).toContain('Pick from 1962');
    expect(cardNames(wrapper)).not.toContain('Pick from 1997');
    expect(wrapper.text()).toContain('9 to go for awards');
  });

  it('going back to a year already looked at costs no second request', async () => {
    const { wrapper } = factory({ movies: yearLibrary() });
    await flushPromises();

    await wrapper.findAll('.year-tab')[1].trigger('click');
    await flushPromises();
    await wrapper.findAll('.year-tab')[0].trigger('click');
    await flushPromises();

    expect(yearsAsked()).toEqual(['1997', '2003']);
    expect(cardNames(wrapper)).toContain('Pick from 1997');
  });

  it('shows no picker at all when every year is either finished or untouched', async () => {
    const { wrapper } = factory();
    await flushPromises();

    expect(wrapper.find('.year-picker').exists()).toBe(false);
    expect(yearsAsked()).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Bug report, 2026-09-01: "It'll be nice if on watchlist I could type into the
// input a person like a director or an actor and get the full list their
// entire filmography that would be really great cause then I could go through
// and add them all to hat easily."
describe('WatchlistScreen — someone\'s filmography', () => {
  const GRETA = {
    id: 500, name: 'Greta Gerwig', known_for_department: 'Directing',
    profile_path: '/gg.jpg', known_for: [{ title: 'Lady Bird' }]
  };
  const OTHER_GRETA = { id: 501, name: 'Greta Garbo', known_for_department: 'Acting', known_for: [{ title: 'Ninotchka' }] };

  const CREDITS = {
    cast: [
      { id: 800, title: 'Frances Ha', release_date: '2012-05-17', poster_path: '/fh.jpg' },
      // Already in the library below — kept and marked, not dropped.
      { id: 1, title: 'Old Favorite A', release_date: '2005-01-01' },
      // No release date: an announced film that can't be watched.
      { id: 801, title: 'Untitled Next Project' },
      { id: 805, title: 'Festival Doc', release_date: '2024-05-20', character: 'Self', genre_ids: [99] }
    ],
    crew: [
      { id: 802, title: 'Barbie', release_date: '2023-07-21', job: 'Director', poster_path: '/b.jpg' },
      { id: 803, title: 'Money Job', release_date: '2020-01-01', job: 'Executive Producer' },
      // An appearance as herself in a making-of: hidden behind a link.
      { id: 804, title: 'Making Barbie', release_date: '2023-08-01', job: 'Director', video: true }
    ]
  };

  // Only the person endpoints matter here; everything the page fetches on
  // mount is allowed to come back empty.
  function personImpl (people) {
    return (url) => {
      if (url.includes('/search/person') && url.includes('query=Greta')) {
        return Promise.resolve({ data: { results: people } });
      }
      if (url.includes('/person/500/movie_credits')) return Promise.resolve({ data: CREDITS });
      if (url.includes('/search/person')) return Promise.resolve({ data: { results: [] } });
      return Promise.resolve({ data: { results: [], cast: [], crew: [] } });
    };
  }

  async function search (people) {
    axios.get.mockReset();
    axios.get.mockImplementation(personImpl(people));
    const { wrapper } = factory();
    await flushPromises();

    const form = wrapper.find('.person-section form');
    await wrapper.find('.person-section .prompt-input').setValue('Greta');
    await form.trigger('submit');
    await flushPromises();
    return wrapper;
  }

  it('shows the entire filmography, newest first', async () => {
    const wrapper = await search([GRETA]);
    // A rated film's accessible name carries the "already rated" suffix — see
    // the greying test below — so compare on the title half.
    const names = wrapper.findAll('.person-section .watchlist-card')
      .map((c) => c.attributes('aria-label').split(' — ')[0]);

    expect(names).toEqual(['Barbie', 'Frances Ha', 'Old Favorite A']);
  });

  // 2026-10-08: "I get a bunch of like making of docs and things like that
  // in there." Hidden behind a link, not dropped.
  it('hides appearances and extras until the link under the row is tapped', async () => {
    const wrapper = await search([GRETA]);
    const titles = () => wrapper.findAll('.person-section .watchlist-card')
      .map((c) => c.attributes('aria-label').split(' — ')[0]);
    const toggle = wrapper.find('.person-section .person-extras-toggle');

    expect(titles()).not.toContain('Festival Doc');
    expect(titles()).not.toContain('Making Barbie');
    expect(toggle.text()).toBe('Show 2 appearances and extras');

    await toggle.trigger('click');
    expect(titles()).toEqual(['Festival Doc', 'Barbie', 'Making Barbie', 'Frances Ha', 'Old Favorite A']);
    expect(wrapper.find('.person-section .person-extras-toggle').text()).toBe('Hide appearances and extras');
  });

  // 2026-10-08, the follow-up: "now let's get rid of shorts... I think it's
  // 40 minutes". Credits have no runtime, so each unrated film is looked up.
  describe('shorts', () => {
    const RUNTIMES = { 800: 86, 802: 114, 806: 15 };
    const WITH_SHORT = {
      ...CREDITS,
      crew: [...CREDITS.crew, { id: 806, title: 'Student Short', release_date: '2006-06-15', job: 'Director' }]
    };

    async function searchWithShort ({ state = {}, movies } = {}) {
      axios.get.mockReset();
      axios.get.mockImplementation((url) => {
        if (url.includes('/person/500/movie_credits')) return Promise.resolve({ data: WITH_SHORT });
        const movie = url.match(/\/movie\/(\d+)\?/);
        if (movie) return Promise.resolve({ data: { runtime: RUNTIMES[movie[1]] } });
        return personImpl([GRETA])(url);
      });
      const { wrapper } = factory({ state, ...(movies ? { movies } : {}) });
      await flushPromises();
      await wrapper.find('.person-section .prompt-input').setValue('Greta');
      await wrapper.find('.person-section form').trigger('submit');
      await flushPromises();
      return wrapper;
    }
    const titlesIn = (wrapper) => wrapper.findAll('.person-section .watchlist-card')
      .map((c) => c.attributes('aria-label').split(' — ')[0]);

    it('hides films of 40 minutes or under behind the link, and leaves them out of the count', async () => {
      const wrapper = await searchWithShort();

      expect(titlesIn(wrapper)).toEqual(['Barbie', 'Frances Ha', 'Old Favorite A']);
      expect(wrapper.find('.person-section').text()).toContain('3 films, 1 of them already rated');
      const toggle = wrapper.find('.person-section .person-extras-toggle');
      expect(toggle.text()).toBe('Show 3 shorts, appearances and extras');

      await toggle.trigger('click');
      expect(titlesIn(wrapper)).toContain('Student Short');
      expect(wrapper.find('.person-section').text()).toContain('2006 · Director · Short');
      expect(wrapper.find('.person-section').text()).toContain('3 films, 1 of them already rated');
    });

    it('uses the library runtime for a rated film instead of looking it up', async () => {
      const movies = library();
      movies[0].movie.runtime = 20;
      const wrapper = await searchWithShort({ movies });

      expect(titlesIn(wrapper)).not.toContain('Old Favorite A');
      expect(axios.get.mock.calls.some(([url]) => /\/movie\/1\?/.test(url))).toBe(false);
    });

    it('keeps shorts in the row when "include short films" is on', async () => {
      const wrapper = await searchWithShort({ state: { settings: { includeShorts: true } } });

      expect(titlesIn(wrapper)).toContain('Student Short');
      expect(axios.get.mock.calls.some(([url]) => /\/movie\/\d+\?/.test(url))).toBe(false);
    });
  });

  // The whole point of the request — this is a filmography, not a
  // recommendation list, so seen films stay put and say so.
  it('keeps films already rated, marked with your score', async () => {
    const wrapper = await search([GRETA]);
    expect(wrapper.find('.person-section').text()).toContain('You: 8.50');
    expect(wrapper.find('.person-section').text()).toContain('3 films, 1 of them already rated');
  });

  // Follow-up report the same night, against the row that had just shipped:
  // "should filter out movies that I've already seen or at least should mark
  // them... maybe gray them out or put a message that says already rated."
  it('greys and flags the films already rated, without removing them', async () => {
    const wrapper = await search([GRETA]);
    const cards = wrapper.findAll('.person-section .watchlist-card');
    const seen = cards.filter((c) => c.classes('watchlist-card-seen'));

    expect(seen).toHaveLength(1);
    expect(seen[0].attributes('aria-label')).toBe('Old Favorite A — already rated');
    expect(seen[0].find('.watchlist-seen-flag').text()).toBe('Rated');
    // Still there, still hattable — greying, not filtering. He asked for that
    // explicitly: "don't filter them out just maybe gray them out".
    expect(cards).toHaveLength(3);
  });

  it('leaves the unseen films undimmed and unflagged', async () => {
    const wrapper = await search([GRETA]);
    const unseen = wrapper.findAll('.person-section .watchlist-card')
      .filter((c) => !c.classes('watchlist-card-seen'));

    expect(unseen).toHaveLength(2);
    expect(unseen[0].find('.watchlist-seen-flag').exists()).toBe(false);
  });

  it('leaves out announced films and producer-only credits', async () => {
    const wrapper = await search([GRETA]);
    const names = wrapper.findAll('.person-section .watchlist-card').map((c) => c.attributes('aria-label'));

    expect(names).not.toContain('Untitled Next Project');
    expect(names).not.toContain('Money Job');
  });

  it('one match goes straight to the films, with no chooser to tap through', async () => {
    const wrapper = await search([GRETA]);
    expect(wrapper.find('.person-choice').exists()).toBe(false);
  });

  // Names collide, and guessing gets it wrong — TMDB's first hit for
  // "Michael Jordan" is not Michael B. Jordan.
  it('asks which person you meant when the name is ambiguous', async () => {
    const wrapper = await search([GRETA, OTHER_GRETA]);
    const choices = wrapper.findAll('.person-choice');

    expect(choices.map((c) => c.find('.person-choice-name').text())).toEqual(['Greta Gerwig', 'Greta Garbo']);
    // The films are what tell two same-named people apart.
    expect(choices[0].text()).toContain('Lady Bird');
    expect(wrapper.findAll('.person-section .watchlist-card')).toHaveLength(0);

    await choices[0].trigger('click');
    await flushPromises();

    expect(wrapper.find('.person-choice').exists()).toBe(false);
    expect(wrapper.findAll('.person-section .watchlist-card').length).toBe(3);
  });

  it('says so plainly when nobody matches', async () => {
    const wrapper = await search([]);
    expect(wrapper.find('.person-section').text()).toContain('No films found');
  });

  it('reports a failed lookup instead of silently showing nothing', async () => {
    axios.get.mockReset();
    axios.get.mockImplementation((url) => {
      if (url.includes('query=Greta')) return Promise.reject(new Error('network'));
      return Promise.resolve({ data: { results: [], cast: [], crew: [] } });
    });
    const { wrapper } = factory();
    await flushPromises();

    await wrapper.find('.person-section .prompt-input').setValue('Greta');
    await wrapper.find('.person-section form').trigger('submit');
    await flushPromises();

    expect(wrapper.find('.person-section .prompt-error').text()).toContain("Couldn't look that name up");
  });
});

// Bug report (Matt, 2026-09-01, on the watchlist): "It would be nice if the
// filmography search could auto complete for me sort of like we do in the
// other search fields." The search bar's typeahead, narrowed to the people
// in your library; a tap fills the name and runs the lookup in one go.
describe('WatchlistScreen — the filmography box autocompletes people from your library', () => {
  async function typing (text) {
    axios.get.mockReset();
    axios.get.mockImplementation((url) => {
      if (url.includes('/search/person')) return Promise.resolve({ data: { results: [{ id: 900, name: 'Fave Director', gender: 2 }] } });
      if (url.includes('/person/900/movie_credits')) return Promise.resolve({ data: { cast: [], crew: [] } });
      return Promise.resolve({ data: { results: [], cast: [], crew: [] } });
    });
    const { wrapper } = factory();
    await flushPromises();
    axios.get.mockClear();
    const input = wrapper.find('.person-section .prompt-input');
    await input.trigger('focus');
    await input.setValue(text);
    return { wrapper, input };
  }

  it('offers the directors and cast you have rated, described like the search bar does', async () => {
    const { wrapper } = await typing('fav');
    const rows = wrapper.findAll('.person-section .typeahead-row');
    // Same ranking as the search bar: within a tier, alphabetical.
    expect(rows.map((r) => r.find('.typeahead-term').text())).toEqual(['Fave Actor', 'Fave Director']);
    expect(rows).toHaveLength(2);
    expect(rows[0].find('.typeahead-meta').text()).toBe('cast · 2 films');
    expect(rows[1].find('.typeahead-meta').text()).toBe('director · 2 films');
  });

  it('offers nothing for a name that is not in the library, so Find still does the work', async () => {
    const { wrapper } = await typing('greta');
    expect(wrapper.find('.person-section .typeahead-panel').exists()).toBe(false);
  });

  it('a tap fills the name and runs the lookup', async () => {
    const { wrapper, input } = await typing('fav');
    const director = wrapper.findAll('.person-section .typeahead-row').find((r) => r.text().includes('Fave Director'));
    await director.trigger('click');
    await flushPromises();
    expect(input.element.value).toBe('Fave Director');
    expect(axios.get.mock.calls.some(([url]) => url.includes('/search/person') && url.includes('query=Fave%20Director'))).toBe(true);
    expect(wrapper.find('.person-section .typeahead-panel').exists()).toBe(false);
  });

  it('escape closes it until the next keystroke, and blur closes it too', async () => {
    const { wrapper, input } = await typing('fav');
    expect(wrapper.find('.person-section .typeahead-panel').exists()).toBe(true);
    await input.trigger('keydown', { key: 'Escape' });
    expect(wrapper.find('.person-section .typeahead-panel').exists()).toBe(false);
    await input.setValue('fave');
    expect(wrapper.find('.person-section .typeahead-panel').exists()).toBe(true);
    await input.trigger('blur');
    expect(wrapper.find('.person-section .typeahead-panel').exists()).toBe(false);
  });
});

// Showtimes moved here from the Insights directory (2026-09-29): this
// screen's question is what to go and see, and the theaters answer it too.
// Since 2026-12-16 the card is a tab of its own ("move the showtimes tab out
// of the tonight section and into its own spot"), still a door to the screen.
describe('WatchlistScreen Showtimes tab', () => {
  beforeEach(() => {
    axios.get.mockReset();
    axios.get.mockImplementation(tmdbImpl);
    window.localStorage.clear();
  });

  const board = (firstSeenAt) => ({ theaters: [{ key: 'alamo', listings: [{ slug: 'nosferatu', firstSeenAt }] }] });
  const dot = (wrapper) => wrapper.find('.wl-tab-showtimes .count-pill').exists();

  it('opens Showtimes, and asks for the board so it can say whether anything is new', async () => {
    const dispatch = vi.fn();
    const { wrapper, pushSpy, replaceSpy } = factory({ dispatch });
    await flushPromises();
    expect(dispatch).toHaveBeenCalledWith('loadTheaterBoard');
    await wrapper.find('.wl-tab-showtimes').trigger('click');
    expect(pushSpy).toHaveBeenCalledWith('/showtimes');
    expect(replaceSpy).not.toHaveBeenCalled();
    expect(window.localStorage.getItem('cinemaRoll.watchlist.tab')).toBe(null);
  });

  it('flags a film first seen since the last visit, and only then', async () => {
    window.localStorage.setItem('showtimesSeenAt', '1000');
    const fresh = factory({ state: { theaterBoard: board(2000) } });
    await flushPromises();
    expect(dot(fresh.wrapper)).toBe(true);

    const seen = factory({ state: { theaterBoard: board(500) } });
    await flushPromises();
    expect(dot(seen.wrapper)).toBe(false);
  });

  // Bug report 2026-10-06: the "new" flag went away after one visit while the
  // icon badge kept counting. The tab follows the badge's Showtimes number.
  it('follows the badge\'s Showtimes number even after the screen has been seen', async () => {
    window.localStorage.setItem('showtimesSeenAt', '1000');
    const { wrapper } = factory({ state: { theaterBoard: board(500) }, showtimesBadgeCount: 2 });
    await flushPromises();
    expect(dot(wrapper)).toBe(true);
    const band = wrapper.vm.spineButtons.find((b) => b.id === 'showtimes');
    expect(band.badge).toBe(2);
    expect(wrapper.vm.spineButtons.find((b) => b.id === 'tonight').badge).toBe(null);
  });
});

// Report 2026-10-06: "Give these another shot" put your score out of 10 next
// to Letterboxd's 0.5–5 star average ("You 5.40" beside "Letterboxd ★ 3.85"),
// so the gap couldn't be read at a glance. Both now speak out of 10.
describe('Give these another shot labels', () => {
  const anotherShotItems = WatchlistScreen.computed.anotherShotItems;
  const ctx = (candidate) => ({ anotherShotList: [candidate], posterUrl: () => null });
  const film = { dbKey: 'k', movie: { title: 'Cool On It' } };

  it('shows the Letterboxd crowd out of 10, like your own score', () => {
    const [item] = anotherShotItems.call(ctx({ entry: film, yours: 5.4, crowd: 3.85, community: 7.7, communitySource: 'letterboxd' }));
    expect(item.metaLines).toEqual(['You 5.40', 'LB\u00a07.70']);
  });

  // Report 2026-10-06: "Letterboxd 7.70" didn't fit the ~70px beside the X
  // and wrapped the number onto its own line. Short label, unbreakable space.
  it('keeps the crowd score on one unbreakable line', () => {
    const [item] = anotherShotItems.call(ctx({ entry: film, yours: 5.4, crowd: 3.85, community: 7.7, communitySource: 'letterboxd' }));
    expect(item.metaLines[1]).not.toContain(' ');
    expect(item.metaLines[1].length).toBeLessThanOrEqual(10);
  });

  it('keeps the TMDB fallback out of 10', () => {
    const [item] = anotherShotItems.call(ctx({ entry: film, yours: 5.4, crowd: null, community: 7.9, communitySource: 'tmdb' }));
    expect(item.metaLines).toEqual(['You 5.40', 'World\u00a07.90']);
  });
});

// Bug report 2026-10-08: "The same rules about shorts and... extra features...
// that we may apply to the filmography search bar, we should apply to all
// suggestions on the watchlist page." Suggestions drop them outright.
describe('every suggestion row leaves out shorts and extras', () => {
  // 95 is a short, 96 a TMDB video extra; everything else feature length.
  const RUNTIMES = { 90: 100, 91: 110, 95: 22, 96: 12, 97: 95, 300: 18, 301: 120, 400: 30, 401: 105 };
  const fullImpl = (url) => {
    const movie = url.match(/\/movie\/(\d+)\?/);
    if (movie) return Promise.resolve({ data: { runtime: RUNTIMES[movie[1]] } });
    if (url.includes('/recommendations')) {
      return Promise.resolve({
        data: {
          results: [
            { id: 95, title: 'Short Pick', release_date: '2021-06-15', vote_count: 8000, vote_average: 8.0 },
            { id: 96, title: 'Featurette', video: true, release_date: '2021-06-15', vote_count: 8000, vote_average: 8.0 },
            { id: 97, title: 'Feature Pick', release_date: '2021-06-15', vote_count: 8000, vote_average: 8.0 }
          ]
        }
      });
    }
    if (url.includes('/person/777/movie_credits')) {
      return Promise.resolve({
        data: {
          crew: [{ id: 90, title: 'Unseen Gem', job: 'Director', release_date: '2018-06-15', vote_count: 5000, vote_average: 8.1 }],
          cast: [
            { id: 91, title: 'Unseen Performance', character: 'Joan', order: 1, release_date: '2019-06-15', vote_count: 4000, vote_average: 7.9 },
            { id: 98, title: 'Festival Doc', character: 'Self', order: 2, release_date: '2019-06-15', vote_count: 4000, vote_average: 7.9 }
          ]
        }
      });
    }
    if (url.includes('/discover/movie')) return Promise.resolve({ data: { results: [] } });
    return tmdbImpl(url);
  };
  const names = (wrapper) => wrapper.findAll('.watchlist-card').map((card) => card.attributes('aria-label'));

  beforeEach(() => {
    clearRuntimeCache();
    axios.get.mockReset();
    axios.get.mockImplementation(fullImpl);
    postToAi.mockReset();
  });

  it('drops shorts and video extras from the TMDB rows, keeping the features', async () => {
    const { wrapper } = factory();
    await flushPromises();

    expect(names(wrapper)).toContain('Feature Pick');
    expect(names(wrapper)).toContain('Unseen Gem');
    expect(names(wrapper)).not.toContain('Short Pick');
    expect(names(wrapper)).not.toContain('Featurette');
  });

  // Bug report 2026-10-08, the follow-up: "we're not replacing them with
  // something new... now we're just showing one or two items on some
  // lists." The pool was cut before its shorts were known, so a row whose
  // best-ranked films were shorts came out nearly empty.
  it('fills a row with features when shorts rank above them', async () => {
    const shorts = Array.from({ length: 40 }, (_, i) => ({
      id: 1000 + i, title: `Short ${i}`, release_date: '2021-06-15', vote_count: 9000, vote_average: 8.5
    }));
    const features = Array.from({ length: 15 }, (_, i) => ({
      id: 2000 + i, title: `Feature ${i}`, release_date: '2021-06-15', vote_count: 3000, vote_average: 7.0
    }));
    axios.get.mockImplementation((url) => {
      const movie = url.match(/\/movie\/(\d+)\?/);
      if (movie) return Promise.resolve({ data: { runtime: Number(movie[1]) < 2000 ? 15 : 100 } });
      if (url.includes('/recommendations')) return Promise.resolve({ data: { results: [...shorts, ...features] } });
      return fullImpl(url);
    });
    const { wrapper } = factory();
    await flushPromises();

    expect(names(wrapper).filter((name) => name.startsWith('Short '))).toEqual([]);
    expect(names(wrapper).filter((name) => name.startsWith('Feature '))).toHaveLength(12);
  });

  it('drops appearances as themselves from the people rows', async () => {
    const { wrapper } = factory();
    await flushPromises();

    expect(names(wrapper)).toContain('Unseen Performance');
    expect(names(wrapper)).not.toContain('Festival Doc');
  });

  it('keeps shorts when "include short films" is on, and looks nothing up', async () => {
    const { wrapper } = factory({ state: { settings: { includeShorts: true } } });
    await flushPromises();

    expect(names(wrapper)).toContain('Short Pick');
    expect(names(wrapper)).not.toContain('Featurette');
    expect(axios.get.mock.calls.some(([url]) => /\/movie\/\d+\?/.test(url))).toBe(false);
  });

  // Sentry N+1, reopened 2026-10-08: with the name searches cached, every
  // open still asked TMDB for each favourite's filmography and each top
  // film's recommendations. A second open within the week asks for none.
  it('a return visit asks TMDB for no person, filmography, recommendations or runtime', async () => {
    factory();
    await flushPromises();
    const repeats = () => axios.get.mock.calls.map(([url]) => url)
      .filter((url) => /\/search\/person|\/movie_credits|\/recommendations|\/movie\/\d+\?/.test(url));
    expect(repeats().some((url) => url.includes('/movie_credits'))).toBe(true);
    expect(repeats().some((url) => url.includes('/recommendations'))).toBe(true);

    axios.get.mockClear();
    const { wrapper } = factory();
    await flushPromises();
    expect(repeats()).toEqual([]);
    // Still built, still filtered — from what the device kept.
    expect(names(wrapper)).toContain('Unseen Gem');
    expect(names(wrapper)).toContain('Feature Pick');
    expect(names(wrapper)).not.toContain('Short Pick');
    expect(names(wrapper)).not.toContain('Festival Doc');
  });

  it('a return visit looks up no runtime twice', async () => {
    factory();
    await flushPromises();
    const lookups = () => axios.get.mock.calls.filter(([url]) => /\/movie\/\d+\?/.test(url)).length;
    const first = lookups();
    expect(first).toBeGreaterThan(0);

    factory();
    await flushPromises();
    expect(lookups()).toBe(first);
  });

  it('asks the discover-built rows (Hidden Gems, the year picker) for feature lengths only', async () => {
    factory();
    await flushPromises();
    const discover = axios.get.mock.calls.map(([url]) => url).filter((url) => url.includes('/discover/movie'));
    expect(discover.length).toBeGreaterThan(0);
    discover.forEach((url) => expect(url).toContain('with_runtime.gte=41'));
  });

  it('leaves your own shorts out of the rewatch row', async () => {
    const movies = library();
    movies[0].movie.runtime = 25;
    const { wrapper } = factory({ movies });
    await flushPromises();

    expect(names(wrapper)).not.toContain('Old Favorite A');
    expect(names(wrapper)).toContain('Old Favorite B');
  });

  it('drops shorts from the Film Club picks', async () => {
    const profiles = {
      pal: { name: 'Pal', ratings: { 300: { r: 9, t: 'Club Short', p: '/s.jpg' }, 301: { r: 9, t: 'Club Feature', p: '/f.jpg' } } }
    };
    const movies = library();
    const wrapper = mount(WatchlistScreen, {
      global: {
        mocks: {
          $store: {
            state: { isOnline: true, movieHatMovieIds: {}, movieHatContentsComplete: true },
            getters: { allMoviesAsArray: movies, linkedMovieHats: [], showtimesBadgeCount: 0, filmClubProfiles: profiles },
            commit: vi.fn(),
            dispatch: vi.fn()
          },
          $router: { push: vi.fn() }
        }
      }
    });
    await flushPromises();

    expect(names(wrapper)).toContain('Club Feature');
    expect(names(wrapper)).not.toContain('Club Short');
  });

  describe('Ask for something', () => {
    const ask = async (text) => {
      postToAi.mockResolvedValue({ data: { movies: [{ title: 'Asked Short', year: 2020 }, { title: 'Asked Feature', year: 2020 }] } });
      axios.get.mockImplementation((url) => {
        if (url.includes('/search/movie')) {
          const title = decodeURIComponent(url.match(/query=([^&]+)/)[1]);
          const id = title === 'Asked Short' ? 400 : 401;
          return Promise.resolve({ data: { results: [{ id, title, release_date: '2020-06-15', poster_path: '/a.jpg' }] } });
        }
        return fullImpl(url);
      });
      const { wrapper } = factory();
      await flushPromises();
      await wrapper.find('.prompt-section .prompt-input').setValue(text);
      await wrapper.find('.prompt-section form').trigger('submit');
      await flushPromises();
      return wrapper.findAll('.prompt-section .watchlist-card').map((card) => card.attributes('aria-label'));
    };

    it('drops shorts from what comes back', async () => {
      expect(await ask('something funny')).toEqual(['Asked Feature']);
    });

    it('keeps them when shorts are what you asked for', async () => {
      expect(await ask('animated shorts')).toEqual(['Asked Short', 'Asked Feature']);
    });
  });
});

// Matt, 2026-10-08, after the Film Club redesign: "have similar principles
// and do the watch list page as well". Thirteen sections on one scroll became
// five tabs. v-show keeps every panel mounted (rows still load on arrival), so
// "on a tab" means its panel is the one not display:none.
describe('the Watchlist tabs', () => {
  beforeEach(() => {
    window.localStorage.clear();
    axios.get.mockReset();
    axios.get.mockImplementation(tmdbImpl);
  });

  const shown = (wrapper, panel) => wrapper.find(`.wl-panel-${panel}`).element.style.display !== 'none';
  const shownPanels = (wrapper) => ['foryou', 'tonight', 'club', 'years', 'search'].filter((panel) => shown(wrapper, panel));
  const panelTitles = (wrapper, panel) => wrapper.findAll(`.wl-panel-${panel} .section-title`).map((h) => h.text());

  it('has six tabs, no title or blurb above them, and opens on For You', async () => {
    const { wrapper } = factory();
    await flushPromises();

    expect(wrapper.findAll('.wl-tab').map((t) => t.text())).toEqual(['For You', 'Tonight', 'Club', 'Showtimes', 'Years', 'Search']);
    expect(wrapper.find('h1').exists()).toBe(false);
    expect(wrapper.text()).not.toContain('Built from your own ratings');
    expect(shownPanels(wrapper)).toEqual(['foryou']);
  });

  it('puts each section on its own tab', async () => {
    const { wrapper } = factory();
    await flushPromises();

    expect(panelTitles(wrapper, 'foryou')).toContain('From directors you love');
    // Revisit's rows, folded into For You after its own rows (2026-12-16).
    const forYou = panelTitles(wrapper, 'foryou');
    expect(forYou).toContain('Worth a rewatch');
    expect(forYou.indexOf('Worth a rewatch')).toBeGreaterThan(forYou.indexOf('From directors you love'));
    expect(wrapper.find('.wl-panel-revisit').exists()).toBe(false);
    expect(panelTitles(wrapper, 'search')).toEqual(['Ask for something', "Someone's filmography"]);
  });

  it('Film Club picks get the Club tab to themselves, with the bigger posters', async () => {
    const filmClubProfiles = { pal: { name: 'Pal', ratings: { 301: { r: 9, t: 'Club Feature', p: '/f.jpg' } } } };
    const { wrapper } = factory({ filmClubProfiles });
    await flushPromises();

    expect(panelTitles(wrapper, 'club')).toEqual(['Your Film Club loves these']);
    expect(wrapper.find('.wl-panel-club .watchlist-row-large').exists()).toBe(true);
    expect(wrapper.find('.wl-panel-foryou .watchlist-row-large').exists()).toBe(false);
  });

  it('says what the Club tab is for when it has nothing yet', async () => {
    const { wrapper } = factory();
    await flushPromises();

    expect(wrapper.find('.wl-panel-club .wl-empty').exists()).toBe(true);
  });

  it('a tap shows that tab, remembers it, and puts it in the address without a new history entry', async () => {
    const { wrapper, replaceSpy, pushSpy } = factory({ route: { path: '/watchlist', query: {} } });
    await flushPromises();

    await wrapper.find('.wl-tab-search').trigger('click');

    expect(shownPanels(wrapper)).toEqual(['search']);
    expect(window.localStorage.getItem('cinemaRoll.watchlist.tab')).toBe('search');
    expect(replaceSpy).toHaveBeenCalledWith({ path: '/watchlist', query: { tab: 'search' } });
    expect(pushSpy).not.toHaveBeenCalled();
  });

  it('opens on the remembered tab, and a ?tab= link beats it', async () => {
    window.localStorage.setItem('cinemaRoll.watchlist.tab', 'club');
    const remembered = factory();
    const linked = factory({ route: { path: '/watchlist', query: { tab: 'years' } } });
    await flushPromises();

    expect(shownPanels(remembered.wrapper)).toEqual(['club']);
    expect(shownPanels(linked.wrapper)).toEqual(['years']);
  });

  // Revisit was folded into For You (2026-12-16).
  it('an old Revisit link or remembered choice lands on For You', async () => {
    const linked = factory({ route: { path: '/watchlist', query: { tab: 'revisit' } } });
    window.localStorage.setItem('cinemaRoll.watchlist.tab', 'revisit');
    const remembered = factory();
    await flushPromises();

    expect(shownPanels(linked.wrapper)).toEqual(['foryou']);
    expect(shownPanels(remembered.wrapper)).toEqual(['foryou']);
  });

  // Matt, 2026-10-09: the hats under every tab "feels like it's not supposed
  // to be on those". Showtimes left Tonight for its own tab on 2026-12-16.
  it('puts the hats on the Tonight tab only, and Showtimes no longer there', async () => {
    const { wrapper } = factory({ showtimesBadgeCount: 3 });
    await flushPromises();

    expect(wrapper.find('.wl-panel-tonight').findComponent({ name: 'DrawFromHat' }).exists()).toBe(true);
    expect(wrapper.find('.wl-panel-tonight').text()).not.toContain('Showtimes');
    expect(wrapper.find('.wl-tab-tonight .count-pill').exists()).toBe(false);
    expect(wrapper.find('.wl-tab-showtimes .count-pill').exists()).toBe(true);

    await wrapper.find('.wl-tab-tonight').trigger('click');
    expect(shownPanels(wrapper)).toEqual(['tonight']);
  });

  it('links to the newsletter from the Tonight tab', async () => {
    const { wrapper, pushSpy } = factory();
    await flushPromises();
    await wrapper.find('.wl-panel-tonight .newsletter-card').trigger('click');
    expect(pushSpy).toHaveBeenCalledWith('/newsletter');
  });
});


// Bug report, 2026-10-25: "It's easy for streaming movies to just go by more
// or less unnoticed. Let's add a watch list of popular movies that went
// straight to streaming recently."
describe('the "Went straight to streaming" row', () => {
  const details = {
    500: { release_dates: { results: [{ iso_3166_1: 'US', release_dates: [{ type: 2 }, { type: 4 }] }] }, 'watch/providers': { results: { US: { flatrate: [{ provider_name: 'Netflix', display_priority: 0 }] } } } },
    501: { release_dates: { results: [{ iso_3166_1: 'US', release_dates: [{ type: 3 }, { type: 4 }] }] }, 'watch/providers': { results: { US: { flatrate: [{ provider_name: 'Peacock', display_priority: 0 }] } } } }
  };
  const impl = (url) => {
    if (url.includes('/discover/movie') && url.includes('watch_region=US')) {
      if (!url.includes('page=1')) return Promise.resolve({ data: { results: [] } });
      return Promise.resolve({
        data: {
          results: [
            { id: 500, title: 'Streaming Original', release_date: '2026-06-01', vote_count: 900, vote_average: 7.1 },
            { id: 501, title: 'Big Theatrical Hit', release_date: '2026-03-01', vote_count: 5000, vote_average: 7.8 }
          ]
        }
      });
    }
    const detail = url.match(/\/movie\/(\d+)\?.*append_to_response=release_dates/);
    if (detail) return Promise.resolve({ data: details[detail[1]] });
    return tmdbImpl(url);
  };
  const section = (wrapper) => wrapper.findAll('.watchlist-section').find((s) => s.text().includes('Went straight to streaming'));

  beforeEach(() => {
    axios.get.mockReset();
    axios.get.mockImplementation(impl);
  });

  it('shows recent streaming films that never opened wide, naming the service', async () => {
    const { wrapper } = factory();
    await flushPromises();
    const row = section(wrapper);
    expect(row).toBeTruthy();
    expect(row.text()).toContain('never in wide release');
    const names = row.findAll('.watchlist-card').map((card) => card.attributes('aria-label'));
    expect(names).toEqual(['Streaming Original']);
    expect(row.text()).toContain('On Netflix');
  });

  it('remembers each release check, so a return visit asks only discover', async () => {
    factory();
    await flushPromises();
    axios.get.mockClear();
    factory();
    await flushPromises();
    const detailCalls = axios.get.mock.calls.filter(([url]) => url.includes('append_to_response=release_dates'));
    expect(detailCalls).toHaveLength(0);
  });

  it('records what it showed for the learning loop, under its own name', async () => {
    const dispatch = vi.fn();
    factory({ dispatch });
    await flushPromises();
    const recorded = dispatch.mock.calls.find(([name]) => name === 'recordWatchlistSuggestions')?.[1];
    expect(recorded.streaming).toEqual([500]);
  });
});
