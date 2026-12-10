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
