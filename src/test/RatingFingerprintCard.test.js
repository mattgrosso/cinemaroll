import { describe, it, expect, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import RatingFingerprint from '@/components/RatingFingerprint.vue';
import ScoreFingerprint from '@/components/ScoreFingerprint.vue';
import ToggleableRating from '@/components/ToggleableRating.vue';
import MovieDetail from '@/components/MovieDetail.vue';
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

describe('RatingFingerprint (the detail, in the folded Fingerprint row)', () => {
  it('shows the big meter, the sentence and the plain-words breakdown', () => {
    const { wrapper } = mountPrint(film(1, [rating({ story: 10 })]));
    const big = wrapper.find('.fp-svg');
    expect(big.findAll('.fp-block')).toHaveLength(80);
    const lit = big.findAll('.fp-block--on');
    expect(lit.length).toBeGreaterThan(0);
    // 1.143.0 shipped every block grey: the colour was a fill ATTRIBUTE and the
    // stylesheet's ghost grey beat it. The colour has to be an inline style.
    for (const block of lit) expect(block.attributes('style')).toMatch(/fill:/);
    expect(big.find('.fp-block:not(.fp-block--on)').attributes('style')).toBeUndefined();
    expect(wrapper.find('.fp-sentence').text()).toContain('Story above your usual');
    const rows = wrapper.findAll('.fp-row');
    expect(rows).toHaveLength(8);
    expect(rows[0].text()).toContain('Story');
    expect(rows[0].text()).toContain('above your usual');
  });

  it('opens on the latest viewing, and a rewatch can switch to the earlier print', async () => {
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

  it('closest fingerprints: up to four other films, nearest first, each with its own glyph, tapping opens the film', async () => {
    const { wrapper, push } = mountPrint(film(1, [rating({ story: 9, imagery: 5 })]));
    const matches = wrapper.findAll('.fp-match');
    expect(matches).toHaveLength(4);
    expect(matches[0].text()).toBe('Film 2');
    expect(wrapper.text()).not.toContain('Film 1');
    for (const match of matches) expect(match.findAll('.fp-block')).toHaveLength(80);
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

// Matt, 2026-11-29, after a row under the score strip ("No, I hate that. I
// really liked the 2x3 grid that we had there"): "the power of this little
// fingerprint is that it is a visual glyph. We don't need text ... could it
// maybe work as a background behind the score in that top right box?"
describe('the fingerprint is the score tile\'s background; the detail is a folded row near the foot', () => {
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
    // Nothing of its own near the top: the detail is one folded row, down by
    // Best since, after every tile and the crew.
    expect(MovieDetailSource.split('<RatingFingerprint').length).toBe(2);
    const detail = MovieDetailSource.indexOf('<RatingFingerprint');
    const row = MovieDetailSource.lastIndexOf('<DetailSection', detail);
    expect(MovieDetailSource.slice(row, detail)).toContain('id="fingerprint"');
    expect(row).toBeGreaterThan(MovieDetailSource.indexOf('id="producers"'));
    expect(row).toBeLessThan(MovieDetailSource.indexOf('id="artwork"'));
    // The tile's tap still belongs to the score toggle.
    expect(MovieDetailSource).toMatch(/score-fingerprint\)[^}]*pointer-events: none/s);
  });
});

// Matt, 2026-11-29: "add another one to the end of that cycle that's just, it
// clears it so you can see the glyph."
describe('the score tile\'s tap cycle ends on the glyph alone', () => {
  const mountToggle = (props = {}) => mount(ToggleableRating, { props: { rating: 8.4, normalizedRating: 8, rankLabel: '12th', stacked: true, ...props } });
  const last = (wrapper) => wrapper.emitted('typeChanged').at(-1)[0];

  it('score, normalized, stars, glyph, and round again', async () => {
    const wrapper = mountToggle({ glyphStep: true });
    const seen = [last(wrapper)];
    for (let i = 0; i < 4; i++) { await wrapper.trigger('click'); seen.push(last(wrapper)); }
    expect(seen).toEqual(['rating', 'normalizedRating', 'stars', 'glyph', 'rating']);
  });

  it('the glyph step shows no number, rank or stars, and keeps the tile\'s two lines', async () => {
    const wrapper = mountToggle({ glyphStep: true });
    for (let i = 0; i < 3; i++) await wrapper.trigger('click');
    expect(wrapper.find('.glyph-only').exists()).toBe(true);
    expect(wrapper.text()).not.toContain('8.4');
    expect(wrapper.text()).not.toContain('12th');
    expect(wrapper.find('.bi-star-fill').exists()).toBe(false);
    expect(wrapper.find('.glyph-only .sub-line-spacer').exists()).toBe(true);
    expect(wrapper.find('.visually-hidden').text()).toContain('Fingerprint only');
  });

  it('without a fingerprint the cycle is the old three steps', async () => {
    const wrapper = mountToggle();
    const seen = [];
    for (let i = 0; i < 3; i++) { await wrapper.trigger('click'); seen.push(last(wrapper)); }
    expect(seen).toEqual(['normalizedRating', 'stars', 'rating']);
  });

  it('never strands the tile on the empty step when the fingerprint goes away', async () => {
    const wrapper = mountToggle({ glyphStep: true });
    for (let i = 0; i < 3; i++) await wrapper.trigger('click');
    await wrapper.setProps({ glyphStep: false });
    expect(last(wrapper)).toBe('rating');
  });

  // Report, 2026-11-29: "It works until I get to the glyph, but then tapping
  // the glyph doesn't bring me back to my rating." The fifth tap landed on the
  // tile, outside the (now empty) control, and the tile had no handler.
  it('a fifth tap comes back to the score', async () => {
    const wrapper = mountToggle({ glyphStep: true });
    for (let i = 0; i < 4; i++) await wrapper.trigger('click');
    expect(last(wrapper)).toBe('rating');
    expect(wrapper.text()).toContain('8.4');
  });

  it('the whole score tile is the tap target, and a tap on the control is not counted twice', () => {
    expect(MovieDetailSource).toMatch(/class="fact fact-score"[^>]*@click="cycleScoreView"/);
    const cycled = vi.fn();
    const inside = document.createElement('span');
    const el = document.createElement('div'); el.appendChild(inside);
    const self = { $refs: { scoreToggle: { $el: el, cycleVisibleRatingType: cycled } } };
    const cycleScoreView = MovieDetail.methods.cycleScoreView;
    cycleScoreView.call(self, { target: document.createElement('div'), composedPath: () => [document.body] });
    expect(cycled).toHaveBeenCalledTimes(1);
    // The tapped number has already been swapped out of the page by the time
    // the tap reaches the tile (it stepped two at a time): the path still says
    // the tap came through the control.
    el.removeChild(inside);
    cycleScoreView.call(self, { target: inside, composedPath: () => [inside, el, document.body] });
    expect(cycled).toHaveBeenCalledTimes(1);
  });

  it('MovieDetail offers the step only when the film has a print, and lights the glyph fully on it', () => {
    expect(MovieDetailSource).toContain(':glyphStep="!!fingerprintSummary"');
    expect(MovieDetailSource).toContain("'fact-score--glyph': scoreView === 'glyph'");
    expect(MovieDetailSource).toMatch(/fact-score--glyph :deep\(\.score-fingerprint\) \{ opacity: 1; \}/);
  });
});
