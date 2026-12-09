// Cinema Roll, 2026-12-09: the top-right bug button scrolled off the screen.
// iOS was carrying fixed things along with the page (drift 121 at scrollY 121),
// and screenPin only ever slid bottom-hung things back.
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { topDriftFor } from './screenPin'

describe('screenPin: a top that scrolls away', () => {
  it('reads how far the top has moved, ignoring rounding, junk, typing and zoom', () => {
    expect(topDriftFor({ probeTop: -121 })).toBe(-121)
    expect(topDriftFor({ probeTop: 0 })).toBe(0)
    expect(topDriftFor({ probeTop: -3 })).toBe(0)
    expect(topDriftFor({ probeTop: -33554432 })).toBe(0)
    expect(topDriftFor({ probeTop: NaN })).toBe(0)
    expect(topDriftFor({ probeTop: -121, typingNow: true })).toBe(0)
    expect(topDriftFor({ probeTop: -121, scale: 2 })).toBe(0)
  })

  describe('on the page', () => {
    const realRect = Element.prototype.getBoundingClientRect
    let scene
    const box = (top, height) => ({ top, bottom: top + height, left: 0, right: 0, width: 0, height, x: 0, y: top })
    const slid = (el) => { const m = /^0 (-?[\d.]+)px$/.exec(el.style.translate || ''); return m ? Number(m[1]) : 0 }
    beforeAll(() => {
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: 812 })
      // Where iOS draws things now: the whole fixed layer `scene.shift` px up.
      Element.prototype.getBoundingClientRect = function () {
        if (this.dataset.screenPinTop) return box(scene.shift, 0)
        if (this.dataset.screenPinProbe) return box(812 + scene.shift, 0)
        if (this.dataset.where === 'top') return box(13 + scene.shift + slid(this), 44)
        if (this.dataset.where === 'bottom') return box(760 + scene.shift + slid(this), 44)
        return realRect.call(this)
      }
    })
    afterAll(() => { Element.prototype.getBoundingClientRect = realRect })

    it('slides the top-right bug button back down, and a bottom bar back too', async () => {
      scene = { shift: 0 }
      const button = Object.assign(document.createElement('button'), { className: 'bug-report-trigger' })
      button.dataset.where = 'top'
      const bar = document.createElement('nav')
      bar.dataset.pinBottom = ''
      bar.dataset.where = 'bottom'
      document.body.append(button, bar)
      await import('./screenPin')
      window.dispatchEvent(new Event('resize'))
      expect(button.style.translate).toBe('')
      expect(bar.style.translate).toBe('')

      scene = { shift: -121 } // the report: scrolled 121, the fixed layer went with it
      window.dispatchEvent(new Event('resize'))
      expect(button.style.translate).toBe('0 121px')
      expect(button.getBoundingClientRect().top).toBe(13)
      expect(bar.style.translate).toBe('0 121px')
      expect(window.__screenPin.topDrift).toBe(-121)

      scene = { shift: 0 } // iOS lets go: back where CSS put them
      window.dispatchEvent(new Event('resize'))
      expect(button.style.translate).toBe('')
      expect(bar.style.translate).toBe('')
    })
  })
})
