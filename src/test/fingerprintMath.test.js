import { describe, it, expect } from 'vitest';
import {
  criterionNorms,
  fingerprintOf,
  fingerprintPaths,
  fingerprintRows,
  fingerprintSentence,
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
    expect(fingerprintPaths(a).map((p) => p.d)).not.toEqual(fingerprintPaths(b).map((p) => p.d));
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

describe('the drawing', () => {
  const norms = criterionNorms(library);

  it('draws eight ridges, Love outermost and thickest, Soundtrack thinnest', () => {
    const paths = fingerprintPaths(fingerprintOf(rating(), norms, weightOf));
    expect(paths.map((p) => p.key)).toEqual(FINGERPRINT_CRITERIA.map((c) => c.key));
    expect(paths[0].key).toBe('love');
    const widths = Object.fromEntries(paths.map((p) => [p.key, p.strokeWidth]));
    expect(widths.love).toBe(Math.max(...Object.values(widths)));
    expect(widths.soundtrack).toBe(Math.min(...Object.values(widths)));
  });

  it('a ridge above the norm is drawn bright, below dim', () => {
    const paths = fingerprintPaths(fingerprintOf(rating({ story: 10, imagery: 4 }), norms, weightOf));
    expect(paths.find((p) => p.key === 'story').up).toBe(true);
    expect(paths.find((p) => p.key === 'imagery').up).toBe(false);
  });

  it('changing one criterion changes the print', () => {
    const before = fingerprintPaths(fingerprintOf(rating(), norms, weightOf));
    const after = fingerprintPaths(fingerprintOf(rating({ imagery: 9 }), norms, weightOf));
    expect(after.find((p) => p.key === 'imagery').d).not.toBe(before.find((p) => p.key === 'imagery').d);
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
