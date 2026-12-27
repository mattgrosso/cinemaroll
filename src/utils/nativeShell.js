// Cinema Roll inside its own iOS shell (ios/, started 2026-12-10).
//
// The shell is a frame around THIS website: it loads cinemaroll.org, so every
// web deploy reaches it like any other browser. Matt runs it on his iPhone Duo
// so the page can draw under the phone's own status column (a web page in
// Safari or on the Home Screen stops short of it). Everyone else uses the
// website as before, and nothing in this file does anything for them: every
// export is a no-op unless the shell's mark is in the user agent.
//
// What the shell does that the page can't:
//   - Google sign-in. Google refuses embedded web views, so the shell opens
//     the system sign-in sheet (real Safari) on /#/native-signin, that page
//     signs in with Google and hands back Google's own tokens through
//     cinemaroll://auth, and the page signs in to Firebase with them.
//   - (later) notifications through Apple's service; a web view has no Push API.

const MARK = /CinemaRollNative\/(\d+)/;

/** The shell's version number, or 0 in every ordinary browser. */
export function nativeShellVersion (ua = (typeof navigator !== 'undefined' ? navigator.userAgent : '')) {
  const found = MARK.exec(ua || '');
  return found ? Number(found[1]) : 0;
}

export function isNativeShell (ua) {
  return nativeShellVersion(ua) > 0;
}

function post (name, body) {
  const handler = window.webkit?.messageHandlers?.[name];
  if (!handler) return false;
  handler.postMessage(body);
  return true;
}

// One sign-in at a time. The shell answers by calling
// window.__cinemarollAuthResult({ idToken, accessToken } | { error }).
let waiting = null;

/**
 * Ask the shell to sign in with Google. `account` is 'cinemaroll' or 'hat'
 * (Movie Hat always offers the account chooser). Resolves with Google's
 * tokens; rejects with an Error whose `code` is 'auth/popup-closed-by-user'
 * when the sheet was dismissed, so callers treat it like a closed popup.
 */
export function nativeGoogleSignIn (account = 'cinemaroll') {
  if (waiting) waiting.reject(cancelled());
  return new Promise((resolve, reject) => {
    waiting = { resolve, reject };
    window.__cinemarollAuthResult = (result) => {
      const mine = waiting;
      waiting = null;
      if (!mine) return;
      if (result?.accessToken || result?.idToken) mine.resolve(result);
      else if (!result?.error || result.error === 'cancelled') mine.reject(cancelled());
      else mine.reject(new Error(result.error));
    };
    if (!post('cinemarollAuth', { account })) {
      waiting = null;
      reject(new Error('Sign-in is not available in this version of the app.'));
    }
  });
}

function cancelled () {
  const error = new Error('Sign-in was cancelled.');
  error.code = 'auth/popup-closed-by-user';
  return error;
}

/** Put the shell's classes on <html> so styles can tell (assets/scss/duo.scss). */
export function markNativeShell (root = document.documentElement) {
  if (!isNativeShell()) return false;
  root.classList.add('native-shell');
  return true;
}

// ---- Notifications (shell 2 and up) ---------------------------------------
// A web view has no Push API, so the shell registers with Apple itself and
// tells the page its device token; the page files that beside the account's
// web subscriptions and the push Lambdas send to it through Apple
// (aws-lambda/apnsSend.js). The shell keeps window.__cinemarollDevice current:
// { token, sandbox, permission: 'granted' | 'denied' | 'default' }.

export function nativePushAvailable () {
  return nativeShellVersion() >= 2;
}

export function nativeDevice () {
  const device = typeof window !== 'undefined' ? window.__cinemarollDevice : null;
  return device && typeof device === 'object' ? device : null;
}

/**
 * Ask iOS for permission (from a tap) and wait for the device token.
 * Resolves with the device; rejects with a sentence the settings screen
 * shows as it is.
 */
export function requestNativePush ({ timeoutMs = 90000 } = {}) {
  return new Promise((resolve, reject) => {
    let timer = null;
    const settle = () => {
      const device = nativeDevice();
      if (device?.permission === 'denied') {
        finish();
        reject(new Error('Notifications are turned off for Cinema Roll in the iPhone\'s Settings.'));
      } else if (device?.permission === 'granted' && device.token) {
        finish();
        resolve(device);
      }
    };
    const finish = () => {
      clearTimeout(timer);
      window.removeEventListener('cinemaroll-device', settle);
    };
    window.addEventListener('cinemaroll-device', settle);
    timer = setTimeout(() => {
      finish();
      reject(new Error('The iPhone didn\'t answer. Try again in a moment.'));
    }, timeoutMs);
    if (!post('cinemarollPush', { op: 'enable' })) {
      finish();
      reject(new Error('Notifications are not available in this version of the app.'));
    }
  });
}

