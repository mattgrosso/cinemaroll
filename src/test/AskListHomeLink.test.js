// "Ask Claude for a list" lives under Home's search box (Matt, 2026-12-21:
// "when I open the search panel, maybe there's a place where we can add a
// little link … pretty subtle"). Only while search is open, and the typed
// words go along as the ask without being left behind as a search.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { reactive } from 'vue'
import Home from '@/components/Home.vue'

vi.mock('axios', () => ({
  default: { get: vi.fn() }
}))

vi.mock('lodash/debounce', () => ({
  default: vi.fn((fn) => fn)
}))

vi.mock('@/assets/javascript/GetRating.js', () => ({
  getRating: vi.fn(() => ({ calculatedTotal: 8.25, normalizedRating: 8 })),
  getAllRatings: vi.fn(() => [])
}))

const makeMovies = () => ([
  {
    movie: {
      id: 16153,
      title: "Alice Doesn't Live Here Anymore",
      release_date: '1974-12-09',
      genres: [{ id: 18, name: 'Drama' }],
      cast: [{ name: 'Ellen Burstyn' }],
      crew: [{ name: 'Martin Scorsese', job: 'Director' }],
      production_companies: [{ id: 174, name: 'Warner Bros. Pictures' }],
      keywords: [{ id: 1, name: 'waitress' }]
    },
    ratings: [{ calculatedTotal: 8.6, date: '2023-02-01' }],
    dbKey: 'movie-alice'
  },
  {
    movie: {
      id: 1578,
      // Deliberately collides on BOTH readings: the word "alice" is in this
      // title as well, and Mary Alice is in the cast.
      title: 'Malcolm X and the Waitress',
      release_date: '1992-11-18',
      genres: [{ id: 18, name: 'Drama' }],
      cast: [{ name: 'Denzel Washington' }, { name: 'Mary Alice' }],
      crew: [{ name: 'Spike Lee', job: 'Director' }],
      production_companies: [{ id: 174, name: 'Warner Bros. Pictures' }],
      keywords: [{ id: 2, name: 'biography' }]
    },
    ratings: [{ calculatedTotal: 9.0, date: '2023-03-01' }],
    dbKey: 'movie-malcolm-x'
  },
  {
    movie: {
      id: 999,
      title: 'Awakenings',
      release_date: '1990-12-22',
      genres: [{ id: 18, name: 'Drama' }],
      cast: [{ name: 'Mary Alice' }],
      crew: [{ name: 'Penny Marshall', job: 'Director' }],
      production_companies: [{ id: 33, name: 'Universal Pictures' }],
      keywords: []
    },
    ratings: [{ calculatedTotal: 8.1, date: '2023-04-01' }],
    dbKey: 'movie-awakenings'
  }
])

const push = vi.fn()
const mountHome = () => {
  const mockMovies = makeMovies()
  const mockStore = {
    state: reactive({
      dbLoaded: true,
      databaseTopKey: 'test-user',
      currentLog: 'movieLog',
      DBSearchValue: '',
      DBSortValue: 'rating',
      academyAwardWinners: { bestPicture: [] },
      settings: {
        normalizationTweak: 0.25,
        tieBreakTweak: 1,
        includeShorts: false,
        tags: { 'viewing-tags': {} }
      },
      filteredResults: [],
      homePageScrollPosition: 0,
      homePageSearchChips: [],
      homePageSearchValue: '',
      homePageNumberOfResults: 25,
      homePageNavigationIntent: null,
      homePageSortValue: null,
      homePageSortOrder: null,
      homePagePromoteGroup: null
    }),
    getters: {
      allMediaAsArray: mockMovies,
      allMoviesAsArray: mockMovies,
      allMediaSortedByRating: [...mockMovies].sort((a, b) => b.ratings[0].calculatedTotal - a.ratings[0].calculatedTotal)
    },
    commit: vi.fn(),
    dispatch: vi.fn()
  }

  const wrapper = mount(Home, {
    global: {
      mocks: { $store: mockStore, $route: { query: {} }, $router: { push } },
      stubs: {
        DBGridLayoutSearchResult: {
          template: '<div data-testid="db-grid-result">{{ result.movie.title }}</div>',
          props: ['result', 'keywordCounts', 'allCounts', 'index', 'resultsAreFiltered', 'sortValue', 'activeQuickLinkList']
        },
        NoResults: { template: '<div/>', props: ['value', 'suggestionsMode'] },
        StickinessModal: true,
        TweakModal: true,
        InsetBrowserModal: true
      }
    }
  })

  return { wrapper, mockStore }
}

describe('the Ask Claude link under the search box', () => {
  beforeEach(() => push.mockClear())

  it('is not there until search is opened', async () => {
    const { wrapper } = mountHome()
    expect(wrapper.find('.ask-list-link').exists()).toBe(false)
    await wrapper.find('#search').trigger('focus')
    expect(wrapper.find('.ask-list-link a').text()).toBe('Ask Claude for a list')
  })

  it('takes what was typed as the ask and leaves Home unsearched', async () => {
    const { wrapper } = mountHome()
    const input = wrapper.find('#search')
    await input.trigger('focus')
    input.element.value = 'my bottom 10'
    await input.trigger('input')
    await wrapper.find('.ask-list-link a').trigger('click')
    expect(push).toHaveBeenCalledWith({ path: '/ask-list', query: { q: 'my bottom 10' } })
    expect(wrapper.vm.inputValue).toBe('')
    expect(wrapper.vm.activeFilters.filter((f) => f.value === 'my bottom 10')).toHaveLength(0)
  })

  it('with nothing typed, opens the screen empty', async () => {
    const { wrapper } = mountHome()
    await wrapper.find('#search').trigger('focus')
    await wrapper.find('.ask-list-link a').trigger('click')
    expect(push).toHaveBeenCalledWith({ path: '/ask-list', query: {} })
  })
})
