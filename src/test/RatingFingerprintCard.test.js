import { describe, it, expect, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import RatingFingerprint from '@/components/RatingFingerprint.vue';
import ScoreFingerprint from '@/components/ScoreFingerprint.vue';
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
  it('closed, it is one slim row: a small meter and a few words, nothing else', () => {
    const { wrapper } = mountPrint(film(1, [rating({ story: 10 })]));
    expect(wrapper.findAll('.fp-block')).toHaveLength(80);
    const lit = wrapper.findAll('.fp-block--on');
    expect(lit.length).toBeGreaterThan(0);
    // 1.143.0 shipped every block grey: the colour was a fill ATTRIBUTE and the
    // stylesheet's ghost grey beat it. The colour has to be an inline style.
    for (const block of lit) expect(block.attributes('style')).toMatch(/fill:/);
    expect(wrapper.find('.fp-block:not(.fp-block--on)').attributes('style')).toBeUndefined();
    expect(wrapper.findAll('.fp-meter')).toHaveLength(1);
    expect(wrapper.find('.fp-brief').text()).toContain('Story above');
    expect(wrapper.find('.fp-panel').exists()).toBe(false);
    expect(wrapper.find('.fp-rows').exists()).toBe(false);
    expect(wrapper.find('.fp-match').exists()).toBe(false);
  });

  it('tapping the row opens the big meter and the plain-words breakdown in place, and closes again', async () => {
    const { wrapper } = mountPrint(film(1, [rating({ story: 10 })]));
    await wrapper.find('.fp-row-button').trigger('click');
    expect(wrapper.find('.fp-row-button').attributes('aria-expanded')).toBe('true');
    expect(wrapper.findAll('.fp-meter')).toHaveLength(2);
    expect(wrapper.find('.fp-sentence').text()).toContain('Story above your usual');
    const rows = wrapper.findAll('.fp-row');
    expect(rows).toHaveLength(8);
    expect(rows[0].text()).toContain('Story');
    expect(rows[0].text()).toContain('above your usual');
    await wrapper.find('.fp-row-button').trigger('click');
    expect(wrapper.find('.fp-panel').exists()).toBe(false);
  });

  it('opens on the latest viewing, a rewatch can switch to the earlier print, and the closed row stays on the latest', async () => {
    const entry = film(1, [
      { ...rating({ story: 3 }), date: '2019-05-01' },
      { ...rating({ story: 10 }), date: '2024-05-01' }
    ]);
    const { wrapper } = mountPrint(entry);
    expect(wrapper.find('.fp-brief').text()).toContain('Story above');
    await wrapper.find('.fp-row-button').trigger('click');
    const buttons = wrapper.findAll('.fp-viewing');
    expect(buttons).toHaveLength(2);
    expect(buttons[1].classes()).toContain('selected');
    expect(wrapper.find('.fp-sentence').text()).toContain('Story above');
    await buttons[0].trigger('click');
    expect(wrapper.find('.fp-sentence').text()).toContain('Story below');
    expect(wrapper.find('.fp-brief').text()).toContain('Story above');
  });

  it('no switch for a single viewing', async () => {
    const { wrapper } = mountPrint(film(1, [rating()]));
    await wrapper.find('.fp-row-button').trigger('click');
    expect(wrapper.find('.fp-panel').exists()).toBe(true);
    expect(wrapper.find('.fp-viewings').exists()).toBe(false);
  });

  it('closest fingerprints: up to four other films, nearest first, tapping opens the film', async () => {
    const { wrapper, push } = mountPrint(film(1, [rating({ story: 9, imagery: 5 })]));
    await wrapper.find('.fp-row-button').trigger('click');
    const matches = wrapper.findAll('.fp-match');
    expect(matches).toHaveLength(4);
    expect(matches[0].text()).toBe('Film 2');
    expect(wrapper.text()).not.toContain('Film 1');
    await matches[0].trigger('click');
    expect(push).toHaveBeenCalledWith('/movie/2');
  });

  it('follows the shorts setting for the neighbours', async () => {
    const entry = film(1, [rating({ story: 9, imagery: 5 })]);
    const short = film(7, [rating({ story: 9, imagery: 5 })], 12);
    const library = [entry, short, film(3, [rating({ story: 5, imagery: 9 })])];
    const opened = async (options) => { const { wrapper } = mountPrint(entry, options); await wrapper.find('.fp-row-button').trigger('click'); return wrapper.text(); };
    expect(await opened({ library })).not.toContain('Film 7');
    expect(await opened({ library: [...library], includeShorts: true })).toContain('Film 7');
  });
});

// Matt, 2026-11-29, after a row under the score strip ("No, I hate that. I
// really liked the 2x3 grid that we had there"): "the power of this little
// fingerprint is that it is a visual glyph. We don't need text ... could it
// maybe work as a background behind the score in that top right box?"
describe('the fingerprint is the score tile\'s background, and nothing else on the page', () => {
  const others = [film(2, [rating({ story: 9, imagery: 5 })]), film(3, [rating({ story: 5, imagery: 9 })]), film(4, [rating({ story: 6 })])];
  const mountGlyph = (entry, library = [entry, ...others].filter(Boolean)) => mount(ScoreFingerprint, {
    props: { entry },
    global: { mocks: { $store: { state: { weights: WEIGHTS, settings: {} }, getters: { allMediaAsArray: library } } } }
  });

  it('is the latest viewing\'s meter with no words at all', () => {
    const entry = film(1, [{ ...rating({ story: 3 }), date: '2019-05-01' }, { ...rating({ story: 10 }), date: '2024-05-01' }]);
    const wrapper = mountGlyph(entry);
    expect(wrapper.findAll('.fp-block')).toHaveLength(80);
    expect(wrapper.text()).toBe('');
    const story = wrapper.findAll('.fp-block--on').filter((b) => !b.classes().includes('fp-block--below'));
    expect(story.length).toBeGreaterThan(0);
    expect(wrapper.find('svg').attributes('preserveAspectRatio')).toBe('none');
    expect(wrapper.find('svg').attributes('aria-hidden')).toBe('true');
  });

  it('draws nothing for a Letterboxd import or a film with no rating', () => {
    expect(mountGlyph(film(1, [{ ...rating(), letterboxdStars: 4 }])).find('svg').exists()).toBe(false);
    expect(mountGlyph({ movie: { id: 9 }, ratings: [] }).find('svg').exists()).toBe(false);
    expect(mountGlyph(null).find('svg').exists()).toBe(false);
  });

  it('MovieDetail mounts it inside the score tile, and the strip is still three tiles', () => {
    const strip = MovieDetailSource.slice(MovieDetailSource.indexOf('class="fact-strip'), MovieDetailSource.indexOf('class="details-actions"'));
    expect(strip.split('class="fact ').length - 1).toBe(3);
    const score = strip.slice(strip.indexOf('fact-score'));
    expect(score).toContain('<ScoreFingerprint');
    // No row, card or panel of its own anywhere on the page.
    expect(MovieDetailSource).not.toContain('<RatingFingerprint');
    // The tile's tap still belongs to the score toggle.
    expect(MovieDetailSource).toMatch(/score-fingerprint\)[^}]*pointer-events: none/s);
  });
});
