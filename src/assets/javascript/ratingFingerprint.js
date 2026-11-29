// A rating's fingerprint: what sets one viewing apart from how you usually rate.
//
// Matt, 2026-11-29: "if you think of each of the categories, kind of like a
// fingerprint for that movie, and even the adjustment for stickiness could be
// part of that fingerprint somehow." The radar of RAW scores was tried in July
// 2026 and pulled (docs/history/awards.md): nearly every good film scores 7-9
// across the board, so every good film drew the same fat octagon. A print
// worth looking at is the DIFFERENCE from your own norm, one criterion at a
// time, so a film that's all story and no imagery looks nothing like a
// gorgeous film with a thin plot even when both total 8.4.
//
// Pure and store-free: the caller passes the library (already through
// withoutShorts) and the score's weights. `criterionValue` is the score's own
// reading of each criterion, so an unset Stickiness counts as 1 here exactly
// as it does in the score, and Stickiness stays on its 0-5 scale - its
// weight's "÷2" is part of the print for free.

import { criterionValue } from './ratingMath.js';
import { memoByIdentity } from '../../utils/memoByIdentity.js';

// Outermost ridge first: heaviest weight on the outside, like the score.
// Each criterion also owns a slice of the circle (its compass point, Love at
// the top, then clockwise in this order) and a colour. Report 2026-11-29: "the
// squiggles seem just totally arbitrary ... it would be neat if ... it had
// significance", and "lean into color a little bit more". Every colour is at
// least 3:1 against the dark panel even at the faded (below-your-usual) 60%.
export const FINGERPRINT_CRITERIA = [
  { key: 'love', label: 'Love', color: '#ff8597' },
  { key: 'overall', label: 'Overall', color: '#ffd166' },
  { key: 'stickiness', label: 'Stickiness', color: '#c4a3ff' },
  { key: 'story', label: 'Story', color: '#7cc0ff' },
  { key: 'direction', label: 'Direction', color: '#4dd9c0' },
  { key: 'imagery', label: 'Imagery', color: '#a5e86b' },
  { key: 'performance', label: 'Performance', color: '#ff9be3' },
  { key: 'soundtrack', label: 'Soundtrack', color: '#ffaa66' }
];

const colorOf = (key) => FINGERPRINT_CRITERIA.find((c) => c.key === key)?.color || '#ccc';

// How far from the norm a ridge may travel, in standard deviations.
export const Z_LIMIT = 2;

// A Letterboxd import scores every criterion the same (the stars doubled), so
// it has no shape to compare - kept out of the norms and the neighbours.
export const isImportedRating = (rating) =>
  Boolean(rating && (rating.letterboxdStars != null || rating.letterboxdUnrated));

/** The most recently dated rating of an entry (GetRating's rule, without the store). */
export const latestRating = (entry) => {
  const ratings = entry?.ratings;
  if (!Array.isArray(ratings) || !ratings.length) return null;
  let latest = ratings[0];
  for (const rating of ratings) {
    if (!latest?.date) latest = rating;
    else if (rating?.date && new Date(rating.date).getTime() > new Date(latest.date).getTime()) latest = rating;
  }
  return latest || null;
};

// Overall is read WITHOUT the tiebreak tweak. The tweak rides on Overall in the
// score to order near-ties, and after years of re-ranking it reaches -7 on some
// films (The Silence of the Lambs: Overall 9, tweak -6.9), which drew a film
// rated 9 as far below your usual Overall. The print is about what you gave.
const valueOf = (rating, key) => {
  const value = key === 'overall' ? parseFloat(rating.overall) : criterionValue(rating, key);
  return Number.isFinite(value) ? value : null;
};

/**
 * Per criterion, the library's mean and spread over each film's latest
 * (non-imported) rating: { love: { mean, sd, count }, ... }.
 */
export const criterionNorms = (entries) => {
  const sums = {};
  for (const { key } of FINGERPRINT_CRITERIA) sums[key] = { n: 0, sum: 0, sq: 0 };
  for (const entry of entries || []) {
    const rating = latestRating(entry);
    if (!rating || isImportedRating(rating)) continue;
    for (const { key } of FINGERPRINT_CRITERIA) {
      const value = valueOf(rating, key);
      if (value == null) continue;
      const s = sums[key];
      s.n += 1;
      s.sum += value;
      s.sq += value * value;
    }
  }
  const norms = {};
  for (const { key } of FINGERPRINT_CRITERIA) {
    const { n, sum, sq } = sums[key];
    const mean = n ? sum / n : 0;
    const variance = n ? Math.max(0, sq / n - mean * mean) : 0;
    norms[key] = { mean, sd: Math.sqrt(variance), count: n };
  }
  return norms;
};

