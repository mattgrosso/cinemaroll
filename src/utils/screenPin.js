// screenPin - house module: keeps the bug button (and anything marked
// data-pin-bottom) at the real bottom of the screen in the installed app.
// Byte-identical in every app; change it here and copy it to the rest.
//
// TWO iOS FAULTS, both seen on Matt's iPhone (iOS 27.0.1), neither our CSS:
//
// 1. A SHORT PAGE (2026-10-30). iOS leaves the installed app's layout
//    viewport short (innerHeight cut) and doesn't restore it, so
//    `position: fixed; bottom: ...` rides up by the cut. We remember the
//    tallest the page has been at this width and slide pinned things down by
//    the difference.
//
// 2. A PHANTOM KEYBOARD (2026-11-01, Matt: "sticky elements have all gone to
//    shit on a bunch of my apps"). The page is its whole height, but iOS's
//    visible view (window.visualViewport) is a keyboard's height short and
//    often pushed down, with no keyboard on screen and no text box focused -
//    within seconds of opening an app, before anything was typed (Newsprinted's
//    automatic reports, 2026-10-31: 511 of 812, 70-112 down). iOS then hangs
//    fixed and sticky things from the bottom of that shrunken view, so they
//    float up the screen; it can last until the app is left. Reproduced in the
//    iOS 26.5 simulator (~/code/sticky-lab): keyboard up, Home, back.
//    What we do, as Newsprinted found first on the phone itself:
//      - while it lasts, slide pinned things down by the band iOS hides;
//      - once the page is still, clear it, stronger each time until one
//        works: let go of focus, focus-and-drop a hidden read-only box (what
//        cleared it on Matt's phone, in 0.8 s), grow the page a pixel for a
//        frame.
//    The phantom is also handled in Safari itself, not just the installed
//    app (Nba Tonight, 2026-11-05: Seth's tab bar stopped mid-screen as he
//    scrolled, in Safari). The short-page fix stays installed-only: Safari's
//    own toolbars change the page's height on purpose.
//
// THE SHORT-PAGE FIX IS FOR A PHONE HELD AS IT IS (2026-11-11: Nba Tonight's
// tab bar was gone on Matt's iPad). iOS keeps screen.width and screen.height
// at the PORTRAIT numbers however the thing is held, so a page on its side
// (820 tall on an "1180" screen) was read as cut short and its pinned things
// were slid 298px below the screen. Two rules now: the page is measured
// against the screen as it is held (`heldHeight`), and on anything bigger
// than a phone the short-page fix is off (`fixedWindow`): an iPad's window
// can be any size (Split View, Slide Over, its own windows), so a short
// window says nothing, and the fault has only ever been seen on phones. The
// phantom keyboard is still handled everywhere.
//
// A VISIBLE VIEW OF NO SIZE AT ALL (2026-11-15, Movie Hat, iOS 18.7 /
// Safari 27.2, installed): iOS reported the visible view as -33554432 tall
// (minus 2 to the 25th, a junk number, not a measurement). Read as a
// phantom keyboard 33 million pixels deep, it ran the cures every second for
// as long as it lasted, each one letting go of focus and nudging the scroll:
// Matt's request screen bounced up and down while he tried to type. A view
// that is not a positive, finite height is now no view at all (`realView`):
// no phantom, no cure.
//
// A BOTTOM THAT ISN'T THERE (2026-12-04, Hello Again, iOS 18.7 / Safari
// 27.2, installed: "the elements that we are trying to have position sticky
// at the bottom of the page just slid up the screen with me until I opened
// the keyboard"). The visible view said -62 tall, junk, so since Movie Hat
// nothing was done at all - and the bug button sat 267px down an 812px page,
// riding up as the page scrolled. So we stop trusting iOS's numbers for this
// and measure the fault itself: a hidden, empty thing pinned `bottom: 0`
// (the probe) shows where iOS is really hanging bottom-pinned things right
// now. If that is well above the page's bottom (`driftFor`), everything hung
// from the bottom slides down by the difference - looked at again on every
// scroll, since this one moves with the page. The cures run too, once when
// it starts and then at most every 30 seconds while it lasts (`CURE_AGAIN`),
// never while a text box has the keyboard: Movie Hat's bouncing came from
// curing every second.
//
// A REMEMBERED PAGE TALLER THAN THE SCREEN (2026-12-06, iNat ID, iOS 18.7
// / Safari 27.2, installed: Carrie's review buttons vanished). The page was
// once read as 1045 tall on an 874 screen - iOS junk again - and kept as the
// page's full height, so from then on an 812 page looked 233 short and every
// bottom-pinned thing was slid 233px off the bottom of the screen. A page is
// never remembered taller than the screen it is on (`looksWhole`), and one
// already remembered that way is thrown out (`gapFor`, and `apply` forgets it).
//
// A TOP THAT SCROLLS AWAY (2026-12-09, Cinema Roll, iOS 18.7 / Safari 27.2,
// installed: "the bug button is sort of sticky but not really at the top, so
// once I scroll down I can't see it anymore"). The same fault as Hello
// Again's: iOS was carrying fixed things along with the page (drift 121 at
// scrollY 121). That moves top-pinned things too, and only bottom-hung ones
// were ever slid back, so the top-right bug button rode up off the screen. A
// second hidden thing pinned `top: 0` (the top probe) shows where iOS hangs
// the top now; if it is off by more than a few pixels (`topDriftFor`), the
// things pinned to the top slide back by that much.
//
// A pinned thing inside another pinned thing (a bug button in a pinned tab
// bar) rides along with its parent and is not slid again.
//
// `window.__screenPin` says what it has seen (for a bug report or the console).
// `atTap` is the scene the moment a pinned thing was touched - for the bug
// button, before the report box opens and its keyboard changes everything
// (2026-11-05: Hello Again's bug button rode up on iOS 27.2 with this module
// running, and the report's sizes were taken with the keyboard up, so they
// said nothing). `leftAlone` counts the times a phantom keyboard was up and a
// bottom-pinned thing was NOT slid, because it looked already at the bottom.

