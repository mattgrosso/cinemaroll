import { describe, it, expect } from 'vitest'
import { orderPosterOptions, userLanguageFrom, POSTER_FIRST_PAGE, POSTER_PAGE_STEP } from '@/assets/javascript/posterOptions.js'

// Report 2026-11-28: the original "Raiders" poster could never be picked,
// because the picker kept only the six most-voted posters.
const poster = (file, lang, votes) => ({ file_path: `/${file}.jpg`, iso_639_1: lang, iso_3166_1: lang ? 'XX' : null, vote_count: votes })

describe('orderPosterOptions', () => {
  it('keeps every poster, not just the top six', () => {
    const many = Array.from({ length: 40 }, (_, i) => poster(`p${i}`, 'en', 100 - i))
    expect(orderPosterOptions(many, 'en')).toHaveLength(40)
  })

  it('puts the reader\'s language and text-free posters first, most voted first, then the rest', () => {
    const list = [
      poster('fr-big', 'fr', 90),
      poster('en-small', 'en', 2),
      poster('blank', null, 10),
      poster('en-big', 'en', 50),
      poster('de-mid', 'de', 30),
      poster('xx', 'xx', 5)
    ]
    expect(orderPosterOptions(list, 'en').map(p => p.file_path)).toEqual([
      '/en-big.jpg', '/blank.jpg', '/xx.jpg', '/en-small.jpg', '/fr-big.jpg', '/de-mid.jpg'
    ])
  })

  it('a little-voted poster in another language is still offered, at the end', () => {
    const list = [poster('raiders', 'en', 0), ...Array.from({ length: 10 }, (_, i) => poster(`fr${i}`, 'fr', 50))]
    const out = orderPosterOptions(list, 'de')
    expect(out.map(p => p.file_path)).toContain('/raiders.jpg')
  })

  it('drops duplicates and entries without a file, and survives no list', () => {
    expect(orderPosterOptions([poster('a', 'en', 1), poster('a', 'en', 1), { iso_639_1: 'en' }], 'en')).toHaveLength(1)
    expect(orderPosterOptions(undefined)).toEqual([])
  })

  it('pages: six at first, eighteen more a tap', () => {
    expect(POSTER_FIRST_PAGE).toBe(6)
    expect(POSTER_PAGE_STEP).toBe(18)
  })
})

describe('userLanguageFrom', () => {
  it('reads the language half of the browser tag', () => {
    expect(userLanguageFrom('en-US')).toBe('en')
    expect(userLanguageFrom('fr')).toBe('fr')
    expect(userLanguageFrom(undefined)).toBe('en')
  })
})
