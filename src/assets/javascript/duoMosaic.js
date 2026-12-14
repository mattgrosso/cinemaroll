// The poster wall on the iPhone Duo (2026-12-09). Matt, first: "when there's
// this many posters, when it's open, it just looks like a boring grid of
// images. I want something cooler." Then, on the first try (sizes by
// position): "we should have that size difference mean something … movies
// that are rated higher get larger posters, and movies that are rated lower
// get smaller posters. And then we still match to a grid."
//
// So a film's SCORE picks its poster's size, and the wall is packed onto a
// grid of equal cells (six across when the phone is open, four when folded):
//
//   9.0 and up   the biggest tile (half the width open, full width folded)
//   7.5 and up   a 2x2 tile
//   below, or unrated   one cell
//
// Films keep their order: each goes into the lowest free spot, leftmost
// first. A tile that doesn't fit the gap in front of it is shrunk to fit
// rather than leaving a hole, so now and then a high score gets a smaller
// poster than it earned; nothing ever gets a bigger one.

export const WALLS = {
  open: { cols: 6, top: 3 },
  folded: { cols: 4, top: 4 }
};

// 2026-12-12: the wall is every screen's Home now, not only the Duo's (Matt:
// "a lot of the lessons we've learned from the duo could be applied certainly
// to the iPad … and then … to larger screens"). A wide wall gets more cells
// across, each about as wide as the open Duo's, so a poster is never the size
// of a door: six up to an iPad held upright, eight on one held sideways, and
// on up with the window. `width` is the wall's own width in points.
export const CELL_WIDTH = 150;
export const MAX_COLS = 14;
export function wallCols (mode, width = 0) {
  const { cols } = WALLS[mode] || WALLS.open;
  if (mode !== 'open' || !(width > 0)) return cols;
  return Math.max(cols, Math.min(MAX_COLS, Math.round(width / CELL_WIDTH)));
}

// Home's notice as a pane IN the wall (Matt, 2026-12-10: the strip across the
// top "looks bad … maybe it could be like a pane that fits into the grid in the
// top right … and the posters flow around it. Then we could also have different
// size boxes based on what the alert needs"). The pane takes whole cells at the
// top right, and the posters are packed around it. Home starts a notice at
// the smallest and steps up while its words and buttons don't fit.
// Folded too (the same evening: "on the closed duo, the notification banner is
// still just at the top and it doesn't look good. Let's also do the incorporated
// into the grid concept"): four narrow cells across, so the pane starts two wide
// and two tall.
export const PANES = {
  open: [
    { cols: 2, rows: 1 },
    { cols: 3, rows: 1 },
    { cols: 3, rows: 2 },
    { cols: 4, rows: 2 },
    { cols: 4, rows: 3 },
    { cols: 6, rows: 3 },
    // Open and held upright the wall is only six cells across, so 6x3 is
    // about 430 points tall, and the stickiness form (poster, words, score,
    // menu, buttons) is taller: its buttons sat under the posters (Matt,
    // 2026-12-14: "not the right size on my vertical open duo because it is
    // hiding its button"). Taller sizes for that; a wide wall never needs them.
    { cols: 6, rows: 4 },
    { cols: 6, rows: 5 }
  ],
  folded: [
    { cols: 2, rows: 2 },
    { cols: 3, rows: 2 },
    { cols: 4, rows: 2 },
    { cols: 4, rows: 3 },
    { cols: 4, rows: 4 }
  ]
};

// A notice opened into its working form (the tiebreak's two posters, a
// stickiness score) starts further up the sizes: the pane is sized to what
// is IN it now, not to the one-line card it was (Matt, 2026-12-11: "The
// tiebreak box isn't big enough to do the tiebreak … you may have set the
// sizes for these alert boxes based on their smallest content").
export const PANE_FORM_START = { open: 2, folded: 2 };

// The stickiness form is the tall one (a poster, the words, the score, the
// buttons): it has always ended at the tallest size, so it starts there.
// Starting at the tiebreak's size meant it opened cut off, sat like that for
// half a second, and grew again (Matt, 2026-12-11: "this is what a stickiness
// modal looks like when it opens on the closed iPhone Duo").
const TALL_FORMS = { stickiness: { open: 4, folded: 4 } };

/** The size a chore's opened form starts at: an index into PANES[mode]. */
export function paneFormStart (mode, notice) {
  const sizes = PANES[mode] || PANES.open;
  const start = TALL_FORMS[notice]?.[mode] ?? PANE_FORM_START[mode] ?? 0;
  return Math.min(start, sizes.length - 1);
}

