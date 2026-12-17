// Links into Cinema Roll from other sites and apps (public/developers.html,
// Matt 2026-12-17: "allowing people to integrate cinema roll when they want
// to"). Two routes, each taking a TMDB id or an IMDb id:
//
//   #/film/<tmdbId>   #/film/imdb/<tt…>   your page for the film if you have
//                                         logged it, otherwise the log screen
//   #/log/<tmdbId>    #/log/imdb/<tt…>    the log screen, always (a rewatch
//                                         if you have logged it before)
//
// Nothing is saved by following a link: the log screen still waits for you.
// That is deliberate, so another site can never add to someone's library.

const RETURN_KEY = 'cinemaroll.returnAfterSignIn';
const RETURN_TTL_MS = 30 * 60 * 1000;

export function parseLinkTarget (params = {}) {
  const raw = String(params.id ?? '').trim();
  if (params.source === 'imdb') {
    return /^tt\d{5,10}$/.test(raw) ? { imdbId: raw } : null;
  }
  return /^\d{1,9}$/.test(raw) ? { tmdbId: raw } : null;
}

// Where a resolved link goes. `mode` is 'film' or 'log'.
export function linkDestination (mode, tmdbId, inLibrary) {
  if (mode === 'film' && inLibrary) return { path: `/movie/${tmdbId}` };
  return { rate: true };
}

// A signed-out visitor following a link is sent to sign in; this remembers
// where they were going so sign-in can finish the trip. Only in-app paths.
export function isReturnablePath (path) {
  return typeof path === 'string'
    && path.startsWith('/')
    && !path.startsWith('//')
    && !/^\/(login|native-signin)\b/.test(path)
    && path !== '/';
}

export function rememberReturn (path, { storage = safeSession(), now = Date.now() } = {}) {
  if (!storage || !isReturnablePath(path)) return;
  try { storage.setItem(RETURN_KEY, JSON.stringify({ path, at: now })); } catch { /* private mode */ }
}

export function takeReturn ({ storage = safeSession(), now = Date.now() } = {}) {
  if (!storage) return null;
  try {
    const saved = JSON.parse(storage.getItem(RETURN_KEY) || 'null');
    storage.removeItem(RETURN_KEY);
    if (!saved || now - saved.at > RETURN_TTL_MS || !isReturnablePath(saved.path)) return null;
    return saved.path;
  } catch {
    return null;
  }
}

function safeSession () {
  try { return window.sessionStorage; } catch { return null; }
}
