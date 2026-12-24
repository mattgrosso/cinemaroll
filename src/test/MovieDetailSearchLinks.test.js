import {
  describe, it, expect, vi, beforeEach, afterEach
} from 'vitest';
import { shallowMount, mount } from '@vue/test-utils';
import MovieDetail from '@/components/MovieDetail.vue';
import Home from '@/components/Home.vue';

// Matt, 2026-08-19, after Natalie's tag report: "My concern is that clicking on
// any item on a movie detail page may lead to this same problem. Can you please
// make sure that all the links on a movie detail page that force a search
// trigger the search properly?"
//
// So this drives EVERY search-triggering link on the detail page end to end:
// click the link on a real MovieDetail, take what it actually commits, hand
// that to a real Home, and check the movie you clicked from comes back along
// with its genuine siblings — and that a decoy sharing only the WORD does not.
//
// The two paths differ, which is the whole reason the tag one broke alone:
//   - searchFor()    → a free-text search (chips cleared) + a promoted group.
//   - searchForTag() → a real typed chip, type 'tag'.
vi.mock('axios', () => ({
  default: { get: vi.fn(() => Promise.resolve({ data: {} })), post: vi.fn(() => Promise.resolve({ data: {} })) }
}));
vi.mock('lodash/debounce', () => ({ default: vi.fn((fn) => fn) }));
vi.mock('@/assets/javascript/GetRating.js', () => ({
  getRating: vi.fn((media) => {
    const r = (media?.ratings && media.ratings[0]) || {};
    return { ...r, calculatedTotal: r.calculatedTotal ?? 5, normalizedRating: r.normalizedRating ?? 5 };
  }),
  getAllRatings: vi.fn(() => [])
}));
// ErrorLogService is deliberately NOT mocked: Home calls more of its surface
// than MovieDetail does (getLogs among them), and a partial stub fails the
// mount outright. The real one just collects entries in memory.

// The movie every link is clicked FROM.
const SUBJECT = {
  dbKey: 'subject',
  movie: {
    id: 42,
    title: 'Nightfall Over Kyoto',
    release_date: '1995-05-20',
    genres: [{ name: 'Thriller' }],
    cast: [{ name: 'Ada Lumen', character: 'Ada' }],
    crew: [
      { name: 'Jane Director', job: 'Director' },
      { name: 'Joe Writer', job: 'Writer' },
      { name: 'Mel Composer', job: 'Original Music Composer' },
      { name: 'Ed Cutter', job: 'Editor' },
      { name: 'Phil Lens', job: 'Director of Photography' },
      { name: 'Pat Money', job: 'Producer' }
    ],
    production_companies: [{ name: 'Lantern Pictures' }],
    keywords: [{ name: 'heist' }],
    locations: [{ name: 'Kyoto', type: 'narrative', lat: 35.01, lon: 135.77, id: 'Q34600' }],
    // Wikidata's "set in period" (moviePeriods.js).
    periods: [{ name: 'World War II', start: 1939, end: 1945, id: 'Q362' }]
  },
  ratings: [{ calculatedTotal: 8.5, date: '2023-01-01', medium: 'Theater', tags: [{ title: 'DARK' }] }]
};

// A genuine sibling: shares every dimension with SUBJECT, shares no words with
// it in any other field.
const SIBLING = {
  dbKey: 'sibling',
  movie: {
    id: 43,
    title: 'The Quiet Sun',
    release_date: '1995-08-01',
    genres: [{ name: 'Thriller' }],
    cast: [{ name: 'Ada Lumen', character: 'Ada' }],
    crew: [
      { name: 'Jane Director', job: 'Director' },
      { name: 'Joe Writer', job: 'Writer' },
      { name: 'Mel Composer', job: 'Original Music Composer' },
      { name: 'Ed Cutter', job: 'Editor' },
      { name: 'Phil Lens', job: 'Director of Photography' },
      { name: 'Pat Money', job: 'Producer' }
    ],
    production_companies: [{ name: 'Lantern Pictures' }],
    // The sibling's period comes from a TMDB keyword instead: same name.
    keywords: [{ name: 'heist' }, { name: 'world war ii' }],
    locations: [{ name: 'Kyoto', type: 'filming', lat: 35.01, lon: 135.77, id: 'Q34600' }]
  },
  ratings: [
    { calculatedTotal: 7.5, date: '2023-02-01', medium: 'Streaming', tags: [{ title: 'DARK' }] },
    { calculatedTotal: 7.6, date: '2023-06-01', medium: 'Theater', tags: [] }
  ]
};