const TOP_MIN = 8 // the top probe should read exactly 0; a few pixels is rounding
const STUCK_MIN = 120 // smaller differences are toolbars and rounding, not the bug
const SHORT = 0.75 // a page under 3/4 of the screen is never trusted as "full"
const STATUS_BAR = 62 // with nothing remembered yet: the screen less the status bar
const PHONE_MAX = 600 // a screen's shorter side: phones are under this, every iPad is over
const STORE = 'house:screenPin:tallest'
const PINNED = '.bug-trigger, .bug-report-trigger, [data-pin-bottom]'
const STILL = 300 // the cures wait until the page hasn't scrolled for this long
const CURE_WAIT = 400 // each cure gets this long to work
const CURE_AGAIN = 30000 // while a fault lasts, the cures run again no sooner than this

const isStandalone = () => window.navigator.standalone === true ||
  window.matchMedia?.('(display-mode: standalone)').matches === true

const TEXT_TYPES = /^(text|search|url|email|tel|number|password)$/
/** A text box has the keyboard up: the page is short on purpose. Our own hidden box doesn't count. */
export function typing (el = document.activeElement) {
  if (!el || el.dataset?.screenPinCure) return false
  if (el.isContentEditable || el.tagName === 'TEXTAREA') return true
  return el.tagName === 'INPUT' && TEXT_TYPES.test(el.type || 'text')
}

/**
 * The screen's height as it is held now. iOS reports the portrait width and
 * height whichever way up it is; on its side the height is the shorter one.
 */
export function heldHeight ({ screenWidth = 0, screenHeight = 0, landscape = false }) {
  if (!screenWidth || !screenHeight) return screenHeight || 0
  return landscape ? Math.min(screenWidth, screenHeight) : Math.max(screenWidth, screenHeight)
}

/**
 * Does the page always fill the screen here (a phone)? Only then can a short
 * page be told from a small window. Unknown screen: assume a phone.
 */
