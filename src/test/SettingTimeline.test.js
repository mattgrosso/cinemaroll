import { describe, it, expect, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import SettingTimeline from '@/components/SettingTimeline.vue'

// Insights → Eras → When They're Set (report 2026-11-23).
vi.mock('@/assets/javascript/GetRating.js', () => ({
  getRating: (entry) => ({ calculatedTotal: entry.score })
}))

const film = (title, release, keywords, score) => ({
  score,
  movie: { title, release_date: `${release}-06-01`, keywords: keywords.map((name) => ({ name })) }
})

describe('SettingTimeline', () => {
  it('draws a row per decade, says how many look back, and a tap picks the row', async () => {
    const wrapper = mount(SettingTimeline, { props: { resultsWithRatings: [
      film('Casablanca', 1942, ['world war ii'], 9),
      film('Saving Private Ryan', 1998, ['1940s'], 8),
      film('Her', 2013, [], 7)
    ] } })
    expect(wrapper.text()).toContain('2 of your 3 films say when their story takes place.')
    expect(wrapper.text()).toContain('1 look back at least ten years before they were made')

    const rows = wrapper.findAll('.setting-row')
    const forties = rows.find((r) => r.find('.setting-label').text() === '1940s')
    expect(forties.find('.setting-numbers').text()).toContain('2')
    expect(forties.find('.setting-bar').attributes('style')).toContain('width: 100%')

    await forties.trigger('click')
    expect(wrapper.emitted('pick')).toEqual([['1940s']])

    // An empty decade is drawn but does nothing.
    await rows.find((r) => r.find('.setting-label').text() === '1990s').trigger('click')
    expect(wrapper.emitted('pick')).toHaveLength(1)
  })

  it('says how to fill it in when nothing is known yet', () => {
    const wrapper = mount(SettingTimeline, { props: { resultsWithRatings: [film('Her', 2013, [], 7)] } })
    expect(wrapper.text()).toContain('Settings → When stories are set')
    expect(wrapper.findAll('.setting-row')).toHaveLength(0)
  })
})