// Shares NOTHING but words in its title. Must never come back for any link.
const DECOY = {
  dbKey: 'decoy',
  movie: {
    id: 44,
    title: 'Heist of the Lantern Thriller: Ada Jane Joe Mel Ed Phil Pat in Kyoto, World War II',
    release_date: '2011-01-01',
    genres: [{ name: 'Comedy' }],
    cast: [{ name: 'Nobody Else', character: 'Nobody' }],
    crew: [{ name: 'Someone Different', job: 'Director' }],
    production_companies: [{ name: 'Other Studio' }],
    keywords: [{ name: 'unrelated' }]
  },
  ratings: [{ calculatedTotal: 6, date: '2023-03-01', medium: 'Streaming', tags: [] }]
};

const LIBRARY = [SUBJECT, SIBLING, DECOY];

function detailPage () {
  const commits = [];
  const store = {
    state: { movieLog: {}, settings: { tags: { 'viewing-tags': {} } }, academyAwardWinners: {} },
    getters: { allMoviesAsArray: LIBRARY, allMediaAsArray: LIBRARY },
    commit: vi.fn((name, payload) => commits.push([name, payload])),
    dispatch: vi.fn()
  };
  const wrapper = shallowMount(MovieDetail, {
    global: {
      mocks: { $store: store, $route: { params: { tmdbId: '42' }, query: {} }, $router: { push: vi.fn() } },
      stubs: { ToggleableRating: true, Modal: true, DetailSection: { template: '<section class="detail-section-stub"><slot name="actions"/><slot/></section>' } }
    }
  });
  return { wrapper, commits };
}

// A search hand-off makes Home hold the page at the top for about a second
// (holdAtTop). A Home left mounted keeps those timers alive past the end of
// the file, and the last one fired into a torn-down jsdom: "window is not
// defined", which failed CI with every test green (2026-12-24). Unmounting
// runs Home's own cleanup, which releases the hold.
const mountedHomes = [];
afterEach(() => {
  mountedHomes.splice(0).forEach((home) => home.unmount());
});

// Replays what the detail page committed onto a real Home, the way the router
// hand-off does, and returns the titles actually rendered.
async function renderHomeFrom (commits) {
  const committed = Object.fromEntries(commits);
  const store = {
    state: {
      dbLoaded: true,
      databaseTopKey: 'test-user',
      currentLog: 'movieLog',
      DBSearchValue: '',
      DBSortValue: 'rating',
      academyAwardWinners: { bestPicture: [] },
      settings: {
        normalizationTweak: 0.25, tieBreakTweak: 1, includeShorts: false, tags: { 'viewing-tags': {} }
      },
      filteredResults: [],
      homePageScrollPosition: 0,
      homePageSearchChips: committed.setHomePageSearchChips || [],
      homePageSearchValue: committed.setHomePageSearchValue || '',
      homePageNumberOfResults: 25,
      homePageNavigationIntent: committed.setHomePageNavigationIntent || null,
      homePageSortValue: null,
      homePageSortOrder: null,
      homePagePromoteGroup: committed.setHomePagePromoteGroup || null
    },
    getters: {
      allMediaAsArray: LIBRARY, allMoviesAsArray: LIBRARY, allMediaSortedByRating: LIBRARY
    },
    commit: vi.fn(),
    dispatch: vi.fn()
  };

  const home = mount(Home, {
    // Unmounted after each test (see mountedHomes).
    global: {
      mocks: { $store: store, $route: { query: {} }, $router: { push: vi.fn() } },
      stubs: {
        DBGridLayoutSearchResult: {
          template: '<div data-testid="r">{{ result.movie.title }}</div>',
          props: ['result', 'keywordCounts', 'allCounts', 'index', 'resultsAreFiltered', 'sortValue', 'activeQuickLinkList']
        },
        NoResults: true, StickinessModal: true, TweakModal: true, InsetBrowserModal: true
      }
    }
  });

  // A free-text hand-off runs through updateSearchValue, exactly as typing
  // does — setting inputValue alone only fills the box (see Home's mounted,
  // and the Insights bug report it cites).
  const incoming = committed.setHomePageSearchValue;
  if (incoming) {
    home.vm.inputValue = incoming;
    home.vm.updateSearchValue(incoming);
  }
  mountedHomes.push(home);
  await home.vm.$nextTick();
  await home.vm.$nextTick();

  return home.findAll('[data-testid="r"]').map((n) => n.text());
}

