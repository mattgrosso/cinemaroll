import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import Home from '@/components/Home.vue'
import PersonalAwardsModal from '@/components/PersonalAwardsModal.vue'

vi.mock('axios', () => ({ default: { get: vi.fn() } }))
vi.mock('lodash/debounce', () => ({ default: vi.fn((fn) => fn) }))
vi.mock('lodash/uniq', () => ({ default: vi.fn((arr) => [...new Set(arr)]) }))

vi.mock('@/assets/javascript/GetRating.js', () => ({
  getRating: vi.fn((media) => ({
    calculatedTotal: media?.ratings?.[0]?.calculatedTotal ?? 8,
    normalizedRating: 8,
    date: media?.ratings?.[0]?.date
  }))
}))

function entry (id, title, backdrop, customBackdrop) {
  const e = {
    movie: { id, title, backdrop_path: backdrop, poster_path: `/p${id}.jpg`, flatKeywords: [] },
    ratings: [{ calculatedTotal: 9, date: Date.now() }],
    dbKey: `movie-${id}`
  }
  if (customBackdrop !== undefined) e.customBackdropPath = customBackdrop
  return e
}

describe('Home.resolveBanner — custom backdrop', () => {
  let wrapper
  let mockStore
  let movies

  beforeEach(() => {
    movies = [
      entry(1, 'Default Backdrop Movie', '/default-1.jpg'),
      entry(2, 'Custom Backdrop Movie', '/default-2.jpg', '/custom-2.jpg')
    ]

    mockStore = {
      state: {
        dbLoaded: true,
        databaseTopKey: 'test-user',
        currentLog: 'movieLog',
        DBSearchValue: '',
        DBSortValue: 'rating',
        academyAwardWinners: {},
        settings: { normalizationTweak: 0.25, tieBreakTweak: 1, includeShorts: false, tags: { 'viewing-tags': {} } },
        bannerUrl: null,
        bannerRequest: null,
        filteredResults: [],
        homePageScrollPosition: 0,
        homePageSearchChips: [],
        homePageSearchValue: '',
        homePageNumberOfResults: 25,
        homePageNavigationIntent: null,
        homePageSortValue: null,
        homePageSortOrder: null,
        homePagePromoteGroup: null
      },
      getters: { allMediaAsArray: movies, allMoviesAsArray: movies, allMediaSortedByRating: movies },
      commit: vi.fn(),
      dispatch: vi.fn()
    }

    wrapper = mount(Home, {
      global: {
        mocks: { $store: mockStore, $route: { query: {} }, $router: { push: vi.fn() } },
        stubs: {
          DBGridLayoutSearchResult: true, NoResults: true, StickinessModal: true,
          TweakModal: true, InsetBrowserModal: true
        }
      }
    })
    wrapper.vm.allEntriesWithFlatKeywordsAdded = movies
  })

  function bannerUrlCommits () {
    return mockStore.commit.mock.calls.filter((c) => c[0] === 'setBannerUrl').map((c) => c[1])
  }

  it('features the entry-level customBackdropPath when present', () => {
    mockStore.state.bannerRequest = { type: 'movie', movieId: 2 }
    wrapper.vm.resolveBanner()

    const urls = bannerUrlCommits()
    expect(urls.length).toBeGreaterThan(0)
    expect(urls[urls.length - 1]).toContain('/custom-2.jpg')
    expect(urls[urls.length - 1]).not.toContain('/default-2.jpg')
  })

  it('falls back to the movie default backdrop when no custom path is set', () => {
    mockStore.state.bannerRequest = { type: 'movie', movieId: 1 }
    wrapper.vm.resolveBanner()

    const urls = bannerUrlCommits()
    expect(urls[urls.length - 1]).toContain('/default-1.jpg')
  })
})

describe('Home — awards banner wiring', () => {
  it('never passes the persisted daily year as a selectedYear override', () => {
    // selectedYear is the picker's unconditional explicit-intent branch
    // (Resume/Edit). Home used to route settings.dailyAwardsYear through it,
    // which kept the banner naming a year all day AFTER it was completed.
    // The daily year must reach the picker only via settings, where the
    // completion check applies.
    const movies = [
      { movie: { id: 1, title: 'M', release_date: '1981-06-15', runtime: 100, flatKeywords: [], poster_path: '/p.jpg' }, ratings: [{ calculatedTotal: 9, date: Date.now() }], dbKey: 'k1' }
    ]
    // 1981 is today's year and still open, so the card renders (Home offers
    // a picked year only while it wants work, Sentry 2026-12-24) and its
    // props can be read.
    const mockStore = {
      state: {
        dbLoaded: true,
        databaseTopKey: 'test-user',
        currentLog: 'movieLog',
        DBSearchValue: '',
        DBSortValue: 'rating',
        academyAwardWinners: {},
        settings: {
          normalizationTweak: 0.25, tieBreakTweak: 1, includeShorts: false,
          tags: { 'viewing-tags': {} },
          awardsYearThreshold: 1,
          dailyAwardsYear: 1981,
          dailyAwardsYearDate: new Date().toDateString(),
          personalAwards: { 1981: { categories: { bestPicture: { nominees: [{ movieId: 1 }] } } } }
        },
        bannerUrl: null, bannerRequest: null, filteredResults: [],
        homePageScrollPosition: 0, homePageSearchChips: [], homePageSearchValue: '',
        homePageNumberOfResults: 25, homePageNavigationIntent: null,
        homePageSortValue: null, homePageSortOrder: null, homePagePromoteGroup: null
      },
      getters: { allMediaAsArray: movies, allMoviesAsArray: movies, allMediaSortedByRating: movies },
      commit: vi.fn(),
      dispatch: vi.fn()
    }

    const wrapper = mount(Home, {
      global: {
        mocks: { $store: mockStore, $route: { query: {} }, $router: { push: vi.fn() } },
        stubs: {
          DBGridLayoutSearchResult: true, NoResults: true, StickinessModal: true,
          TweakModal: true, InsetBrowserModal: true, PersonalAwardsModal: true
        }
      }
    })

    const awards = wrapper.findComponent(PersonalAwardsModal)
    expect(awards.exists()).toBe(true)
    expect(awards.props('selectedYear') ?? null).toBeNull()
  })
})
