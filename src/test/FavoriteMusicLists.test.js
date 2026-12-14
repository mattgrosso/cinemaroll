import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

import FavoriteComposers from '@/components/FavoriteComposers.vue'
import FavoriteSongs from '@/components/FavoriteSongs.vue'
import { resetMusicCreditsRun, ensureMusicCredits, musicCreditsRun } from '@/utils/musicCreditsRun.js'

vi.mock('@/assets/javascript/GetRating.js', () => ({
  getRating: vi.fn((entry) => entry.ratings[0])
}))

// The Score / Songs split (report 2026-12-14): one component, two lists.
const film = (id, title, crew, soundtrack) => ({
  dbKey: `k${id}`,
  movie: { id, title, crew, musicCrewChecked: true },
  ratings: [{ soundtrack, calculatedTotal: 7 }]
})

const LIBRARY = [
  film(1, 'Pulp Fiction', [{ job: 'Director', name: 'Quentin Tarantino' }, { job: 'Music Supervisor', name: 'Karyn Rachtman' }], 10),
  film(2, 'Jackie Brown', [{ job: 'Director', name: 'Quentin Tarantino' }], 9),
  film(3, 'Star Wars', [{ job: 'Director', name: 'George Lucas' }, { job: 'Original Music Composer', name: 'John Williams' }], 10),
  film(4, 'Jaws', [{ job: 'Director', name: 'Steven Spielberg' }, { job: 'Original Music Composer', name: 'John Williams' }], 9)
]

function mountList (comp, store = { state: { settings: {} }, commit: vi.fn(), dispatch: vi.fn() }) {
  global.fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ results: [] }) })
  return mount(comp, {
    props: { allEntriesWithFlatKeywordsAdded: LIBRARY },
    global: { mocks: { $store: store }, stubs: { FavoriteTuner: true, PersonModal: true } }
  })
}

beforeEach(() => resetMusicCreditsRun())
afterEach(() => vi.restoreAllMocks())

describe('Score and Songs', () => {
  it('Songs ranks the song pickers, Tarantino among them, and never the composer', async () => {
    const wrapper = mountList(FavoriteSongs)
    wrapper.vm.minEntries = 1
    await wrapper.vm.buildTopTwelveList()
    await flushPromises()
    const names = wrapper.findAll('.favorite-list-item .name').map((n) => n.text())
    expect(names.join(' ')).toContain('Quentin Tarantino')
    expect(names.join(' ')).toContain('Karyn Rachtman')
    expect(names.join(' ')).not.toContain('John Williams')
    expect(wrapper.vm.tuningKey).toBe('songs')
  })

  it('Score ranks the composers and keeps the old composer tuning key', async () => {
    const wrapper = mountList(FavoriteComposers)
    wrapper.vm.minEntries = 1
    await wrapper.vm.buildTopTwelveList()
    await flushPromises()
    const names = wrapper.findAll('.favorite-list-item .name').map((n) => n.text()).join(' ')
    expect(names).toContain('John Williams')
    expect(names).not.toContain('Tarantino')
    expect(wrapper.vm.tuningKey).toBe('composer')
  })
})

describe('the one-time music credits fetch', () => {
  const unchecked = () => ({
    a: { movie: { id: 1, crew: [{ job: 'Director', name: 'Q' }] } },
    b: { movie: { id: 2, crew: [], musicCrewChecked: true } }
  })

  it('fetches only unchecked films, writes them as one batch, and runs once at a time', async () => {
    const store = { state: { movieLog: unchecked(), isOnline: true }, commit: vi.fn(), dispatch: vi.fn() }
    const fetchFn = vi.fn(() => Promise.resolve({ data: { crew: [{ job: 'Music Supervisor', name: 'M' }] } }))
    const first = ensureMusicCredits(store, { fetchFn })
    const second = ensureMusicCredits(store, { fetchFn })
    expect(second).toBe(first)
    await first
    expect(fetchFn).toHaveBeenCalledTimes(1)
    expect(store.dispatch).toHaveBeenCalledWith('updateDatabaseEntriesNow', {
      'movieLog/a/movie/crew': [{ job: 'Director', name: 'Q' }, { job: 'Music Supervisor', name: 'M' }],
      'movieLog/a/movie/musicCrewChecked': true
    })
    expect(musicCreditsRun.status).toBe('done')
  })

  it('does nothing offline', async () => {
    const store = { state: { movieLog: unchecked(), isOnline: false }, commit: vi.fn(), dispatch: vi.fn() }
    const fetchFn = vi.fn()
    await ensureMusicCredits(store, { fetchFn })
    expect(fetchFn).not.toHaveBeenCalled()
  })
})
