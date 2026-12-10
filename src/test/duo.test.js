import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { duoState } from '../utils/duo.js';
import { mosaicClasses, TILE_SPANS } from '../assets/javascript/duoMosaic.js';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1';
const IPAD = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Safari/605.1.15';

describe('knowing the iPhone Duo by its shape', () => {
  it('folded: the 466x678 screen with a 382-wide page', () => {
    expect(duoState({ ua: IPHONE, screenW: 466, screenH: 678, innerW: 382, innerH: 678 })).toEqual({ is: true, open: false });
  });

  it('open: the page is wide both ways', () => {
    expect(duoState({ ua: IPHONE, screenW: 669, screenH: 951, innerW: 867, innerH: 669 })).toEqual({ is: true, open: true });
    // Should the screen keep reporting the outer size, the page still says open.
    expect(duoState({ ua: IPHONE, screenW: 466, screenH: 678, innerW: 867, innerH: 669 })).toEqual({ is: true, open: true });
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
      expect(duoState({ ua, screenW, screenH, innerW: screenW, innerH: screenH }).is, `${screenW}x${screenH}`).toBe(false);
    }
  });
});

// Lays the tiles out the way the browser will (12 columns, dense packing) and
// returns the rows as arrays of film indexes.
function pack (classes) {
  const grid = [];
  const free = (r, c) => !grid[r] || grid[r][c] === undefined;
  classes.forEach((cls, index) => {
    const [cols, rows, pinned] = TILE_SPANS[cls];
    for (let r = 0; ; r++) {
      const starts = pinned ? [pinned - 1] : Array.from({ length: 12 - cols + 1 }, (_, c) => c);
      const at = starts.find((c0) => {
        for (let dr = 0; dr < rows; dr++) for (let dc = 0; dc < cols; dc++) if (!free(r + dr, c0 + dc)) return false;
        return true;
      });
      if (at === undefined) continue;
      for (let dr = 0; dr < rows; dr++) {
        grid[r + dr] = grid[r + dr] || [];
        for (let dc = 0; dc < cols; dc++) grid[r + dr][at + dc] = index;
      }
      return;
    }
  });
  return grid;
}

describe('the Duo poster wall', () => {
  for (const mode of ['open', 'folded']) {
    it(`${mode}: every film gets a tile and every row ends flush, for any number of films`, () => {
      for (let count = 5; count <= 320; count++) {
        const classes = mosaicClasses(count, mode);
        expect(classes.length, `${count} films`).toBe(count);
        const grid = pack(classes);
        for (const [r, cells] of grid.entries()) {
          const filled = Array.from({ length: 12 }, (_, c) => cells[c] !== undefined).every(Boolean);
          expect(filled, `${mode}, ${count} films, row ${r}`).toBe(true);
        }
      }
    });

    it(`${mode}: the films above don't move when more load at the bottom`, () => {
      const before = mosaicClasses(120, mode);
      const after = mosaicClasses(180, mode);
      expect(after.slice(0, 100)).toEqual(before.slice(0, 100));
    });
  }

  it('open: it is not a plain grid — four poster sizes in the first screens', () => {
    const sizes = new Set(mosaicClasses(60, 'open'));
    expect(sizes.has('mz-hero') && sizes.has('mz-big') && sizes.has('mz-bigr') && sizes.has('mz-q') && sizes.has('mz-s')).toBe(true);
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
