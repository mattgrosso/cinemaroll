// A typed number is a year AND a title word.
//
// Report, 2026-12-22: "When I search for dresses, I get the movie 27 dresses
// ... but when I write the number 27 ... I don't get any results. I fear this
// might be a symptom of something larger." It was: "27" became a year chip for
// 2027 (two digits were read up to ten years ahead), and a year chip never
// looked at titles, so 1917, 2001: A Space Odyssey, 1984, 42 and 21 were all
// unreachable by their own numbers.
import { describe, it, expect } from 'vitest'
import { applyFilter, buildSearchFields } from '@/assets/javascript/searchFiltering.js'
import { detectYearTypes } from '@/assets/javascript/typedYear.js'
import Home from '@/components/Home.vue'

const NOW = new Date('2026-12-22T12:00:00')

const film = (title, release_date) => {
  const movie = { id: title.length, title, release_date, genres: [], cast: [], crew: [], keywords: [] }
  return { movie, ratings: [], _search: buildSearchFields(movie, []) }
}

const library = [
  film('27 Dresses', '2008-01-10'),
  film('1917', '2019-12-25'),
  film('2001: A Space Odyssey', '1968-04-02'),
  film('Wings', '1927-08-12'),
  film('Apollo 127', '1990-01-01'),
  film('Gladiator', '2000-05-01'),
  film('Memento', '2001-05-25')
]

const typed = (text) => {
  const chip = detectYearTypes(text, NOW)
  return library.filter((entry) => applyFilter(entry, chip)).map((entry) => entry.movie.title)
}

describe('typing a number', () => {
  it('"27" finds 27 Dresses, and films from 1927, never 2027', () => {
    expect(detectYearTypes('27', NOW)).toMatchObject({ type: 'year', value: '1927' })
    expect(typed('27')).toEqual(['27 Dresses', 'Wings'])
  })

  it('"1917" finds the film called 1917 as well as any 1917 releases', () => {
    expect(typed('1917')).toEqual(['1917'])
  })

  it('"2001" finds 2001: A Space Odyssey and the films of 2001', () => {
    expect(typed('2001')).toEqual(['2001: A Space Odyssey', 'Memento'])
  })

  it('matches the number as a whole word only', () => {
    // "27" sits inside "127" and "1927", and neither title is a match.
    expect(typed('27')).not.toContain('Apollo 127')
  })

  it('a year tapped from the year row stays a year only', () => {
    const tapped = { type: 'year', value: '2001', display: '2001' }
    expect(library.filter((entry) => applyFilter(entry, tapped)).map((e) => e.movie.title)).toEqual(['Memento'])
  })

  it('two digits and decades never land in the future', () => {
    expect(detectYearTypes('26', NOW).value).toBe('2026')
    expect(detectYearTypes('30', NOW).value).toBe('1930')
    expect(detectYearTypes('95', NOW).value).toBe('1995')
    expect(detectYearTypes('30s', NOW).value).toEqual({ startYear: 1930, endYear: 1939 })
    expect(detectYearTypes('20s', NOW).value).toEqual({ startYear: 2020, endYear: 2029 })
  })

  it('Home hands the typed digits on with the chip', () => {
    const detect = (text) => Home.methods.detectFilterType.call(
      { detectYearTypes: Home.methods.detectYearTypes }, text)
    expect(detect('2001')).toMatchObject({ type: 'year', value: '2001', titleNumber: '2001' })
    expect(detect('42')).toMatchObject({ type: 'year', titleNumber: '42' })
  })
})
