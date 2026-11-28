import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import { shallowMount } from '@vue/test-utils'
import RateMovie from '@/components/RateMovie.vue'
import {
  RATE_DRAFT_KEY, RATE_DRAFT_MAX_AGE_MS, buildDraft, readDraft, writeDraft, draftIsFor,
  formChanged, restoreDraft, draftNoticeSignature, draftNoticeText
} from '@/assets/javascript/rateDraft.js'
import { enterRateMovie } from '@/router/rateMovieGuard.js'
import { NOTICE_ORDER, CHORE_NOTICES } from '@/assets/javascript/homeNotices.js'

// 2026-11-22: a rating in progress lived only in the Rate screen's memory and
// the film only in the store, so a reload part way through (iOS dropping the
// Home Screen app, an update, a deploy) lost every pick and the route guard
// sent you Home. The draft kept on the device is what brings it back.

vi.mock('axios', () => ({
  default: {
    post: vi.fn(() => Promise.resolve({ data: { keywords: [] } })),
    get: vi.fn(() => Promise.resolve({ data: {} }))
  }
}))
vi.mock('@/assets/javascript/AddRating.js', () => ({
  default: vi.fn(() => Promise.resolve({ path: 'test-user/movieLog/key-555' }))
}))
vi.mock('@/assets/javascript/GetRating.js', () => ({
  getRating: vi.fn((media) => {
    const r = (media?.ratings && media.ratings[0]) || {}
    return { ...r, calculatedTotal: r.overall != null ? Number(r.overall) : 5 }
  }),
  getAllRatings: vi.fn(() => [])
}))
vi.mock('@/services/ErrorLogService.js', () => ({
  default: { error: vi.fn(), warn: vi.fn(), setSignedInCheck: vi.fn() }
}))

const MOVIE = { id: 555, title: 'Movie Under Test', release_date: '2021-07-15', poster_path: '/p.jpg' }
const NOW = new Date(2026, 10, 22, 21, 0).getTime()

const blankForm = (over = {}) => ({
  direction: null, imagery: null, story: null, performance: null, soundtrack: null,
  stickiness: null, love: null, overall: null,
  date: '2026-11-22T21:00', medium: '', tags: [], title: 'Movie Under Test', year: 2021,
  chatGPTKeywords: [], ...over
})

const memoryStorage = () => {
  const map = new Map()
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k)
  }
}

// A store close enough to the real one for the guard and the screen.
function fakeStore (state = {}) {
  const store = {
    state: {
      movieToRate: {}, ratingToEdit: null, rateDraftToApply: null, movieLog: {},
      settings: { tags: { 'viewing-tags': {} } }, weights: [], databaseTopKey: 'test-user', dbLoaded: true,
      ...state
    },
    getters: { allMoviesAsArray: [], databaseTopKey: 'test-user' },
    commit: vi.fn((name, value) => {
      if (name === 'setMovieToRate') { store.state.movieToRate = value; store.state.ratingToEdit = null }
      if (name === 'setRatingToEdit') store.state.ratingToEdit = value
      if (name === 'setRateDraftToApply') store.state.rateDraftToApply = value
    }),
    dispatch: vi.fn()
  }
  return store
}

const mountRate = (store) => shallowMount(RateMovie, {
  global: {
    mocks: { $store: store, $route: { query: {} }, $router: { push: vi.fn(), replace: vi.fn() } },
    stubs: { Modal: true, ToggleableRating: true, StickinessInline: true }
  }
})

beforeEach(() => {
  localStorage.clear()
})

