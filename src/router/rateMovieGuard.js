// Which film the Rate screen is for lives only in the store (setMovieToRate),
// never in the URL, so a reload on /rate-movie - or an app update reloading
// the page - lands on the screen with `movieToRate` back at its empty {}.
// Sentry, 2026-10-09: that blank screen asked /keywords with no title and the
// endpoint answered 400. With nothing to rate, the screen sends you Home.
import { readDraft, restoreDraft } from '../assets/javascript/rateDraft.js';

export function hasMovieToRate (movie) {
  return Boolean(movie && typeof movie.title === 'string' && movie.title.trim());
}

export function rateMovieRedirect ({ loggedIn, movieToRate }) {
  if (!loggedIn) return '/login';
  if (!hasMovieToRate(movieToRate)) return '/';
  return null;
}

// The /rate-movie route's whole decision. A reload part way through a rating
// (2026-11-22) finds the film gone from memory; a draft kept on this device
// (rateDraft.js) puts it back, picks and all, instead of sending you Home.
export function enterRateMovie ({ loggedIn, store, now = Date.now(), storage, onRestore }) {
  const redirect = rateMovieRedirect({ loggedIn, movieToRate: store.state.movieToRate });
  if (redirect !== '/') return redirect;
  const draft = readDraft(store.getters.databaseTopKey, now, storage);
  if (!draft) return redirect;
  restoreDraft(store, draft);
  if (onRestore) onRestore(draft);
  return rateMovieRedirect({ loggedIn, movieToRate: store.state.movieToRate });
}
