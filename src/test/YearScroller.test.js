import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { reactive } from 'vue'
import Home from '@/components/Home.vue'

vi.mock('axios', () => ({ default: { get: vi.fn() } }))
vi.mock('lodash/debounce', () => ({ default: vi.fn((fn) => fn) }))
vi.mock('lodash/uniq', () => ({ default: vi.fn((arr) => [...new Set(arr)]) }))
vi.mock('@/assets/javascript/GetRating.js', () => ({
  getRating: vi.fn((m) => ({ calculatedTotal: m?.ratings?.[0]?.calculatedTotal ?? 8, normalizedRating: 8, date: m?.ratings?.[0]?.date })),
  getAllRatings: vi.fn(() => [])
}))

// Four distinct release years, one movie each, plus a fifth movie sharing
// 2010 with the first — gives availableYears = [2020, 2015, 2010, 2005]
// which the scroller renders ascending, and a non-trivial "2010" result count to check filtering
// actually still works through the scroller. "Movie 2010 A" is also given
// a Crime genre so a year+genre combined-filter case has something real to
// narrow down to (mirrors the follow-up feature request's own example:
// "1972 and also... crime").
const makeMovies = () => ([
  {
    movie: { id: 1, title: 'Movie 2005', release_date: '2005-06-15', genres: [], cast: [], crew: [], production_companies: [], keywords: [] },
    ratings: [{ calculatedTotal: 8, date: '2023-01-01' }], dbKey: 'm-1'
  },
  {
    movie: { id: 2, title: 'Movie 2010 A', release_date: '2010-06-15', genres: [{ name: 'Crime' }], cast: [], crew: [], production_companies: [], keywords: [] },
    ratings: [{ calculatedTotal: 8, date: '2023-01-01' }], dbKey: 'm-2'
  },
  {
    movie: { id: 3, title: 'Movie 2010 B', release_date: '2010-09-01', genres: [], cast: [], crew: [], production_companies: [], keywords: [] },
    ratings: [{ calculatedTotal: 8, date: '2023-01-01' }], dbKey: 'm-3'
  },
  {
    movie: { id: 4, title: 'Movie 2015', release_date: '2015-06-15', genres: [{ name: 'Crime' }], cast: [], crew: [], production_companies: [], keywords: [] },
    ratings: [{ calculatedTotal: 8, date: '2023-01-01' }], dbKey: 'm-4'
  },
  {
    movie: { id: 5, title: 'Movie 2020', release_date: '2020-06-15', genres: [], cast: [], crew: [], production_companies: [], keywords: [] },
    ratings: [{ calculatedTotal: 8, date: '2023-01-01' }], dbKey: 'm-5'
  }
])

function mountHome (state = {}) {
  const movies = makeMovies()
  const mockStore = {
    state: reactive({
      dbLoaded: true, databaseTopKey: 'test-user', currentLog: 'movieLog',
      DBSearchValue: '', DBSortValue: 'rating', academyAwardWinners: {},
      settings: { normalizationTweak: 0.25, tieBreakTweak: 1, includeShorts: false, tags: { 'viewing-tags': {} } },
      bannerUrl: null, bannerRequest: null, filteredResults: [],
      homePageScrollPosition: 0, homePageSearchChips: [], homePageSearchValue: '',
      homePageNumberOfResults: 25, homePageNavigationIntent: null,
      homePageSortValue: null, homePageSortOrder: null, homePagePromoteGroup: null,
      ...state
    }),
    getters: { allMediaAsArray: movies, allMoviesAsArray: movies, allMediaSortedByRating: movies },
    commit: vi.fn(), dispatch: vi.fn()
  }
  const wrapper = mount(Home, {
    global: {
      mocks: { $store: mockStore, $route: { query: {} }, $router: { push: vi.fn() } },
      stubs: { DBGridLayoutSearchResult: true, NoResults: true, StickinessModal: true, TweakModal: true, InsetBrowserModal: true }
    }
  })
  return { wrapper, movies }
}