describe('what a draft keeps', () => {
  it('keeps nothing until the form moves from where it opened', () => {
    const base = blankForm()
    expect(buildDraft({ account: 'a', movie: MOVIE, editing: null, form: base, baseline: base, now: NOW })).toBeNull()
    const draft = buildDraft({ account: 'a', movie: MOVIE, editing: null, form: blankForm({ love: '4' }), baseline: base, now: NOW })
    expect(draft).toMatchObject({ v: 1, account: 'a', savedAt: NOW, movie: MOVIE, editing: null })
    expect(draft.form.love).toBe('4')
  })

  it('does not count keywords arriving, or a pick read back as a number', () => {
    expect(formChanged(blankForm({ chatGPTKeywords: ['heist'] }), blankForm())).toBe(false)
    expect(formChanged(blankForm({ love: 4 }), blankForm({ love: '4' }))).toBe(false)
    expect(formChanged(blankForm({ tags: [{ title: 'rewatch' }] }), blankForm())).toBe(true)
    expect(formChanged(blankForm({ medium: 'Theater' }), blankForm())).toBe(true)
  })

  it('remembers which viewing an edit was for', () => {
    const draft = buildDraft({ account: 'a', movie: MOVIE, editing: { dbKey: 'k', index: 1, fromQueue: true }, form: blankForm({ love: 2 }), baseline: blankForm(), now: NOW })
    expect(draft.editing).toEqual({ dbKey: 'k', index: 1, fromQueue: true })
    expect(draftIsFor(draft, MOVIE, { dbKey: 'k', index: 1 })).toBe(true)
    expect(draftIsFor(draft, MOVIE, { dbKey: 'k', index: 0 })).toBe(false)
    expect(draftIsFor(draft, MOVIE, null)).toBe(false)
    expect(draftIsFor(draft, { id: 9 }, { dbKey: 'k', index: 1 })).toBe(false)
  })

  it('lasts a day, and only for its own account', () => {
    const storage = memoryStorage()
    const draft = buildDraft({ account: 'a', movie: MOVIE, editing: null, form: blankForm({ love: 2 }), baseline: blankForm(), now: NOW })
    writeDraft(draft, storage)
    expect(readDraft('a', NOW + 1000, storage)).toEqual(draft)
    expect(readDraft('someone-else', NOW, storage)).toBeNull()
    expect(storage.getItem(RATE_DRAFT_KEY)).not.toBeNull()
    expect(readDraft('a', NOW + RATE_DRAFT_MAX_AGE_MS, storage)).toBeNull()
    expect(storage.getItem(RATE_DRAFT_KEY)).toBeNull()
  })

  it('shrugs off a broken slot', () => {
    const storage = memoryStorage()
    storage.setItem(RATE_DRAFT_KEY, '{nope')
    expect(readDraft('a', NOW, storage)).toBeNull()
    expect(storage.getItem(RATE_DRAFT_KEY)).toBeNull()
  })

  it('words the Home card', () => {
    const draft = buildDraft({ account: 'a', movie: MOVIE, editing: null, form: blankForm({ love: 2 }), baseline: blankForm(), now: NOW })
    expect(draftNoticeText(draft)).toBe('You were partway through rating Movie Under Test.')
    expect(draftNoticeText({ ...draft, editing: { dbKey: 'k', index: 0 } })).toBe('You were partway through changing your rating of Movie Under Test.')
    expect(draftNoticeSignature(draft)).toBe(`555:${NOW}`)
    expect(draftNoticeSignature(null)).toBeNull()
  })
})

describe('the route guard', () => {
  it('still sends a reload with nothing kept Home', () => {
    const store = fakeStore()
    expect(enterRateMovie({ loggedIn: true, store, storage: memoryStorage(), now: NOW })).toBe('/')
  })

  it('puts a kept draft back instead', () => {
    const storage = memoryStorage()
    const draft = buildDraft({ account: 'test-user', movie: MOVIE, editing: { dbKey: 'key-555', index: 0 }, form: blankForm({ love: '3' }), baseline: blankForm(), now: NOW })
    writeDraft(draft, storage)
    const store = fakeStore()
    const onRestore = vi.fn()
    expect(enterRateMovie({ loggedIn: true, store, storage, now: NOW + 60000, onRestore })).toBeNull()
    expect(store.state.movieToRate).toEqual(MOVIE)
    expect(store.state.ratingToEdit).toEqual({ dbKey: 'key-555', index: 0 })
    expect(store.state.rateDraftToApply).toEqual(draft)
    expect(onRestore).toHaveBeenCalledOnce()
  })

  it('never restores for someone signed out', () => {
    const storage = memoryStorage()
    writeDraft(buildDraft({ account: 'test-user', movie: MOVIE, editing: null, form: blankForm({ love: '3' }), baseline: blankForm(), now: NOW }), storage)
    expect(enterRateMovie({ loggedIn: false, store: fakeStore(), storage, now: NOW })).toBe('/login')
  })
})