// Every link on the page that forces a search, as (label, how it is clicked).
const LINKS = [
  ['director', (vm) => vm.searchFor('Jane Director', 'director')],
  ['cast', (vm) => vm.searchFor('Ada Lumen', 'cast')],
  ['genre', (vm) => vm.searchFor('Thriller', 'genre')],
  ['keyword', (vm) => vm.searchFor('heist', 'keyword')],
  ['company', (vm) => vm.searchFor('Lantern Pictures', 'company')],
  ['writer', (vm) => vm.searchFor('Joe Writer', 'writer')],
  ['composer', (vm) => vm.searchFor('Mel Composer', 'composer')],
  ['editor', (vm) => vm.searchFor('Ed Cutter', 'editor')],
  ['cinematographer', (vm) => vm.searchFor('Phil Lens', 'photo')],
  ['producer', (vm) => vm.searchFor('Pat Money', 'producer')],
  ['tag', (vm) => vm.searchForTag('DARK')],
  // Set In / Filmed In (2026-09-08): a place chip, exact match — the decoy
  // has "Kyoto" in its title and must stay out.
  ['place', (vm) => vm.searchFor('Kyoto', 'place')],
  // The medium on a viewing line (report, 2026-10-17: "all the movies I've
  // seen in theaters"). The sibling's theater viewing is its SECOND — any
  // viewing counts. The decoy was streamed and must stay out.
  ['medium', (vm) => vm.searchForMedium('Theater')],
  // Set During (report 2026-11-23): a setDuring chip, exact. The decoy says
  // "World War II" in its title only.
  ['set during', (vm) => vm.searchFor('World War II', 'setDuring')]
];

