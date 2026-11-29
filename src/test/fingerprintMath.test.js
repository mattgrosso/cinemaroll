import { describe, it, expect } from 'vitest';
import {
  criterionNorms,
  fingerprintOf,
  fingerprintMeter,
  litBlocks,
  METER_LEVELS,
  fingerprintRows,
  fingerprintSentence,
  fingerprintBrief,
  closestFingerprints,
  libraryFingerprints,
  latestRating,
  FINGERPRINT_CRITERIA,
  Z_LIMIT
} from '@/assets/javascript/ratingFingerprint.js';

// The rating fingerprint (Matt, 2026-11-29): each viewing against how you
// usually rate. The July radar plotted RAW scores and every good film drew
// the same octagon; these pin that the print is about the DIFFERENCE.
// (Named apart from RatingFingerprintCard.test.js: the disk is case-insensitive.)

const WEIGHTS = [
  { name: 'love', weight: 2.8 }, { name: 'overall', weight: 2 }, { name: 'story', weight: 1.25 },
  { name: 'direction', weight: 1.1 }, { name: 'imagery', weight: 0.9 }, { name: 'stickiness', weight: 1.9 },
  { name: 'performance', weight: 0.7 }, { name: 'soundtrack', weight: 0.3 }
];
const weightOf = (key) => WEIGHTS.find((w) => w.name === key).weight;

const rating = (over = {}) => ({
  direction: 7, imagery: 7, story: 7, performance: 7, soundtrack: 7, overall: 7, stickiness: 3, love: 2, ...over
});
const film = (id, ratings) => ({ movie: { id, title: `Film ${id}`, poster_path: `/p${id}.jpg` }, ratings });

const library = [
  film(1, [rating({ story: 9 })]),
  film(2, [rating({ story: 5 })]),
  film(3, [rating({ imagery: 10, story: 4 })]),
  film(4, [rating({ imagery: 4, story: 10 })]),
  // A Letterboxd import (every criterion the same) stays out of the norms.
  film(5, [{ ...rating({ story: 0, imagery: 0 }), letterboxdStars: 2 }])
];

describe('criterionNorms', () => {
  it('averages each criterion over the latest ratings, skipping imports', () => {
    const norms = criterionNorms(library);
    expect(norms.story.mean).toBe(7);
    expect(norms.imagery.mean).toBe(7);
    expect(norms.story.count).toBe(4);
    expect(norms.story.sd).toBeGreaterThan(0);
    expect(norms.direction.sd).toBe(0);
  });

  it('reads stickiness the way the score does: unset counts as 1', () => {
    const norms = criterionNorms([film(1, [rating({ stickiness: undefined })]), film(2, [rating({ stickiness: 3 })])]);
    expect(norms.stickiness.mean).toBe(2);
  });

  it('uses the latest-dated viewing of a rewatched film', () => {
    const entry = film(9, [{ ...rating({ story: 2 }), date: '2020-06-15' }, { ...rating({ story: 8 }), date: '2024-06-15' }]);
    expect(latestRating(entry).story).toBe(8);
  });
});

describe('fingerprintOf', () => {
  const norms = criterionNorms(library);

  it('is the difference from your norm, not the raw score', () => {
    const print = fingerprintOf(rating({ story: 9 }), norms, weightOf);
    const story = print.find((r) => r.key === 'story');
    expect(story.diff).toBe(2);
    expect(story.z).toBeGreaterThan(0);
    // A ridge sitting right on the norm doesn't move, however high the score.
    expect(print.find((r) => r.key === 'direction').z).toBe(0);
  });

  it('two films with the same total but different strengths get different prints', () => {
    const a = fingerprintOf(rating({ story: 9, imagery: 5 }), norms, weightOf);
    const b = fingerprintOf(rating({ story: 5, imagery: 9 }), norms, weightOf);
    expect(fingerprintMeter(a).blocks.map((p) => p.on)).not.toEqual(fingerprintMeter(b).blocks.map((p) => p.on));
  });

  it('pull is the points of score the difference is worth; stickiness counts at half scale', () => {
    const wide = criterionNorms([film(1, [rating({ stickiness: 1, overall: 5 })]), film(2, [rating({ stickiness: 3, overall: 7 })])]);
    const print = fingerprintOf(rating({ stickiness: 4, overall: 8 }), wide, weightOf);
    expect(print.find((r) => r.key === 'overall').pull).toBeCloseTo(2 * 2 / 10);
    expect(print.find((r) => r.key === 'stickiness').pull).toBeCloseTo(1.9 * 2 / 10);
  });

  it('clamps the bulge so a ridge can never leave its lane', () => {
    const print = fingerprintOf(rating({ story: 100 }), norms, weightOf);
    expect(print.find((r) => r.key === 'story').z).toBe(Z_LIMIT);
  });
});

