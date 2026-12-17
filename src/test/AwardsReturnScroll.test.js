import { describe, it, expect, vi, afterEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick, reactive } from 'vue'
import PersonalAwardsModal from '@/components/PersonalAwardsModal.vue'
import { awardsReturnScrollTop, RETURN_GAP } from '@/assets/javascript/awardsReturnScroll.js'

// Report 2026-12-17: open a category, scroll down the films to pick nominees,
// tap Categories, and the list came back as deep as the nominees grid had
// been. "Whatever category I'm returning from should be at the top of the
// page."

vi.mock('@/assets/javascript/GetRating.js', () => ({
  getRating: vi.fn(() => ({ calculatedTotal: 7 })),
  getAllRatings: vi.fn(() => [])
}))
vi.mock('@/services/ErrorLogService.js', () => ({ default: { error: vi.fn() } }))

function movieEntry (id, title, year) {
  return {
    movie: {
      id,
      title,
      release_date: `${year}-06-15`,
      poster_path: `/${id}.jpg`,
      crew: [],
      cast: [],
      flatKeywords: []
    },
    ratings: [{ calculatedTotal: 7, date: 1700000000000 }]
  }
}

const library = Array.from({ length: 10 }, (_, i) => movieEntry(`1997-${i}`, `Film ${i}`, 1997))

// Unlike the other awards suites, this one has to see the modal's BODY, so
// Modal is stubbed to render its slots rather than swallowed whole.
const MODAL_STUB = {
  name: 'Modal',
  template: '<div class="modal-stub"><slot name="header"/><slot name="body"/><slot name="footer"/></div>'
}

function factory () {
  const store = reactive({
    state: {
      settings: { personalAwards: {} },
      settingsLoaded: true,
      databaseTopKey: 'mattgrosso-gmail-com',
      weights: []
    },
    dispatch: vi.fn(),
    commit: vi.fn()
  })

  const wrapper = mount(PersonalAwardsModal, {
    props: {
      allEntriesWithFlatKeywordsAdded: library,
      autoOpen: true,
      pageMode: true,
      selectedYear: 1997
    },
    global: {
      mocks: { $store: store },
      stubs: { Modal: MODAL_STUB, Teleport: true }
    }
  })
  return { wrapper, store }
}


function setScrollY (y) {
  Object.defineProperty(window, 'scrollY', { value: y, configurable: true, writable: true })
}

afterEach(() => {
  setScrollY(0)
  vi.restoreAllMocks()
})

describe('awardsReturnScrollTop', () => {
  it('puts the row at the top, under anything pinned there', () => {
    expect(awardsReturnScrollTop({ rowTop: 300, scrollY: 1000, pinnedBottom: 8 })).toBe(1300 - 8 - RETURN_GAP)
  })
  it('falls back to where the list was when the row is gone', () => {
    expect(awardsReturnScrollTop({ rowTop: null, scrollY: 1000, fallback: 420 })).toBe(420)
  })
  it('stops as high as the page lets it, and never above the top', () => {
    expect(awardsReturnScrollTop({ rowTop: 900, scrollY: 500, maxScroll: 1100 })).toBe(1100)
    expect(awardsReturnScrollTop({ rowTop: -2000, scrollY: 500 })).toBe(0)
  })
})

describe('Back from a category', () => {
  it('scrolls the category you came from to the top of the screen', async () => {
    const { wrapper } = factory()
    await nextTick()
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})

    const category = wrapper.vm.categories.find(c => c.key === 'bestCinematography')
    setScrollY(600)
    wrapper.vm.onCategoryTileClick(category)
    await nextTick()

    // Deep in the nominees grid, then Back.
    setScrollY(2400)
    const row = wrapper.find('[data-category-key="bestCinematography"]')
    expect(row.exists()).toBe(true)
    vi.spyOn(row.element, 'getBoundingClientRect').mockReturnValue({ top: -1500, bottom: -1440, height: 60, left: 0, right: 0, width: 0 })
    scrollTo.mockClear()

    await wrapper.vm.backToCategories()
    await nextTick()
    await nextTick()

    expect(scrollTo).toHaveBeenCalledWith({ top: 2400 - 1500 - RETURN_GAP, behavior: 'instant' })
  })

  it('puts the list back where it was when the category is gone', async () => {
    const { wrapper } = factory()
    await nextTick()
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})

    const category = wrapper.vm.categories.find(c => c.key === 'bestPicture')
    setScrollY(350)
    wrapper.vm.onCategoryTileClick(category)
    await nextTick()
    wrapper.vm.returnCategoryKey = 'custom-gone'
    setScrollY(2400)
    scrollTo.mockClear()

    await wrapper.vm.backToCategories()
    await nextTick()
    await nextTick()

    expect(scrollTo).toHaveBeenCalledWith({ top: 350, behavior: 'instant' })
  })
})
