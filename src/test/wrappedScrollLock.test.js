import { describe, it, expect, afterEach } from 'vitest'
import { mount } from '@vue/test-utils'
import WrappedDeck from '@/components/WrappedDeck.vue'

// Report, 2026-12-06: with Wrapped open on an iPhone, a swipe scrolled the
// page underneath (Settings), as if the deck didn't cover the screen. The
// deck holds <html> and <body> at overflow: hidden while it's up.
const cards = [
  { key: 'a', kicker: 'One', headline: 'First' },
  { key: 'b', kicker: 'Two', headline: 'Second', final: true }
]

describe('Wrapped holds the page behind it still', () => {
  afterEach(() => {
    document.documentElement.style.overflow = ''
    document.body.style.overflow = ''
  })

  it('locks the page while open and lets go when it closes', () => {
    document.body.style.overflow = 'auto'
    const wrapper = mount(WrappedDeck, { props: { cards, year: 2026 } })
    expect(document.documentElement.style.overflow).toBe('hidden')
    expect(document.body.style.overflow).toBe('hidden')

    wrapper.unmount()
    expect(document.documentElement.style.overflow).toBe('')
    expect(document.body.style.overflow).toBe('auto')
  })
})
