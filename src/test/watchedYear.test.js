// "Watched in 2026": the year of the VIEWING, not the release (Matt,
// 2027-01-01: "how can I filter to just movies I watched in a specific year?").
import { describe, it, expect } from 'vitest'
import {
  viewingYear,
  watchedInYear,
  parseWatchedYearQuery,
  watchedYearCounts,
  watchedYearChip
} from '@/assets/javascript/watchedYear.js'
import { applyFilter } from '@/assets/javascript/searchFiltering.js'
import Home from '@/components/Home.vue'

const day = (iso) => new Date(`${iso}T20:00:00`).getTime()

const entry = (dbKey, dates, release = '1995-12-15') => ({
  dbKey,
  movie: { id: dbKey, title: dbKey, runtime: 100, release_date: release },
  ratings: dates.map((date) => ({ date }))
})

const heat = entry('heat', [day('2019-03-01'), day('2026-01-10')]) // a rewatch
const alien = entry('alien', [String(day('2026-05-05'))], '1979-05-25') // a string date
const fresh = entry('fresh', [day('2025-08-08')], '2026-02-02') // released 2026, seen 2025
const undated = entry('undated', [undefined, null, ''])

describe('watchedInYear', () => {
  it('takes a film with any viewing in the year, rewatches included', () => {
    expect(watchedInYear(heat, 2026)).toBe(true)
    expect(watchedInYear(heat, 2019)).toBe(true)
    expect(watchedInYear(heat, 2020)).toBe(false)
    expect(watchedInYear(alien, '2026')).toBe(true)
  })

  it('goes by the viewing, never the release year', () => {
    expect(watchedInYear(fresh, 2026)).toBe(false)
    expect(watchedInYear(fresh, 2025)).toBe(true)
  })

  it('never matches an undated viewing, or a year that is not one', () => {
    expect(watchedInYear(undated, 1970)).toBe(false)
    expect(watchedInYear(heat, 'soon')).toBe(false)
    expect(viewingYear({})).toBe(null)
  })

  it('reads ratings kept as an object too', () => {
    expect(watchedInYear({ ratings: { a: { date: day('2026-07-04') } } }, 2026)).toBe(true)
  })

  it('uses the local calendar year at the edges', () => {
    expect(viewingYear({ date: new Date(2026, 11, 31, 23, 59).getTime() })).toBe(2026)
    expect(viewingYear({ date: new Date(2027, 0, 1, 0, 1).getTime() })).toBe(2027)
  })
})

describe('parseWatchedYearQuery', () => {
  const now = new Date(2027, 0, 1)

  it('reads the ways a person would type it', () => {
    ;['watched 2026', 'Watched in 2026', 'seen in 2026', 'seen 2026', 'viewed 2026', ' saw in 2026 ']
      .forEach((text) => expect(parseWatchedYearQuery(text, now)).toBe(2026))
  })

  it('leaves everything else alone', () => {
    ;['2026', 'watch 2026', 'watched', 'watched 26', 'watched 2028', 'watched 1850', 'watched in 2026 twice', '']
      .forEach((text) => expect(parseWatchedYearQuery(text, now)).toBe(null))
  })
})

describe('watchedYearCounts', () => {
  it('counts films per year, newest first, a rewatch in the same year once', () => {
    const twice = entry('twice', [day('2026-02-02'), day('2026-09-09')])
    expect(watchedYearCounts([heat, alien, fresh, undated, twice])).toEqual([
      { year: 2026, count: 3 },
      { year: 2025, count: 1 },
      { year: 2019, count: 1 }
    ])
    expect(watchedYearCounts(null)).toEqual([])
  })
})

describe('the watchedYear filter', () => {
  it('filters a library to the films watched that year', () => {
    const chip = watchedYearChip(2026)
    expect(chip).toEqual({ type: 'watchedYear', value: '2026', display: 'Watched in 2026' })
    const kept = [heat, alien, fresh, undated].filter((e) => applyFilter(e, chip)).map((e) => e.dbKey)
    expect(kept).toEqual(['heat', 'alien'])
  })

  it('is a different thing from a release-year chip', () => {
    const year = { type: 'year', value: '2026' }
    expect([heat, alien, fresh].filter((e) => applyFilter(e, year)).map((e) => e.dbKey)).toEqual(['fresh'])
  })
})

describe('Home', () => {
  const detect = (text) => Home.methods.detectFilterType.call(
    { detectYearTypes: Home.methods.detectYearTypes }, text)

  it('turns "watched 2026" into a watched-in chip, and leaves its neighbours alone', () => {
    expect(detect('watched 2026')).toEqual({ type: 'watchedYear', value: '2026', display: 'Watched in 2026' })
    expect(detect('2026')).toMatchObject({ type: 'year', value: '2026' })
    expect(detect('watch 2026')).toMatchObject({ type: 'watchNumber', value: 2026 })
  })

  it('filters while "watched 2026" is still only typed', () => {
    const filters = Home.computed.allActiveFilters.call({
      searchValue: 'seen in 2026', activeFilters: [], watchNumberIndex: { ordered: [], byKey: new Map() }
    })
    expect(filters).toHaveLength(1)
    expect(filters[0]).toMatchObject({ type: 'watchedYear', value: '2026', source: 'input' })
  })

  it('Add Filter swaps one watched-in year for another', () => {
    const context = {
      activeFilters: [{ id: 'a', ...watchedYearChip(2025) }, { id: 'b', type: 'genre', value: 'Drama' }],
      hasAutoRandomChip: true,
      showAddFilterModal: true
    }
    const event = { target: { value: '2026' } }
    Home.methods.addWatchedYearFilter.call(context, event)
    expect(context.activeFilters.map((c) => `${c.type}:${c.value}`)).toEqual(['genre:Drama', 'watchedYear:2026'])
    expect(context.showAddFilterModal).toBe(false)
    expect(event.target.value).toBe('')
  })

  it('lists the years watched in for Add Filter', () => {
    expect(Home.computed.watchedYears.call({ allEntriesWithFlatKeywordsAdded: [heat, fresh] }))
      .toEqual([{ year: 2026, count: 1 }, { year: 2025, count: 1 }, { year: 2019, count: 1 }])
  })
})
