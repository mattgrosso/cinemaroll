import { describe, it, expect } from 'vitest'
import {
  keywordPeriod, moviePeriods, periodNames, bucketFor, movieBuckets,
  settingRelation, settingSearchTerms, settingTimeline, countPeriods
} from '@/assets/javascript/settingTimes.js'

// When They're Set (report 2026-11-23: "do for time setting the way what we
// did for location setting"). Wikidata periods plus TMDB keywords.

const film = (title, release, { periods, keywords = [] } = {}) => ({
  movie: { title, release_date: `${release}-06-01`, periods, keywords: keywords.map((name) => ({ name })) }
})

describe('keywords that name a time', () => {
  it('reads decades, centuries and named eras, and leaves bare years alone', () => {
    expect(keywordPeriod('1970s')).toEqual({ name: '1970s', start: 1970, end: 1979 })
    expect(keywordPeriod('19th century')).toEqual({ name: '19th century', start: 1801, end: 1900 })
    expect(keywordPeriod('21st century')).toMatchObject({ start: 2001, end: 2100 })
    expect(keywordPeriod('world war ii')).toMatchObject({ name: 'World War II', start: 1939, end: 1945 })
    expect(keywordPeriod('1984')).toBeNull()
    expect(keywordPeriod('1975s')).toBeNull()
    expect(keywordPeriod('space opera')).toBeNull()
  })
})

describe('a film\'s periods', () => {
  it('merges Wikidata and keywords, one per name, oldest first', () => {
    const { movie } = film('Saving Private Ryan', 1998, {
      periods: [{ name: 'World War II', start: 1939, end: 1945 }, { name: '1944', start: 1944, end: 1944 }],
      keywords: ['world war ii', '1940s', 'normandy']
    })
    expect(moviePeriods(movie).map((p) => p.name)).toEqual(['World War II', '1940s', '1944'])
  })

  it('reads a checked-and-empty film (false) as no periods', () => {
    expect(moviePeriods({ periods: false })).toEqual([])
    expect(moviePeriods({})).toEqual([])
  })

  it('hides a century on the movie page when something narrower is named', () => {
    const { movie } = film('Casablanca', 1942, {
      periods: [{ name: '20th century', start: 1901, end: 2000 }, { name: 'World War II', start: 1939, end: 1945 }]
    })
    expect(periodNames(movie)).toEqual(['World War II'])
    // ...but search still knows it.
    expect(settingSearchTerms(movie)).toContain('20th century')
    expect(periodNames({ periods: [{ name: '19th century', start: 1801, end: 1900 }] })).toEqual(['19th century'])
  })
})

describe('timeline rows', () => {
  it('puts narrow periods in decades, older ones in centuries, and the far future together', () => {
    expect(bucketFor({ start: 1939, end: 1945 }).label).toBe('1940s')
    expect(bucketFor({ start: 1801, end: 1900 }).label).toBe('19th century')
    expect(bucketFor({ start: 1837, end: 1901 }).label).toBe('19th century')
    expect(bucketFor({ start: 476, end: 1500 }).label).toBe('Before 1500')
    expect(bucketFor({ start: 2201, end: 2300 }).label).toBe('The future')
    // Too vague for one decade.
    expect(bucketFor({ start: 1901, end: 2000 })).toBeNull()
    expect(bucketFor({ start: 1945, end: 1991 })).toBeNull()
  })

  it('a two-timeline film sits in both decades', () => {
    const { movie } = film('Back to the Future', 1985, { keywords: ['1950s', '1980s'] })
    expect(movieBuckets(movie).map((b) => b.label)).toEqual(['1950s', '1980s'])
  })
})

describe('looking back, own time, looking ahead', () => {
  it('judges by each period\'s middle', () => {
    // 1970s and 1980s against 1997: the 1980s END in 1989, but it's a period piece.
    expect(settingRelation(film('Boogie Nights', 1997, { keywords: ['1970s', '1980s'] }).movie)).toBe('past')
    expect(settingRelation(film('Casablanca', 1942, { keywords: ['world war ii'] }).movie)).toBe('present')
    expect(settingRelation(film('Blade Runner', 1982, { keywords: ['2010s'] }).movie)).toBe('future')
    expect(settingRelation(film('Back to the Future', 1985, { keywords: ['1950s', '1980s'] }).movie)).toBeNull()
    expect(settingRelation(film('Nothing', 2001).movie)).toBeNull()
  })
})

describe('the Insights timeline', () => {
  it('counts films per row, keeps empty decades, and tallies', () => {
    const entries = [
      film('Casablanca', 1942, { keywords: ['world war ii'] }),
      film('Saving Private Ryan', 1998, { keywords: ['1940s'] }),
      film('Barry Lyndon', 1975, { keywords: ['18th century'] }),
      film('Her', 2013)
    ]
    const scores = { Casablanca: 9, 'Saving Private Ryan': 8, 'Barry Lyndon': 7 }
    const timeline = settingTimeline(entries, (e) => scores[e.movie.title] ?? null, { thisYear: 2026 })
    const row = (label) => timeline.rows.find((r) => r.label === label)

    expect(timeline).toMatchObject({ known: 3, library: 4, past: 2, present: 1, future: 0, most: 2 })
    expect(row('1940s')).toMatchObject({ films: 2, average: 8.5 })
    expect(row('18th century').films).toBe(1)
    expect(row('1990s').films).toBe(0)
    expect(row('2020s')).toBeTruthy()
    expect(row('17th century')).toBeUndefined()
    expect(timeline.rows[0].label).toBe('18th century')
  })

  it('every row\'s label finds exactly the films it counts', () => {
    const entries = [
      film('A', 1942, { keywords: ['world war ii'] }),
      film('B', 1960, { keywords: ['19th century'] }),
      film('C', 1990, { periods: [{ name: '20th century', start: 1901, end: 2000 }] })
    ]
    settingTimeline(entries).rows.forEach((row) => {
      const found = entries.filter((e) => settingSearchTerms(e.movie).includes(row.label.toLowerCase()))
      expect(found.length, row.label).toBe(row.films)
    })
  })

  it('counts period names for the movie page, shorts by the setting', () => {
    const short = film('Short', 2000, { keywords: ['1940s'] })
    short.movie.runtime = 12
    const entries = [film('A', 1942, { keywords: ['1940s'] }), short]
    expect(countPeriods(entries, false)['1940s']).toBe(1)
    expect(countPeriods(entries, true)['1940s']).toBe(2)
  })
})