describe('the meter (Matt 2026-11-29: "my favorite of all of those is the equalizer")', () => {
  const norms = criterionNorms(library);
  const meterOf = (over) => fingerprintMeter(fingerprintOf(rating(over), norms, weightOf));
  const column = (meter, key) => meter.blocks.filter((b) => b.key === key);

  it('always draws every slot: 8 columns, both sides of the line, METER_LEVELS each', () => {
    for (const over of [{}, { story: 10, imagery: 0 }, { love: 0, overall: 0 }]) {
      const meter = meterOf(over);
      expect(meter.blocks).toHaveLength(8 * 2 * METER_LEVELS);
      for (const { key } of FINGERPRINT_CRITERIA) expect(column(meter, key)).toHaveLength(2 * METER_LEVELS);
    }
  });

  // His worry: "movies that are all good or all bad just kind of look like
  // they're misaligned to the layout". The frame never moves; only `on` does.
  it('an all-above film and an all-below film share one frame', () => {
    const high = meterOf({ direction: 10, imagery: 10, story: 10, performance: 10, soundtrack: 10, overall: 10, stickiness: 5, love: 10 });
    const low = meterOf({ direction: 0, imagery: 0, story: 0, performance: 0, soundtrack: 0, overall: 0, stickiness: 0, love: 0 });
    const frame = (m) => m.blocks.map(({ x, y, width, height }) => [x, y, width, height]);
    expect(frame(high)).toEqual(frame(low));
    expect([high.width, high.height, high.mid]).toEqual([low.width, low.height, low.mid]);
    expect(high.blocks.filter((b) => b.on).every((b) => b.up)).toBe(true);
    expect(low.blocks.filter((b) => b.on).every((b) => !b.up)).toBe(true);
  });

  it('lights upward from the line above your usual, downward below, nothing on it', () => {
    const meter = meterOf({ story: 10, imagery: 4 });
    const lit = (key) => column(meter, key).filter((b) => b.on);
    expect(lit('story').length).toBeGreaterThan(0);
    expect(lit('story').every((b) => b.up && b.y < meter.mid)).toBe(true);
    expect(lit('imagery').length).toBeGreaterThan(0);
    expect(lit('imagery').every((b) => !b.up && b.y >= meter.mid)).toBe(true);
    // The lit blocks are the ones nearest the line: no gaps.
    const nearest = column(meter, 'story').filter((b) => b.up).sort((a, b) => b.y - a.y).slice(0, lit('story').length);
    expect(nearest.every((b) => b.on)).toBe(true);
    expect(meterOf({}).blocks.some((b) => b.on && b.key === 'direction')).toBe(false);
  });

  it('further from your usual lights more blocks, and the limit fills the column', () => {
    expect(litBlocks(0)).toBe(0);
    expect(litBlocks(Z_LIMIT)).toBe(METER_LEVELS);
    expect(litBlocks(-Z_LIMIT)).toBe(METER_LEVELS);
    expect(litBlocks(Z_LIMIT / 2)).toBeLessThan(METER_LEVELS);
    expect(litBlocks(Z_LIMIT / 2)).toBeGreaterThan(0);
  });

  it('columns run in the score\'s order, wider for heavier weights, inside the box', () => {
    const meter = meterOf({});
    const firstOf = (key) => column(meter, key)[0];
    const xs = FINGERPRINT_CRITERIA.map(({ key }) => firstOf(key).x);
    expect([...xs].sort((a, b) => a - b)).toEqual(xs);
    expect(firstOf('love').width).toBeGreaterThan(firstOf('soundtrack').width);
    for (const b of meter.blocks) {
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width).toBeLessThanOrEqual(meter.width + 0.2);
      expect(b.y).toBeGreaterThanOrEqual(0);
      expect(b.y + b.height).toBeLessThanOrEqual(meter.height);
    }
  });

  it('gives every criterion its own colour, the same in the meter and the rows', () => {
    const print = fingerprintOf(rating({ story: 10 }), norms, weightOf);
    const meter = fingerprintMeter(print);
    const colors = FINGERPRINT_CRITERIA.map(({ key }) => column(meter, key)[0].color);
    expect(new Set(colors).size).toBe(8);
    for (const row of fingerprintRows(print)) expect(row.color).toBe(column(meter, row.key)[0].color);
  });

  it('changing one criterion changes the meter', () => {
    const lit = (m) => m.blocks.map((b) => b.on);
    expect(lit(meterOf({ imagery: 9 }))).not.toEqual(lit(meterOf({})));
  });
});