export function fixedWindow ({ screenWidth = 0, screenHeight = 0 }) {
  if (!screenWidth || !screenHeight) return true
  return Math.min(screenWidth, screenHeight) < PHONE_MAX
}

/**
 * How far to slide the pinned things down for a short page, given the
 * remembered tallest page (0 if none), the page's height now, the screen's
 * height, and whether we're installed. Pure, for the tests.
 */
export function gapFor ({ tallest = 0, height, screenHeight = 0, standalone = true }) {
  if (!standalone || !height) return 0
  if (screenHeight && tallest > screenHeight) tallest = 0 // junk, never the real page
  let full = Math.max(tallest, height)
  if (!tallest && screenHeight && height < screenHeight * SHORT) full = screenHeight - STATUS_BAR
  const gap = full - height
  return gap >= STUCK_MIN ? gap : 0
}

/** Should this height be remembered as the page's full height? */
export function looksWhole ({ height, screenHeight = 0, standalone = true }) {
  if (screenHeight && height > screenHeight) return false // taller than the screen: junk
  return !(standalone && screenHeight && height < screenHeight * SHORT)
}

/** Is this a height iOS could really mean? Not junk like -33554432, NaN or 0. */
export function realView (h) {
  return typeof h === 'number' && Number.isFinite(h) && h > 0 && h < 100000
}

/**
 * The phantom keyboard: is iOS's visible view a keyboard short with no text
 * box focused (and not pinch-zoomed)? `band` is how much of the page lies
 * below that view's bottom: how far up iOS has hung the pinned things.
 */
export function phantomBand ({ innerHeight, vvHeight, vvTop = 0, scale = 1, typingNow = false }) {
  if (typingNow || scale > 1.01 || !realView(vvHeight)) return 0
  if (innerHeight - vvHeight < STUCK_MIN) return 0
  const band = Math.round(innerHeight - vvTop - vvHeight)
  return band >= STUCK_MIN ? band : 0
}

/**
 * A bottom that isn't there: how far above the page's bottom iOS is hanging
 * bottom-pinned things, from the probe's top (where `bottom: 0` lands now).
 * No probe reading (0, not laid out, junk), a text box typing or a pinch
 * zoom: 0. Pure, for the tests.
 */
export function driftFor ({ innerHeight, probeTop, typingNow = false, scale = 1 }) {
  if (typingNow || scale > 1.01) return 0
  if (typeof probeTop !== 'number' || !Number.isFinite(probeTop) || probeTop <= 0) return 0
  const drift = Math.round(innerHeight - probeTop)
  return drift >= STUCK_MIN ? drift : 0
}

/**
 * A top that scrolls away: how far from the page's top iOS is hanging
 * top-pinned things, from the top probe's top (where `top: 0` lands now).
 * Signed: -121 means they sit 121px above where they belong. Junk, a text
 * box typing or a pinch zoom: 0. Pure, for the tests.
 */
export function topDriftFor ({ probeTop, typingNow = false, scale = 1 }) {
  if (typingNow || scale > 1.01) return 0
  if (typeof probeTop !== 'number' || !Number.isFinite(probeTop) || Math.abs(probeTop) >= 100000) return 0
  const drift = Math.round(probeTop)
  return Math.abs(drift) >= TOP_MIN ? drift : 0
}

/**
 * Is this thing hung from the bottom (not pinned to the top)? Its unslid top
 * is in the lower half of the view things are hung in now: the page, less
 * any drift. Pure, for the tests.
 */
export function hungFromBottom ({ top, slid = 0, innerHeight, drift = 0 }) {
  return top - slid > (innerHeight - drift) / 2
}

/**
 * How far one pinned thing slides. `gap` (a short page) always applies: the
 * real screen goes on below the page. `band` (a phantom keyboard) applies
 * only when WebKit really did hang the thing from the shrunken view - its
 * untranslated bottom sits at or above that view's bottom. A thing already
 * at the page's true bottom is NOT slid, or it would leave the screen: iNat
 * ID's bug button vanished that way on Carrie's phone (2026-11-03).
 * `bottom` is the thing's bottom as drawn now, `slid` what it is slid by now.
 */
