import { describe, it, expect, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { nextTick, reactive } from 'vue'
import PersonalAwardsModal from '@/components/PersonalAwardsModal.vue'
import { yearsToReceiveAward, customCategoriesOnOpen } from '@/assets/javascript/personalAwardsCategories.js'

// Report, 2026-12-16 (Matt): "I would like to add a Best Standup performance
// category to the Groskers but I'm not sure it should be a default for
// everyone's awards. So what I need is a way to manually add a new award
// category to all of my years."

vi.mock('@/assets/javascript/GetRating.js', () => ({
  getRating: vi.fn(() => ({ calculatedTotal: 7 })),
  getAllRatings: vi.fn(() => [])
}))
vi.mock('@/services/ErrorLogService.js', () => ({ default: { error: vi.fn() } }))

const library = Array.from({ length: 10 }, (_, i) => ({
  movie: { id: `1997-${i}`, title: `Film ${i}`, release_date: '1997-06-15', poster_path: `/${i}.jpg`, crew: [], cast: [], flatKeywords: [] },
  ratings: [{ calculatedTotal: 7, date: 1700000000000 }]
}))

const MODAL_STUB = {
  name: 'Modal',
  template: '<div class="modal-stub"><slot name="header"/><slot name="body"/><slot name="footer"/></div>'
}

const STANDUP = 'custom-best-standup-performance'

function factory ({ saved = {}, everyYearAwards, selectedYear = 1997 } = {}) {
  const store = reactive({
    state: {
      settings: { personalAwards: saved, ...(everyYearAwards ? { everyYearAwards } : {}) },
      settingsLoaded: true,
      databaseTopKey: 'tester',
      weights: []
    },
    dispatch: vi.fn(() => Promise.resolve()),
    commit: vi.fn()
  })
  const wrapper = mount(PersonalAwardsModal, {
    props: { allEntriesWithFlatKeywordsAdded: library, autoOpen: true, pageMode: true, selectedYear },
    global: { mocks: { $store: store }, stubs: { Modal: MODAL_STUB, Teleport: true } }
  })
  return { wrapper, store }
}

const calls = (store, action) => store.dispatch.mock.calls.filter(([name]) => name === action).map(([, payload]) => payload)

describe('which years an every-year award goes into', () => {
  const awards = {
    1994: { completed: true, categories: { bestPicture: { nominees: [], winner: null } } },
    1995: { customCategories: { [STANDUP]: { name: 'Best Standup Performance', createdAt: 5 } } },
    1997: { categories: {} }
  }

  it('every year with a record, except one that already has it', () => {
    expect(yearsToReceiveAward(awards, STANDUP)).toEqual(['1994', '1997'])
  })

  it('leaves out the year being edited, which saves itself', () => {
    expect(yearsToReceiveAward(awards, STANDUP, { except: 1997 })).toEqual(['1994'])
  })

  it('a year never started opens with the every-year list; a started one with only its own', () => {
    const list = { [STANDUP]: { name: 'Best Standup Performance', type: 'person', createdAt: 9 } }
    expect(customCategoriesOnOpen(undefined, list)[STANDUP]).toMatchObject({ name: 'Best Standup Performance', type: 'person' })
    // Removed from 1996 alone: it must not come back.
    expect(customCategoriesOnOpen({ categories: {} }, list)).toEqual({})
  })
})

describe('the Every year switch', () => {
  const saved = {
    1994: { completed: true, lastUpdated: 1, categories: { bestPicture: { nominees: [], winner: null } } },
    1997: { categories: {} }
  }

  it('is off each time the form opens', async () => {
    const { wrapper } = factory({ saved })
    await wrapper.find('.custom-award-open').trigger('click')
    expect(wrapper.find('.custom-award-every-year').attributes('aria-checked')).toBe('false')
  })

  it('off, the award stays in this year only', async () => {
    const { wrapper, store } = factory({ saved })
    wrapper.vm.customAwardName = 'Best Standup Performance'
    await wrapper.vm.addCustomAward()
    await flushPromises()
    expect(calls(store, 'addAwardToYears')).toHaveLength(0)
    expect(calls(store, 'writeDurably').some((p) => p.path.startsWith('settings/everyYearAwards'))).toBe(false)
  })

  it('on, it goes into every other year as a leaf write, and onto the list for years started later', async () => {
    const { wrapper, store } = factory({ saved })
    wrapper.vm.customAwardName = 'Best Standup Performance'
    wrapper.vm.customAwardType = 'person'
    wrapper.vm.customAwardEveryYear = true
    await wrapper.vm.addCustomAward()
    await flushPromises()

    const [spread] = calls(store, 'addAwardToYears')
    expect(spread.years).toEqual(['1994'])
    expect(spread.key).toBe(STANDUP)
    expect(spread.value).toMatchObject({ name: 'Best Standup Performance', type: 'person' })
    const listed = calls(store, 'writeDurably').find((p) => p.path === `settings/everyYearAwards/${STANDUP}`)
    expect(listed.value).toMatchObject({ name: 'Best Standup Performance', type: 'person' })
    // This year too, and it opens.
    expect(wrapper.vm.customCategories[STANDUP]).toBeTruthy()
    expect(wrapper.vm.selectedCategory).toBe(STANDUP)
  })

  it('on, an award this year already has is spread rather than refused', async () => {
    const { wrapper, store } = factory({
      saved: { ...saved, 1997: { customCategories: { [STANDUP]: { name: 'Best Standup Performance', type: 'person', createdAt: 3 } } } }
    })
    wrapper.vm.customAwardName = 'Best Standup Performance'
    wrapper.vm.customAwardEveryYear = true
    await wrapper.vm.addCustomAward()
    await flushPromises()

    expect(wrapper.vm.customAwardError).toBeNull()
    expect(calls(store, 'addAwardToYears')[0]).toMatchObject({ years: ['1994'], value: { type: 'person', createdAt: 3 } })
  })
})

describe('a year started later', () => {
  it('opens with the every-year award in its list', () => {
    const { wrapper } = factory({
      saved: {},
      everyYearAwards: { [STANDUP]: { name: 'Best Standup Performance', type: 'person', createdAt: 9 } }
    })
    expect(wrapper.vm.categories.at(-1)).toMatchObject({ name: 'Best Standup Performance', custom: true, type: 'person' })
  })
})

describe('removing an every-year award', () => {
  const everyYearAwards = { [STANDUP]: { name: 'Best Standup Performance', createdAt: 9 } }
  const saved = { 1997: { customCategories: { [STANDUP]: { name: 'Best Standup Performance', createdAt: 9 } } } }

  it('offers "Remove from this year" and "Stop adding to new years"', async () => {
    const { wrapper } = factory({ saved, everyYearAwards })
    wrapper.vm.selectedCategory = STANDUP
    await nextTick()
    const labels = wrapper.findAll('.panel-remove').map((b) => b.text())
    expect(labels).toEqual(['Remove from this year', 'Stop adding to new years'])
  })

  it('a plain custom award still reads "Remove award"', async () => {
    const { wrapper } = factory({ saved })
    wrapper.vm.selectedCategory = STANDUP
    await nextTick()
    expect(wrapper.findAll('.panel-remove').map((b) => b.text())).toEqual(['Remove award'])
  })

  it('stopping deletes it from the list only', async () => {
    const { wrapper, store } = factory({ saved, everyYearAwards })
    wrapper.vm.selectedCategory = STANDUP
    await wrapper.vm.stopAwardEveryYear()
    expect(calls(store, 'writeDurably')).toContainEqual({ path: `settings/everyYearAwards/${STANDUP}`, value: null })
    expect(calls(store, 'savePersonalAwards')).toHaveLength(0)
  })
})
