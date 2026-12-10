// The iPhone Duo (Matt's phone since 2026-12-09): a folding iPhone with two
// near-square screens. Folded, the page is about 382x678 with the phone's own
// status column down the right edge, outside the page. Open, it is about
// 867x669. Safari says "iPhone" and cannot see the fold, so the Duo is known
// by its shape: no other iPhone's screen is squarer than about 1.8 to 1.
//
// Everything Duo-only hangs off the classes this puts on <html> (`duo`, plus
// `duo-folded` or `duo-open`; styles in assets/scss/duo.scss) and off the
// reactive `duo` object. Other phones never get the class, so they keep the
// layout they had (Matt: "we should just leave it the way it was").
import { reactive } from 'vue';

export const duo = reactive({ is: false, open: false });

export function duoState ({ ua, screenW, screenH, innerW, innerH }) {
  const short = Math.min(screenW, screenH);
  const long = Math.max(screenW, screenH);
  const is = /iPhone/.test(ua || '') && short >= 440 && long / short < 1.6;
  // The page, not the screen, says which way it is folded: folded it is
  // under 400 points on its short side, open it is over 580.
  const open = is && Math.min(innerW, innerH) >= 520;
  return { is, open };
}

function apply () {
  const next = duoState({
    ua: navigator.userAgent,
    screenW: window.screen?.width || 0,
    screenH: window.screen?.height || 0,
    innerW: window.innerWidth,
    innerH: window.innerHeight
  });
  duo.is = next.is;
  duo.open = next.open;
  const cl = document.documentElement.classList;
  cl.toggle('duo', next.is);
  cl.toggle('duo-open', next.is && next.open);
  cl.toggle('duo-folded', next.is && !next.open);
}

export function startDuo () {
  apply();
  // Opening or closing the phone is only a resize to the page.
  window.addEventListener('resize', apply);
}