describe('Year-scroller special case (feature request: "instead of showing all the chips across the bottom... lets me quickly travel between years")', () => {
  let wrapper

  beforeEach(() => {
    ({ wrapper } = mountHome())
  })

  it('is inactive with no chips at all', async () => {
    expect(wrapper.vm.hasActiveYearChip).toBe(false)
    expect(wrapper.find('.year-scroller').exists()).toBe(false)
  })

  it('replaces the normal chip badge with the year-scroller for a lone year chip', async () => {
    wrapper.vm.activeFilters = [{ id: 'year-1', type: 'year', value: '2010', display: '2010' }]
    await wrapper.vm.$nextTick()

    expect(wrapper.vm.hasActiveYearChip).toBe(true)
    expect(wrapper.vm.activeYearChipValue).toBe(2010)
    expect(wrapper.find('.year-scroller').exists()).toBe(true)
    // The normal badge row for the year chip itself is gone (scoped to
    // the chip row itself — the Quick Links panel elsewhere on the page
    // also uses .text-bg-secondary for an unrelated purpose).
    expect(wrapper.find('.active-filters-section .badge.text-bg-secondary').exists()).toBe(false)
  })

  // Bug report: "I want the years to go ascending to the right... the next
  // year should be to the right of the current year." The scroller reads
  // left-to-right like a timeline; the "Add Filter" Year <select> keeps its
  // own newest-first order (see availableYearsAscending).
  it('lists every distinct year present in the library, ASCENDING, with the active one highlighted', async () => {
    wrapper.vm.activeFilters = [{ id: 'year-1', type: 'year', value: '2010', display: '2010' }]
    await wrapper.vm.$nextTick()

    const pills = wrapper.findAll('.year-scroller-pill')
    expect(pills.map((p) => p.text())).toEqual(['2005', '2010', '2015', '2020'])

    const activePill = pills.find((p) => p.text() === '2010')
    expect(activePill.classes()).toContain('btn-primary')
    pills.filter((p) => p.text() !== '2010').forEach((p) => {
      expect(p.classes()).toContain('btn-outline-secondary')
    })
  })

  it('leaves the "Add Filter" year dropdown newest-first, unlike the scroller', async () => {
    // Same source list, two different display orders on purpose - a picker
    // wants the most likely (recent) year first, a timeline reads L-to-R.
    expect(wrapper.vm.availableYears).toEqual([2020, 2015, 2010, 2005])
    expect(wrapper.vm.availableYearsAscending).toEqual([2005, 2010, 2015, 2020])
  })

  it('tapping a different year pill replaces the chip and updates the filtered results', async () => {
    wrapper.vm.activeFilters = [{ id: 'year-1', type: 'year', value: '2010', display: '2010' }]
    await wrapper.vm.$nextTick()
    expect(wrapper.vm.paginatedSortedResults.length).toBe(2) // the two 2010 movies

    const pills = wrapper.findAll('.year-scroller-pill')
    await pills.find((p) => p.text() === '2015').trigger('click')

    expect(wrapper.vm.activeFilters).toHaveLength(1)
    expect(wrapper.vm.activeFilters[0]).toMatchObject({ type: 'year', value: '2015', display: '2015' })
    expect(wrapper.vm.paginatedSortedResults.length).toBe(1) // just Movie 2015
  })

  it('shows the scroller AND the other chip as a normal badge when a year is combined with another filter (follow-up: "I do want it to also be able to work with other filters")', async () => {
    wrapper.vm.activeFilters = [
      { id: 'year-1', type: 'year', value: '2010', display: '2010' },
      { id: 'genre-1', type: 'genre', value: 'Crime', display: 'Crime' }
    ]
    await wrapper.vm.$nextTick()

    expect(wrapper.vm.hasActiveYearChip).toBe(true)
    expect(wrapper.find('.year-scroller').exists()).toBe(true)
    // Only the year chip is absorbed into the scroller — the genre chip
    // still renders as a normal badge.
    expect(wrapper.vm.otherActiveFilters).toEqual([{ id: 'genre-1', type: 'genre', value: 'Crime', display: 'Crime' }])
    const badge = wrapper.find('.active-filters-section .badge.text-bg-secondary')
    expect(badge.exists()).toBe(true)
    expect(badge.text()).toContain('Crime')
    // Both filters actually apply together (AND logic): only "Movie 2010 A"
    // is both 2010 AND Crime.
    expect(wrapper.vm.paginatedSortedResults.length).toBe(1)
    expect(wrapper.vm.paginatedSortedResults[0].movie.title).toBe('Movie 2010 A')

    // Tapping a different year keeps the genre chip intact rather than
    // clearing it.
    await wrapper.findAll('.year-scroller-pill').find((p) => p.text() === '2015').trigger('click')
    expect(wrapper.vm.activeFilters).toHaveLength(2)
    expect(wrapper.vm.activeFilters.find((f) => f.type === 'genre')).toMatchObject({ value: 'Crime' })
    expect(wrapper.vm.paginatedSortedResults.length).toBe(1)
    expect(wrapper.vm.paginatedSortedResults[0].movie.title).toBe('Movie 2015')
  })

  it('the scroller and other-chip badges appear on separate rows (scroller is full-width, badges wrap onto the line after it)', async () => {
    wrapper.vm.activeFilters = [
      { id: 'year-1', type: 'year', value: '2010', display: '2010' },
      { id: 'genre-1', type: 'genre', value: 'Crime', display: 'Crime' }
    ]
    await wrapper.vm.$nextTick()

    const html = wrapper.html()
    // The scroller comes before the other-filter badge in DOM order —
    // combined with .year-scroller's flex-basis: 100% (CSS, not
    // assertable directly here), that's what puts the badge on the row
    // below it rather than beside it.
    expect(html.indexOf('year-scroller')).toBeLessThan(html.indexOf('Crime'))
  })

  it('does NOT activate for a non-year chip, or for a yearRange (decade) chip', async () => {
    wrapper.vm.activeFilters = [{ id: 'director-1', type: 'director', value: 'Nolan', display: 'Nolan' }]
    await wrapper.vm.$nextTick()
    expect(wrapper.vm.hasActiveYearChip).toBe(false)
    expect(wrapper.vm.otherActiveFilters).toEqual(wrapper.vm.activeFiltersMinusTemps)

    wrapper.vm.activeFilters = [{ id: 'yr-1', type: 'yearRange', value: { startYear: '2010', endYear: '2019' }, display: '2010s' }]
    await wrapper.vm.$nextTick()
    expect(wrapper.vm.hasActiveYearChip).toBe(false)
    expect(wrapper.find('.year-scroller').exists()).toBe(false)
  })

  // Report 2026-12-14: a year tapped on a film's page landed Home part-way
  // down. scrollIntoView moves every box around the pill, the PAGE included,
  // so centring the year could undo Home's scroll to the top. Only the row
  // may move.
  it('centres the active year by scrolling the row sideways, never the page', async () => {
    Element.prototype.scrollIntoView = Element.prototype.scrollIntoView || function () {}
    const scrollIntoView = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => {})
    // jsdom lays nothing out: the row is 200 wide at x 0, each pill 60 wide,
    // 100 apart, in order.
    const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function () {
      if (this.classList.contains('year-scroller-pill')) {
        const index = [...this.parentElement.children].indexOf(this)
        const left = index * 100 - (this.parentElement.scrollLeft || 0)
        return { left, right: left + 60, width: 60, top: 0, bottom: 40, height: 40 }
      }
      return { left: 0, right: 200, width: 200, top: 0, bottom: 40, height: 40 }
    })
    const width = vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(200)

    wrapper.vm.activeFilters = [{ id: 'year-1', type: 'year', value: '2015', display: '2015' }]
    await wrapper.vm.$nextTick()
    await wrapper.vm.$nextTick()
    await wrapper.vm.$nextTick()

    // 2015 is the third pill (2005, 2010, 2015, 2020): x 200, so its middle
    // (230) sits mid-row (100) at scrollLeft 130.
    expect(wrapper.find('.year-scroller').element.scrollLeft).toBe(130)
    expect(scrollIntoView).not.toHaveBeenCalled()

    await wrapper.findAll('.year-scroller-pill').find((p) => p.text() === '2020').trigger('click')
    await wrapper.vm.$nextTick()
    await wrapper.vm.$nextTick()
    await wrapper.vm.$nextTick()
    expect(wrapper.find('.year-scroller').element.scrollLeft).toBe(230)
    expect(scrollIntoView).not.toHaveBeenCalled()

    scrollIntoView.mockRestore()
    rect.mockRestore()
    width.mockRestore()
  })
})

// Report 2026-12-14: "When I click on a year on a movies detail page and then
// it brings me back to the home screen filter to that year, I wanted to scroll
// to the top of the page." The router leaves the scroll to Home on the way
// back from a film, and Home scrolled up only once, before the results drew.
describe('a year sent from a film page lands Home at the top', () => {
  it('keeps scrolling to the top while the results draw', async () => {
    window.scrollTo = vi.fn()
    const { wrapper } = mountHome({
      homePageNavigationIntent: 'search',
      homePageSearchChips: [{ id: 'year-1', type: 'year', value: '2010', display: '2010' }]
    })
    await new Promise((resolve) => setTimeout(resolve, 1000))
    const toTop = window.scrollTo.mock.calls.filter(([arg]) => arg?.top === 0 && arg?.behavior === 'instant')
    expect(toTop.length).toBeGreaterThanOrEqual(4)
    wrapper.unmount()
  })
})
