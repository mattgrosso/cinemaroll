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
export function mosaicLayout (scores, mode, complete = true) {
  const { cols } = WALLS[mode] || WALLS.open;
  const heights = Array(cols).fill(0);
  const out = [];
  // Only a long wall is levelled. A short list (one group of a search, say
  // the twenty films someone directed) is ALL "last rows", and levelling it
  // would flatten every poster to the smallest size.
  const levelFrom = complete && scores.length > cols * 8 ? scores.length - cols : Infinity;
  scores.forEach((score, index) => {
    let span = index >= levelFrom ? 1 : wantedSize(score, mode);
    const lowest = Math.min(...heights);
    let at = -1;
    // A flat stretch wide enough, as low as possible and then leftmost.
    for (let c = 0; c + span <= cols; c++) {
      const h = heights[c];
      if (h > lowest + REACH) continue;
      let flat = true;
      for (let d = 1; d < span; d++) if (heights[c + d] !== h) { flat = false; break; }
      if (flat && (at < 0 || h < heights[at])) at = c;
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
