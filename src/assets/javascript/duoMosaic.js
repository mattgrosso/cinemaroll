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
// Films keep their order, read left to right and then down, and every film
// gets the size it earned: one that doesn't fit where it comes up moves on to
// where it does, leaving a hole that later films never fill (see place). The
// one exception: a 9+ that would leave three or more cells empty is a 2x2.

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
// `marks` (wallMarks.js) is one landmark label per film, or null: a hole goes
// where the label changes when it can, and carries the label of the film after it.
export function mosaicLayout (scores, mode, complete = true, fitRows = 0, reserve = null, cols = wallCols(mode), marks = null) {
  const earned = scores.map((score) => wantedSize(score, mode));
  const base = place(earned, cols, complete, reserve, marks);
  if (!complete || !(fitRows > 0) || wallHeight(base) >= fitRows) return base;
  let best = base;
  for (let grow = 1; grow < cols; grow++) {
    // Never taller than the screen: on a short wide page (an iPad on its
    // side holds two rows) a poster grown to three rows ran off the bottom.
    const asked = earned.map((size) => Math.max(size, Math.min(cols, fitRows, size + grow)));
    const wall = place(asked, cols, false, reserve, marks);
    // Growing may never open a hole the earned sizes didn't have.
    if (holeCells(wall) > holeCells(base)) break;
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

// Films are laid in READING order (report 2026-12-26: "the poster scaling and
// stacking makes the order of the list very confusing. Making the order
// discernible should be a higher priority"): each film's corner comes after
// the film before it, left to right and then down.
//
// And a poster is never shrunk (the same day, on the first cure, which shrank
// a high score that came up at the end of a row: "we lose a lot of our cool
// multi-size layout … maybe we just need empty spots when we can't fit a
// poster in … Can we do something interesting with that hole"). A film that
// doesn't fit where it comes up moves on to the next place it fits at full
// size, and the cells it passed are left as HOLES: no later film fills them,
// so the order still reads. The wall's array carries them as `holes` (not
// enumerable, so a wall still compares as its tiles), each a run of cells
// { col, row, cols, rows, film } (film = the index of the film that made it).
// The run just before its film is that film's `caption`; any others are plain.
//
// Spread along the row (report 2026-12-27: "the empty space is always end up
// shifted to the right of the grid, so maybe we ought to try and force them to
// be distributed a little better"). A big poster that doesn't fit always leaves
// the END of a row empty, so the hole then trades places with some of the
// posters just before it on its row (those as tall as it): it sits among them, they slide right,
// and the order still reads. Where it goes is set by the row (so it never moves
// between visits), or by a landmark changing there (`marks`, see above).
// A hole this many cells or more lets a big poster drop to 2x2 (see place).
export const SHRINK_AT = 3;
function place (sizes, cols, complete, reserve = null, marks = null) {
  const taken = [];
  const free = (r, c) => c < cols && !(taken[r] && taken[r][c]);
  const take = (r, c) => { (taken[r] = taken[r] || Array(cols).fill(false))[c] = true; };
  const untake = (r, c) => { if (taken[r]) taken[r][c] = false; };
  if (reserve) for (let r = 0; r < reserve.rows; r++) for (let c = Math.max(0, cols - reserve.cols); c < cols; c++) take(r, c);
  const out = [];
  const holes = [];
  // Only a long wall is levelled. A short list (one group of a search, say
  // the twenty films someone directed) is ALL "last rows", and levelling it
  // would flatten every poster to the smallest size.
  const levelFrom = complete && sizes.length > cols * 8 ? sizes.length - cols : Infinity;
  let row = 0;
  let col = 0;
  sizes.forEach((size, index) => {
    // Where a tile `span` wide would go from here, and the free cells it passes.
    const seek = (span) => {
      let r0 = row;
      let c0 = col;
      const skipped = [];
      const fits = () => {
        if (c0 + span > cols) return false;
        for (let r = r0; r < r0 + span; r++) for (let c = c0; c < c0 + span; c++) if (!free(r, c)) return false;
        return true;
      };
      while (!fits()) {
        if (free(r0, c0)) skipped.push([r0, c0]);
        c0++;
        if (c0 >= cols) { c0 = 0; r0++; }
      }
      return { span, row: r0, col: c0, skipped };
    };
    let spot = seek(Math.max(1, Math.min(index >= levelFrom ? 1 : size, cols)));
    // The one exception to "never shrunk" (Matt, 2026-12-26, on the holes:
    // "We need to try something else"): a poster bigger than 2x2 that would
    // leave three or more cells empty drops to 2x2 if that leaves fewer.
    if (spot.span > 2 && spot.skipped.length >= SHRINK_AT) {
      const smaller = seek(2);
      if (smaller.skipped.length < spot.skipped.length) spot = smaller;
    }
    const { span, skipped } = spot;
    row = spot.row;
    col = spot.col;
    skipped.forEach(([r, c]) => take(r, c));
    const runs = holeRuns(skipped, index);
    out.push({ col: col + 1, row: row + 1, span });
    for (let r = row; r < row + span; r++) for (let c = col; c < col + span; c++) take(r, c);
    runs.forEach((run) => spread(run, out, holes, marks, { free, take, untake, row, col }));
    holes.push(...runs);
  });
  if (marks) holes.forEach((hole) => { hole.mark = marks[hole.film] || ''; });
  Object.defineProperty(out, 'holes', { value: holes });
  return out;
}

// The cells one film passed, as runs along each row; a run directly under
// one of the same width is one taller hole. The last is the caption.
function holeRuns (cells, film) {
  const runs = [];
  for (const [r, c] of cells) {
    const last = runs[runs.length - 1];
    if (last && last.row === r + 1 && last.col + last.cols === c + 1) last.cols++;
    else runs.push({ col: c + 1, row: r + 1, cols: 1, rows: 1, film });
  }
  const merged = [];
  for (const run of runs) {
    const above = merged.find((m) => m.col === run.col && m.cols === run.cols && m.row + m.rows === run.row);
    if (above) above.rows++;
    else merged.push(run);
  }
  merged.forEach((run, i) => { run.caption = i === merged.length - 1; });
  return merged;
}

// Slide one hole in among the run of posters just before it on its row, all
// the same size and at least as tall as the hole (films placed already; none
// placed later comes back to this row). The run is the films before the one
// that made the hole, which is the last in `out` and at `at` (0-based).
// A poster taller than the hole slides over the free cells under the hole and
// frees as many on its left; both must still be ahead of `at`, where later
// films will fill them as they would have the others.
function spread (hole, out, holes, marks, at) {
  const row = hole.row;
  const film = out.length - 1;
  let first = film;
  let edge = hole.col;
  const size = film > 0 ? out[film - 1].span : 0;
  while (first > 0) {
    const tile = out[first - 1];
    if (tile.span !== size || size < hole.rows || tile.row !== row || tile.col + tile.span !== edge) break;
    // Another hole between them ends the run.
    if (holes.some((h) => h.row <= row && h.row + h.rows > row && h.col + h.cols === edge)) break;
    first--;
    edge = tile.col;
  }
  const count = film - first;
  if (!count) return;
  const ahead = (r, c) => r > at.row || (r === at.row && c > at.col);
  // The rows of the run below the hole (0-based), when its posters are taller.
  const below = [];
  for (let r = row - 1 + hole.rows; r < row - 1 + size; r++) below.push(r);
  const holeCols = Array.from({ length: hole.cols }, (_, i) => hole.col - 1 + i);
  if (!below.every((r) => holeCols.every((c) => at.free(r, c) && ahead(r, c)))) return;
  // Spot k: the hole sits before the run's k-th poster (k = count: where it is).
  // Never before a film that has a hole of its own already.
  const spots = Array.from({ length: count + 1 }, (_, k) => k).filter((k) => k === count || (
    !holes.some((h) => h.film === first + k) &&
    // Never the wall's very first cell: a wall opening on a gap looks broken.
    !(row === 1 && out[first + k].col === 1) &&
    below.every((r) => holeCols.every((_, i) => ahead(r, out[first + k].col - 1 + i)))));
  const changes = marks ? spots.filter((k) => {
    const after = first + k;
    return after > 0 && marks[after] && marks[after] !== marks[after - 1];
  }) : [];
  const pool = changes.length ? changes : spots;
  const k = pool[(Math.imul(row, 2654435761) >>> 16) % pool.length];
  if (k === count) return;
  const from = out[first + k].col - 1;
  below.forEach((r) => {
    holeCols.forEach((c) => at.take(r, c));
    holeCols.forEach((_, i) => at.untake(r, from + i));
  });
  hole.col = from + 1;
  hole.film = first + k;
  hole.caption = true;
  for (let i = first + k; i < film; i++) out[i].col += hole.cols;
}

// How many cells of a wall are holes.
export function holeCells (wall) {
  return (wall.holes || []).reduce((sum, hole) => sum + hole.cols * hole.rows, 0);
}
