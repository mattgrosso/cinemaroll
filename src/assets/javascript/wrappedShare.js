// Share a Wrapped card as a picture (2026-12-07, a Workbench idea Matt took:
// "Wrapped is a December thing people pass around"). One card becomes a
// phone-shaped image: the card's own words, photo and posters on its tone,
// a small "Cinema Roll · <year> Wrapped" line at the foot, and none of the
// deck's controls (no X, no progress bar, no Share button).
//
// Everything here is pure: wrapping and placement take a `measure(text, font)`
// so tests can run without a canvas. WrappedDeck.vue does the drawing,
// loading posters with crossOrigin (as LibraryPoster does), and the sharing.

// The size of a phone story: 9:16.
export const SHARE_WIDTH = 1080;
export const SHARE_HEIGHT = 1920;

const PAD_X = 96;
const TEXT_WIDTH = SHARE_WIDTH - PAD_X * 2;
const FOOTER_BAND = 220; // room kept at the foot for the wordmark
const TOP_MIN = 120;
const POSTER_GAP = 32;

const FONT_FAMILY = '"Roboto Condensed", -apple-system, system-ui, sans-serif';
export const font = (weight, size) => `${weight} ${size}px ${FONT_FAMILY}`;

// The deck's six tones (WrappedDeck.vue's .wrapped-tone-N), kept in step by
// wrappedShare.test.js, so the picture is the card you were looking at.
export const TONE_STOPS = [
  ['#1f1147', '#43296b', '#7b3f6b'],
  ['#0b2a3d', '#124e5e', '#1e6e63'],
  ['#3a0f1f', '#6b1f37', '#8a3b2a'],
  ['#12204a', '#203a7a', '#3a2f7a'],
  ['#1f2a10', '#3b4d17', '#5b5a1a'],
  ['#2a1440', '#5a1f5a', '#7a2a45']
];

export const toneStops = (index) => TONE_STOPS[((index % TONE_STOPS.length) + TONE_STOPS.length) % TONE_STOPS.length];

/**
 * Greedy word wrap to `maxWidth`. A single word wider than the line (a long
 * title as the big number) is broken by characters rather than overflowing.
 */
export function wrapLines (text, maxWidth, measure, fontSpec) {
  const words = String(text ?? '').trim().split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  const pushLongWord = (word) => {
    let piece = '';
    for (const char of word) {
      if (piece && measure(piece + char, fontSpec) > maxWidth) {
        lines.push(piece);
        piece = char;
      } else {
        piece += char;
      }
    }
    return piece;
  };
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (measure(candidate, fontSpec) <= maxWidth) {
      line = candidate;
      continue;
    }
    if (line) lines.push(line);
    line = measure(word, fontSpec) > maxWidth ? pushLongWord(word) : word;
  }
  if (line) lines.push(line);
  return lines;
}

// Up to three posters side by side; one alone is drawn large.
export function posterBoxes (count) {
  if (!count) return { width: 0, height: 0, gap: 0 };
  if (count === 1) return { width: 440, height: 660, gap: 0 };
  const width = Math.min(300, Math.floor((TEXT_WIDTH - POSTER_GAP * (count - 1)) / count));
  return { width, height: Math.round(width * 1.5), gap: POSTER_GAP };
}

export const shareFooter = (year) => `Cinema Roll · ${year} Wrapped`;

/**
 * Where everything on the picture goes. Returns
 * { width, height, tone, ops } where each op is one of
 *   { type: 'text', text, x, y, font, color, align, size }   (y = top of line)
 *   { type: 'photo', path, x, y, size }                      (circle)
 *   { type: 'poster', path, title, x, y, width, height }
 * The content block is centred in the space above the footer.
 */
export function layoutWrappedShare (card, { year, tone = 0, measure } = {}) {
  const ops = [];
  let y = 0;
  const center = SHARE_WIDTH / 2;

  const addText = (text, weight, size, color, lineHeight, maxWidth = TEXT_WIDTH) => {
    const spec = font(weight, size);
    const lines = wrapLines(text, maxWidth, measure, spec);
    lines.forEach((line, i) => {
      ops.push({ type: 'text', text: line, x: center, y: y + i * Math.round(size * lineHeight), font: spec, color, align: 'center', size });
    });
    y += lines.length ? (lines.length - 1) * Math.round(size * lineHeight) + size : 0;
    return lines.length;
  };

  if (card?.kicker) {
    addText(String(card.kicker).toUpperCase(), 700, 36, '#efe6ff', 1.3);
    y += 48;
  }
  if (card?.photo) {
    const size = 360;
    ops.push({ type: 'photo', path: card.photo, x: center - size / 2, y, size });
    y += size + 48;
  }
  if (card?.big) {
    const big = String(card.big);
    const size = big.length > 12 ? 128 : 190;
    addText(big, 800, size, card.color || '#ffc107', 1.05);
    y += 32;
  }
  if (card?.headline) {
    addText(card.headline, 700, 64, '#ffffff', 1.3, 900);
  }
  const posters = (card?.posters || []).slice(0, 3);
  if (posters.length) {
    y += 64;
    const box = posterBoxes(posters.length);
    const rowWidth = box.width * posters.length + box.gap * (posters.length - 1);
    let x = center - rowWidth / 2;
    posters.forEach((movie) => {
      ops.push({ type: 'poster', path: movie?.poster_path || null, title: movie?.title || '', x, y, width: box.width, height: box.height });
      x += box.width + box.gap;
    });
    y += box.height;
  }
  if (card?.detail) {
    y += 56;
    addText(card.detail, 400, 44, '#eeeeee', 1.45, 860);
  }

  // Centre the block in the space above the footer band.
  const room = SHARE_HEIGHT - FOOTER_BAND;
  const shift = Math.max(TOP_MIN, Math.round((room - y) / 2));
  ops.forEach((op) => { op.y += shift; });

  ops.push({ type: 'text', text: shareFooter(year), x: center, y: SHARE_HEIGHT - 130, font: font(700, 36), color: '#dddddd', align: 'center', size: 36 });

  return { width: SHARE_WIDTH, height: SHARE_HEIGHT, tone: toneStops(tone), ops };
}

// "cinemaroll-2026-wrapped-best.png"
export const shareFileName = (card, year) =>
  `cinemaroll-${year}-wrapped-${String(card?.key || 'card').replace(/[^a-z0-9-]+/gi, '-').toLowerCase()}.png`;