describe('every search link on a movie detail page', () => {
  let page;

  beforeEach(async () => {
    page = detailPage();
    await page.wrapper.setData({ result: SUBJECT, movie: SUBJECT.movie });
  });

  it.each(LINKS)('%s finds the movies that really share it', async (label, click) => {
    click(page.wrapper.vm);
    const rendered = await renderHomeFrom(page.commits);

    expect(rendered, `${label}: the movie you clicked from`).toContain('Nightfall Over Kyoto');
    expect(rendered, `${label}: its genuine sibling`).toContain('The Quiet Sun');
  });

  // The CI failure of 2026-12-24: a search hand-off's hold-at-top timers
  // outlived Home and fired into a torn-down page.
  it('leaves no scroll-to-top timer running once Home is gone', async () => {
    vi.useFakeTimers();
    try {
      LINKS[0][1](page.wrapper.vm);
      await renderHomeFrom(page.commits);
      const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
      vi.advanceTimersByTime(130);
      expect(scrollTo, 'the hold should be running while Home is up').toHaveBeenCalled();
      scrollTo.mockClear();
      mountedHomes.splice(0).forEach((home) => home.unmount());
      vi.advanceTimersByTime(2000);
      expect(scrollTo).not.toHaveBeenCalled();
      scrollTo.mockRestore();
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(LINKS)('%s does not drag in a title that merely says the word', async (label, click) => {
    click(page.wrapper.vm);
    const rendered = await renderHomeFrom(page.commits);

    // The decoy shares only words in its title — no genre, cast, crew,
    // company, keyword or tag in common with the subject.
    expect(rendered.join(' | '), `${label}: decoy leaked in`)
      .not.toContain('Heist of the Lantern Thriller');
  });

  // Changed 2026-08-29. These links used to hand off as free text and rely on
  // Home's detectFilterType cascade to work out what they meant, which worked
  // only because a link's text is by definition an exact entity name. Typed
  // text is now a plain search on purpose (Matt: "why do we need a name search
  // separate from a title search?"), so a click has to say what it means. It
  // can: you tapped a specific thing on a specific film.
  it('sends every labelled link as a typed chip', () => {
    const commitsFor = (click) => {
      const page = detailPage();
      page.wrapper.setData({ result: SUBJECT, movie: SUBJECT.movie });
      click(page.wrapper.vm);
      return Object.fromEntries(page.commits);
    };

    const tag = commitsFor((vm) => vm.searchForTag('DARK'));
    expect(tag.setHomePageSearchChips).toEqual([
      expect.objectContaining({ type: 'tag', value: 'DARK' })
    ]);
    expect(tag.setHomePageSearchValue).toBe('');

    const medium = commitsFor((vm) => vm.searchForMedium('Theater'));
    expect(medium.setHomePageSearchChips).toEqual([
      expect.objectContaining({ type: 'medium', value: 'Theater' })
    ]);
    expect(medium.setHomePageSearchValue).toBe('');

    const genre = commitsFor((vm) => vm.searchFor('Thriller', 'genre'));
    expect(genre.setHomePageSearchChips).toEqual([
      expect.objectContaining({ type: 'genre', value: 'Thriller', genreId: 53 })
    ]);
    expect(genre.setHomePageSearchValue).toBe('');

    const keyword = commitsFor((vm) => vm.searchFor('heist', 'keyword'));
    expect(keyword.setHomePageSearchChips).toEqual([
      expect.objectContaining({ type: 'keyword', value: 'heist' })
    ]);

    const company = commitsFor((vm) => vm.searchFor('Lantern Pictures', 'company'));
    expect(company.setHomePageSearchChips).toEqual([
      expect.objectContaining({ type: 'company', value: 'Lantern Pictures' })
    ]);
  });

  // Every crew role is one `person` chip: Home splits a person's results into
  // Director / Cast / Producer sections itself (personRoleGroups), so the role
  // is a display concern there rather than a different question.
  it('sends every crew role as one person chip', () => {
    const roles = ['director', 'cast', 'writer', 'composer', 'editor', 'photo', 'producer'];
    roles.forEach((role) => {
      const page = detailPage();
      page.wrapper.setData({ result: SUBJECT, movie: SUBJECT.movie });
      page.wrapper.vm.searchFor('Jane Director', role);
      const commits = Object.fromEntries(page.commits);
      expect(commits.setHomePageSearchChips, `${role} should be a person chip`).toEqual([
        expect.objectContaining({ type: 'person', value: 'Jane Director' })
      ]);
    });
  });

  // A title IS the free-text question, and an unlabelled click must not
  // invent a filter out of nothing.
  it('leaves a title click as a plain search', () => {
    const page = detailPage();
    page.wrapper.setData({ result: SUBJECT, movie: SUBJECT.movie });
    page.wrapper.vm.searchFor('Nightfall Over Kyoto', 'title');
    const commits = Object.fromEntries(page.commits);
    expect(commits.setHomePageSearchChips).toEqual([]);
    expect(commits.setHomePageSearchValue).toBe('Nightfall Over Kyoto');
  });
});

describe('the medium on a viewing line', () => {
  it('is tappable and hands Home a medium chip', async () => {
    const { getAllRatings } = await import('@/assets/javascript/GetRating.js');
    getAllRatings.mockImplementation((entry) => entry?.ratings || null);
    try {
      const page = detailPage();
      await page.wrapper.setData({ result: SUBJECT, movie: SUBJECT.movie, previousEntry: SUBJECT });
      const chip = page.wrapper.find('.you-panel .viewing-medium');
      expect(chip.text()).toBe('Theater');
      await chip.trigger('click');
      const commits = Object.fromEntries(page.commits);
      expect(commits.setHomePageSearchChips).toEqual([
        expect.objectContaining({ type: 'medium', value: 'Theater' })
      ]);
      expect(page.wrapper.vm.$router.push).toHaveBeenCalledWith('/');
    } finally {
      getAllRatings.mockImplementation(() => []);
    }
  });
});

// Report 2026-11-23 ("add this as a field on the movie details page"): the
// Set During row renders inside Places with its (N) counts, and a tap on it
// is a setDuring chip — driven through the DOM, not the method.
describe('the Set During row', () => {
  it('shows the film\'s periods and a tap searches by period', async () => {
    const page = detailPage();
    await page.wrapper.setData({ result: SUBJECT, movie: SUBJECT.movie });
    const row = page.wrapper.find('.set-during');
    expect(row.exists()).toBe(true);
    expect(row.find('h4').text()).toBe('Set During');
    expect(row.text()).toContain('World War II');

    await row.find('a.link').trigger('click');
    const committed = Object.fromEntries(page.commits);
    expect(committed.setHomePageSearchChips).toEqual([
      expect.objectContaining({ type: 'setDuring', value: 'World War II', display: 'Set during: World War II' })
    ]);
    expect(page.wrapper.vm.periodCounts['World War II']).toBe(2);
    expect(page.wrapper.vm.placesSummary).toContain('during World War II');
  });

  it('is absent for a film that doesn\'t say when it\'s set', async () => {
    const page = detailPage();
    const plain = { ...SUBJECT, movie: { ...SUBJECT.movie, periods: false, keywords: [] } };
    await page.wrapper.setData({ result: plain, movie: plain.movie });
    expect(page.wrapper.find('.set-during').exists()).toBe(false);
  });
});