/**
 * One rating's print. Each ridge carries:
 *  - value / mean: the score given and your usual for that criterion
 *  - diff: value − mean, on the criterion's own scale
 *  - z: diff in standard deviations, clamped to ±Z_LIMIT (the drawing's bulge)
 *  - pull: weight × diff ÷ 10, how many points of the final score this
 *    criterion's departure from your norm is worth (Stickiness's 0-5 scale
 *    makes its pull half of an equal-weight 0-10 criterion's, as in the score)
 *  - weight: for the ridge's thickness
 */
export const fingerprintOf = (rating, norms, weightOf) => {
  if (!rating || !norms) return null;
  return FINGERPRINT_CRITERIA.map(({ key, label }) => {
    const value = valueOf(rating, key);
    const { mean, sd } = norms[key] || { mean: 0, sd: 0 };
    const weight = Number(weightOf(key)) || 0;
    const diff = value == null ? 0 : value - mean;
    const rawZ = sd > 0 ? diff / sd : 0;
    const z = Math.max(-Z_LIMIT, Math.min(Z_LIMIT, rawZ));
    return { key, label, value, mean, diff, z, weight, pull: (weight * diff) / 10 };
  });
};

// Distance between two prints: the bulges compared ridge by ridge, each
// weighted by its share of the score, so Love matters most and Soundtrack least.
export const fingerprintDistance = (a, b) => {
  let total = 0;
  for (let i = 0; i < a.length; i++) {
    const d = a[i].z - b[i].z;
    total += a[i].weight * d * d;
  }
  return Math.sqrt(total);
};

/** Every film's latest-rating print, once per library. */
export const libraryFingerprints = memoByIdentity((entries, norms, weights) => {
  const weightOf = (key) => weights?.find((w) => w.name === key)?.weight ?? 0;
  const prints = [];
  for (const entry of entries || []) {
    const rating = latestRating(entry);
    if (!rating || isImportedRating(rating)) continue;
    const id = entry?.movie?.id;
    if (id == null) continue;
    prints.push({ entry, id, print: fingerprintOf(rating, norms, weightOf) });
  }
  return prints;
});

/** The `limit` films whose prints are nearest to `print`, never `excludeId`. */
export const closestFingerprints = (print, prints, { excludeId, limit = 4 } = {}) => {
  if (!print || !Array.isArray(prints)) return [];
  return prints
    .filter((p) => String(p.id) !== String(excludeId))
    .map((p) => ({ ...p, distance: fingerprintDistance(print, p.print) }))
    .sort((a, b) => a.distance - b.distance)
    .slice(0, limit);
};

