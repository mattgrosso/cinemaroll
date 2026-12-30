// The shell's search band at the top of what iOS is actually SHOWING.
//
// Report 2026-12-29 (iOS shell, folded): "If I've scrolled down on the page
// and then click the search button the input is up off the top of my screen."
// The band is `position: sticky; top: 0`, which is the top of the LAYOUT
// viewport. Focusing the box raises the keyboard, and iOS then pans the
// VISUAL viewport down over the page (visualViewport.offsetTop grows), so the
// band stays at a top nobody can see. While search is open, Home holds the
// band at the visual top: `--search-band-shift` on Home's root is how far
// iOS has panned, and duo.scss adds it to the band's (and the chips') `top`.

/** How far down to hold the band, from what visualViewport says. */
export function bandShiftFor ({ vvTop = 0, scale = 1, innerHeight = 0 } = {}) {
  // A pinch-zoomed page is the reader's own doing: leave it be.
  if (!(vvTop > 0) || scale > 1.01) return 0;
  const shift = Math.round(vvTop);
  // A shift a whole screen deep is iOS junk (the screen pin has seen 1,387),
  // never a keyboard pan.
  if (innerHeight && shift >= innerHeight) return 0;
  return shift;
}

/** The band opens already in place, with no slide, when the page is scrolled:
 *  a box still sliding in from above the screen is what iOS pans to reach. */
export function opensInPlace ({ scrollY = 0 } = {}) {
  return scrollY > 0;
}

/** Follows the visual viewport onto `el` until the returned release is called. */
export function holdSearchBand (el, win = window) {
  const vv = win.visualViewport;
  if (!el || !vv) return () => {};
  const apply = () => {
    const shift = bandShiftFor({ vvTop: vv.offsetTop, scale: vv.scale, innerHeight: win.innerHeight });
    el.style.setProperty('--search-band-shift', `${shift}px`);
  };
  apply();
  vv.addEventListener('resize', apply);
  vv.addEventListener('scroll', apply);
  return () => {
    vv.removeEventListener('resize', apply);
    vv.removeEventListener('scroll', apply);
    el.style.removeProperty('--search-band-shift');
  };
}
