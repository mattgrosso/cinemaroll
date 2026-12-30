import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { bandShiftFor, opensInPlace, holdSearchBand } from '../utils/searchBandHold.js';

// Report 2026-12-29, iOS shell, folded: "If I've scrolled down on the page and
// then click the search button the input is up off the top of my screen."
// The sticky band sat at the top of the layout viewport while iOS had panned
// the visible part of the page down to raise the keyboard.
const css = fs.readFileSync('src/assets/scss/duo.scss', 'utf8');
const spineSource = fs.readFileSync('src/components/NativeSpine.vue', 'utf8');

describe('where the shell\'s search band is held', () => {
  it('follows iOS\'s pan down the page', () => {
    expect(bandShiftFor({ vvTop: 57, scale: 1, innerHeight: 678 })).toBe(57);
    expect(bandShiftFor({ vvTop: 120.6, scale: 1, innerHeight: 678 })).toBe(121);
  });

  it('stays at the top when nothing is panned', () => {
    expect(bandShiftFor({ vvTop: 0, scale: 1, innerHeight: 678 })).toBe(0);
    expect(bandShiftFor({})).toBe(0);
  });

  it('leaves a pinch-zoom alone, and ignores a pan a screen deep', () => {
    expect(bandShiftFor({ vvTop: 200, scale: 2, innerHeight: 678 })).toBe(0);
    expect(bandShiftFor({ vvTop: 1387, scale: 1, innerHeight: 678 })).toBe(0);
  });

  it('opens in place (no slide from above the screen) once the page is scrolled', () => {
    expect(opensInPlace({ scrollY: 515 })).toBe(true);
    expect(opensInPlace({ scrollY: 0 })).toBe(false);
  });

  it('the band and the chips under it are pinned by the shift', () => {
    expect(css).toMatch(/\.home \.search-bar \{[^}]*top: var\(--search-band-shift, 0px\)/);
    expect(css).toMatch(/home-search-open \.active-filters-section,[^{]*\{[^}]*top: calc\(62px \+ var\(--search-band-shift, 0px\)\)/);
    expect(css).toMatch(/search-band-instant \.search-bar \{[^}]*transition: none/);
  });

  it('the column\'s search button puts the band in place before focusing the box', () => {
    const tap = spineSource.slice(spineSource.indexOf('toggleSearch ()'));
    expect(tap.indexOf('search-band-instant')).toBeGreaterThan(-1);
    expect(tap.indexOf('search-band-instant')).toBeLessThan(tap.indexOf(".focus({ preventScroll: true })"));
  });
});

describe('holding the band', () => {
  function fakeViewport (offsetTop) {
    const listeners = {};
    return {
      offsetTop,
      scale: 1,
      addEventListener: (type, fn) => { listeners[type] = fn; },
      removeEventListener: (type) => { delete listeners[type]; },
      listeners
    };
  }

  it('moves with each pan and lets go on release', () => {
    const vv = fakeViewport(0);
    const el = document.createElement('div');
    const release = holdSearchBand(el, { visualViewport: vv, innerHeight: 678 });
    expect(el.style.getPropertyValue('--search-band-shift')).toBe('0px');
    vv.offsetTop = 64;
    vv.listeners.scroll();
    expect(el.style.getPropertyValue('--search-band-shift')).toBe('64px');
    release();
    expect(el.style.getPropertyValue('--search-band-shift')).toBe('');
    expect(vv.listeners).toEqual({});
  });
});