const round1 = (n) => Math.round(n * 10) / 10;
const signed = (n, digits) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(digits)}`;

/**
 * The plain-words breakdown, biggest pull first:
 * "Story", "9", "1.4 above your usual 7.6", "+0.18".
 */
export const fingerprintRows = (print) => {
  if (!print) return [];
  return [...print]
    .sort((a, b) => Math.abs(b.pull) - Math.abs(a.pull))
    .map((ridge) => {
      const gap = round1(ridge.diff);
      const usual = round1(ridge.mean);
      let words;
      if (gap > 0) words = `${gap} above your usual ${usual}`;
      else if (gap < 0) words = `${Math.abs(gap)} below your usual ${usual}`;
      else words = `right on your usual ${usual}`;
      return {
        key: ridge.key,
        label: ridge.label,
        color: colorOf(ridge.key),
        value: ridge.value,
        words,
        pull: signed(ridge.pull, 2),
        direction: gap > 0 ? 'up' : gap < 0 ? 'down' : 'even'
      };
    });
};

/** One sentence for the print's label: the two ridges that move it most. */
export const fingerprintSentence = (print) => {
  if (!print) return '';
  const strongest = [...print]
    .filter((r) => Math.abs(r.pull) >= 0.005)
    .sort((a, b) => Math.abs(b.pull) - Math.abs(a.pull))
    .slice(0, 2);
  if (!strongest.length) return 'Rated right on your usual everywhere.';
  const phrase = (r) => `${r.label} ${r.diff > 0 ? 'above' : 'below'} your usual`;
  return strongest.length === 1
    ? `Stands out for ${phrase(strongest[0])}.`
    : `Stands out for ${phrase(strongest[0])}, and ${phrase(strongest[1])}.`;
};

// ---- The drawing ---------------------------------------------------------
// A whorl in a 200×200 box: eight closed ridges, Love outermost. Nothing in it
// is decoration (until 2026-11-29 the wobble was a made-up mix of waves):
//  - each criterion owns a slice of the circle (`criterionAngle`), Love at the
//    top and clockwise in FINGERPRINT_CRITERIA's order;
//  - the whole print LEANS toward the slices rated above your usual and dents
//    in at the ones below (`leanAt`), so a story-heavy film bulges at Story;
//  - each ridge moves out (above your norm) or in (below) by its z, most
//    strongly in its own slice;
//  - each ridge's break sits in its own slice, a marker of where it points.

export const VIEW = 200;
const CENTER = VIEW / 2;
const OUTER = 76;
const INNER = 18;
const STEPS = 120;
// The coloured dot outside the print marking each criterion's slice.
export const MARK_RADIUS = 95;

const ridgeSpacing = (OUTER - INNER) / (FINGERPRINT_CRITERIA.length - 1);

/** The compass point (radians, SVG coordinates) of criterion `index`'s slice. */
export const criterionAngle = (index) => -Math.PI / 2 + (index * Math.PI * 2) / FINGERPRINT_CRITERIA.length;

// How much a criterion at angular distance `delta` shapes the line: 1 in its
// own slice, about half at the neighbouring slices, nothing on the far side.
const slice = (delta) => ((1 + Math.cos(delta)) / 2) ** 4;
// The most the slices can add up to at any angle, so the lean stays in scale.
const SLICE_TOTAL = FINGERPRINT_CRITERIA.reduce((sum, _, j) => sum + slice(criterionAngle(j) - criterionAngle(0)), 0);

/** The print's lean at angle `theta`: −Z_LIMIT..Z_LIMIT, from the slices near it. */
export const leanAt = (print, theta) => {
  let lean = 0;
  print.forEach((ridge, j) => {
    lean += ridge.z * slice(theta - criterionAngle(j));
  });
  return lean / SLICE_TOTAL;
};

/** A ridge's radius at `theta`: its lane, its own z (strongest in its slice) and the shared lean. */
export const ridgeRadius = (index, z, theta, lean = 0) => {
  const base = OUTER - index * ridgeSpacing;
  const own = z * ridgeSpacing * (0.08 + 0.14 * slice(theta - criterionAngle(index)));
  return base + own + lean * ridgeSpacing * 0.55 * (base / OUTER);
};

const fmt = (n) => n.toFixed(1);

/**
 * SVG path data per ridge:
 * [{ key, label, color, d, strokeWidth, up, strength, mark: { x, y } }].
 * `up` says whether the ridge sits above your norm (drawn bright, else faded);
 * `mark` is where its slice's coloured dot goes, outside the print.
 */
export const fingerprintPaths = (print) => {
  if (!print) return [];
  const maxWeight = Math.max(...print.map((r) => r.weight), 0.0001);
  return print.map((ridge, index) => {
    const home = criterionAngle(index);
    // The break: a slice about 20° wide, centred on the ridge's own compass point.
    const gapHalf = 0.17;
    const start = home + gapHalf;
    const sweep = Math.PI * 2 - gapHalf * 2;
    const points = [];
    for (let s = 0; s <= STEPS; s++) {
      const theta = start + (sweep * s) / STEPS;
      const r = ridgeRadius(index, ridge.z, theta, leanAt(print, theta));
      points.push(`${fmt(CENTER + r * Math.cos(theta))},${fmt(CENTER + r * Math.sin(theta))}`);
    }
    return {
      key: ridge.key,
      label: ridge.label,
      color: colorOf(ridge.key),
      d: `M${points.join('L')}`,
      strokeWidth: Number((1.2 + 3.6 * (ridge.weight / maxWeight)).toFixed(2)),
      up: ridge.z > 0,
      strength: Math.min(1, Math.abs(ridge.z) / Z_LIMIT),
      mark: {
        x: Number(fmt(CENTER + MARK_RADIUS * Math.cos(home))),
        y: Number(fmt(CENTER + MARK_RADIUS * Math.sin(home)))
      }
    };
  });
};
