import { describe, it, expect, vi, afterEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import RateMovie from '@/components/RateMovie.vue'
import { duo } from '@/utils/duo.js'

// Report 2026-12-12, rating a film on the open iPhone Duo: the wide backdrop
// banner across the top "doesn't fit the shape". Open, the Rate page is the
// film page's open book: the poster is the left page, the form the right.

vi.mock('axios', () => ({
  default: {
    post: vi.fn(() => Promise.resolve({ data: { keywords: [] } })),
    get: vi.fn(() => Promise.resolve({ data: {} }))
  }
}))
vi.mock('@/assets/javascript/AddRating.js', () => ({ default: vi.fn() }))
vi.mock('@/assets/javascript/GetRating.js', () => ({
  getRating: vi.fn(() => ({ calculatedTotal: 5, normalizedRating: 5 })),
  getAllRatings: vi.fn(() => null)
}))
vi.mock('@/services/ErrorLogService.js', () => ({ default: { error: vi.fn(), warn: vi.fn() } }))

const film = { id: 555, title: 'Under Test', release_date: '2020-06-01', poster_path: '/u.jpg', backdrop_path: '/b.jpg' }

function mountWith (library = []) {
  localStorage.clear()
  const $store = {
    state: { movieLog: {}, movieToRate: film, settings: {}, weights: [{ name: 'overall', weight: 2 }], databaseTopKey: 'test-user' },
    getters: { allMoviesAsArray: library },
    commit: vi.fn(),
    dispatch: vi.fn()
  }
  return mount(RateMovie, { global: { mocks: { $store, $route: { query: {} }, $router: { push: vi.fn() } } } })
}

afterEach(() => { duo.is = false; duo.open = false; duo.tall = false })

describe('the Rate page on the open Duo', () => {
  it('open, the poster stands in for the backdrop banner', () => {
    duo.is = true; duo.open = true
    const w = mountWith()
    const img = w.find('.rate-movie-header img')
    expect(img.classes()).toContain('duo-poster')
    expect(img.attributes('src')).toMatch(/\/u\.jpg$/)
    // The title and its editors stay over the poster's foot.
    expect(w.find('.rate-movie-header .rate-title').exists()).toBe(true)
  })

  it('uses your own chosen poster, as the film page does', async () => {
    duo.is = true; duo.open = true
    const w = mountWith([{ movie: film, customPosterPath: '/mine.jpg', ratings: [], dbKey: 'k' }])
    await w.vm.$nextTick()
    expect(w.find('.duo-poster').attributes('src')).toMatch(/\/mine\.jpg$/)
  })

  it('folded, and on every other phone, the banner is unchanged', () => {
    for (const [is, open] of [[true, false], [false, false]]) {
      duo.is = is; duo.open = open
      const img = mountWith().find('.rate-movie-header img')
      expect(img.classes()).not.toContain('duo-poster')
      expect(img.attributes('src')).toMatch(/w1280\/b\.jpg$/)
    }
  })

  it('open but upright, the banner stays, as folded', () => {
    duo.is = true; duo.open = true; duo.tall = true
    const img = mountWith().find('.rate-movie-header img')
    expect(img.classes()).not.toContain('duo-poster')
    expect(img.attributes('src')).toMatch(/w1280\/b\.jpg$/)
  })

  it('a finger on the poster scrolls the form beside it', () => {
    duo.is = true; duo.open = true
    const w = mountWith()
    const page = w.find('.rate-movie-content').element
    page.scrollTop = 0
    const header = w.find('.rate-movie-header')
    const at = (y) => ({ touches: [{ clientY: y }] })
    header.trigger('touchstart', at(400))
    header.trigger('touchmove', at(300))
    expect(page.scrollTop).toBeGreaterThan(0)
  })

  it('the stylesheet lays it out as two pages, the form scrolling by itself, open only', () => {
    const scss = readFileSync(resolve(process.cwd(), 'src/assets/scss/duo.scss'), 'utf8')
    const rule = (sel) => { const at = scss.indexOf(sel + ' {'); return at < 0 ? '' : scss.slice(at, scss.indexOf('}', at)) }
    expect(rule('html.duo-open:not(.duo-tall) .rate-movie')).toMatch(/grid-template-columns: minmax\(0, 1fr\) minmax\(0, 1fr\)/)
    expect(rule('html.duo-open:not(.duo-tall) .rate-movie .rate-movie-content')).toMatch(/overflow-y: auto/)
    expect(rule('html.duo-open:not(.duo-tall) .rate-movie .rate-movie-content')).toMatch(/max-width: none/)
    // Nothing restyles the folded Rate page.
    for (const block of scss.split('}')) {
      const sel = block.split('{')[0]
      if (sel.includes('rate-movie')) expect(sel).not.toMatch(/html\.duo(-folded)?[ :.]/)
    }
  })
  // Report 2026-12-13, rating on the open Duo in the shell: the form "is
  // sliding side to side as [I] scroll". The form's page is a scroller, and
  // overflow-y: auto alone lets it scroll sideways too once anything in it is
  // too wide. The neighbours strip was: its -1rem margin against the shell's
  // 0.75rem right padding put it 26 points past the edge (WebKit, 951x669).
  it('the form\'s page scrolls up and down only, and the strip stays inside it', () => {
    const scss = readFileSync(resolve(process.cwd(), 'src/assets/scss/duo.scss'), 'utf8')
    const rule = (sel) => { const at = scss.indexOf(sel + ' {'); return at < 0 ? '' : scss.slice(at, scss.indexOf('}', at)) }
    const page = rule('html.duo-open:not(.duo-tall) .rate-movie .rate-movie-content')
    expect(page).toMatch(/overflow-x: hidden/)
    const shellPad = rule('html.duo-native.duo-open:not(.duo-tall) .rate-movie .rate-movie-content').match(/padding-right: ([\d.]+rem)/)[1]
    const strip = rule('html.duo-native.duo-open:not(.duo-tall) .rate-movie .rate-movie-content .neighbors')
    expect(strip).toMatch(new RegExp(`margin-right: -${shellPad.replace('.', '\\.')}`))
  })
})
