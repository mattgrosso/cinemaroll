import { describe, it, expect, vi } from 'vitest';
import { createPosterScroll } from '../assets/javascript/duoPosterScroll.js';
import { colourFromPixels, sampleUrl } from '../assets/javascript/bannerColour.js';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { duo, duoBook, duoState, columnColourFor, isOpenPage, isTallPage } from '../utils/duo.js';
import MovieDetail from '../components/MovieDetail.vue';
import { mosaicLayout, wantedSize, WALLS, wallHeight, screenRows, PANES, paneBox, wallCols, holeCells } from '../assets/javascript/duoMosaic.js';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1';
const IPAD = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Safari/605.1.15';

describe('knowing the iPhone Duo by its shape', () => {
  it('folded: the 466x678 screen with a 382-wide page', () => {
    expect(duoState({ ua: IPHONE, screenW: 466, screenH: 678, innerW: 382, innerH: 678 })).toEqual({ is: true, phone: true, open: false, tall: false });
  });

  it('open: the page is wide both ways', () => {
    expect(duoState({ ua: IPHONE, screenW: 669, screenH: 951, innerW: 867, innerH: 669 })).toEqual({ is: true, phone: true, open: true, tall: false });
    // Should the screen keep reporting the outer size, the page still says open.
    expect(duoState({ ua: IPHONE, screenW: 466, screenH: 678, innerW: 867, innerH: 669 })).toEqual({ is: true, phone: true, open: true, tall: false });
  });

  // Report 2026-12-12: the open phone turned upright kept the side-by-side film page.
  it('open and upright: still open, and tall', () => {
    // Safari's page stops at the phone's column; the shell's covers it.
    expect(duoState({ ua: IPHONE, screenW: 669, screenH: 951, innerW: 585, innerH: 951 })).toEqual({ is: true, phone: true, open: true, tall: true });
    expect(duoState({ ua: IPHONE, screenW: 669, screenH: 951, innerW: 669, innerH: 951 })).toEqual({ is: true, phone: true, open: true, tall: true });
    // Folded is never "tall": it is upright already, and has its own layout.
    expect(isTallPage(382, 678)).toBe(true);
    expect(duoState({ ua: IPHONE, screenW: 466, screenH: 678, innerW: 382, innerH: 678 }).tall).toBe(false);
  });

  it('no other phone or tablet is a Duo', () => {
    const others = [
      [IPHONE, 402, 874], // iPhone 17 Pro
      [IPHONE, 440, 956], // Pro Max
      [IPHONE, 375, 667], // SE
      [IPHONE, 414, 736], // 8 Plus
      [IPAD, 834, 1210],
      ['Mozilla/5.0 (Linux; Android 15) Chrome/130 Mobile', 673, 841] // a folding Android
    ];
    for (const [ua, screenW, screenH] of others) {
      expect(duoState({ ua, screenW, screenH, innerW: screenW, innerH: screenH }).phone, `${screenW}x${screenH}`).toBe(false);
    }
  });

  // Matt, 2026-12-12: the Duo's layout is brought to "the regular iPhones",
  // "the iPad for portrait and landscape" and "larger screens". Every screen
  // gets it, and the page's width picks the shape.
  it('every screen gets the layout: narrow is folded, wide is open, wide and upright is tall', () => {
    const at = (innerW, innerH, ua = IPHONE) => duoState({ ua, screenW: innerW, screenH: innerH, innerW, innerH });
    expect(at(402, 874)).toEqual({ is: true, phone: false, open: false, tall: false }); // an iPhone
    expect(at(874, 402)).toEqual({ is: true, phone: false, open: true, tall: false }); // on its side
    expect(at(834, 1178, IPAD)).toEqual({ is: true, phone: false, open: true, tall: true }); // Matt's iPad upright
    expect(at(1210, 624, IPAD)).toEqual({ is: true, phone: false, open: true, tall: false }); // and sideways
    expect(at(1440, 900, 'Mozilla/5.0 (Macintosh) Chrome/140')).toEqual({ is: true, phone: false, open: true, tall: false });
    expect(at(480, 900, 'Mozilla/5.0 (Macintosh) Chrome/140').open).toBe(false); // a narrow desktop window
  });
});

describe('a wide wall gets more cells across, not bigger posters', () => {
  it('six on the open Duo and an upright iPad, more as the page widens, never fewer', () => {
    expect(wallCols('folded', 358)).toBe(4);
    expect(wallCols('folded', 2000)).toBe(4);
    expect(wallCols('open', 0)).toBe(6);
    expect(wallCols('open', 783)).toBe(6); // the open Duo in the shell
    expect(wallCols('open', 788)).toBe(6); // an iPad upright
    expect(wallCols('open', 1164)).toBe(8); // an iPad sideways
    expect(wallCols('open', 1394)).toBe(9);
    expect(wallCols('open', 1874)).toBe(12);
    expect(wallCols('open', 5000)).toBe(14);
  });

  it('the wall, the rows a screen holds and the pane all take the wider count', () => {
    const scores = Array.from({ length: 60 }, (_, i) => (i % 7 === 0 ? 9.5 : i % 3 === 0 ? 8 : 6));
    const wall = mosaicLayout(scores, 'open', true, 0, { cols: 3, rows: 2 }, 9);
    cellsOf(wall, 9);
    // Nothing sits in the pane's cells (the top right three, two rows down).
    expect(wall.some((tile) => tile.row <= 2 && tile.col + tile.span - 1 >= 7)).toBe(false);
    expect(screenRows({ width: 1394, height: 800, mode: 'open', cols: 9 })).toBeGreaterThan(screenRows({ width: 1394, height: 800, mode: 'open' }));
    // A pane of three cells is the same size in points whatever the wall's width.
    const narrow = paneBox({ cols: 3, rows: 1 }, 783, 'open', 6);
    const wide = paneBox({ cols: 3, rows: 1 }, 1394, 'open', 9);
    expect(Math.abs(narrow.width - wide.width)).toBeLessThan(80);
  });
});

// Marks every cell each tile covers; throws on an overlap.
function cellsOf (wall, cols) {
  const grid = [];
  wall.forEach((tile, index) => {
    expect(tile.col + tile.span - 1, `film ${index} runs off the right`).toBeLessThanOrEqual(cols);
    for (let r = tile.row - 1; r < tile.row - 1 + tile.span; r++) {
      grid[r] = grid[r] || Array(cols).fill(null);
      for (let c = tile.col - 1; c < tile.col - 1 + tile.span; c++) {
        expect(grid[r][c], `films ${grid[r][c]} and ${index} overlap`).toBe(null);
        grid[r][c] = index;
      }
    }
  });
  // The holes a big poster left are the wall's too: 'hole', never under a poster.
  (wall.holes || []).forEach((hole) => {
    for (let r = hole.row - 1; r < hole.row - 1 + hole.rows; r++) {
      grid[r] = grid[r] || Array(cols).fill(null);
      for (let c = hole.col - 1; c < hole.col - 1 + hole.cols; c++) {
        expect(grid[r][c], `a hole under film ${grid[r][c]}`).toBe(null);
        grid[r][c] = 'hole';
      }
    }
  });
  return grid;
}