describe('the words', () => {
  const norms = criterionNorms(library);

  it('lists the biggest pull first, in plain words', () => {
    const rows = fingerprintRows(fingerprintOf(rating({ story: 10, soundtrack: 4 }), norms, weightOf));
    expect(rows[0]).toMatchObject({ key: 'story', words: '3 above your usual 7', pull: '+0.38', direction: 'up' });
    const sound = rows.find((r) => r.key === 'soundtrack');
    expect(sound.words).toBe('3 below your usual 7');
    expect(sound.pull).toBe('−0.09');
  });

  it('names the two ridges that set it apart', () => {
    const sentence = fingerprintSentence(fingerprintOf(rating({ story: 10, imagery: 5 }), norms, weightOf));
    expect(sentence).toBe('Stands out for Story above your usual, and Imagery below your usual.');
  });

  it('the closed row gets a few words: same side joined, opposite sides split, or right on your usual', () => {
    const brief = (over) => fingerprintBrief(fingerprintOf(rating(over), norms, weightOf));
    expect(brief({ story: 10 })).toBe('Story above your usual');
    expect(brief({ story: 10, love: 10 })).toMatch(/^(Love and Story|Story and Love) above your usual$/);
    expect(brief({ story: 10, imagery: 0 })).toMatch(/^(Story above, Imagery below|Imagery below, Story above) your usual$/);
    expect(fingerprintBrief(fingerprintOf({ ...rating() }, criterionNorms([{ ratings: [rating()] }]), weightOf))).toBe('Right on your usual');
  });

  it('says so when a rating sits on the norm everywhere', () => {
    expect(fingerprintSentence(fingerprintOf(rating(), norms, weightOf))).toBe('Rated right on your usual everywhere.');
  });
});

describe('closest fingerprints', () => {
  const norms = criterionNorms(library);

  it('finds the films that departed from the norm the same way, never the film itself', () => {
    const prints = libraryFingerprints(library, norms, WEIGHTS);
    const mine = fingerprintOf(rating({ imagery: 9, story: 5 }), norms, weightOf);
    const closest = closestFingerprints(mine, prints, { excludeId: 3, limit: 2 });
    expect(closest.map((c) => c.id)).toEqual([2, 1]);
    const withSelf = closestFingerprints(mine, prints, { limit: 1 });
    expect(withSelf[0].id).toBe(3);
  });

  it('leaves out Letterboxd imports', () => {
    const prints = libraryFingerprints(library, norms, WEIGHTS);
    expect(prints.map((p) => p.id)).not.toContain(5);
  });

  it('works out every film\'s print once per library', () => {
    expect(libraryFingerprints(library, norms, WEIGHTS)).toBe(libraryFingerprints(library, norms, WEIGHTS));
  });
});

// Found 2026-11-29 on the real library: 95 films carry a tiebreak tweak of more
// than a point on Overall (as far as -7), and the print read it as the rating.
describe('the tiebreak tweak stays out of the print', () => {
  it('reads Overall as given, whatever the tweak', () => {
    const entries = [rating({ overall: 5 }), rating({ overall: 7 }), rating({ overall: 9 })].map((r) => ({ ratings: [r] }));
    const norms = criterionNorms(entries);
    const plain = fingerprintOf(rating({ overall: 9 }), norms, weightOf).find((r) => r.key === 'overall');
    const tweaked = fingerprintOf(rating({ overall: 9, tweakValue: -6.9 }), norms, weightOf).find((r) => r.key === 'overall');
    expect(tweaked.value).toBe(9);
    expect(tweaked.z).toBeCloseTo(plain.z, 6);
    expect(tweaked.z).toBeGreaterThan(0);
  });
  it('keeps tweaks out of your usual Overall too', () => {
    const entries = [rating({ overall: 8, tweakValue: -7 }), rating({ overall: 8 })].map((r) => ({ ratings: [r] }));
    expect(criterionNorms(entries).overall.mean).toBe(8);
  });
});