export function slideFor ({ bottom, slid = 0, gap = 0, band = 0, vvTop = 0, vvHeight = 0, drift = 0 }) {
  // Measured beats reported: if the probe shows where things really hang, that's the slide.
  if (drift) return gap + drift
  const base = bottom - slid
  const hung = band && vvHeight ? base <= vvTop + vvHeight + 2 : false
  return gap + (hung ? band : 0)
}

const slidBy = (el) => { const m = /^0 (-?[\d.]+)px$/.exec(el.style.translate || ''); return m ? Number(m[1]) : 0 }

let tallest = {}
let last = null
let scrolledAt = 0
let curing = false
let heldCure = null
let curedAt = 0
let probe = null
let topProbe = null
const report = { topDrift: 0, topDriftSeen: 0, lastTopDrift: null, gap: 0, stuckSeen: 0, lastStuck: null, phantom: 0, phantomSeen: 0, lastPhantom: null, drift: 0, driftSeen: 0, lastDrift: null, lastCure: null, leftAlone: 0, lastLeftAlone: null, atTap: null }

function read () {
  try { tallest = JSON.parse(window.localStorage.getItem(STORE) || '{}') || {} } catch { tallest = {} }
}
function keep () {
  try { window.localStorage.setItem(STORE, JSON.stringify(tallest)) } catch { /* private mode: memory only */ }
}

function landscapeNow () {
  const type = window.screen?.orientation?.type
  if (type) return type.startsWith('landscape')
  if (typeof window.orientation === 'number') return Math.abs(window.orientation) === 90
  return window.innerWidth > window.innerHeight
}
/** The screen's height as held, and whether the short-page fix applies on this screen at all. */
function screenNow () {
  const screenWidth = window.screen?.width || 0
  const screenHeight = window.screen?.height || 0
  return {
    screenHeight: heldHeight({ screenWidth, screenHeight, landscape: landscapeNow() }),
    fixed: fixedWindow({ screenWidth, screenHeight }),
  }
}

function phantomNow () {
  const vv = window.visualViewport
  if (!vv) return 0
  return phantomBand({ innerHeight: window.innerHeight, vvHeight: vv.height, vvTop: vv.offsetTop || 0, scale: vv.scale || 1, typingNow: typing() })
}

/** The probe: an empty, unseen thing pinned `bottom: 0`. Its top is where iOS hangs the bottom now. */
function probeTop () {
  if (!document.body) return 0
  if (!probe || !probe.isConnected) {
    probe = document.createElement('div')
    probe.dataset.screenPinProbe = '1'
    probe.setAttribute('aria-hidden', 'true')
    probe.style.cssText = 'position:fixed;left:0;bottom:0;width:1px;height:0;visibility:hidden;pointer-events:none'
    document.body.appendChild(probe)
  }
  return probe.getBoundingClientRect().top
}
function driftNow () {
  return driftFor({ innerHeight: window.innerHeight, probeTop: probeTop(), typingNow: typing(), scale: window.visualViewport?.scale || 1 })
}
/** The top probe: an empty, unseen thing pinned `top: 0`. Its top is where iOS hangs the top now. */
function topProbeTop () {
  if (!document.body) return 0
  if (!topProbe || !topProbe.isConnected) {
    topProbe = document.createElement('div')
    topProbe.dataset.screenPinTop = '1'
    topProbe.setAttribute('aria-hidden', 'true')
    topProbe.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:0;visibility:hidden;pointer-events:none'
    document.body.appendChild(topProbe)
  }
  return topProbe.getBoundingClientRect().top
}
function topDriftNow () {
  return topDriftFor({ probeTop: topProbeTop(), typingNow: typing(), scale: window.visualViewport?.scale || 1 })
}
/** Something is out of place that a cure might clear. */
const faultNow = () => phantomNow() || driftNow() || topDriftNow()

