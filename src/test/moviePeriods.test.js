import { describe, it, expect, vi } from 'vitest'
import {
  parsePeriodsResponse, parseYear, collectMoviesNeedingPeriods, backfillMoviePeriods, NO_PERIODS
} from '@/assets/javascript/moviePeriods.js'

// Wikidata's "set in period" (P2408), the time twin of movieLocations.js.

const row = (tmdb, label, extra = {}) => ({
  tmdb: { value: tmdb },
  period: { value: `http://www.wikidata.org/entity/Q${label.length}${tmdb}` },
  periodLabel: { value: label },
  ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, { value: v }]))
})

describe('reading the answer', () => {
  it('parses years, BCE included', () => {
    expect(parseYear('1940-01-01T00:00:00Z')).toBe(1940)
    expect(parseYear('-0500-01-01T00:00:00Z')).toBe(-500)
    expect(parseYear('')).toBeNull()
  })

  it('folds rows per period, fills a decade\'s missing end, drops undated and unlabelled', () => {
    const json = { results: { bindings: [
      row('857', 'World War II', { start: '1939-09-01T00:00:00Z', end: '1945-09-02T00:00:00Z' }),
      row('857', 'World War II', { start: '1937-07-07T00:00:00Z', end: '1945-09-02T00:00:00Z' }),
      row('857', '1944', { pit: '1944-01-01T00:00:00Z' }),
      row('1', '1890s', { start: '1890-01-01T00:00:00Z' }),
      row('1', 'undated thing'),
      row('1', 'Q890597', { start: '2067-01-01T00:00:00Z' })
    ] } }
    expect(parsePeriodsResponse(json)).toEqual({
      857: [
        { name: 'World War II', start: 1937, end: 1945, id: expect.any(String) },
        { name: '1944', start: 1944, end: 1944, id: expect.any(String) }
      ],
      1: [{ name: '1890s', start: 1890, end: 1899, id: expect.any(String) }]
    })
  })
})

describe('the backfill', () => {
  it('treats false as checked, and skips placeholders', () => {
    const log = {
      a: { movie: { id: 1 } },
      b: { movie: { id: 2, periods: NO_PERIODS } },
      c: { movie: { id: 3, periods: [] } },
      d: { movie: { id: 'offline-x' } }
    }
    expect(collectMoviesNeedingPeriods(log).map((c) => c.dbKey)).toEqual(['a'])
  })

  it('writes false, not an empty list, for a film with no period', async () => {
    // Firebase stores [] as nothing, so a checked film would read as never asked.
    const fetchImpl = vi.fn(async () => ({ ok: true, json: async () => ({ results: { bindings: [
      row('1', '1970s', { start: '1970-01-01T00:00:00Z', end: '1979-12-31T00:00:00Z' })
    ] } }) }))
    const writes = []
    const result = await backfillMoviePeriods(
      { a: { movie: { id: 1 } }, b: { movie: { id: 2 } } },
      async (batch) => { writes.push(...batch) },
      { fetchImpl }
    )
    expect(writes.find((w) => w.dbKey === 'b').periods).toBe(false)
    expect(writes.find((w) => w.dbKey === 'a').periods[0].name).toBe('1970s')
    expect(result).toMatchObject({ total: 2, withPeriods: 1, failed: 0 })
  })

  it('leaves a failed batch unmarked so the next run retries it', async () => {
    const writes = []
    const result = await backfillMoviePeriods(
      { a: { movie: { id: 1 } } },
      async (batch) => { writes.push(...batch) },
      { fetchImpl: async () => ({ ok: false, status: 503 }) }
    )
    expect(writes).toEqual([])
    expect(result.failed).toBe(1)
  })
})
