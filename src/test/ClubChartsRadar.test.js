import { describe, it, expect, vi } from 'vitest';
import { shallowMount } from '@vue/test-utils';
import ClubCharts from '@/components/ClubCharts.vue';

// The latest rating, criteria and all: the radar needs the breakdown.
vi.mock('@/assets/javascript/GetRating.js', () => ({
  getRating: vi.fn((media) => media?.ratings?.[0] || {})
}));

// Natalie, 2026-11-23, on "Where the Disagreement Lives": "it's kind of
// confusing with all the bars on the screen, and I can't tell which bar
// relates to which category". Each criterion is now one labelled row with
// both averages in words and a single bar toward whoever rates it higher.
const MY_CRITERIA = { love: 4, overall: 8, stickiness: 2, story: 8, direction: 7, imagery: 7, performance: 7, soundtrack: 6 };
// CRITERIA order: love, overall, stickiness, story, direction, imagery, performance, soundtrack.
const NAT_CRITERIA = [3, 8, 4, 6.5, 7, 7, 7, 6];

function factory () {
  return shallowMount(ClubCharts, {
    global: {
      mocks: {
        $store: {
          state: { settings: {} },
          getters: {
            allMoviesAsArray: [{
              dbKey: 'k1',
              ratings: [{ calculatedTotal: 8, date: '2026-03-01', ...MY_CRITERIA }],
              movie: { id: 1, title: 'Heat', poster_path: '/1.jpg', release_date: '1995-06-15', genres: [{ name: 'Drama' }] }
            }],
            filmClubProfiles: { nat: { name: 'Natalie', ratings: { 1: { r: 7, c: NAT_CRITERIA, t: 'Heat' } } } }
          },
          dispatch: vi.fn(() => Promise.resolve())
        },
        $router: { push: vi.fn() }
      }
    }
  });
}

describe('ClubCharts — Where the Disagreement Lives', () => {
  it('shows the top three gaps, each named with both averages in words', async () => {
    const wrapper = factory();
    await wrapper.vm.$nextTick();
    const rows = wrapper.findAll('.cc-gap-row');

    expect(rows).toHaveLength(3);
    expect(rows.map((row) => row.find('.cc-gap-label').text())).toEqual(['stickiness', 'love', 'story']);
    expect(rows[0].find('.cc-gap-figures').text()).toBe('You 2 · Natalie 4');
    expect(rows[2].find('.cc-gap-figures').text()).toBe('You 8 · Natalie 6.5');
  });

  it('draws one bar per criterion, pointing at whoever rates it higher', async () => {
    const wrapper = factory();
    await wrapper.vm.$nextTick();
    const rows = wrapper.findAll('.cc-gap-row');

    expect(rows[0].findAll('.cc-gap-bar')).toHaveLength(1);
    expect(rows[0].find('.cc-gap-bar-theirs').exists()).toBe(true); // Natalie: Stickiness 4 vs 2
    expect(rows[1].find('.cc-gap-bar-mine').exists()).toBe(true); // you: Love 4 vs 3
    expect(wrapper.find('.cc-radar-key').text()).toContain('You rate it higher');
    expect(wrapper.find('.cc-radar-key').text()).toContain('Natalie rates it higher');
  });

  it('"Show all eight" opens every criterion, and can close again', async () => {
    const wrapper = factory();
    await wrapper.vm.$nextTick();
    const more = wrapper.find('.cc-radar-more');
    expect(more.text()).toBe('Show all eight');

    await more.trigger('click');
    expect(wrapper.findAll('.cc-gap-row')).toHaveLength(8);
    expect(wrapper.find('.cc-radar-more').text()).toBe('Show the top three');

    await wrapper.find('.cc-radar-more').trigger('click');
    expect(wrapper.findAll('.cc-gap-row')).toHaveLength(3);
  });
});