function apply () {
  const root = document.documentElement
  const standalone = isStandalone()
  const width = window.innerWidth
  const height = window.innerHeight
  const { screenHeight, fixed } = screenNow()
  let gap = 0
  if (standalone && fixed && !typing()) {
    if (screenHeight && tallest[width] > screenHeight) { delete tallest[width]; keep() }
    if (height > (tallest[width] || 0) && looksWhole({ height, screenHeight, standalone })) { tallest[width] = height; keep() }
    gap = gapFor({ tallest: tallest[width] || 0, height, screenHeight, standalone })
  }
  if (gap && !report.gap) { report.stuckSeen += 1; report.lastStuck = { gap, height, at: new Date().toISOString() } }
  report.gap = gap
  const band = phantomNow()
  if (band && !report.phantom) {
    report.phantomSeen += 1
    report.lastPhantom = { band, vv: Math.round(window.visualViewport.height), top: Math.round(window.visualViewport.offsetTop || 0), at: new Date().toISOString() }
    setTimeout(cure, 0)
  }
  report.phantom = band
  const drift = driftNow()
  if (drift && !report.drift) {
    report.driftSeen += 1
    report.lastDrift = { drift, page: height, scrollY: Math.round(window.scrollY), at: new Date().toISOString() }
    setTimeout(cure, 0)
  }
  report.drift = drift
  const topDrift = topDriftNow()
  if (topDrift && !report.topDrift) {
    report.topDriftSeen += 1
    report.lastTopDrift = { topDrift, scrollY: Math.round(window.scrollY), at: new Date().toISOString() }
    setTimeout(cure, 0)
  }
  report.topDrift = topDrift
  const total = gap + (drift || band)
  const value = `${total}px`
  if (value !== last) { last = value; root.style.setProperty('--screen-pin-gap', value) }
  // Things hung from the bottom slide by the bottom's faults; things pinned to
  // the top (Thunder, Space Base, Cinema Roll's top-right bug button) slide
  // only when the top itself has moved (`topDrift`), back by that much.
  const vv = window.visualViewport
  for (const el of document.querySelectorAll(PINNED)) {
    if (el.parentElement?.closest(PINNED)) { if (el.style.translate) el.style.translate = ''; continue }
    const rect = el.getBoundingClientRect()
    const slid = slidBy(el)
    const low = drift ? hungFromBottom({ top: rect.top, slid, innerHeight: height, drift }) : rect.top > height / 2
    const px = low
      ? (total ? slideFor({ bottom: rect.bottom, slid, gap, band, vvTop: vv?.offsetTop || 0, vvHeight: vv?.height || 0, drift }) : 0)
      : -topDrift
    if (band && !drift && total && low && px === gap) {
      report.leftAlone += 1
      report.lastLeftAlone = scene(el)
    }
    const want = px ? `0 ${px}px` : ''
    if (el.style.translate !== want) el.style.translate = want
  }
}

/** The whole scene around one pinned thing, rounded, for `atTap` and `lastLeftAlone`. */
function scene (el) {
  const vv = window.visualViewport
  const r = el?.getBoundingClientRect?.()
  const n = (x) => (x == null ? null : Math.round(x))
  return {
    at: new Date().toISOString(),
    standalone: isStandalone(),
    page: `${window.innerWidth}x${window.innerHeight}`,
    screen: n(window.screen?.height),
    held: n(screenNow().screenHeight),
    fixed: screenNow().fixed,
    tallest: tallest[window.innerWidth] || 0,
    vv: vv ? { h: n(vv.height), top: n(vv.offsetTop || 0), scale: vv.scale || 1 } : null,
    gap: report.gap,
    band: report.phantom,
    drift: report.drift,
    probe: probe ? n(probe.getBoundingClientRect().top) : null,
    topProbe: topProbe ? n(topProbe.getBoundingClientRect().top) : null,
    topDrift: report.topDrift,
    el: r ? { top: n(r.top), bottom: n(r.bottom), slid: slidBy(el) } : null,
    focus: document.activeElement?.tagName || null,
    typing: typing(),
    scrollY: n(window.scrollY),
  }
}

