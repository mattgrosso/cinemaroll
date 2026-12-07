/* eslint-disable no-console */

import { register } from 'register-service-worker';
import ErrorLogService from './services/ErrorLogService';
import store from './store/index';

/**
 * The browser couldn't download the worker script at all (Sentry,
 * 2026-11-22: Chrome on Windows, "An unknown error occurred when fetching
 * the script", while the live file served fine). That's the network - a
 * dropped connection, a wifi sign-in page, antivirus or an ad blocker - and
 * the browser retries on the next visit, so it's a warning: kept in the
 * in-app log, never a Sentry event. Anything else stays an error.
 */
export function isWorkerFetchFailure (error) {
  const message = String(error?.message ?? error ?? '');
  return /error occurred when fetching the script|failed to fetch|load failed|networkerror/i.test(message);
}

/**
 * The browser said yes to registering and then handed back no registration,
 * so register-service-worker crashed reading `.waiting` off nothing (Sentry,
 * 2026-12-07, and 2026-10-14 before it). A real browser always answers with
 * a registration; this is an automated browser that blocks service workers
 * (Playwright's `serviceWorkers: 'block'`) without setting
 * `navigator.webdriver`, which is what isTestBrowser checks. A warning: kept
 * in the in-app log, never a Sentry event.
 */
export function isMissingRegistration (error) {
  const message = String(error?.message ?? error ?? '');
  return /reading 'waiting'|registration is (undefined|null)|undefined is not an object \(evaluating '\w+\.waiting'\)/i.test(message);
}

if (process.env.NODE_ENV === 'production') {
  register(`${process.env.BASE_URL}service-worker.js`, {
    ready () {
      console.log('App is being served from cache by a service worker.');
    },
    registered () {
      console.log('Service worker has been registered.');
    },
    cached () {
      console.log('Content has been cached for offline use.');
    },
    updatefound () {
      console.log('New content is downloading.');
    },
    updated (registration) {
      // Bug report (Jul 2026): this used to call window.location.reload()
      // unconditionally - the moment a new version finished installing in
      // the background (which App.vue actively checks for from several
      // triggers), it force-reloaded the page out from under whatever the
      // user was doing, mid-task, with no warning. Most visibly broke the
      // box office backfill button (a long-running operation gives a
      // background update check plenty of time to land mid-run) but could
      // have hit anything - typing a rating, browsing, anything. Now just
      // flags it; UpdateAvailableBanner.vue shows a small prompt so the
      // user reloads on their own terms instead.
      //
      // Bug report (Matt, 2026-09-29): "I'm stuck in the new app refresh
      // loop." A worker that installs and then just sits in `waiting` fires
      // this hook on every launch, even when the page is already running
      // the live deploy. Flagging an update straight from here turned that
      // into a notice no reload could clear - and, being set, it also
      // switched off App.vue's bundle comparison, the one check that could
      // have said "you're already current". So a waiting worker is now only
      // a reason to compare: App.vue flags an update solely when the server
      // really serves a different bundle. Meanwhile, nudge the worker along.
      console.log('New content is available.');
      try { registration?.waiting?.postMessage?.({ type: 'SKIP_WAITING' }); } catch { /* best effort */ }
      store.commit('requestUpdateCheck');
    },
    offline () {
      console.log('No internet connection found. App is running in offline mode.');
    },
    error (error) {
      if (isWorkerFetchFailure(error)) {
        console.warn('Service worker script could not be downloaded:', error);
        ErrorLogService.warn('Service worker script could not be downloaded:', error);
        return;
      }
      if (isMissingRegistration(error)) {
        console.warn('Service worker registration came back empty (service workers blocked):', error);
        ErrorLogService.warn('Service worker registration came back empty (service workers blocked):', error);
        return;
      }
      console.error('Error during service worker registration:', error);
      ErrorLogService.error('Error during service worker registration:', error);
    }
  });
}
