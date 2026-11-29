import { describe, it, expect, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import RatingFingerprint from '@/components/RatingFingerprint.vue';
import MovieDetailSource from '@/components/MovieDetail.vue?raw';

// The fingerprint on the movie page (Matt, 2026-11-29). Self-contained: it
// takes only the library entry and reads the rest from the store.

const WEIGHTS = [
  { name: 'love', weight: 2.8 }, { name: 'overall', weight: 2 }, { name: 'story', weight: 1.25 },
  { name: 'direction', weight: 1.1 }, { name: 'imagery', weight: 0.9 }, { name: 'stickiness', weight: 1.9 },
  { name: 'performance', weight: 0.7 }, { name: 'soundtrack', weight: 0.3 }
];
const rating = (over = {}) => ({
  direction: 7, imagery: 7, story: 7, performance: 7, soundtrack: 7, overall: 7, stickiness: 3, love: 2, ...over
});
const film = (id, ratings, runtime = 100) => ({ movie: { id, title: `Film ${id}`, poster_path: `/p${id}.jpg`, runtime }, ratings });

function mountPrint (entry, { library, includeShorts = false } = {}) {
  const push = vi.fn();
  const all = library || [
    entry,
    film(2, [rating({ story: 9, imagery: 5 })]),
    film(3, [rating({ story: 5, imagery: 9 })]),
    film(4, [rating({ story: 6 })]),
    film(5, [rating({ imagery: 8 })]),
    film(6, [rating({ love: 4 })])
  ];
  const wrapper = mount(RatingFingerprint, {
    props: { entry },
    global: {
      mocks: {
        $store: { state: { weights: WEIGHTS, settings: { includeShorts } }, getters: { allMediaAsArray: all } },
        $router: { push }
      }
    }
  });
  return { wrapper, push };
}

describe('RatingFingerprint', () => {
  it('draws the meter and a sentence, visible without opening anything', () => {
    const { wrapper } = mountPrint(film(1, [rating({ story: 10 })]));
    expect(wrapper.findAll('.fp-block')).toHaveLength(80);
    const lit = wrapper.findAll('.fp-block--on');
    expect(lit.length).toBeGreaterThan(0);
    // 1.143.0 shipped every block grey: the colour was a fill ATTRIBUTE and the
    // stylesheet's ghost grey beat it. The colour has to be an inline style.
    for (const block of lit) expect(block.attributes('style')).toMatch(/fill:/);
    expect(wrapper.find('.fp-block:not(.fp-block--on)').attributes('style')).toBeUndefined();
    expect(wrapper.find('.fp-sentence').text()).toContain('Story above your usual');
    expect(wrapper.find('.fp-rows').exists()).toBe(false);
  });

  it('tapping the print opens the plain-words breakdown', async () => {
    const { wrapper } = mountPrint(film(1, [rating({ story: 10 })]));
    await wrapper.find('.fp-print-button').trigger('click');
    const rows = wrapper.findAll('.fp-row');
    expect(rows).toHaveLength(8);
    expect(rows[0].text()).toContain('Story');
    expect(rows[0].text()).toContain('above your usual');
  });

  it('shows the latest viewing, and a rewatch can switch to the earlier print', async () => {
    const entry = film(1, [
      { ...rating({ story: 3 }), date: '2019-05-01' },
      { ...rating({ story: 10 }), date: '2024-05-01' }
    ]);
    const { wrapper } = mountPrint(entry);
    const buttons = wrapper.findAll('.fp-viewing');
    expect(buttons).toHaveLength(2);
    expect(buttons[1].classes()).toContain('selected');
    expect(wrapper.find('.fp-sentence').text()).toContain('Story above');
    await buttons[0].trigger('click');
    expect(wrapper.find('.fp-sentence').text()).toContain('Story below');
  });

  it('no switch for a single viewing', () => {
    const { wrapper } = mountPrint(film(1, [rating()]));
    expect(wrapper.find('.fp-viewings').exists()).toBe(false);
  });

  it('closest fingerprints: up to four other films, nearest first, tapping opens the film', async () => {
    const { wrapper, push } = mountPrint(film(1, [rating({ story: 9, imagery: 5 })]));
    const matches = wrapper.findAll('.fp-match');
    expect(matches).toHaveLength(4);
    expect(matches[0].text()).toBe('Film 2');
    expect(wrapper.text()).not.toContain('Film 1');
    await matches[0].trigger('click');
    expect(push).toHaveBeenCalledWith('/movie/2');
  });

  it('follows the shorts setting for the neighbours', () => {
    const entry = film(1, [rating({ story: 9, imagery: 5 })]);
    const short = film(7, [rating({ story: 9, imagery: 5 })], 12);
    const library = [entry, short, film(3, [rating({ story: 5, imagery: 9 })])];
    expect(mountPrint(entry, { library }).wrapper.text()).not.toContain('Film 7');
    expect(mountPrint(entry, { library: [...library], includeShorts: true }).wrapper.text()).toContain('Film 7');
  });
});

describe('MovieDetail places the fingerprint under the viewings', () => {
  it('mounts it after the viewings panel and before the club', () => {
    const you = MovieDetailSource.indexOf('class="you-panel"');
    const print = MovieDetailSource.indexOf('<RatingFingerprint');
    const club = MovieDetailSource.indexOf('class="club-panel"');
    expect(you).toBeGreaterThan(-1);
    expect(print).toBeGreaterThan(you);
    expect(club).toBeGreaterThan(print);
  });
});
