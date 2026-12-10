// The poster wall on the iPhone Duo (2026-12-09). Matt: "when there's this many
// posters, when it's open, it just looks like a boring grid of images. I want
// something cooler there."
//
// The wall is built from BANDS. Every band is a full-width block of posters on
// a 12-column grid, so however many films there are, every row ends flush (his
// own grid does the same by resizing the first few). Posters come in a few
// sizes; a band mixes one big poster with small ones, or is a plain row.
//
// Each film gets a class naming its tile:
//   mz-hero  half the width, three small rows tall      (open)
//   mz-big   a third of the width, two small rows tall  (open, on the left)
//   mz-bigr  the same, pinned to the right edge         (open)
//   mz-wide  two thirds of the width, two rows tall     (folded, on the left)
//   mz-wider the same, pinned to the right edge         (folded)
//   mz-s  a sixth     mz-q  a quarter     mz-t  a third     mz-h  a half
// The right-pinned tiles need `grid-auto-flow: dense` (duo.scss) so the small
// posters before them fill in on their left.

const row = (cls, n) => Array(n).fill(cls);

const LAYOUTS = {
  open: {
    first: ['mz-hero', ...row('mz-s', 9)],
    cycle: [
      ['mz-big', ...row('mz-s', 8)],
      row('mz-q', 4),
      [...row('mz-s', 4), 'mz-bigr', ...row('mz-s', 4)],
      row('mz-s', 6)
    ],
    // What the last few films may be laid out as: rows of four, three or two.
    rows: { 4: 'mz-q', 3: 'mz-t', 2: 'mz-h' }
  },
  folded: {
    first: ['mz-wide', 'mz-t', 'mz-t'],
    cycle: [
      row('mz-t', 3),
      row('mz-t', 3),
      ['mz-t', 'mz-wider', 'mz-t'],
      row('mz-t', 3),
      row('mz-t', 3),
      ['mz-wide', 'mz-t', 'mz-t']
    ],
    rows: { 3: 'mz-t', 2: 'mz-h' }
  }
};

// Split `n` films into whole rows, using as few two-poster rows as possible
// and then as few rows as possible. Null when it can't be done (n === 1).
function tailRows (n, sizes) {
  if (n === 0) return [];
  let best = null;
  const walk = (left, from, picked) => {
    if (left === 0) {
      const twos = picked.filter((size) => size === 2).length;
      const score = twos * 100 + picked.length;
      if (!best || score < best.score) best = { score, rows: [...picked] };
      return;
    }
    for (let i = from; i < sizes.length; i++) {
      if (sizes[i] <= left) walk(left - sizes[i], i, [...picked, sizes[i]]);
    }
  };
  walk(n, 0, []);
  return best ? best.rows : null;
}

const cache = new Map();

// One tile class per film, in order. `mode` is 'open' or 'folded'.
export function mosaicClasses (count, mode) {
  const key = `${mode}:${count}`;
  if (cache.has(key)) return cache.get(key);
  const layout = LAYOUTS[mode] || LAYOUTS.open;
  const sizes = Object.keys(layout.rows).map(Number).sort((a, b) => b - a);
  const bands = [];
  let left = count;
  if (left >= layout.first.length) {
    bands.push(layout.first);
    left -= layout.first.length;
  }
  for (let i = 0; left >= layout.cycle[i % layout.cycle.length].length; i++) {
    const band = layout.cycle[i % layout.cycle.length];
    bands.push(band);
    left -= band.length;
  }
  // The films left over become plain rows. One film alone can't fill a row,
  // so the band before it is taken apart and re-rowed with it.
  let rows = tailRows(left, sizes);
  while (!rows && bands.length) {
    left += bands.pop().length;
    rows = tailRows(left, sizes);
  }
  const out = bands.flat();
  for (const size of rows || [left]) out.push(...row(layout.rows[size] || 'mz-h', size));
  cache.set(key, out);
  return out;
}

// [columns, rows, pinned start column] on the 12-column grid, for the styles
// and for the test that proves every wall is hole-free.
export const TILE_SPANS = {
  'mz-hero': [6, 3],
  'mz-big': [4, 2],
  'mz-bigr': [4, 2, 9],
  'mz-wide': [8, 2],
  'mz-wider': [8, 2, 5],
  'mz-s': [2, 1],
  'mz-q': [3, 1],
  'mz-t': [4, 1],
  'mz-h': [6, 1]
};