// ----- clearing a phantom keyboard, stronger each time until one works
function letGo () {
  const el = document.activeElement
  if (el && el !== document.body) el.blur?.()
  window.scrollTo(window.scrollX, window.scrollY)
}
function hiddenBox () {
  const box = document.createElement('input')
  box.dataset.screenPinCure = '1'
  box.readOnly = true
  box.setAttribute('inputmode', 'none')
  box.setAttribute('aria-hidden', 'true')
  box.tabIndex = -1
  box.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;font-size:16px;border:0;padding:0;pointer-events:none'
  document.body.appendChild(box)
  try { box.focus({ preventScroll: true }) } catch { box.focus() }
  box.blur()
  box.remove()
  window.scrollTo(window.scrollX, window.scrollY)
}
function regrow () {
  const root = document.documentElement
  const was = root.style.minHeight
  const y = window.scrollY
  root.style.minHeight = `${window.innerHeight + 1}px`
  window.scrollTo(window.scrollX, y + 1)
  requestAnimationFrame(() => { root.style.minHeight = was; window.scrollTo(window.scrollX, y) })
}
const CURES = [['let go', letGo], ['hidden box', hiddenBox], ['regrow', regrow]]

function cure () {
  if (curing || typing() || !faultNow()) return
  // Once when a fault starts, then no more often than CURE_AGAIN while it lasts.
  if (curedAt && Date.now() - curedAt < CURE_AGAIN) return
  // Never mid-scroll: the cures re-ask the scroll position, which would stop a flick dead.
  const since = Date.now() - scrolledAt
  if (since < STILL) { if (!heldCure) heldCure = setTimeout(() => { heldCure = null; cure() }, STILL - since + 20); return }
  curing = true
  curedAt = Date.now()
  const started = Date.now()
  const step = (i) => {
    if (!faultNow()) {
      report.lastCure = { worked: i === 0 ? 'gone by itself' : CURES[i - 1][0], ms: Date.now() - started, at: new Date().toISOString() }
      curing = false; apply(); return
    }
    if (typing()) { curing = false; apply(); return } // someone started typing: hands off
    if (i === CURES.length) {
      report.lastCure = { worked: 'none', at: new Date().toISOString() }
      curing = false; apply(); return
    }
    CURES[i][1]()
    setTimeout(() => step(i + 1), CURE_WAIT)
  }
  step(0)
}

/** Start watching. Safe to call more than once. */
export function watchScreenPin () {
  if (typeof window === 'undefined' || window.__screenPin) return
  window.__screenPin = report // for a bug report or the console: is the page cut short, or a phantom keyboard up?
  read()
  const settle = () => { apply(); setTimeout(apply, 350) }
  apply()
  window.addEventListener('resize', apply)
  window.addEventListener('orientationchange', () => setTimeout(apply, 300))
  // A drifted bottom moves with the page, so look again on scroll (once a frame at most).
  let frame = 0
  window.addEventListener('scroll', () => {
    scrolledAt = Date.now()
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; apply() })
  }, { passive: true })
  // Before anything a tap opens (the bug report box, its keyboard) can change the picture.
  document.addEventListener('pointerdown', (e) => {
    const el = e.target?.closest?.(PINNED)
    if (el) report.atTap = scene(el)
  }, { capture: true, passive: true })
  window.visualViewport?.addEventListener('resize', apply)
  window.visualViewport?.addEventListener('scroll', apply)
  document.addEventListener('focusin', (e) => { if (!e.target?.dataset?.screenPinCure) apply() })
  document.addEventListener('focusout', (e) => { if (!e.target?.dataset?.screenPinCure) setTimeout(settle, 50) })
  document.addEventListener('visibilitychange', () => { if (!document.hidden) settle() })
  window.addEventListener('pageshow', settle)
  // iOS cuts and restores the page without always firing an event, so look
  // once a second too (a few reads; nothing is written unless it changed).
  setInterval(() => { if (!document.hidden) { apply(); if ((report.phantom || report.drift) && !curing) cure() } }, 1000)
}

watchScreenPin()
