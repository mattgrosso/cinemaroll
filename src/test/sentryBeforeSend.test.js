import { describe, it, expect, vi, beforeEach } from 'vitest';

describe('beforeSendError', () => {
  beforeEach(() => vi.resetModules());

  async function load (reloadTriggered) {
    vi.doMock('@/utils/staleChunkReload.js', async (importOriginal) => ({
      ...(await importOriginal()),
      staleChunkReloadTriggered: () => reloadTriggered
    }));
    return import('@/utils/sentryBeforeSend.js');
  }

  const preloadError = { exception: { values: [{ type: 'Error', value: 'Unable to preload CSS for /css/Login.0caee1b3.css' }] } };

  it('drops a stale-chunk error once the page is reloading over it', async () => {
    const { beforeSendError } = await load(true);
    expect(beforeSendError(preloadError, {})).toBeNull();
    expect(beforeSendError({ message: 'Loading chunk 12 failed' }, { originalException: new Error('Loading chunk 12 failed') })).toBeNull();
  });

  // Sentry, 2026-12-10: lazyScreen's 8-second deadline, re-said through the
  // global rejection handler's console.error, arrived as only this message.
  const timedOut = { message: '[ErrorLog] Unhandled Promise Rejection: ChunkLoadError: Loading chunk timed out [object Object]' };

  it('drops a timed-out screen once the page is reloading over it', async () => {
    const { beforeSendError } = await load(true);
    expect(beforeSendError(timedOut, {})).toBeNull();
  });

  it('still reports a timed-out screen with no reload', async () => {
    const { beforeSendError } = await load(false);
    expect(beforeSendError(timedOut, {})).toBe(timedOut);
  });

  it('still reports a stale-chunk error the guard refused to reload for', async () => {
    const { beforeSendError } = await load(false);
    expect(beforeSendError(preloadError, {})).toBe(preloadError);
  });

  // Sentry, 2026-12-10: in the iOS shell, Capacitor sends every console line to
  // Xcode through its "bridge" message handler; when that handler is briefly
  // gone it catches the TypeError and console.errors it, which captureConsole
  // filed as a Cinema Roll error. Only a log line for Xcode was lost.
  it('drops the iOS shell losing its console bridge', async () => {
    const { beforeSendError } = await load(false);
    const message = "null is not an object (evaluating 'win.webkit.messageHandlers.bridge')";
    expect(beforeSendError({ exception: { values: [{ type: 'TypeError', value: message }] } }, {})).toBeNull();
    expect(beforeSendError({ message: `TypeError: ${message}` }, { originalException: new TypeError(message) })).toBeNull();
    expect(beforeSendError({ message: "undefined is not an object (evaluating 'win.webkit.messageHandlers.bridge.postMessage')" }, {})).toBeNull();
  });

  it('still reports the page’s own shell messages failing', async () => {
    const { beforeSendError } = await load(false);
    const event = { message: "null is not an object (evaluating 'window.webkit.messageHandlers.cinemarollAuth')" };
    expect(beforeSendError(event, {})).toBe(event);
  });

  it('passes every other error through, scrubbed', async () => {
    const { beforeSendError } = await load(true);
    const event = { message: 'TypeError: x is not a function', request: { url: 'https://movie-log.example/?auth=SECRET' } };
    const sent = beforeSendError(event, { originalException: new TypeError('x is not a function') });
    expect(sent).toBe(event);
    expect(sent.request.url).not.toContain('SECRET');
  });
});

describe('isTestBrowser', () => {
  const page = (hostname, webdriver) => ({ location: { hostname }, navigator: { webdriver } });

  it('is a test when the browser is automated, even on the live site', async () => {
    const { isTestBrowser } = await import('@/utils/sentryBeforeSend.js');
    expect(isTestBrowser(page('www.cinemaroll.org', true))).toBe(true);
  });

  it('is a test when the build is served from this machine', async () => {
    const { isTestBrowser } = await import('@/utils/sentryBeforeSend.js');
    expect(isTestBrowser(page('localhost', false))).toBe(true);
    expect(isTestBrowser(page('127.0.0.1', undefined))).toBe(true);
  });

  it('is a user on the live site in an ordinary browser', async () => {
    const { isTestBrowser } = await import('@/utils/sentryBeforeSend.js');
    expect(isTestBrowser(page('www.cinemaroll.org', false))).toBe(false);
    expect(isTestBrowser(page('www.cinemaroll.org', undefined))).toBe(false);
  });
});

describe('the iOS shell blank-screen trail', () => {
  const said = (trail) => ({ message: `The iOS shell saw a blank screen: ${trail}` });
  // Sentry, 2026-12-20: one look mid-load, drawn by the next.
  const lone = said('[2026-12-20T22:43:43Z back after 4s away, app up 4s] | +4s load=1 prog=28 snap=drawn screen=flat#1d2125');

  it('drops a single blank look with no heal', async () => {
    const { beforeSendError } = await import('@/utils/sentryBeforeSend.js');
    expect(beforeSendError(lone, {})).toBeNull();
  });

  it('still reports two looks, a heal, or a frozen page', async () => {
    const { beforeSendError } = await import('@/utils/sentryBeforeSend.js');
    const twice = said('[t back after 60s away, app up 90s] | +4s load=0 prog=100 snap=silent screen=flat#212529 | +7s load=0 prog=100 snap=silent screen=flat#212529');
    const healed = said('[t cold start, app up 15s] | +15s load=1 prog=10 snap=silent screen=flat#212529 | healed: url=x try=1');
    const frozen = said('[t back after 9s away, app up 30s] | page silent 12s (frozen) at x load=0 prog=100');
    for (const event of [twice, healed, frozen]) expect(beforeSendError(event, {})).not.toBeNull();
  });
});

// Sentry, 2026-12-27: Firebase Auth's helper frame timed out at start-up on an
// iPhone web view and rejected a promise nobody holds.
describe('an uncaught Firebase Auth network failure', () => {
  const authError = () => Object.assign(new Error('Firebase: Error (auth/network-request-failed).'), { code: 'auth/network-request-failed' });
  const event = (handled) => ({
    exception: { values: [{ type: 'FirebaseError', value: 'Firebase: Error (auth/network-request-failed).', mechanism: { type: 'onunhandledrejection', handled } }] }
  });

  it('is dropped when nothing caught it', async () => {
    const { beforeSendError } = await import('@/utils/sentryBeforeSend.js');
    expect(beforeSendError(event(false), { originalException: authError() })).toBeNull();
  });

  it('still goes out when the app caught and reported it', async () => {
    const { beforeSendError } = await import('@/utils/sentryBeforeSend.js');
    expect(beforeSendError(event(true), { originalException: authError() })).not.toBeNull();
  });

  it('leaves other uncaught Firebase errors alone', async () => {
    const { beforeSendError } = await import('@/utils/sentryBeforeSend.js');
    const other = { exception: { values: [{ type: 'FirebaseError', value: 'Firebase: Error (auth/internal-error).', mechanism: { type: 'onunhandledrejection', handled: false } }] } };
    expect(beforeSendError(other, {})).not.toBeNull();
  });

  it('is a warning, not a console error, in the app\'s own rejection handler', async () => {
    const { isAuthNetworkRejection } = await import('@/utils/sentryBeforeSend.js');
    expect(isAuthNetworkRejection(authError())).toBe(true);
    expect(isAuthNetworkRejection(new Error('permission_denied'))).toBe(false);
  });
});