// A spread of scores like a real library's: mostly middling, some loved.
function scores (count, seed = 7) {
  let x = seed;
  return Array.from({ length: count }, () => {
    x = (x * 1103515245 + 12345) % 2147483648;
    return 3 + (x / 2147483648) * 7;
  });
}

describe('folding and unfolding is noticed', () => {
  const source = readFileSync(resolve(process.cwd(), 'src/utils/duo.js'), 'utf8');

  it('open or folded is read from the page: both upright and on its side', () => {
    expect(isOpenPage(867, 669)).toBe(true);
    expect(isOpenPage(585, 951)).toBe(true);
    expect(isOpenPage(382, 678)).toBe(false);
    expect(isOpenPage(678, 382)).toBe(false);
  });

  it('the shape is re-read on every signal iOS gives, and again a beat later', () => {
    // 1.149.4 listened to `resize` alone, once, and an unfold left the wide-screen poster chain showing.
    for (const signal of ['resize', 'orientationchange', 'pageshow', 'visibilitychange', 'ResizeObserver', 'visualViewport']) {
      expect(source, signal).toContain(signal);
    }
    expect(source).toMatch(/\[150, 500, 1500\]\.map\(\(ms\) => setTimeout\(apply, ms\)\)/);
  });

  it('a phone once seen to be a Duo stays one through a fold', () => {
    expect(source).toMatch(/else if \(remembered\(\)\) \{\s*next\.phone = true;/);
  });
});

describe('the Duo poster wall: a better score, a bigger poster', () => {
  it('the score picks the size', () => {
    expect(wantedSize(9.8, 'open')).toBe(3);
    expect(wantedSize(9.0, 'open')).toBe(3);
    expect(wantedSize(8.99, 'open')).toBe(2);
    expect(wantedSize(7.5, 'open')).toBe(2);
    expect(wantedSize(7.49, 'open')).toBe(1);
    expect(wantedSize(null, 'open')).toBe(1); // unrated
    expect(wantedSize('9.21', 'folded')).toBe(4); // full width when folded
    expect(wantedSize(8, 'folded')).toBe(2);
  });

  it('a loved film first in the list gets the biggest poster, a disliked one the smallest', () => {
    const wall = mosaicLayout([9.8, 4.75, 6.74, 6.06, 9.21, 6.61], 'open', false);
    expect(wall[0]).toEqual({ col: 1, row: 1, span: 3 });
    expect(wall[1].span).toBe(1);
  });

  for (const mode of ['open', 'folded']) {
    const { cols } = WALLS[mode];

    it(`${mode}: no overlaps, and no empty cell that isn't a known hole, for any number of films`, () => {
      for (const count of [5, 6, 7, 11, 23, 48, 120, 333, 1519]) {
        const list = scores(count, count);
        const grid = cellsOf(mosaicLayout(list, mode, false), cols);
        // Every column is filled solid from the top down to its own bottom.
        for (let c = 0; c < cols; c++) {
          let ended = false;
          for (const [r, cells] of grid.entries()) {
            if (cells[c] === null) ended = true;
            else expect(ended, `${mode}, ${count} films: an unknown hole above row ${r + 1}, column ${c + 1}`).toBe(false);
          }
        }
      }
    });

    it(`${mode}: no film is drawn bigger than its score earns`, () => {
      const list = scores(400);
      mosaicLayout(list, mode, false).forEach((tile, i) => {
        expect(tile.span).toBeLessThanOrEqual(wantedSize(list[i], mode));
      });
    });

    // Report 2026-12-26, on the cure that shrank a high score at the end of a
    // row: "we lose a lot of our cool multi-size layout … maybe we just need
    // empty spots when we can't fit a poster in". Every film keeps its size,
    // but for the one exception (Matt, the same evening, on the holes: "We need
    // to try something else"): a 9+ that would leave three or more cells empty
    // is a 2x2.
    it(`${mode}: every film gets the size it earned, or a 9+ a 2x2, with or without a pane`, () => {
      for (const pane of [null, ...PANES[mode]]) for (const seed of [1, 7, 64]) {
        const list = scores(400, seed);
        mosaicLayout(list, mode, false, 0, pane).forEach((tile, i) => {
          const wanted = wantedSize(list[i], mode);
          expect(tile.span === wanted || (wanted > 2 && tile.span === 2), `film ${i + 1}, ${list[i].toFixed(2)}: ${tile.span}`).toBe(true);
        });
      }
    });

    it(`${mode}: holes are few`, () => {
      const wall = mosaicLayout(scores(400), mode, false);
      expect(holeCells(wall) / (wallHeight(wall) * cols)).toBeLessThan(0.12);
    });

    it(`${mode}: the films above don't move when more load at the bottom`, () => {
      const list = scores(180);
      const before = mosaicLayout(list.slice(0, 120), mode, false);
      const after = mosaicLayout(list, mode, false);
      expect(after.slice(0, 120)).toEqual(before);
    });

    it(`${mode}: a finished list ends nearly level`, () => {
      const wall = mosaicLayout(scores(200), mode, true);
      const bottoms = Array(cols).fill(0);
      wall.forEach((tile) => { for (let c = tile.col - 1; c < tile.col - 1 + tile.span; c++) bottoms[c] = Math.max(bottoms[c], tile.row + tile.span - 1); });
      expect(Math.max(...bottoms) - Math.min(...bottoms)).toBeLessThanOrEqual(2);
    });

    it(`${mode}: a short list (one group of a search) keeps its score sizes; it is not flattened`, () => {
      // The grouped results of a person search broke: each group is short, and the
      // levelling pass turned all of a short list into smallest tiles.
      const directed = [9.4, 8.1, 6.0, 9.1, 7.7, 5.5, 8.8, 6.9, 7.2, 9.6, 4.0, 8.0];
      const wall = mosaicLayout(directed, mode, true);
      expect(wall[0].span).toBe(wantedSize(9.4, mode));
      expect(wall.filter((tile) => tile.span > 1).length).toBeGreaterThanOrEqual(4);
      // And a list of one, two or three films is laid out too.
      expect(mosaicLayout([9.5], mode, true)).toEqual([{ col: 1, row: 1, span: wantedSize(9.5, mode) }]);
      expect(mosaicLayout([6, 7.9, 5], mode, true).length).toBe(3);
    });
  }
});

// Report 2026-12-26 (Matt, the open Duo upright, the 64 films of 2026 best
// first): "the poster scaling and stacking makes the order of the list very
// confusing. Making the order discernible should be a higher priority." Each
// film's corner now comes after the one before it, read left to right, then down.
describe('the wall reads in order (report 2026-12-26)', () => {
  const after = (a, b) => b.row > a.row || (b.row === a.row && b.col > a.col);
  it('every film starts after the film before it, open, folded, wide, with or without a pane', () => {
    for (const [mode, cols] of [['open', 6], ['folded', 4], ['open', 9]]) {
      for (const pane of [null, ...PANES[mode].filter((p) => p.cols <= cols)]) {
        for (const count of [5, 12, 64, 200]) for (const seed of [1, 7, 64]) {
          const wall = mosaicLayout(scores(count, seed), mode, true, 0, pane, cols);
          wall.forEach((tile, i) => {
            if (i) expect(after(wall[i - 1], tile), `${mode} ${cols} across, ${count} films, film ${i + 1} at row ${tile.row} col ${tile.col} after row ${wall[i - 1].row} col ${wall[i - 1].col}`).toBe(true);
          });
        }
      }
    }
  });
  it('a big poster never sends the films after it into the gaps above it', () => {
    // Old packing: five films filled row 1 to column 5, the 2x2 (film 6)
    // dropped to row 2 at the left, and film 7 went up into the cell left at
    // the end of row 1, ahead of it. The first cure shrank film 6 into that
    // cell. Now film 6 keeps its 2x2 on row 2, the cell is film 6's caption,
    // and film 7 comes after film 6.
    // Since 2026-12-27 the cell it leaves sits among row 1's posters, not
    // always at the end (see "holes are spread along the row").
    const wall = mosaicLayout([6, 6, 6, 6, 6, 8, 6, 6], 'open', false);
    expect(wall[5]).toEqual({ col: 1, row: 2, span: 2 });
    expect(wall[6]).toEqual({ col: 3, row: 2, span: 1 });
    expect(wall.slice(0, 5).map((tile) => tile.col)).toEqual([1, 2, 3, 4, 6]);
    expect(wall.holes).toEqual([{ col: 5, row: 1, cols: 1, rows: 1, film: 4, caption: true }]);
  });
  it('each film\'s caption sits just before it: nothing comes between them', () => {
    const at = (r, c, cols) => r * cols + c;
    for (const [mode, cols] of [['open', 6], ['folded', 4], ['open', 9]]) {
      for (const pane of [null, ...PANES[mode].filter((p) => p.cols <= cols)]) {
        const wall = mosaicLayout(scores(200, 3), mode, false, 0, pane, cols);
        const captions = wall.holes.filter((hole) => hole.caption);
        // One caption for each film that left holes.
        expect(new Set(captions.map((hole) => hole.film)).size).toBe(captions.length);
        expect(new Set(wall.holes.map((hole) => hole.film)).size).toBe(captions.length);
        for (const hole of captions) {
          const film = wall[hole.film];
          const from = at(hole.row - 1, hole.col - 1 + hole.cols, cols);
          const to = at(film.row - 1, film.col - 1, cols);
          expect(to).toBeGreaterThanOrEqual(from);
          // No film starts between the caption's last cell and its film.
          wall.forEach((tile, i) => {
            if (i === hole.film) return;
            const start = at(tile.row - 1, tile.col - 1, cols);
            expect(start > from - 1 && start < to, `film ${i + 1} between a caption and film ${hole.film + 1}`).toBe(false);
          });
        }
      }
    }
  });
});

// Report 2026-12-27: "the empty space is always end up shifted to the right of
// the grid, so maybe we ought to try and force them to be distributed a little
// better". A big poster that doesn't fit always leaves the END of a row empty;
// the hole now trades places with posters just before it on its row.
describe('holes are spread along the row (report 2026-12-27)', () => {
  const lastColumnShare = (wall, cols) => {
    let cells = 0;
    let last = 0;
    wall.holes.forEach((hole) => {
      cells += hole.cols * hole.rows;
      if (hole.col + hole.cols - 1 === cols) last += hole.rows;
    });
    return last / cells;
  };
  it('the last column no longer holds most of the holes, open or folded', () => {
    for (const [mode, cols] of [['open', 6], ['folded', 4], ['open', 9]]) for (const seed of [1, 7, 64]) {
      const wall = mosaicLayout(scores(400, seed), mode, false, 0, null, cols);
      // Before: about 60% of hole cells were in the last column.
      expect(lastColumnShare(wall, cols), `${mode} ${cols} across, seed ${seed}`).toBeLessThan(0.5);
      cellsOf(wall, cols);
    }
  });
  it('the same list always gets the same wall, so holes stay put between visits', () => {
    const list = scores(300, 5);
    expect(mosaicLayout(list, 'folded', false).holes).toEqual(mosaicLayout(list, 'folded', false).holes);
  });
  it('the wall never opens on a hole', () => {
    for (const [mode, cols] of [['open', 6], ['folded', 4]]) for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const wall = mosaicLayout(scores(60, seed), mode, false, 0, null, cols);
      expect(wall[0]).toMatchObject({ col: 1, row: 1 });
    }
  });
  it('with landmarks, a hole goes where the landmark changes, and carries the new one', () => {
    // Six singles in two months, then a 2x2 that leaves row 1's last cell.
    const sizes = [6, 6, 6, 6, 6, 8];
    const marks = ['Dec 2026', 'Dec 2026', 'Nov 2026', 'Nov 2026', 'Nov 2026', 'Nov 2026'];
    const wall = mosaicLayout(sizes, 'open', false, 0, null, 6, marks);
    expect(wall.holes).toEqual([{ col: 3, row: 1, cols: 1, rows: 1, film: 2, caption: true, mark: 'Nov 2026' }]);
    expect(wall[2]).toEqual({ col: 4, row: 1, span: 1 });
    // No landmarks: holes carry no words.
    expect(mosaicLayout(sizes, 'open', false).holes[0].mark).toBeUndefined();
  });
});

