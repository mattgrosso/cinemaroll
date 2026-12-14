import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { holdAtTop, HOLD_AT_TOP_MS, yearPillScrollLeft } from '@/utils/holdAtTop.js'

describe('holdAtTop (report 2026-12-14: a year from a film page landed Home mid-page)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    window.scrollTo = vi.fn()
  })
  afterEach(() => vi.useRealTimers())

  it('scrolls to the top again as the page settles, instantly', () => {
    holdAtTop()
    vi.advanceTimersByTime(HOLD_AT_TOP_MS[HOLD_AT_TOP_MS.length - 1])
    expect(window.scrollTo).toHaveBeenCalledTimes(HOLD_AT_TOP_MS.length)
    expect(window.scrollTo).toHaveBeenLastCalledWith({ top: 0, behavior: 'instant' })
  })

  it('lets go the moment a finger touches the screen', () => {
    holdAtTop()
    vi.advanceTimersByTime(0)
    window.dispatchEvent(new Event('touchstart'))
    vi.advanceTimersByTime(5000)
    expect(window.scrollTo).toHaveBeenCalledTimes(1)
  })

  it('can be let go by its caller (Home leaving)', () => {
    const release = holdAtTop()
    release()
    vi.advanceTimersByTime(5000)
    expect(window.scrollTo).not.toHaveBeenCalled()
  })
})

describe('yearPillScrollLeft', () => {
  const box = (left, width) => ({ getBoundingClientRect: () => ({ left, width }) })
  it('puts the pill in the middle of the row', () => {
    const row = { ...box(10, 300), scrollLeft: 50, clientWidth: 300 }
    expect(yearPillScrollLeft(row, box(410, 60))).toBe(50 + 400 - 120)
  })
  it('never goes past the start', () => {
    const row = { ...box(0, 300), scrollLeft: 0, clientWidth: 300 }
    expect(yearPillScrollLeft(row, box(20, 60))).toBe(0)
  })
})
