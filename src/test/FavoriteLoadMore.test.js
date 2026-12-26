import { describe, it, expect, vi, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

import FavoriteDirectors from '@/components/FavoriteDirectors.vue'
import FavoriteWriters from '@/components/FavoriteWriters.vue'
import FavoriteComposers from '@/components/FavoriteComposers.vue'
import FavoriteCinematographers from '@/components/FavoriteCinematographers.vue'
import FavoriteEditors from '@/components/FavoriteEditors.vue'
import FavoriteProducers from '@/components/FavoriteProducers.vue'
import FavoriteActors from '@/components/FavoriteActors.vue'
import FavoriteActresses from '@/components/FavoriteActresses.vue'

vi.mock('@/assets/javascript/GetRating.js', () => ({
  getRating: vi.fn(() => ({ calculatedTotal: 8, normalizedRating: 8, soundtrack: 8 }))
}))

// Report 2026-12-26: "I would like to be able to hit a load more that will
// show me the next 12, and I can keep going down the list".
const CREW = [
  { name: 'Directors', comp: FavoriteDirectors, job: 'Director' },
  { name: 'Writers', comp: FavoriteWriters, job: 'Writer' },
  { name: 'Score', comp: FavoriteComposers, job: 'Original Music Composer' },
  { name: 'Cinematographers', comp: FavoriteCinematographers, job: 'Cinematographer' },
  { name: 'Editors', comp: FavoriteEditors, job: 'Editor' },
  { name: 'Producers', comp: FavoriteProducers, job: 'Producer' }
]
const CAST = [
  { name: 'Actors', comp: FavoriteActors, gender: 2 },
  { name: 'Actresses', comp: FavoriteActresses, gender: 1 }
]

const RATING = { calculatedTotal: 8, direction: 8, story: 8, soundtrack: 8, imagery: 8, performance: 8 }
const PEOPLE = Array.from({ length: 30 }, (_, i) => `Person ${String(i).padStart(2, '0')}`)

// Twelve films, everyone on six of them: everyone clears minEntries. Two
// groups of 15, since a film's cast counts only its top 20 billed.
function library (credit) {
  return Array.from({ length: 12 }, (_, i) => ({
    movie: { id: i + 1, title: `Film ${i}`, musicCrewChecked: true, ...credit(i % 2 ? PEOPLE.slice(15) : PEOPLE.slice(0, 15)) },
    ratings: [RATING]
  }))
}

// Half of everyone is each gender: even-numbered people are 2, odd are 1.
function castFetch () {
  return vi.fn((url) => {
    const name = decodeURIComponent(url.match(/query=([^&]*)/)[1])
    const n = Number(name.split(' ')[1])
    return Promise.resolve({ ok: true, json: async () => ({ results: [{ gender: n % 2 === 0 ? 2 : 1, name }] }) })
  })
}

function mountSection (comp, entries, fetchImpl) {
  global.fetch = fetchImpl
  return mount(comp, {
    props: { allEntriesWithFlatKeywordsAdded: entries },
    global: {
      mocks: { $store: { state: { settings: {} }, commit: vi.fn(), dispatch: vi.fn() }, $router: { push: vi.fn() } },
      stubs: { FavoriteTuner: true, PersonModal: true }
    }
  })
}

const button = (w) => w.find('.favorite-load-more')

afterEach(() => vi.restoreAllMocks())

describe('Favorite sections: Load more', () => {
  describe.each(CREW)('$name', ({ comp, job }) => {
    const entries = () => library((people) => ({ crew: people.map((name) => ({ job, name })) }))
    const fetchEmpty = () => vi.fn().mockResolvedValue({ ok: true, json: async () => ({ results: [] }) })

    it('shows 12, then 12 more a tap, and the button goes at the end', async () => {
      const w = mountSection(comp, entries(), fetchEmpty())
      await w.vm.buildTopTwelveList()
      await flushPromises()
      expect(w.findAll('li.favorite-list-item')).toHaveLength(12)
      expect(button(w).exists()).toBe(true)

      await button(w).trigger('click')
      await flushPromises()
      expect(w.findAll('li.favorite-list-item')).toHaveLength(24)

      await button(w).trigger('click')
      await flushPromises()
      expect(w.findAll('li.favorite-list-item')).toHaveLength(30)
      expect(button(w).exists()).toBe(false)
    })

    it('looks up portraits only for the rows on screen', async () => {
      const fetchSpy = fetchEmpty()
      const w = mountSection(comp, entries(), fetchSpy)
      await w.vm.buildTopTwelveList()
      await flushPromises()
      expect(fetchSpy).toHaveBeenCalledTimes(12)
      await w.vm.loadMorePeople()
      await flushPromises()
      expect(fetchSpy).toHaveBeenCalledTimes(24)
    })

    it('a tuner change starts the list over at 12', async () => {
      const w = mountSection(comp, entries(), fetchEmpty())
      await w.vm.buildTopTwelveList()
      await w.vm.loadMorePeople()
      expect(w.vm.topTenList).toHaveLength(24)
      await w.vm.onTunerUpdate({ key: 'rankWeight', value: 3 })
      expect(w.vm.topTenList).toHaveLength(12)
    })
  })

  describe.each(CAST)('$name', ({ comp, gender }) => {
    const entries = () => library((people) => ({ cast: people.map((name, order) => ({ name, order })) }))

    it('walks on for 12 more of the right people, then the button goes', async () => {
      const w = mountSection(comp, entries(), castFetch())
      await w.vm.buildTopTwelveList()
      await flushPromises()
      // 15 of the 30 are this section's gender.
      expect(w.findAll('li.favorite-list-item')).toHaveLength(12)
      expect(button(w).exists()).toBe(true)

      await button(w).trigger('click')
      await flushPromises()
      expect(w.findAll('li.favorite-list-item')).toHaveLength(15)
      expect(w.vm.topTenList.every((p) => p.details.gender === gender)).toBe(true)
      expect(new Set(w.vm.topTenList.map((p) => p.name)).size).toBe(15)
      expect(button(w).exists()).toBe(false)
    })

    it('says Loading while the walk is out', async () => {
      const w = mountSection(comp, entries(), castFetch())
      await w.vm.buildTopTwelveList()
      await flushPromises()
      const pending = w.vm.loadMorePeople()
      await w.vm.$nextTick()
      expect(button(w).text()).toBe('Loading…')
      expect(button(w).attributes('disabled')).toBeDefined()
      await pending
    })

    it('a tuner change starts the list over at 12', async () => {
      const w = mountSection(comp, entries(), castFetch())
      await w.vm.buildTopTwelveList()
      await w.vm.loadMorePeople()
      expect(w.vm.topTenList).toHaveLength(15)
      await w.vm.onTunerUpdate({ key: 'rankWeight', value: 3 })
      expect(w.vm.topTenList).toHaveLength(12)
    })
  })
})
