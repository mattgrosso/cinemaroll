import { describe, it, expect, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { nextTick, reactive } from 'vue'
import PersonalAwardsModal from '@/components/PersonalAwardsModal.vue'
import { customAwardEditsForYears } from '@/assets/javascript/personalAwardsCategories.js'

// Report, 2026-12-17 (Matt): "I need a way to edit a category after I add it".
// An Edit award button in a custom award's bar opens the add form filled in;
// the key stays, so its picks and history stay.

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

const KEY = 'custom-best-needle-drop'
const NEEDLE = { name: 'Best Needle Drop', type: 'movie', createdAt: 5 }
const picks = { nominees: [{ movieId: '1997-1' }, { movieId: '1997-2' }], winner: { movieId: '1997-1' } }

function factory ({ saved, everyYearAwards } = {}) {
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
    props: { allEntriesWithFlatKeywordsAdded: library, autoOpen: true, pageMode: true, selectedYear: 1997 },
    global: { mocks: { $store: store }, stubs: { Modal: MODAL_STUB, Teleport: true } }
  })
  return { wrapper, store }
}

const calls = (store, action) => store.dispatch.mock.calls.filter(([name]) => name === action).map(([, payload]) => payload)

async function openEdit (wrapper) {
  wrapper.vm.selectedCategory = KEY
  await nextTick()
  await wrapper.find('.panel-edit').trigger('click')
  await nextTick()
}

describe('editing a custom award', () => {
  const saved = { 1997: { customCategories: { [KEY]: NEEDLE }, categories: { [KEY]: picks } } }

  it('Edit award opens the form filled in, with Save', async () => {
    const { wrapper } = factory({ saved })
    await openEdit(wrapper)
    const form = wrapper.find('.custom-award-edit')
    expect(form.exists()).toBe(true)
    expect(form.find('.custom-award-input').element.value).toBe('Best Needle Drop')
    expect(form.find('.custom-award-type.active').text()).toBe('A film')
    expect(form.find('.custom-award-submit').text()).toBe('Save')
  })

  it('a rename keeps the key, so the picks stay', async () => {
    const { wrapper } = factory({ saved })
    await openEdit(wrapper)
    wrapper.vm.customAwardName = 'Best Song Cue'
    await wrapper.vm.saveCustomAwardEdit()
    await flushPromises()
    expect(wrapper.vm.customCategories[KEY]).toMatchObject({ name: 'Best Song Cue', createdAt: 5 })
    expect(Object.keys(wrapper.vm.customCategories)).toEqual([KEY])
    expect(wrapper.vm.awardsData[KEY].nominees).toHaveLength(2)
    expect(wrapper.vm.editingCustomAwardKey).toBeNull()
  })

  it('keeping the same name is not refused as a duplicate of itself', async () => {
    const { wrapper } = factory({ saved })
    await openEdit(wrapper)
    await wrapper.vm.saveCustomAwardEdit()
    expect(wrapper.vm.customAwardError).toBeNull()
  })

  it('refuses a name another category already has', async () => {
    const { wrapper } = factory({ saved })
    await openEdit(wrapper)
    wrapper.vm.customAwardName = 'best picture'
    await wrapper.vm.saveCustomAwardEdit()
    expect(wrapper.vm.customAwardError).toBe('That is already one of the categories.')
    expect(wrapper.vm.customCategories[KEY].name).toBe('Best Needle Drop')
  })

  it('switching film to person warns first, then clears the picks', async () => {
    const { wrapper } = factory({ saved })
    await openEdit(wrapper)
    wrapper.vm.customAwardType = 'person'
    await nextTick()
    expect(wrapper.find('.custom-award-warning').text()).toBe("Switching to a person clears this year's 2 nominees and winner.")
    expect(wrapper.find('.custom-award-submit').text()).toBe('Save and clear picks')
    await wrapper.vm.saveCustomAwardEdit()
    await flushPromises()
    expect(wrapper.vm.customCategories[KEY].type).toBe('person')
    expect(wrapper.vm.awardsData[KEY]?.nominees || []).toHaveLength(0)
  })

  it('a one-year award is renamed in this year only', async () => {
    const { wrapper, store } = factory({ saved: { ...saved, 1994: { customCategories: { [KEY]: NEEDLE } } } })
    await openEdit(wrapper)
    wrapper.vm.customAwardName = 'Best Song Cue'
    await wrapper.vm.saveCustomAwardEdit()
    await flushPromises()
    expect(calls(store, 'addAwardToYears')).toHaveLength(0)
  })

  it('an every-year award is renamed in every year that has it, and on the list', async () => {
    const { wrapper, store } = factory({
      saved: { ...saved, 1994: { customCategories: { [KEY]: NEEDLE } }, 1995: { categories: {} } },
      everyYearAwards: { [KEY]: NEEDLE }
    })
    await openEdit(wrapper)
    expect(wrapper.vm.customAwardEveryYear).toBe(true)
    wrapper.vm.customAwardName = 'Best Song Cue'
    await wrapper.vm.saveCustomAwardEdit()
    await flushPromises()
    const [edit] = calls(store, 'addAwardToYears')
    expect(edit.valuesByYear).toEqual({ 1994: { ...NEEDLE, name: 'Best Song Cue' } })
    expect(calls(store, 'writeDurably')).toContainEqual({ path: `settings/everyYearAwards/${KEY}`, value: { name: 'Best Song Cue', type: 'movie', createdAt: 5 } })
  })

  it('turning Every year off stops new years only', async () => {
    const { wrapper, store } = factory({ saved, everyYearAwards: { [KEY]: NEEDLE } })
    await openEdit(wrapper)
    wrapper.vm.customAwardEveryYear = false
    await wrapper.vm.saveCustomAwardEdit()
    await flushPromises()
    expect(calls(store, 'writeDurably')).toContainEqual({ path: `settings/everyYearAwards/${KEY}`, value: null })
    expect(calls(store, 'addAwardToYears')).toHaveLength(0)
  })

  it('turning Every year on spreads it to the other years', async () => {
    const { wrapper, store } = factory({ saved: { ...saved, 1994: { categories: {} } } })
    await openEdit(wrapper)
    wrapper.vm.customAwardEveryYear = true
    await wrapper.vm.saveCustomAwardEdit()
    await flushPromises()
    expect(calls(store, 'addAwardToYears')).toContainEqual(expect.objectContaining({ years: ['1994'], key: KEY }))
    expect(calls(store, 'writeDurably').some((p) => p.path === `settings/everyYearAwards/${KEY}`)).toBe(true)
  })
})

describe('customAwardEditsForYears', () => {
  it('renames every other year holding the key; changes type only where nothing is picked', () => {
    const awards = {
      1994: { customCategories: { [KEY]: NEEDLE }, categories: { [KEY]: picks } },
      1995: { customCategories: { [KEY]: NEEDLE } },
      1996: { categories: {} },
      1997: { customCategories: { [KEY]: NEEDLE } }
    }
    expect(customAwardEditsForYears(awards, KEY, { name: 'Best Song Cue', type: 'person', except: 1997 })).toEqual({
      1994: { ...NEEDLE, name: 'Best Song Cue', type: 'movie' },
      1995: { ...NEEDLE, name: 'Best Song Cue', type: 'person' }
    })
  })

  it('skips years already matching', () => {
    expect(customAwardEditsForYears({ 1994: { customCategories: { [KEY]: NEEDLE } } }, KEY, { name: NEEDLE.name, type: 'movie' })).toEqual({})
  })
})