/** The icon's number. Zero clears it. */
export function setNativeBadge (count) {
  return post('cinemarollBadge', Math.max(0, Number(count) || 0));
}

/**
 * Take down delivered notifications: all of them, or those whose tag `match`
 * accepts. The shell lists what is showing and the page picks.
 */
export function clearNativeNotifications (match = null) {
  if (!match) return post('cinemarollClear', { all: true });
  window.__cinemarollDelivered = (shown) => {
    const ids = (Array.isArray(shown) ? shown : []).filter((n) => match(n?.tag || '')).map((n) => n.id);
    if (ids.length) post('cinemarollClear', { ids });
  };
  return post('cinemarollDelivered', {});
}

/**
 * The tags of the notifications still showing (report 2026-12-18: a waiting
 * "New showtimes" push says how many films, so Home can show the number
 * before the board is read again). Resolves [] if the shell doesn't answer.
 */
export function listNativeNotificationTags (timeoutMs = 1500) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve([]), timeoutMs);
    window.__cinemarollDelivered = (shown) => {
      clearTimeout(timer);
      resolve((Array.isArray(shown) ? shown : []).map((n) => n?.tag || ''));
    };
    if (!post('cinemarollDelivered', {})) { clearTimeout(timer); resolve([]); }
  });
}

/**
 * The shell found its screen blank and loaded the site again (AppDelegate
 * `heal`, 2026-12-11), leaving what it saw in `?healed=`. Returns that note
 * and takes it out of the address; null on every ordinary load.
 */
export function takeHealNote (loc = window.location, history = window.history) {
  let note = null;
  try {
    const params = new URLSearchParams(loc.search || '');
    note = params.get('healed');
    if (note === null) return null;
    params.delete('healed');
    const rest = params.toString();
    history.replaceState(history.state, '', `${loc.pathname}${rest ? `?${rest}` : ''}${loc.hash || ''}`);
  } catch { /* the note still gets reported */ }
  return note;
}

// ---------------------------------------------------------------------------
// What the page was busy with, told to the shell (2026-12-13).
//
// Matt's screen froze on the phone four times in three days (taps dead, a
// turned phone not laid out again, then blank), and nothing could be made to
// do it here. The phone's own report for one of them shows this page's script
// spinning for minutes in deeply nested calls, which is what Vue drawing
// components over and over looks like. A frozen page cannot say what it was
// doing, so it says so BEFORE: once a second, if components were redrawn
// more than a few hundred times, the busiest ones and the screen go to the
// shell, which writes them to a file on the phone (AppDelegate `crumb`).
// Costs one counter per redraw. Nothing is sent on a quiet second.
export const BUSY_REDRAWS = 300;

// A redraw storm that never lets go (Sentry, 2026-12-15): the page froze on a
// film's page the moment the phone was folded, and the journal had nothing
// from it, because the once-a-second report is a timer and a page stuck in
// one long run of redraws never gives a timer its turn. So the redraws are
// counted where they happen (beforeUpdate runs inside every component redraw,
// even when Vue keeps redrawing in one go; `updated` waits until the run ends)
// and a run this long is told from INSIDE it, the first time and every
// STORM_EVERY after. The shell's message handler still runs while the page is
// stuck, so this reaches the journal and the heal's note.
export const STORM_REDRAWS = 1000;
export const STORM_EVERY = 5000;

export function busiest (counts, most = 6) {
  return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, most).map(([name, n]) => `${name} ${n}`).join(', ');
}

/** Whether a run of `total` redraws since the last tick is told now. */
export function isStormMark (total) {
  return total >= STORM_REDRAWS && (total - STORM_REDRAWS) % STORM_EVERY === 0;
}

// What a component is called in a busy line (Sentry, 2026-12-15: launch on
// Home redrew some component 700 times a second, and every line said only
// "anonymous"). A production build keeps no file names, and most components
// here have no `name`, so an unnamed one is told by what it draws: its root
// element's tag and first class, under its nearest named parent.
export function componentLabel (vm) {
  const named = (o) => o && (o.name || o.__name || (o.__file || '').split('/').pop().replace(/\.vue$/, ''));
  const own = named(vm?.$options);
  if (own) return own;
  const el = vm?.$el;
  const element = el && el.nodeType === 1 ? el : el?.nextElementSibling;
  const cls = element ? String(element.getAttribute?.('class') || '').trim().split(/\s+/)[0] : '';
  const drawn = element ? `${element.tagName.toLowerCase()}${cls ? '.' + cls : ''}` : 'anonymous';
  let parent = vm?.$parent;
  let depth = 0;
  while (parent && depth < 6 && !named(parent.$options)) { parent = parent.$parent; depth += 1; }
  const under = parent ? named(parent.$options) : '';
  return under ? `${under}>${drawn}` : drawn;
}

