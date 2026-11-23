import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// When the story is set, looked up after a rating like the locations are
// (report 2026-11-23). Nothing found is stored as `false`, because Firebase
// keeps an empty list as nothing and the film would read as never checked.

const mockStore = vi.hoisted(() => ({
  state: { isOnline: true, movieLog: {}, settings: {} },
  getters: { databaseTopKey: 'tester', weight: () => 1 },
  commit: vi.fn(),
  dispatch: vi.fn(() => Promise.resolve())
}))
vi.mock('@/store/index', () => ({ default: mockStore }))
const periods = vi.hoisted(() => ({ fetchPeriodsForIds: vi.fn(), NO_PERIODS: false }))
vi.mock('@/assets/javascript/moviePeriods.js', () => periods)

import { storePeriodsForRating } from '@/assets/javascript/AddRating.js'

const dbEntry = (movie = { id: 857, title: 'Saving Private Ryan' }) => ({ path: 'tester/movieLog/857', value: { movie } })

describe('the period lookup after a rating', () => {
  let warn
  beforeEach(() => {
    vi.clearAllMocks()
    periods.fetchPeriodsForIds.mockReset()
    mockStore.state.isOnline = true
    mockStore.state.movieLog = { 857: dbEntry().value }
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => vi.restoreAllMocks())

  it('stores what it found at a leaf path', async () => {
    const found = [{ name: 'World War II', start: 1939, end: 1945, id: 'Q362' }]
    periods.fetchPeriodsForIds.mockResolvedValue({ 857: found })
    await storePeriodsForRating(dbEntry())
    expect(periods.fetchPeriodsForIds).toHaveBeenCalledWith(['857'])
    expect(mockStore.dispatch).toHaveBeenCalledWith('writeDatabaseEntryNow', { path: 'movieLog/857/movie/periods', value: found })
  })

  it('stores false when Wikidata knows no period', async () => {
    periods.fetchPeriodsForIds.mockResolvedValue({})
    await storePeriodsForRating(dbEntry())
    expect(mockStore.dispatch).toHaveBeenCalledWith('writeDatabaseEntryNow', { path: 'movieLog/857/movie/periods', value: false })
  })

  it('does not ask again for a film already checked', async () => {
    await storePeriodsForRating(dbEntry({ id: 857, periods: false }))
    expect(periods.fetchPeriodsForIds).not.toHaveBeenCalled()
  })

  it('only warns when the request never got an answer', async () => {
    periods.fetchPeriodsForIds.mockRejectedValue(new TypeError('Load failed'))
    await storePeriodsForRating(dbEntry())
    expect(warn).toHaveBeenCalledTimes(1)
    expect(console.error).not.toHaveBeenCalled()
  })
})