// The pane's box in points, for a wall `width` wide.
export function paneBox (pane, width, mode = 'open', cols = wallCols(mode)) {
  const cell = (width - (cols - 1) * WALL_LINE) / cols;
  const across = Math.min(pane.cols, cols);
  return {
    width: across * cell + (across - 1) * WALL_LINE,
    height: pane.rows * cell * 1.5 + (pane.rows - 1) * WALL_LINE
  };
}

export const TOP_SCORE = 9;
export const BIG_SCORE = 7.5;

// How far above the lowest free spot a tile may sit to keep its full size.
// Past this the gap below would wait too long for small posters to fill it.
const REACH = 2;

export function wantedSize (score, mode) {
  const n = parseFloat(score);
  if (!(n >= BIG_SCORE)) return 1;
  return n >= TOP_SCORE ? (WALLS[mode] || WALLS.open).top : 2;
}

// scores: one per film, in display order. Returns one { col, row, span } per
// film (1-based, for grid-column / grid-row). `complete` says the whole list
// is here (nothing more will load): on a long wall the last row's worth of
// films are then laid as single cells so the bottom edge comes out nearly level.
// `reserve` ({ cols, rows }) keeps that many cells free at the top right
// (Home's notice pane); the films flow around it.
export function mosaicLayout (scores, mode, complete = true, fitRows = 0, reserve = null, cols = wallCols(mode)) {
  const earned = scores.map((score) => wantedSize(score, mode));
  const base = place(earned, cols, complete, reserve);
  if (!complete || !(fitRows > 0) || wallHeight(base) >= fitRows) return base;
  let best = base;
  for (let grow = 1; grow < cols; grow++) {
    // Never taller than the screen: on a short wide page (an iPad on its
    // side holds two rows) a poster grown to three rows ran off the bottom.
    const asked = earned.map((size) => Math.max(size, Math.min(cols, fitRows, size + grow)));
    const wall = place(asked, cols, false, reserve);
    if (wall.some((tile, i) => tile.span < asked[i])) break;
    if (wallHeight(wall) > fitRows) break;
    best = wall;
    if (asked.every((size) => size === cols)) break;
  }
  return best;
}

// How many rows a laid-out wall runs to.
export function wallHeight (wall) {
  return wall.reduce((most, tile) => Math.max(most, tile.row + tile.span - 1), 0);
}

// How many rows of the wall a screen holds: the wall's width sets the row
// height (cells are 2:3 posters, a 4px line between), and a tile may run a
// little past the bottom (under half a row) rather than leave a band empty.
export const WALL_LINE = 4;
export function screenRows ({ width, height, mode, cols = wallCols(mode) }) {
  if (!(width > 0) || !(height > 0)) return 0;
  const row = (width - (cols - 1) * WALL_LINE) / cols * 1.5;
  return Math.max(1, Math.floor((height + WALL_LINE) / (row + WALL_LINE) + 0.4));
}

function place (sizes, cols, complete, reserve = null) {
  const heights = Array(cols).fill(0);
  if (reserve) for (let c = Math.max(0, cols - reserve.cols); c < cols; c++) heights[c] = reserve.rows;
  const out = [];
  // Only a long wall is levelled. A short list (one group of a search, say
  // the twenty films someone directed) is ALL "last rows", and levelling it
  // would flatten every poster to the smallest size.
  const levelFrom = complete && sizes.length > cols * 8 ? sizes.length - cols : Infinity;
  sizes.forEach((size, index) => {
    let span = index >= levelFrom ? 1 : size;
    const lowest = Math.min(...heights);
    // A flat stretch wide enough, as low as possible and then leftmost.
    const flatAt = (wide) => {
      let found = -1;
      for (let c = 0; c + wide <= cols; c++) {
        const h = heights[c];
        if (h > lowest + REACH) continue;
        let flat = true;
        for (let d = 1; d < wide; d++) if (heights[c + d] !== h) { flat = false; break; }
        if (flat && (found < 0 || h < heights[found])) found = c;
      }
      return found;
    };
    let at = flatAt(span);
    // A top score with no room for the biggest tile takes the 2x2 before
    // being shrunk into whatever gap is in front of it. Moulin Rouge at 9.02
    // came fourth in a row of four on the folded Duo, where the only gap was
    // one cell, and got the smallest poster on the screen (Matt, 2026-12-14:
    // "a really highly rated movie, but its poster is small here").
    if (at < 0 && span > 2) {
      at = flatAt(2);
      if (at >= 0) span = 2;
    }
    if (at < 0) {
      // No room at full size: fill the lowest gap, as wide as it allows.
      at = heights.indexOf(lowest);
      let gap = 1;
      while (at + gap < cols && heights[at + gap] === lowest) gap++;
      span = Math.min(span, gap);
    }
    out.push({ col: at + 1, row: heights[at] + 1, span });
    const top = heights[at] + span;
    for (let d = 0; d < span; d++) heights[at + d] = top;
  });
  return out;
}