describe('Home\'s notice is a pane in the wall, the posters flowing round it (2026-12-10)', () => {
  it('every pane size: no poster in the pane\'s cells, no overlaps, and no unknown holes below it', () => {
    for (const mode of ['open', 'folded']) for (const pane of PANES[mode]) {
      const { cols } = WALLS[mode];
      for (const count of [1, 2, 5, 12, 40, 150]) {
        const wall = mosaicLayout(scores(count), mode, false, 0, pane);
        const grid = cellsOf(wall, cols);
        for (let r = 0; r < pane.rows; r++) for (let c = cols - pane.cols; c < cols; c++) expect(grid[r]?.[c] ?? null, `${pane.cols}x${pane.rows}, ${count} films`).toBe(null);
        // Under the wall's last full row nothing is left empty but the pane.
        grid.slice(0, -4).forEach((row, r) => row.forEach((cell, c) => {
          if (r < pane.rows && c >= cols - pane.cols) return;
          expect(cell, `unknown hole at row ${r + 1}, col ${c + 1} (${pane.cols}x${pane.rows}, ${count} films)`).not.toBe(null);
        }));
      }
    }
  });
  it('without a pane the wall is exactly as before', () => {
    const list = scores(80);
    expect(mosaicLayout(list, 'open', false, 0, null)).toEqual(mosaicLayout(list, 'open', false));
  });
  it('the pane is whole cells and the lines between them; the sizes only grow', () => {
    // A 760-point wall: cells 123.33 wide, 185 tall, 4-point lines.
    const box = paneBox({ cols: 2, rows: 1 }, 760);
    expect(Math.round(box.width)).toBe(251);
    expect(Math.round(box.height)).toBe(185);
    expect(Math.round(paneBox({ cols: 3, rows: 2 }, 760).height)).toBe(374);
    // Folded: four cells across a 350-point wall, 84.5 wide and 126.75 tall.
    const folded = paneBox(PANES.folded[0], 350, 'folded');
    expect(Math.round(folded.width)).toBe(173);
    expect(Math.round(folded.height)).toBe(258);
    for (const mode of ['open', 'folded']) for (let i = 0; i < PANES[mode].length; i++) {
      if (i) expect(PANES[mode][i].cols * PANES[mode][i].rows).toBeGreaterThan(PANES[mode][i - 1].cols * PANES[mode][i - 1].rows);
      expect(PANES[mode][i].cols).toBeLessThanOrEqual(WALLS[mode].cols);
    }
  });
  // Matt, 2026-12-14, the folded Duo's Home: Moulin Rouge (9.02) came fourth,
  // the row had one cell left, and it was shrunk to the smallest poster. It
  // got a 2x2 by dropping a row while later films filled the cell; since
  // 2026-12-26 order comes first (see "read in order" below), so a top score at
  // the end of a row is shrunk to that one cell. Elsewhere it still gets a 2x2.
  // Since the report of 2026-12-26 a top score is never shrunk: it goes on to
  // the next row at full size, and the cells it passed are its caption.
  it('a top score with no room for the biggest tile goes on to where it fits, its caption before it', () => {
    const folded = mosaicLayout(['5', '5', '9.02', '5'], 'folded', false);
    expect(folded[2]).toEqual({ col: 1, row: 2, span: 4 });
    expect(folded[3]).toEqual({ col: 1, row: 6, span: 1 });
    expect(folded.holes).toEqual([{ col: 3, row: 1, cols: 2, rows: 1, film: 2, caption: true }]);
    // A hole of three cells or more is too many: the 9+ is a 2x2 instead
    // (Matt, the same evening: "We need to try something else").
    const short = mosaicLayout(['5', '9.5', '5'], 'folded', false);
    expect(short[1]).toEqual({ col: 2, row: 1, span: 2 });
    expect(short.holes).toEqual([]);
    const open = mosaicLayout(['6', '6', '6', '6', '9.5', '6', '6', '6', '6'], 'open', false);
    expect(open[4]).toEqual({ col: 1, row: 2, span: 3 });
    // (Since 2026-12-27 a hole may sit anywhere among its row's posters;
    // the row picks the spot, and row 1 here keeps it at the end.)
    expect(open.holes).toEqual([{ col: 5, row: 1, cols: 2, rows: 1, film: 4, caption: true }]);
  });

  // Matt, 2026-12-14, on the open Duo held upright (a ~578-point wall, six
  // across): the stickiness form's buttons were under the posters, because
  // the biggest pane, 6x3, is ~430 points and the form is ~500.
  it('the open Duo held upright has a pane tall enough for the stickiness form, and still on the screen', () => {
    const tallest = paneBox(PANES.open[PANES.open.length - 1], 578, 'open', wallCols('open', 578));
    expect(tallest.height).toBeGreaterThan(560);
    expect(tallest.height).toBeLessThan(951 - 60);
    expect(Math.round(paneBox({ cols: 6, rows: 3 }, 578, 'open', 6).height)).toBeLessThan(440);
  });
  it('Home stands the one notices section over the reserved cells, and only on the Duo', () => {
    const home = readFileSync(resolve(process.cwd(), 'src/components/Home.vue'), 'utf8');
    expect(home).toMatch(/<section class="home-notices" :class="\{ 'as-pane': duoPaneStyle \}" :style="duoPaneStyle">/);
    expect(home).toMatch(/if \(!duo\.is \|\| !root\?\.querySelector\) return off\(\)/);
    const scss = readFileSync(resolve(process.cwd(), 'src/assets/scss/duo.scss'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const rule of scss.match(/[^{}]*\.as-pane[^{}]*\{/g) || []) for (const sel of rule.replace('{', '').split(',')) expect(sel.trim(), sel).toMatch(/^html\.duo(-open|-folded)? /);
  });
});

describe('a short list fills the screen (report 2026-12-11: two small posters)', () => {
  // Folded wall ~350 wide: cells ~85 wide, rows ~128 tall; a ~500-point screen
  // below the search holds about four rows. Open ~850 wide: rows ~210, ~2.5 rows.
  const folded = screenRows({ width: 350, height: 500, mode: 'folded' });
  const open = screenRows({ width: 850, height: 560, mode: 'open' });

  it('the screen is measured in rows of the wall', () => {
    expect(folded).toBe(4);
    expect(open).toBe(3);
    expect(screenRows({ width: 0, height: 500, mode: 'folded' })).toBe(0);
  });

  it('two films rated 6 fill the width, folded and open', () => {
    expect(mosaicLayout([6.2, 5.8], 'folded', true, folded)).toEqual([
      { col: 1, row: 1, span: 2 }, { col: 3, row: 1, span: 2 }
    ]);
    expect(mosaicLayout([6.2, 5.8], 'open', true, open)).toEqual([
      { col: 1, row: 1, span: 3 }, { col: 4, row: 1, span: 3 }
    ]);
  });

  it('a better score never gets a smaller poster, and the wall stays on the screen', () => {
    for (const [mode, rows] of [['folded', folded], ['open', open]]) {
      for (const list of [[9.4, 6], [8, 6, 5], [7.6, 7.7], [5], [9.6], [6, 6, 6, 6, 6]]) {
        const wall = mosaicLayout(list, mode, true, rows);
        const base = mosaicLayout(list, mode, true);
        expect(wallHeight(wall)).toBeLessThanOrEqual(Math.max(rows, wallHeight(base)));
        wall.forEach((tile, i) => {
          expect(tile.span).toBeGreaterThanOrEqual(base[i].span);
          list.forEach((other, j) => {
            if (other < list[i]) expect(wall[j].span, `${mode} ${list}`).toBeLessThanOrEqual(tile.span);
          });
        });
      }
    }
  });

  it('growing never opens a hole the earned sizes didn\'t have', () => {
    for (const [mode, rows] of [['folded', folded], ['open', open], ['open', 5]]) {
      for (const list of [[6.2, 5.8], [9.4, 6], [8, 6, 5], [7.6, 7.7, 6, 6, 5], [6, 6, 6], [9.1, 8.2, 6, 7.9]]) {
        const base = mosaicLayout(list, mode, true);
        expect(holeCells(mosaicLayout(list, mode, true, rows)), `${mode} ${list}`).toBeLessThanOrEqual(holeCells(base));
      }
    }
  });

  it('a list already a screen tall keeps its earned sizes, and so does one still loading', () => {
    const list = [6, 5, 7, 6, 5, 6, 7, 6, 5, 6, 7, 6, 5, 6, 7, 6, 6, 5];
    expect(mosaicLayout(list, 'folded', true, folded)).toEqual(mosaicLayout(list, 'folded', true));
    expect(mosaicLayout([6.2, 5.8], 'folded', false, folded)).toEqual(mosaicLayout([6.2, 5.8], 'folded', false));
  });

  it('Home hands the screen\'s rows to every wall, half a screen to each group', () => {
    const home = readFileSync(resolve(__dirname, '../components/Home.vue'), 'utf8');
    expect(home).toMatch(/mosaicLayout\([^;]*fitRows, reserve, cols, marks\)/);
    expect(home).toMatch(/duoWallFor\(group\.movies, true, 0\.5\)/);
    expect(home).toMatch(/window\.addEventListener\('resize', this\.measureDuoScreen\)/);
  });
});

describe('the phone\'s column takes the screen\'s colour', () => {
  it('a screen with its own background gives it; a see-through one gives the app\'s grey', () => {
    expect(columnColourFor('rgb(0, 0, 0)')).toBe('rgb(0, 0, 0)');
    expect(columnColourFor('rgba(0, 0, 0, 0)')).toBe('');
    expect(columnColourFor('transparent')).toBe('');
    expect(columnColourFor(undefined)).toBe('');
  });
});

describe('the Duo layout stays on the Duo', () => {
  const scss = readFileSync(resolve(process.cwd(), 'src/assets/scss/duo.scss'), 'utf8');

  it('every rule in duo.scss is scoped to html.duo', () => {
    // Strip comments, then every top-level selector must start with html.duo.
    const body = scss.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    let depth = 0; let selector = '';
    const tops = [];
    for (const ch of body) {
      if (ch === '{') { if (depth === 0) tops.push(selector.trim()); depth++; selector = ''; } else if (ch === '}') { depth--; selector = ''; } else if (depth === 0) selector += ch;
    }
    expect(tops.length).toBeGreaterThan(3);
    for (const top of tops) {
      for (const part of top.split(',')) expect(part.trim(), top).toMatch(/^html\.duo/);
    }
  });
});

describe('Duo fixes that are only styles', () => {
  const scss = readFileSync(resolve(process.cwd(), 'src/assets/scss/duo.scss'), 'utf8');
  const rule = (selector) => {
    const at = scss.indexOf(selector + ' {');
    return at < 0 ? '' : scss.slice(at, scss.indexOf('}', at));
  };

  it('search suggestions open below the box, with their own height', () => {
    const panel = rule('html.duo-open .home .typeahead-panel');
    expect(panel).toMatch(/top: calc/);
    expect(panel).toMatch(/bottom: auto/);
    expect(panel).toMatch(/max-height: [^;]*!important/);
  });

  it('the bug button is never moved to the middle of the screen', () => {
    // The first try parked it at right: 50% on an open film page.
    const moves = scss.split('}').filter((block) => block.includes('.bug-report-trigger'));
    expect(moves.length).toBeGreaterThan(0);
    for (const block of moves) expect(block).not.toMatch(/right:[^;]*\d+%/);
  });

  it('a folded film page is every phone\'s page: only the open phone is restyled', () => {
    const filmRules = scss.split('}').filter((block) => block.includes('.movie-detail-page'));
    // The one all-Duo film rule is the right margin; nothing else may touch the folded page.
    for (const block of filmRules) {
      if (/html\.duo(-folded)?[ :]/.test(block.split('{')[0])) expect(block.split('{')[1].trim()).toBe('padding-right: 0 !important;');
    }
  });
});

describe('Duo header and film page, second round', () => {
  const scss = readFileSync(resolve(process.cwd(), 'src/assets/scss/duo.scss'), 'utf8');

  it('the banner photo is whole (folded, every phone\'s header) or absent (open): never cropped', () => {
    expect(scss).toMatch(/html\.duo-open \.header \.top-posters,\s*html\.duo-open \.header \.random-banner \{\s*display: none !important;/);
    // Folded keeps every phone's header: no folded or all-Duo header rule.
    expect(scss).not.toMatch(/html\.duo(-folded)? \.header/);
    expect(scss).not.toMatch(/object-fit: contain|aspect-ratio: 16/);
  });

  it('the posters can never slide up over the header: no negative margins, and the search block is as tall as the line', () => {
    const at = scss.indexOf('html.duo-open .home .search-bar {');
    expect(at).toBeGreaterThan(-1);
    expect(scss.slice(at, scss.indexOf('}', at))).not.toMatch(/margin[^;]*-\d/);
    expect(scss.slice(at, scss.indexOf('}', at))).toMatch(/min-height: var\(--duo-band\)/);
  });

  it('no thin line across the top on the Duo', () => {
    // Only the real Duo: every other iPhone needs the strip (2026-12-12, the layout went to every screen).
    expect(scss).toMatch(/html\.duo-phone \{\s*--top-strip: 0px !important;/);
    expect(scss).toMatch(/html\.duo-phone \.top-strip \{\s*display: none !important;/);
  });

  it('open film page: the right page scrolls by itself and the title is not laid over the poster', () => {
    const at = scss.indexOf('html.duo-open:not(.duo-tall) .movie-detail-page .movie-content,');
    expect(scss.slice(at, scss.indexOf('}', at))).toMatch(/overflow-y: auto/);
    expect(scss).toMatch(/\.movie-header:has\(\.duo-poster\) \.header-overlay \{\s*display: none;/);
    // No film-page rule is sticky (it drifted on his phone). Home's search band in the shell is, in the page's own scroll.
    for (const rule of scss.match(/[^{}]*\{[^{}]*position: sticky[^{}]*\}/g) || []) expect(rule).not.toMatch(/movie-detail|movie-content|movie-header/);
  });

  it('the wall has thin lines between posters', () => {
    expect(scss).toMatch(/--wall-line: [1-9]px/);
    expect(scss).toMatch(/gap: var\(--wall-line\) !important/);
  });
});

describe('the two-page books are for the open phone held wide only', () => {
  const restore = () => { duo.is = false; duo.open = false; duo.tall = false; };
  const posterPath = () => MovieDetail.computed.duoPosterPath.call({ result: { movie: { poster_path: '/p.jpg' } }, getPosterPath: (r) => r.movie.poster_path });

  it('a film\'s page swaps in the poster wide, and keeps the banner upright or folded', () => {
    try {
      duo.is = true; duo.open = true; duo.tall = false;
      expect(duoBook()).toBe(true);
      expect(posterPath()).toBe('/p.jpg');
      duo.tall = true;
      expect(duoBook()).toBe(false);
      expect(posterPath()).toBe(null);
      duo.open = false; duo.tall = false;
      expect(posterPath()).toBe(null);
    } finally { restore(); }
  });

  it('every book rule in the stylesheet stands down when the phone is upright', () => {
    const scss = readFileSync(resolve(process.cwd(), 'src/assets/scss/duo.scss'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const block of scss.split('}')) {
      const sel = block.split('{')[0];
      if (!/movie-detail-page|rate-movie/.test(sel) || !/duo-open/.test(sel)) continue;
      for (const part of sel.split(',')) if (/duo-open/.test(part) && /movie-detail-page|rate-movie/.test(part)) expect(part.trim()).toMatch(/duo-open:not\(\.duo-tall\)/);
    }
  });

  it('the classes on the page name the upright shape', () => {
    const source = readFileSync(resolve(process.cwd(), 'src/utils/duo.js'), 'utf8');
    expect(source).toMatch(/classList\.toggle\('duo-tall', next\.is && next\.tall\)/);
  });
});

describe('a finger on the open film page\'s poster scrolls the details beside it', () => {
  const rig = () => {
    const page = { scrollTop: 100 };
    const frames = [];
    let clock = 0;
    const scroll = createPosterScroll(() => page, { now: () => clock, raf: (fn) => frames.push(fn), caf: () => { frames.length = 0; } });
    const touch = (y, cancelable = true) => ({ touches: [{ clientY: y }], cancelable, preventDefault: vi.fn() });
    return { page, frames, scroll, touch, tick: (ms) => { clock += ms; } };
  };

  it('the details follow the finger and the screen never gets the gesture', () => {
    const { page, scroll, touch, tick } = rig();
    scroll.start(touch(400));
    tick(16);
    const move = touch(360);
    scroll.move(move);
    expect(page.scrollTop).toBe(140); // finger up 40, details down 40
    expect(move.preventDefault).toHaveBeenCalled(); // no rubber-band bounce
  });

  it('a tap on the poster is left alone, so the back link on it still gets its click', () => {
    // 1.149.3 took every touch over and the Home link "is not really working".
    const { page, scroll, touch, tick, frames } = rig();
    scroll.start(touch(400));
    tick(30);
    const wobble = touch(396);
    scroll.move(wobble);
    scroll.end();
    expect(wobble.preventDefault).not.toHaveBeenCalled();
    expect(page.scrollTop).toBe(100);
    expect(frames.length).toBe(0);
  });

  it('lifting mid-flick coasts and then stops; a finger that rested does not fling', () => {
    const a = rig();
    a.scroll.start(a.touch(400)); a.tick(16); a.scroll.move(a.touch(370)); a.tick(16); a.scroll.move(a.touch(340));
    a.scroll.end();
    const lifted = a.page.scrollTop;
    for (let i = 0; i < 400 && a.frames.length; i++) a.frames.shift()();
    expect(a.page.scrollTop).toBeGreaterThan(lifted + 50);
    expect(a.frames.length).toBe(0); // it came to rest

    const b = rig();
    b.scroll.start(b.touch(400)); b.tick(16); b.scroll.move(b.touch(340)); b.tick(500);
    b.scroll.end();
    expect(b.page.scrollTop).toBe(160);
    expect(b.frames.length).toBe(0);
  });
});

describe('Duo, round five', () => {
  const scss = readFileSync(resolve(process.cwd(), 'src/assets/scss/duo.scss'), 'utf8');
  // A rule by one of its selectors: alone, or first in a list (the open
  // spine's rules are shared with the iOS shell's html.duo-native).
  const rule = (selector) => {
    const alone = scss.indexOf('\n' + selector + ' {');
    const at = alone >= 0 ? alone : scss.indexOf('\n' + selector + ',\n');
    return at < 0 ? '' : scss.slice(at, scss.indexOf('}', at));
  };

  it('open, the rainbow bar runs the full height of the screen; folded, it is every phone\'s bar', () => {
    // A compact block centred on the edge was tried: "awful … It has to go full height".
    const bar = rule('html.duo-open .home .results-bar');
    expect(bar).toMatch(/top: 0;/);
    expect(bar).toMatch(/bottom: 0;/);
    expect(rule('html.duo-open .home .results-bar .results-actions-button')).toMatch(/flex: 1 1 0 !important/);
    // Nothing restyles the bar for the folded phone.
    expect(scss).not.toMatch(/html\.duo(-folded)? [^{]*results-bar[^{]*\{[^}]*position: fixed/);
    expect(scss).not.toMatch(/html\.duo(-folded)? \.cinema-roll:has\(\.home \.results-bar\)/);
  });

  it('in the shell the rainbow runs upside down: Sort at the top, Settings at the foot', () => {
    // Matt, 2026-12-12: "I keep reaching for the sort at the top … flip it around".
    // The shell's own rule, the last one for that selector (the first is shared with the open spine).
    const shell = (selector) => {
      const at = scss.lastIndexOf('\n' + selector + ' {');
      return at < 0 ? '' : scss.slice(at, scss.indexOf('}', at));
    };
    expect(shell('html.duo-native .home .results-bar .btn-group')).toMatch(/flex-direction: column-reverse/);
    // The open Duo's website keeps red first.
    expect(rule('html.duo-open .home .results-bar .btn-group')).toMatch(/flex-direction: column;/);
    // The strip under the last band (now Settings) is red, and the sort menu hangs from the top.
    expect(scss).toMatch(/html\.duo-native \.home \.results-bar \{\n[^}]*background: #e71d36;/);
    expect(shell('html.duo-native .home .results-bar ul.dropdown-menu')).toMatch(/inset: calc\(var\(--duo-status\) \+ var\(--spine-head\)/);
  });

  it('the count\'s "(avg)" word sits with its number, not pinned to the chip\'s bottom', () => {
    expect(rule('html.duo-open .home .results-bar .filtered-count-display .average-label')).toMatch(/position: static/);
  });

  it('no rainbow rule under the open header', () => {
    expect(rule('html.duo-open .header')).not.toMatch(/gradient/);
  });

  it('the film page has no right margin on the Duo, folded or open', () => {
    expect(rule('html.duo-phone .movie-detail-page .movie-content')).toMatch(/padding-right: 0 !important/);
    expect(rule('html.duo-phone .movie-detail-page .movie-content > .container')).toMatch(/padding-right: 0 !important/);
  });
});

describe('folded, the phone\'s column takes a colour from the banner photo', () => {
  const pixels = (...rgb) => Uint8ClampedArray.from(rgb.flatMap((c) => [...c, 255]));
  const parts = (colour) => colour.match(/\d+/g).map(Number);

  it('a red photo gives a red column, dark enough for the clock to read on', () => {
    const [r, g, b] = parts(colourFromPixels(pixels([230, 40, 30], [200, 30, 40], [10, 10, 10], [240, 240, 240])));
    expect(r).toBeGreaterThan(g * 2);
    expect(r).toBeGreaterThan(b * 2);
    expect((Math.max(r, g, b) + Math.min(r, g, b)) / 510).toBeLessThanOrEqual(0.37);
  });

  it('the colourful part of a mostly grey photo wins', () => {
    const grey = Array(20).fill([120, 120, 120]);
    const [r, g, b] = parts(colourFromPixels(pixels(...grey, [20, 90, 220], [30, 100, 230])));
    expect(b).toBeGreaterThan(r);
    expect(b).toBeGreaterThan(g);
  });

  it('a black-and-white photo gives a grey, never an invented colour', () => {
    const [r, g, b] = parts(colourFromPixels(pixels([20, 20, 20], [200, 200, 200], [90, 90, 90])));
    expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThanOrEqual(6);
  });

  it('asks TMDB for its smallest copy in a canvas-readable way; other banners as they are', () => {
    expect(sampleUrl('https://image.tmdb.org/t/p/w500/abc.jpg')).toBe('https://image.tmdb.org/t/p/w300/abc.jpg?canvas=1');
    expect(sampleUrl('/img/games/trivia.png')).toBe('/img/games/trivia.png');
    expect(sampleUrl(null)).toBe(null);
  });

  it('only when folded, with the photo showing, on a screen with no colour of its own', () => {
    const source = readFileSync(resolve(process.cwd(), 'src/utils/duo.js'), 'utf8');
    expect(source).toMatch(/!duo\.native && !duo\.open && !own && bannerTint && bannerShown\(\) \? bannerTint : own/);
    const scss = readFileSync(resolve(process.cwd(), 'src/assets/scss/duo.scss'), 'utf8');
    // Without the page painting its own grey, the tint would flood the whole screen.
    expect(scss).toMatch(/html\.duo \.cinema-roll \{\s*background-color: #212529;/);
  });
});

describe('Duo: notices are strips, and every list gets the wall', () => {
  const scss = readFileSync(resolve(process.cwd(), 'src/assets/scss/duo.scss'), 'utf8');
  const home = readFileSync(resolve(process.cwd(), 'src/components/Home.vue'), 'utf8');

  it('the wall is laid for a list of any length, groups included', () => {
    expect(home).toMatch(/if \(!duo\.is \|\| !movies \|\| !movies\.length\) return null;/);
    expect(home).toMatch(/:tileStyle="duoTileStyle\(duoWallFor\(group\.movies, true, 0\.5\), index\)"/);
  });

  it('a notice is a flat full-width strip with its action as a 40-point pill', () => {
    const at = scss.indexOf('html.duo .home .home-notices .prompt-card,');
    const frame = scss.slice(at, scss.indexOf('}', at));
    expect(frame).toMatch(/border-radius: 0;/);
    expect(frame).toMatch(/width: calc\(100% \+ 2rem\)/);
    const pill = scss.slice(scss.indexOf('html.duo .home .home-notices .prompt-action {'));
    expect(pill.slice(0, pill.indexOf('}'))).toMatch(/min-height: 2\.5rem/);
  });

  it('every kind of notice Home can show is still a .prompt-card in a .notice-slot (what the strip styles hang on)', () => {
    // If a notice stops being a .prompt-card it silently loses the Duo strip.
    const section = home.slice(home.indexOf('<section class="home-notices"'), home.indexOf('</section>', home.indexOf('<section class="home-notices"')));
    const slots = section.match(/class="notice-slot"/g) || [];
    expect(slots.length).toBeGreaterThanOrEqual(10);
    for (const part of ['friend-request-row', 'imported-ratings-actions', 'setup-prompt', 'letterboxd-import-prompt']) {
      expect(section, part).toContain(part);
      expect(scss, part).toContain(part);
    }
  });
});

describe('Duo folded Home keeps its right margin', () => {
  it('nothing removes Home\'s right padding when folded (the tinted column needs the gap)', () => {
    const scss = readFileSync(resolve(process.cwd(), 'src/assets/scss/duo.scss'), 'utf8');
    expect(scss).not.toMatch(/html\.duo(-folded)? \.home \{[^}]*padding-right: 0/);
  });
});

// Matt, 2026-12-11: "This is what a stickiness modal looks like when it opens
// on the closed iPhone Duo … go through each one of them and look at it so
// that you can verify that they don't look busted on both the expanded and
// the closed Duo." Every notice was looked at in both shapes; these hold what
// that found.
describe('every notice in its pane (the 2026-12-11 sweep)', () => {
  const scss = readFileSync(resolve(__dirname, '../assets/scss/duo.scss'), 'utf8');
  const home = readFileSync(resolve(__dirname, '../components/Home.vue'), 'utf8');

  it('the stickiness form opens at the size it ends at, the tiebreak at its own', async () => {
    const { paneFormStart } = await import('../assets/javascript/duoMosaic.js');
    expect(paneFormStart('folded', 'stickiness')).toBe(PANES.folded.length - 1);
    expect(paneFormStart('open', 'stickiness')).toBe(4);
    expect(paneFormStart('folded', 'tieBreak')).toBe(2);
    expect(paneFormStart('open', 'tieBreak')).toBe(2);
    expect(paneFormStart('folded')).toBe(2);
  });

  it('a hidden chore never colours another notice\'s tile', () => {
    // :has() sees a card inside a slot hidden with display: none.
    expect(scss).not.toMatch(/\.as-pane:has\(\.prompt-badge-/);
    for (const kind of ['awards', 'showtimes', 'tiebreak', 'stickiness', 'friends']) {
      expect(scss).toContain(`.as-pane:has(.notice-slot:not([style*="display: none"]) .prompt-badge-${kind})`);
    }
  });

  it('a pane whose content is cut is fitted again without waiting for an event', () => {
    expect(home).toContain('watchDuoPaneFit (section, sizes)');
    expect(home).toContain('clearInterval(this.duoPaneFitWatch);\n    this.spineFiltersObserver');
  });

  it('a pane with nothing showing in it but the X is put away (report 2026-12-24: a big empty box at the top of the wall)', () => {
    // Seen, not merely tall: a stretched wrapper or a see-through form has height (second report, 2026-12-24).
    expect(home).toContain('if (shown.getBoundingClientRect().height < 8 || !this.paneShowsSomething(shown)) {');
    expect(home).toContain("if (el.closest('.notice-dismiss')) continue;");
    expect(home).toContain('if (this.duoPane && settled === true) this.reportEmptyPane(shown, id);');
  });

  it('on the Duo a fixed bug\'s card stays behind its panel, so the pane is never empty', () => {
    const notice = readFileSync(resolve(__dirname, '../components/BugResolutionNotice.vue'), 'utf8');
    expect(notice).toContain('<div v-if="notices.length && (!open || onDuo)" class="prompt-card"');
  });

  it('a form\'s buttons are 40 points in the pane', () => {
    expect(scss).toMatch(/\.as-pane \.stickiness-container \.btn,\s*\n[^{]*\.tweak-container \.btn \{\s*\n\s*min-height: 40px;/);
  });
});

// Matt, 2026-12-11: "we've lost the version number on the home screen on the
// Duo. I really did rely on that to know when new code had come in."
describe('the version in the shell\'s column', () => {
  const spineVue = readFileSync(resolve(process.cwd(), 'src/components/NativeSpine.vue'), 'utf8');
  const duoScss = readFileSync(resolve(process.cwd(), 'src/assets/scss/duo.scss'), 'utf8');
  it('is in the head on every screen, from the one formatter', () => {
    expect(spineVue).toMatch(/<span class="native-spine-version">\{\{ version \}\}<\/span>\s*<\/div>/);
    expect(spineVue).toContain('version () { return versionLabel(); }');
  });
  it('has room: the head is taller than the name and the buttons', () => {
    expect(Number(duoScss.match(/--spine-head: (\d+)px/)[1])).toBeGreaterThanOrEqual(50 + 40 + 12);
    expect(duoScss).toMatch(/html\.duo-native \.native-spine-version \{/);
  });
});

// Matt, 2026-12-12: "Settings as their own screen, I think that's totally a
// thing we should do." It began in the shell; now every screen has it.
describe('Settings is its own screen everywhere', () => {
  const css = readFileSync(resolve(__dirname, '../assets/scss/duo.scss'), 'utf8');
  const home = readFileSync(resolve(__dirname, '../components/Home.vue'), 'utf8');

  it('the rest of Home steps aside on every device, not only in the shell', () => {
    expect(css).toMatch(/html\.duo \.home\.home-settings-open \.search-bar,\s*html\.duo \.home\.home-settings-open \.home-notices,\s*html\.duo \.home\.home-settings-open \.results-exist > :not\(\.settings-panel-inline\) \{\s*display: none !important;/);
    expect(css).toMatch(/html\.duo-open \.home\.home-settings-open \.settings-panel-body \{[^}]*columns: 2;/);
  });

  it('outside the shell the open header keeps its room', () => {
    expect(css).toMatch(/html\.duo-open:not\(\.duo-native\) \.home\.home-settings-open \.search-bar \{\s*display: block !important;\s*visibility: hidden;/);
  });

  it('the rainbow\'s Settings button is the way back', () => {
    expect(home).toMatch(/settingsBandIsHome \(\) \{\s*return duo\.is && this\.showSettingsPanel;/);
  });
});

// "Check everything" (Matt, 2026-12-12): every screen photographed at phone,
// iPad both ways and desktop sizes. What that found, held here.
describe('the wide pass over every screen', () => {
  const css = readFileSync(resolve(__dirname, '../assets/scss/duo.scss'), 'utf8');
  const rule = (selector) => { const at = css.indexOf(`${selector} {`); return at < 0 ? '' : css.slice(at, css.indexOf('}', at)); };

  it('a game says which game it is on a wide page, and plays in a column', () => {
    const howTo = readFileSync(resolve(__dirname, '../components/games/GameHowTo.vue'), 'utf8');
    expect(howTo).toMatch(/nameplate \(\) \{\s*return duo\.native \|\| duo\.open;/);
    expect(rule('html.duo-open:not(.duo-native) .app-main > [class$="-game"]')).toMatch(/max-width: 820px/);
    // A phone's header already wears the art.
    expect(rule('html.duo-folded:not(.duo-native) .game-nameplate')).toMatch(/display: none/);
  });

  it('on a phone the version does not sit on the game\'s name', () => {
    expect(rule('html.duo-folded .cinema-roll:has(.app-main > [class$="-game"]) .header .version-only')).toMatch(/left: 0 !important;[\s\S]*right: auto !important/);
  });

  it('the map and the Venn are never taller than the screen', () => {
    expect(rule('html.duo-open .insights .coverage-map-svg')).toMatch(/max-height: calc\(100dvh - 15rem\)/);
    expect(rule('html.duo-open .club-venn .cv-svg')).toMatch(/max-height: calc\(100dvh - 19rem\)/);
  });

  it('a poster grown to fill a short list is never taller than the screen holds', () => {
    // Three films on an eight-cell wall whose screen holds two rows.
    const wall = mosaicLayout([6, 6, 6], 'open', true, 2, null, 8);
    expect(Math.max(...wall.map((tile) => tile.span))).toBeLessThanOrEqual(2);
    // An earned size is kept: a 9 is still the biggest tile.
    expect(mosaicLayout([9.5, 6, 6], 'open', true, 2, null, 8)[0].span).toBe(3);
  });

  it('the Web\'s title clears the back link', () => {
    const web = readFileSync(resolve(__dirname, '../components/WebScreen.vue'), 'utf8');
    expect(web).toMatch(/padding: calc\(10px \+ var\(--safe-top, 0px\)\) 60px 6px 7\.5rem;/);
  });
});