describe('a reload part way through a rating', () => {
  // The whole round trip: pick, "reload" (a fresh store with no film in it),
  // enter through the guard, and find the picks where they were. Revert the
  // draft (the watcher, or the guard's restore) and this fails with the
  // original bug: the guard answers '/' and the picks are gone.
  it('comes back with the picks as they were', async () => {
    const before = fakeStore({ movieToRate: MOVIE })
    const first = mountRate(before)
    await first.vm.$nextTick()
    await first.setData({ love: '4', overall: '8', story: '7', medium: 'Theater' })
    await first.vm.$nextTick()
    first.unmount()

    const after = fakeStore()
    expect(enterRateMovie({ loggedIn: true, store: after, now: Date.now() })).toBeNull()
    const second = mountRate(after)
    await second.vm.$nextTick()
    expect(second.vm.title).toBe('Movie Under Test')
    expect(second.vm.love).toBe('4')
    expect(second.vm.overall).toBe('8')
    expect(second.vm.story).toBe('7')
    expect(second.vm.medium).toBe('Theater')
    expect(after.state.rateDraftToApply).toBeNull()
  })

  it('keeps nothing for a screen opened and left untouched', async () => {
    const wrapper = mountRate(fakeStore({ movieToRate: MOVIE }))
    await wrapper.vm.$nextTick()
    await wrapper.vm.$nextTick()
    expect(localStorage.getItem(RATE_DRAFT_KEY)).toBeNull()
  })

  it('holds the save until the library has landed', async () => {
    const storage = localStorage
    writeDraft(buildDraft({ account: 'test-user', movie: MOVIE, editing: null, form: blankForm({ love: '3' }), baseline: blankForm(), now: Date.now() }), storage)
    const store = fakeStore({ dbLoaded: false })
    enterRateMovie({ loggedIn: true, store, now: Date.now() })
    const wrapper = mountRate(store)
    await wrapper.vm.$nextTick()
    const button = wrapper.find('.submit-button')
    expect(button.attributes('disabled')).toBeDefined()
    expect(button.text()).toContain('Loading your library')
  })

  it('clears the draft once the rating is saved', async () => {
    const wrapper = mountRate(fakeStore({ movieToRate: MOVIE }))
    await wrapper.vm.$nextTick()
    await wrapper.setData({ love: '4' })
    await wrapper.vm.$nextTick()
    expect(localStorage.getItem(RATE_DRAFT_KEY)).not.toBeNull()
    await wrapper.vm.addRating()
    expect(localStorage.getItem(RATE_DRAFT_KEY)).toBeNull()
  })

  it('clears the draft when the screen is left on purpose', async () => {
    const wrapper = mountRate(fakeStore({ movieToRate: MOVIE }))
    await wrapper.vm.$nextTick()
    await wrapper.setData({ love: '4' })
    await wrapper.vm.$nextTick()
    RateMovie.beforeRouteLeave.call(wrapper.vm)
    expect(localStorage.getItem(RATE_DRAFT_KEY)).toBeNull()
  })
})

describe('the Home card', () => {
  it('sits beside the offline matches, and is not a chore', () => {
    expect(NOTICE_ORDER.indexOf('rateDraft')).toBe(NOTICE_ORDER.indexOf('reconcile') + 1)
    expect(CHORE_NOTICES).not.toContain('rateDraft')
  })

  it('stays off the icon badge and out of the push digest', () => {
    for (const file of ['assets/javascript/appBadge.js', 'assets/javascript/pushDigest.js']) {
      expect(readFileSync(resolve(__dirname, '..', file), 'utf8')).not.toContain('rateDraft')
    }
  })

  it('is wired into Home', () => {
    const home = readFileSync(resolve(__dirname, '..', 'components/Home.vue'), 'utf8')
    expect(home).toContain("currentNotice === 'rateDraft'")
    expect(home).toContain('rateDraft: draftNoticeSignature(this.rateDraftOnDevice)')
    expect(home).toMatch(/resumeRateDraft \(\) \{[\s\S]*?restoreRateDraft\(this\.\$store, draft\)[\s\S]*?\/rate-movie/)
  })

  it('restores through the same path as the guard', () => {
    const store = fakeStore()
    const draft = buildDraft({ account: 'test-user', movie: MOVIE, editing: null, form: blankForm({ love: 1 }), baseline: blankForm(), now: NOW })
    restoreDraft(store, draft)
    expect(store.state.movieToRate).toEqual(MOVIE)
    expect(store.state.rateDraftToApply).toEqual(draft)
  })
})
