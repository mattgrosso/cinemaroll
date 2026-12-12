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
import { bannerColour } from '../assets/javascript/bannerColour.js';
import { isNativeShell } from './nativeShell.js';

// 2026-12-12: the Duo's layout is every screen's layout. Matt, after four
// days with it: the poster wall, the notice as a tile in the wall and the rest
// "could be brought over to the regular iPhones", and "a lot of the lessons
// we've learned from the duo could be applied certainly to the iPad for
// portrait and landscape … [and] to larger screens". So `is` is now true
// everywhere, and the page's own size picks the shape: narrow is `folded`
// (a phone), wide is `open` (an iPad, a desktop window, a phone on its
// side), and a wide page taller than it is wide is also `tall` (an iPad held
// upright). `phone` says the screen really is an iPhone Duo, for the few
// things that are about that phone's body: its side column's colour, the
// memory across a fold, and the page-size rule that tells its two halves apart.
export const duo = reactive({ is: false, phone: false, open: false, tall: false, native: false });

// A page this wide gets the open layout on anything that is not a Duo.
export const WIDE_PAGE = 600;

// The open phone turned upright ("open portrait", 2026-12-12): about 669 by 951,
// the phone's column still down the right. It is still OPEN (`duo-open`, so
// Home's wall, Showtimes' three across and the rest keep their open layouts,
// which fit the width), and also TALL (`duo-tall`): the two-page books (a
// film's page, the Rate page) need two wide pages and go back to the folded
// layout there, banner on top. `duoBook()` is the one test for them.
export function duoBook () {
  return duo.is && duo.open && !duo.tall;
}

export function duoState ({ ua, screenW, screenH, innerW, innerH }) {
  const short = Math.min(screenW, screenH);
  const long = Math.max(screenW, screenH);
  const phone = /iPhone/.test(ua || '') && short >= 440 && long / short < 1.6;
  // On the Duo the page, not the screen, says which way it is folded: folded
  // it is under 400 points on its short side, open it is over 580. Anything
  // else is open when the page is wide enough for the open layout.
  const open = phone ? isOpenPage(innerW, innerH) : innerW >= WIDE_PAGE;
  return { is: true, phone, open, tall: open && isTallPage(innerW, innerH) };
}

export function isTallPage (innerW, innerH) {
  return innerH > innerW;
}

export function isOpenPage (innerW, innerH) {
  return Math.min(innerW, innerH) >= 520;
}

// Once this phone has been seen to be a Duo it stays one: mid-fold, iOS can
// report a screen that fits neither shape, and losing the class for a moment
// drops the whole app back to the wide-screen layout.
const REMEMBER = 'cinemaroll.isDuo';

function remembered () {
  try { return localStorage.getItem(REMEMBER) === '1' && /iPhone/.test(navigator.userAgent); } catch { return false; }
}

function apply () {
  const root = document.documentElement;
  const next = duoState({
    ua: navigator.userAgent,
    screenW: window.screen?.width || 0,
    screenH: window.screen?.height || 0,
    // innerWidth can lag the real page for a moment after a fold; the root
    // element's own box doesn't, so the larger of the two is taken.
    innerW: Math.max(window.innerWidth, root.clientWidth),
    innerH: Math.max(window.innerHeight, root.clientHeight)
  });
  if (next.phone) {
    try { localStorage.setItem(REMEMBER, '1'); } catch { /* private mode */ }
  } else if (remembered()) {
    next.phone = true;
    const w = Math.max(window.innerWidth, root.clientWidth);
    const h = Math.max(window.innerHeight, root.clientHeight);
    next.open = isOpenPage(w, h);
    next.tall = next.open && isTallPage(w, h);
  }
  duo.is = next.is;
  duo.phone = next.phone;
  duo.open = next.open;
  duo.tall = next.tall;
  root.classList.toggle('duo', next.is);
  root.classList.toggle('duo-open', next.is && next.open);
  root.classList.toggle('duo-folded', next.is && !next.open);
  root.classList.toggle('duo-tall', next.is && next.tall);
  root.classList.toggle('duo-phone', next.phone);
  applyNative(root, next);
  if (next.phone) paintColumn();
}

// Inside the iOS shell (utils/nativeShell.js) the page covers the WHOLE
// screen, the strip under the phone's status column included (measured in the
// Duo simulator: 466x678 folded, safe-area-inset-right 84). `duo-native` moves
// the app back out of that strip and stands the rainbow bar in it instead
// (duo.scss). --duo-column is the strip's width; --duo-status is how far down
// the phone's own clock, Wi-Fi and (folded) camera reach, which iOS gives no
// measurement for. Read off screenshots: folded, the Wi-Fi ring's dots end
// at 163 points and its soft halo at about 166; open, 107 and about 110.
// The first values (156 / 112) stopped inside the halo and the rainbow's red
// showed under the ring (Matt, 2026-12-10: "the red is bleeding underneath
// the Wi-Fi indicator"), so these leave clear air below it.
export const NATIVE_COLUMN = 84;
export const NATIVE_STATUS = { folded: 178, open: 124 };

export function nativeColumnWidth (measured) {
  return measured >= 40 && measured <= 140 ? Math.round(measured) : NATIVE_COLUMN;
}

let insetProbe = null;

