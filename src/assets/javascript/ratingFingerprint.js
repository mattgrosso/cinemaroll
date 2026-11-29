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
export const FINGERPRINT_CRITERIA = [
  { key: 'love', label: 'Love' },
  { key: 'overall', label: 'Overall' },
  { key: 'stickiness', label: 'Stickiness' },
  { key: 'story', label: 'Story' },
  { key: 'direction', label: 'Direction' },
  { key: 'imagery', label: 'Imagery' },
  { key: 'performance', label: 'Performance' },
  { key: 'soundtrack', label: 'Soundtrack' }
];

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

const valueOf = (rating, key) => {
  const value = criterionValue(rating, key);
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
// A whorl in a 200×200 box: eight closed ridges, Love outermost. Each ridge's
// radius moves out (above your norm) or in (below) by its z; the whole print
// shares one wobble built from all eight z's, so no two films' prints wobble
// alike; each ridge has a small break, as real ridges do, placed by its z.

export const VIEW = 200;
const CENTER = VIEW / 2;
const OUTER = 86;
const INNER = 18;
const STEPS = 96;

const ridgeSpacing = (OUTER - INNER) / (FINGERPRINT_CRITERIA.length - 1);

export const ridgeRadius = (index, z, wobble = 0) => {
  const base = OUTER - index * ridgeSpacing;
  return base + z * ridgeSpacing * 0.22 + wobble * (base / OUTER);
};

const wobbleAt = (print, theta) => {
  let w = 0;
  print.forEach((ridge, j) => {
    w += ridge.z * Math.cos((j + 2) * theta + j * 0.9);
  });
  return (w / print.length) * ridgeSpacing * 0.55;
};

const fmt = (n) => n.toFixed(1);

/**
 * SVG path data per ridge: [{ key, d, strokeWidth, up, strength }].
 * `up` says whether the ridge sits above your norm (drawn bright).
 */
export const fingerprintPaths = (print) => {
  if (!print) return [];
  const maxWeight = Math.max(...print.map((r) => r.weight), 0.0001);
  return print.map((ridge, index) => {
    // The break: a slice about 20° wide, its angle set by the ridge's z.
    const gapCentre = (index * 2.4 + ridge.z * 1.3) % (Math.PI * 2);
    const gapHalf = 0.17;
    const start = gapCentre + gapHalf;
    const sweep = Math.PI * 2 - gapHalf * 2;
    const points = [];
    for (let s = 0; s <= STEPS; s++) {
      const theta = start + (sweep * s) / STEPS;
      const r = ridgeRadius(index, ridge.z, wobbleAt(print, theta));
      points.push(`${fmt(CENTER + r * Math.cos(theta))},${fmt(CENTER + r * Math.sin(theta))}`);
    }
    return {
      key: ridge.key,
      label: ridge.label,
      d: `M${points.join('L')}`,
      strokeWidth: Number((1.2 + 3.6 * (ridge.weight / maxWeight)).toFixed(2)),
      up: ridge.z > 0,
      strength: Math.min(1, Math.abs(ridge.z) / Z_LIMIT)
    };
  });
};