export function watchRedraws (app, { every = 1000, shell = isNativeShell(), now = () => Date.now(), post: send = (body) => post('cinemarollCrumb', body), where = () => window.location.hash.slice(0, 60) } = {}) {
  if (!shell) return null;
  let counts = {};
  let total = 0;
  let last = now();
  const size = () => `${window.innerWidth}x${window.innerHeight}`;
  app.mixin({
    beforeUpdate () {
      const name = componentLabel(this);
      counts[name] = (counts[name] || 0) + 1;
      total += 1;
      if (isStormMark(total)) {
        send({ at: where(), redraws: total, late: Math.max(0, Math.round(now() - last - every)), busiest: busiest(counts), size: size(), storm: true });
      }
    }
  });
  // Time away is not lateness (Sentry, 2026-12-27: "0 redraws, 2009552ms
  // late" was an hour in the background, iOS holding the page's timers, and
  // read like a freeze in the heal's note). Leaving or coming back starts the
  // second again.
  const restart = () => { last = now(); };
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', restart);
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', restart);
    window.addEventListener('pageshow', restart);
    window.addEventListener('cinemaroll-foreground', restart);
  }
  return setInterval(() => {
    const at = now();
    // A second that took far longer than a second is itself the news.
    const late = at - last - every;
    last = at;
    if (total >= BUSY_REDRAWS || late > 1500) {
      send({ at: where(), redraws: total, late: Math.max(0, Math.round(late)), busiest: busiest(counts), size: size() });
    }
    counts = {};
    total = 0;
  }, every);
}

// ---------------------------------------------------------------------------
// Links that leave the site go to the shell (2026-12-15).
//
// The shell keeps its web view to Cinema Roll's own addresses (app-bound
// domains, which the service worker needs). A tapped link to anywhere else (a
// theater's page from Showtimes, the Alamo shortcut, Letterboxd, Wikipedia)
// is turned away by the web view and opened in Safari or its app instead, but
// WebKit is left believing the page is somewhere not app-bound, and from then
// on refuses every question the shell asks it ("JavaScript execution targeted
// a frame that is not in an app-bound domain"). The shell heard no answers
// and reloaded a healthy page as frozen (Sentry, twice on 2026-12-15:
// Showtimes, and Insights the night before). So in the shell such a link
// never reaches WebKit: the page hands it over (`cinemarollOpen`) and the shell
// opens it itself. An older shell without that hook gets the link as before.

/** Whether `href` leaves this site: another host, or another app's scheme. */
export function isOutsideUrl (href, here = (typeof window !== 'undefined' ? window.location : null)) {
  if (typeof href !== 'string' || !href.trim()) return false;
  let url;
  try { url = new URL(href, here?.href); } catch { return false; }
  if (/^(javascript|blob|data|about):$/i.test(url.protocol)) return false;
  if (!/^https?:$/i.test(url.protocol)) return true;
  return !here || url.host !== here.host;
}

/** Hand an outside address to the shell. False when there is no shell (or no hook) to take it. */
export function openOutside (href, { shell = isNativeShell(), here } = {}) {
  if (!shell || !isOutsideUrl(href, here)) return false;
  const url = new URL(href, (here || window.location).href).href;
  return post('cinemarollOpen', { url });
}

/** Go to an address: outside ones through the shell when there is one, the rest as ever. */
export function goTo (href) {
  if (!openOutside(href)) window.location.href = href;
}

/**
 * In the shell, catch every tapped link and window.open that leaves the site.
 * Listens on the document after the page's own handlers (a click they have
 * already cancelled, a swipe on a Showtimes card, is left alone).
 */
export function handOffOutsideLinks ({ shell = isNativeShell(), doc = document, win = window } = {}) {
  if (!shell) return false;
  doc.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target?.closest?.('a[href]');
    if (!link || link.hasAttribute('download')) return;
    if (openOutside(link.getAttribute('href'), { shell, here: win.location })) event.preventDefault();
  });
  const open = win.open;
  win.open = function (href, ...rest) {
    if (openOutside(href, { shell, here: win.location })) return null;
    return open.call(win, href, ...rest);
  };
  return true;
}
