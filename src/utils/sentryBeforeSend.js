// What leaves for Sentry, and what doesn't.
import { scrubEvent } from './scrubUrl.js';
import { labelBurst } from './burstLabel.js';
import { isStaleChunkError, staleChunkReloadTriggered } from './staleChunkReload.js';

function describes (event, hint) {
  return hint?.originalException?.message
    || event?.exception?.values?.[0]?.value
    || event?.message
    || '';
}

/**
 * Capacitor's own console bridge in the iOS shell (docs/ios-shell.md). It
 * sends every console line to Xcode through the `bridge` message handler and,
 * when that handler is briefly gone, catches the TypeError and console.errors
 * it, which captureConsole filed as a Cinema Roll error (Sentry, 2026-12-10,
 * during an update download). Nothing but a line for Xcode was lost. The
 * page's own handlers (cinemarollAuth and the rest) are not matched.
 */
const SHELL_CONSOLE_BRIDGE = /messageHandlers\.bridge\b/;

/**
 * The iOS shell's blank-screen trail (docs/ios-shell.md): "The iOS shell saw a
 * blank screen: [when, how] | +4s load=1 ... | ...". One look that was blank
 * and no heal, no freeze, means the next look 3 seconds later saw a drawn page:
 * an ordinary load after coming back (Sentry, 2026-12-20: "+4s load=1 prog=28
 * snap=drawn screen=flat"). Dropped. Two or more looks, a heal, a "left alone"
 * or a frozen page still go out.
 */
const SHELL_BLANK = 'The iOS shell saw a blank screen: ';
export function isLoneBlankLook (message) {
  if (!message.startsWith(SHELL_BLANK)) return false;
  const entries = message.slice(SHELL_BLANK.length).split(' | ').filter((part) => !part.startsWith('['));
  return entries.length === 1 && /^\+\d+s load=/.test(entries[0]);
}

/**
 * A stale-chunk failure that the router has already answered with a reload
 * is self-healing, so it is dropped: every deploy would otherwise open a new
 * Sentry issue (the chunk's hash is in the message) and a new Bug Desk card
 * for a page that fixed itself a moment later. One that did NOT get a reload
 * (the once-per-route guard) still goes out — that screen is dead.
 */
/**
 * Firebase Auth's hidden helper frame timing out (Sentry, 2026-12-27: an
 * iPhone web view, signed in, every account check answered). Auth loads that
 * frame at start-up for popup sign-in only and, when it doesn't answer in
 * time, rejects a promise nobody holds with auth/network-request-failed. No
 * Cinema Roll code is on its trail and nothing was lost. Only the UNCAUGHT
 * one is dropped: every sign-in the app starts catches its own failure and
 * shows it (authErrors.js), so those never come this way.
 */
const AUTH_NETWORK = 'auth/network-request-failed';
export function isUncaughtAuthNetworkError (event, hint) {
  const reason = hint?.originalException;
  const said = reason?.code === AUTH_NETWORK || describes(event, hint).includes(AUTH_NETWORK);
  if (!said) return false;
  const mechanism = event?.exception?.values?.[0]?.mechanism;
  return mechanism?.handled === false;
}

/** The same rejection as the app's own handler sees it (ErrorLogService). */
export function isAuthNetworkRejection (reason) {
  return reason?.code === AUTH_NETWORK || String(reason?.message ?? reason ?? '').includes(AUTH_NETWORK);
}

export function beforeSendError (event, hint) {
  if (isUncaughtAuthNetworkError(event, hint)) return null;
  if (SHELL_CONSOLE_BRIDGE.test(describes(event, hint))) return null;
  if (isLoneBlankLook(describes(event, hint))) return null;
  if (staleChunkReloadTriggered() && isStaleChunkError({ message: describes(event, hint) })) return null;
  return scrubEvent(event);
}

/**
 * A performance transaction: credentials out, then tagged with the burst
 * that would make Sentry call it an "N+1 API Call" (utils/burstLabel.js), so
 * the alert names its cause.
 */
export function beforeSendTransaction (event) {
  return labelBurst(scrubEvent(event));
}

/**
 * A page Sentry should stay out of entirely: a production build served from
 * this machine (scripts/perf-tour.mjs, `vite preview`, a screenshot run), or
 * any automated browser — Playwright, Puppeteer and Selenium all set
 * `navigator.webdriver`. Those are tests, not users, and their errors reached
 * Sentry as if from the live site (2026-10-08: a stale-chunk error from
 * HeadlessChrome at localhost; 2026-10-14: a tester run against
 * cinemaroll.org whose Playwright blocked the service worker, so
 * register-service-worker crashed reading `.waiting` off nothing).
 */
export function isTestBrowser (win = typeof window !== 'undefined' ? window : undefined) {
  if (!win) return false;
  if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(win.location?.hostname || '')) return true;
  return win.navigator?.webdriver === true;
}