function measuredInset () {
  if (!insetProbe) {
    insetProbe = document.createElement('div');
    insetProbe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;top:0;left:0;padding-right:env(safe-area-inset-right)';
    document.documentElement.appendChild(insetProbe);
  }
  return parseFloat(getComputedStyle(insetProbe).paddingRight) || 0;
}

function applyNative (root, next) {
  const native = next.is && isNativeShell();
  duo.native = native;
  root.classList.toggle('duo-native', native);
  if (!native) return;
  root.style.setProperty('--duo-column', `${nativeColumnWidth(measuredInset())}px`);
  root.style.setProperty('--duo-status', `${nativeStatusHeight(window.__cinemarollStatus?.bottom, next.open)}px`);
}

// The shell says how far down the phone's status items really reach
// (window.__cinemarollStatus.bottom, from iOS's own reserved regions; in the
// simulator 174 folded). It matters because they are not a fixed height: a
// live activity (a recording, a timer) is added above the clock and pushes
// the rest down, over the settings button (Matt, 2026-12-10). The values
// above are only for a shell too old to say, or an answer that makes no sense.
// A floor too (Matt's screenshot, 2026-12-10, folded: the head drawn at 124
// with the phone's items reaching 166, the logo under the Wi-Fi ring). The
// items never end higher than about 107 open or 163 folded, so an answer
// under those is not believed. How the short answer arose was not found.
export const NATIVE_STATUS_FLOOR = { folded: 150, open: 90 };

export function nativeStatusHeight (measured, open) {
  const fallback = open ? NATIVE_STATUS.open : NATIVE_STATUS.folded;
  const floor = open ? NATIVE_STATUS_FLOOR.open : NATIVE_STATUS_FLOOR.folded;
  return Number.isFinite(measured) && measured >= floor && measured <= 420 ? Math.round(measured) : fallback;
}

// Opening or closing the phone is only a resize to the page, and iOS does not
// always say so cleanly (Matt, 2026-12-10: "I had the phone closed, and when
// I opened it … it showed the posters across the top again … we need to make
// sure that we don't miss that check"). So the shape is re-read on every
// signal there is, and again a beat later in case the numbers were stale.
let recheckTimers = [];

function recheck () {
  apply();
  recheckTimers.forEach(clearTimeout);
  recheckTimers = [150, 500, 1500].map((ms) => setTimeout(apply, ms));
}

// The phone's own column down the right edge takes the BODY's colour, so the
// body is given the colour of whatever screen is showing: the routed screen's
// own background if it has one (the film page's black, a game's felt), else
// the app's usual grey. Asked again a few times after each navigation because
// screens are loaded lazily and paint late.
const APP_GREY = '';
let paintTimers = [];

export function columnColourFor (background) {
  if (!background || background === 'transparent' || /rgba\([^)]*,\s*0\)$/.test(background)) return APP_GREY;
  return background;
}

// Folded, with the banner photo in the header, the column takes a colour
// from that photo instead (bannerColour.js).
let bannerTint = null;
let bannerShown = () => false;

function paintColumn () {
  if (!duo.phone) return;
  const screen = document.querySelector('.app-main > *');
  const own = columnColourFor(screen && getComputedStyle(screen).backgroundColor);
  // Not in the shell: it has no banner photo, and the tint showed as an orange
  // block down the column wherever the bands weren't (Matt, 2026-12-10: "I don't
  // know where that orange is coming from").
  const colour = !duo.native && !duo.open && !own && bannerTint && bannerShown() ? bannerTint : own;
  // The app's own body colour is set !important, so this must be too.
  for (const el of [document.body, document.documentElement]) {
    if (colour) el.style.setProperty('background-color', colour, 'important');
    else el.style.removeProperty('background-color');
  }
}

function paintColumnSoon () {
  paintTimers.forEach(clearTimeout);
  paintTimers = [60, 400, 1500].map((ms) => setTimeout(paintColumn, ms));
}

export function startDuo (router, store) {
  apply();
  for (const signal of ['resize', 'orientationchange', 'pageshow', 'focus']) window.addEventListener(signal, recheck);
  document.addEventListener('visibilitychange', recheck);
  window.visualViewport?.addEventListener?.('resize', recheck);
  // The iOS shell, when the phone's status items grow or shrink (never fired in a browser).
  window.addEventListener('cinemaroll-status', apply);
  window.screen?.orientation?.addEventListener?.('change', recheck);
  if (typeof ResizeObserver === 'function') new ResizeObserver(recheck).observe(document.documentElement);
  if (!duo.phone) return;
  paintColumnSoon();
  if (router) router.afterEach(paintColumnSoon);
  if (store) {
    bannerShown = () => !!store.state.showHeader && !!store.state.bannerUrl;
    const tint = async (url) => {
      bannerTint = await bannerColour(url);
      // In the iOS shell the same colour caps the rainbow, behind the phone's
      // clock (duo.scss; Matt, 2026-12-10: red running all the way up was
      // wrong, "make the color above the red settings button be derived from
      // the poster or the banner image … just for that top section").
      if (bannerTint && store.state.bannerUrl === url) document.documentElement.style.setProperty('--duo-cap', bannerTint);
      // Only if the header still shows the photo that was measured.
      if (store.state.bannerUrl === url) paintColumn();
    };
    store.watch((state) => state.bannerUrl, tint, { immediate: true });
    store.watch((state) => state.showHeader, paintColumnSoon);
  }
}
