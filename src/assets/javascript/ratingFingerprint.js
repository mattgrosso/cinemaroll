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

// Heaviest weight first, like the score: the meter's columns run left to right
// in this order. Each criterion also owns a colour. Report 2026-11-29: "the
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

/** Your usual, once per library array (every fingerprint on a page shares it). */
export const libraryNorms = memoByIdentity((entries) => criterionNorms(entries));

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

/**
 * The closed row's few words: what stood out, short enough for one line
 * beside the small meter. "Story and Love above your usual", "Story above,
 * Imagery below your usual", "Right on your usual".
 */
export const fingerprintBrief = (print) => {
  if (!print) return '';
  const strongest = [...print]
    .filter((r) => Math.abs(r.pull) >= 0.005)
    .sort((a, b) => Math.abs(b.pull) - Math.abs(a.pull))
    .slice(0, 2);
  if (!strongest.length) return 'Right on your usual';
  const side = (r) => (r.diff > 0 ? 'above' : 'below');
  const [a, b] = strongest;
  if (!b) return `${a.label} ${side(a)} your usual`;
  return side(a) === side(b)
    ? `${a.label} and ${b.label} ${side(a)} your usual`
    : `${a.label} ${side(a)}, ${b.label} ${side(b)} your usual`;
};

// ---- The drawing ---------------------------------------------------------
//
// A level meter (Matt, 2026-11-29, after seven mock-ups on his own films: "my
// favorite of all of those is the equalizer"). The rings it replaces drew every
// film as the same target. One column per criterion in FINGERPRINT_CRITERIA's
// order, as wide as the criterion's weight; blocks light upward from the centre
// line when you rated it above your usual and downward when below.
//
// EVERY slot is always drawn, unlit ones in grey ("ghost blocks in gray"). His
// worry with the bare meter: "movies that are all good or all bad just kind of
// look like they're misaligned to the layout". The ghosts give every film the
// same frame, so only the lit part moves.

/** Blocks each side of the centre line; a full column is Z_LIMIT away from your usual. */
export const METER_LEVELS = 5;

const METER_WIDTH = 196;
const COLUMN_GAP = 4;
const BLOCK_HEIGHT = 9;
const BLOCK_GAP = 3;
const LINE_CLEARANCE = 3;
const METER_HALF = LINE_CLEARANCE + METER_LEVELS * (BLOCK_HEIGHT + BLOCK_GAP);
const METER_PAD = 4;

/** How many blocks a ridge lights: 0 on your usual, METER_LEVELS at the limit. */
export const litBlocks = (z) => Math.min(METER_LEVELS, Math.round((Math.abs(z) / Z_LIMIT) * METER_LEVELS));

/**
 * The meter for a print:
 * { width, height, mid, blocks: [{ key, x, y, width, height, on, up, color }] }.
 * 8 columns × 2 sides × METER_LEVELS blocks, always; `on` marks the lit ones
 * and `up` the side of the line a block sits on.
 */
export const fingerprintMeter = (print) => {
  if (!print) return null;
  const maxWeight = Math.max(...print.map((r) => r.weight), 0.0001);
  const raw = print.map((r) => 6 + 26 * (r.weight / maxWeight));
  const scale = (METER_WIDTH - COLUMN_GAP * (print.length - 1)) / raw.reduce((a, b) => a + b, 0);
  const mid = METER_PAD + METER_HALF;
  const blocks = [];
  let x = 0;
  print.forEach((ridge, index) => {
    const width = raw[index] * scale;
    const lit = litBlocks(ridge.z);
    const above = ridge.z >= 0;
    for (const up of [true, false]) {
      for (let level = 0; level < METER_LEVELS; level++) {
        const offset = LINE_CLEARANCE + level * (BLOCK_HEIGHT + BLOCK_GAP);
        blocks.push({
          key: ridge.key,
          x: round1(x),
          y: round1(up ? mid - offset - BLOCK_HEIGHT : mid + offset),
          width: round1(width),
          height: BLOCK_HEIGHT,
          on: up === above && level < lit,
          up,
          color: colorOf(ridge.key)
        });
      }
    }
    x += width + COLUMN_GAP;
  });
  return { width: METER_WIDTH, height: (METER_PAD + METER_HALF) * 2, mid, blocks };
};
