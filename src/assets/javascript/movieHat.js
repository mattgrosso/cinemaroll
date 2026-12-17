// Talking to Movie Hat from Cinema Roll.
//
// Movie Hat is a separate app with its own Firebase project, and it stays
// that way — Matt, 2026-08-16: "I love that it's a standalone app that I can
// let anybody who wants to use use... I don't wanna just bring it straight
// into cinema roll." What he does want is for the two to meet: send a movie
// (or a whole watchlist section) to a hat, and draw from a hat without
// leaving Cinema Roll.
//
// EVERY read and write to Movie Hat goes through this file. That is the
// point: the hats database is currently world-readable and world-writable
// over plain REST, and locking it down is coming. When it does, only this
// module changes.
//
// Movie Hat's own shape, which this deliberately conforms to rather than
// improves on:
//
//   hats/<hat title>/<dbKey>/
//     movies/<key>   → a raw TMDB movie + timeStamp, addedBy, note
//     history/<key>  → the same movie + dateDrawn
//     members/<key>  → an email address
//
// A draw is: pick uniformly at random, copy to history, delete from movies.
// It is destructive on purpose — that is what makes it a hat and not a
// shuffle button — so anything here that draws must do all three.

import { movieHatSession, emailToMemberKey } from './movieHatAuth.js';

export const HAT_DATABASE_URL = 'https://movie-hat-9c418-default-rtdb.firebaseio.com';

/**
 * A hat request refused for an auth reason, with the reason kept.
 *
 * Movie Hat's rules went on 2026-08-17 and every refusal since has surfaced
 * as the same unexplained "Movie Hat responded 401" — which is how the hats
 * section spent days dead without anyone being able to say whether the
 * session had lapsed, the wrong Google account was connected, or the database
 * was simply saying no. Three very different fixes; one indistinguishable
 * message. `reason` is what tells them apart:
 *
 *   'not-connected' — no Movie Hat session on this device.
 *   'token-failed'  — signed in, but no usable token (revoked, or offline).
 *   'denied'        — a good token, and the database still said no. Almost
 *                     always the wrong account: hat access is per member, so
 *                     being signed in as someone who isn't in this hat
 *                     (the automated tester, or a second Google account)
 *                     reads exactly like being signed out.
 *
 * `email` is whoever IS connected, so the UI can name them rather than making
 * the user go and look.
 */
export class MovieHatAccessError extends Error {
  constructor (reason, { email = null, status = null, detail = null } = {}) {
    super(MovieHatAccessError.messageFor(reason, email, detail));
    this.name = 'MovieHatAccessError';
    this.reason = reason;
    this.email = email;
    this.status = status;
    this.detail = detail;
  }

  static messageFor (reason, email, detail) {
    if (reason === 'not-connected') return 'Not signed in to Movie Hat.';
    if (reason === 'token-failed') return `Signed in to Movie Hat as ${email || 'someone'}, but the session needs renewing.`;
    return `Movie Hat refused the request${email ? ` for ${email}` : ''}${detail ? `: ${detail}` : '.'}`;
  }
}

export function isMovieHatAccessError (error) {
  return Boolean(error) && error.name === 'MovieHatAccessError';
}

/** Firebase object-maps → arrays, carrying each child's key. Arrays pass through. */
export function asArray (map) {
  if (Array.isArray(map)) return map.filter(Boolean);
  if (!map || typeof map !== 'object') return [];
  return Object.keys(map).map((key) => ({ ...map[key], dbKey: key }));
}

/**
 * Every hat the given email is a member of, newest-looking first is not
 * meaningful here so they come back alphabetically.
 *
 * Reads the whole `hats` node, so this is for the one-off "find my hats"
 * setup step, never for day-to-day use.
 */
export function hatsForMember (allHats, email) {
  if (!allHats || !email) return [];
  const wanted = String(email).toLowerCase();

  return Object.entries(allHats)
    .flatMap(([title, byKey]) => Object.entries(byKey || {}).map(([dbKey, hat]) => ({ title, dbKey, hat })))
    .filter(({ hat }) => Object.values(hat?.members || {})
      .some((member) => String(member).toLowerCase() === wanted))
    .map(({ title, dbKey, hat }) => ({
      title,
      dbKey,
      movies: Object.keys(hat?.movies || {}).length,
      drawn: Object.keys(hat?.history || {}).length
    }))
    .sort((a, b) => a.title.localeCompare(b.title));
}

/**
 * Movie Hat dedupes on the TMDB id, so this does too — Matt, 2026-08-16:
 * "if you try to add something to a hat, it should just notify you back that
 * it's already in there."
 */
export function alreadyInHat (hatMovies, tmdbId) {
  if (tmdbId == null) return false;
  return asArray(hatMovies).some((movie) => movie && String(movie.id) === String(tmdbId));
}

/**
 * A Cinema Roll library entry (or a raw TMDB result) → the payload Movie Hat
 * stores. It renders `title`, `poster_path`, `addedBy` and `note`, so those
 * have to be right; the rest rides along the way its own search results do.
 *
 * No overview or backdrop_path (2026-10-14): Movie Hat's home page downloads
 * the whole hat, and Sentry flagged it as too large; those two were most of
 * what was left and nothing shows them from a hat (MoviePreview fetches its
 * own overview). Movie Hat stopped saving them and stripped the old ones.
 */
export function toHatMovie (source, { addedBy = null, note = null, now = Date.now() } = {}) {
  const movie = source?.movie || source;
  if (!movie || movie.id == null) return null;

  const payload = {
    id: movie.id,
    title: movie.title || '',
    poster_path: movie.poster_path || null,
    release_date: movie.release_date || '',
    vote_average: Number.isFinite(movie.vote_average) ? movie.vote_average : null,
    timeStamp: now,
    // Movie Hat shows this on the drawn-movie screen and in the share sheet.
    addedBy: addedBy || 'Cinema Roll'
  };

  if (note) payload.note = note;
  return payload;
}

/**
 * The draw itself. `random` is injected so a test can pin it — Movie Hat
 * uses lodash `sample`, which is this.
 */
export function pickFromHat (movies, random = Math.random) {
  const list = asArray(movies);
  if (!list.length) return null;
  return list[Math.floor(random() * list.length)];
}

/** What gets written to history when a movie is drawn. */
export function drawnRecord (movie, now = Date.now()) {
  if (!movie) return null;
  const record = { ...movie, dateDrawn: now };
  // dbKey is Movie Hat's own storage key for the movies node, not part of
  // the record — it writes the history entry without it.
  delete record.dbKey;
  return record;
}

// ---------------------------------------------------------------------------
// Network. Thin on purpose: the shapes above are where the thinking lives.
// ---------------------------------------------------------------------------

// What the database actually said, to Sentry (console.error is the house
// channel), once per kind per page load: a refusal used to leave no trace.
const reportedRefusals = new Set();
function reportRefusal ({ reason, status, detail, hat }) {
  const key = `${reason}:${status}:${detail}`;
  if (reportedRefusals.has(key)) return;
  reportedRefusals.add(key);
  console.error(`Movie Hat refused a read (${reason}, ${status}${detail ? `: ${detail}` : ''})`, { hat });
}

async function hatFetch (path, options = {}, { allowNotModified = false } = {}) {
  // Movie Hat is a different Firebase project, so this is ITS token, from
  // the second sign-in — a Cinema Roll token means nothing there.
  const { token, email, reason } = await movieHatSession();

  // No token can only ever 401 now the rules are on, so don't spend the round
  // trip to be told so. Before the lockdown this fell through to an
  // unauthenticated request, which is why the call was still being made.
  if (!token) throw new MovieHatAccessError(reason || 'not-connected', { email });

  const separator = path.includes('?') ? '&' : '?';
  const url = `${HAT_DATABASE_URL}/${path}${separator}auth=${encodeURIComponent(token)}`;

  const response = await fetch(url, options);
  if (allowNotModified && response.status === 304) return response;
  if (!response.ok) {
    // Keep what the database actually said. Firebase answers a rules refusal
    // with 401 and `{"error": "Permission denied"}` — the body is the only
    // thing separating "the rules said no" from "that token is unusable", and
    // throwing it away is what made this undiagnosable.
    const detail = await response.text().then(
      (text) => { try { return JSON.parse(text)?.error || null; } catch { return text?.slice(0, 200) || null; } },
      () => null
    );

    if (response.status === 401 || response.status === 403) {
      // Only "Permission denied" is the rules saying no to this account.
      // Anything else ("Could not parse auth token", an expired token) is the
      // SESSION, and saying "not a member" for it sent Matt checking hat
      // membership that was fine (2026-12-16, on the Duo; it cleared itself).
      const reason = !detail || /permission denied/i.test(detail) ? 'denied' : 'token-failed';
      reportRefusal({ reason, status: response.status, detail, hat: path.split('?')[0].split('/').slice(0, 3).join('/') });
      throw new MovieHatAccessError(reason, { email, status: response.status, detail });
    }

    const error = new Error(`Movie Hat responded ${response.status}${detail ? `: ${detail}` : ''}`);
    error.status = response.status;
    throw error;
  }
  return response;
}

async function hatRequest (path, options = {}) {
  const response = await hatFetch(path, options);
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

/**
 * The hats this address belongs to, from Movie Hat's own index.
 *
 * Was: download every hat in the database and filter client-side. That is
 * exactly what the lockdown makes impossible — you can't read hats you
 * aren't a member of — so it reads `userHats/<memberKey>` instead, which is
 * readable only by you.
 */
export async function fetchMyHats (email) {
  const memberKey = emailToMemberKey(email);
  if (!memberKey) return [];

  const mine = await hatRequest(`userHats/${memberKey}.json`);
  if (!mine) return [];

  // Deduped by hatKey: Movie Hat re-keys these entries from a safe form of
  // the TITLE to the hat's own key (2026-08-17), and a hat mid-re-key can
  // appear under both for one read. Reading entries by VALUE like this is
  // what makes that migration invisible here — don't start reading the key.
  const byKey = new Map();
  Object.values(mine)
    .filter((entry) => entry?.title)
    .forEach((entry) => {
      const key = entry.hatKey || `title:${entry.title}`;
      if (!byKey.has(key)) byKey.set(key, { title: entry.title, dbKey: entry.hatKey || null });
    });

  return [...byKey.values()].sort((a, b) => a.title.localeCompare(b.title));
}

/** Every hat in the app. Only usable while the database is still open. */
export function fetchAllHats () {
  return hatRequest('hats.json');
}

/**
 * A hat's storage key. Movie Hat addresses hats by TITLE, with a generated
 * key underneath, and takes the first key it finds — mirrored here.
 */
export async function fetchHatKey (title) {
  // The title level is unreadable under the deployed rules — access is
  // granted per hat — so this is a legacy path that now answers "no idea"
  // instead of throwing. fetchMyHats supplies the key in normal use.
  try {
    const data = await hatRequest(`hats/${encodeURIComponent(title)}.json?shallow=true`);
    return data ? Object.keys(data)[0] : null;
  } catch {
    return null;
  }
}

const shapeHat = (title, key, data) => (data ? {
  title,
  dbKey: key,
  movies: asArray(data.movies),
  history: asArray(data.history),
  members: Object.values(data.members || {})
} : null);

export async function fetchHat (title, dbKey = null) {
  const key = dbKey || await fetchHatKey(title);
  if (!key) return null;
  const data = await hatRequest(`hats/${encodeURIComponent(title)}/${key}.json`);
  return shapeHat(title, key, data);
}

/**
 * Just the movies waiting in a hat — no history, no members.
 *
 * The read rule sits at the hat level, so asking for one child needs no
 * rule change. No key means no readable hat: the title level is unreadable
 * under the rules, so the fetchHat/fetchHatKey route would spend a request
 * only to be refused and return null anyway.
 */
export async function fetchHatMovies (title, dbKey) {
  if (!dbKey) return [];
  const data = await hatRequest(`hats/${encodeURIComponent(title)}/${dbKey}/movies.json`);
  return asArray(data);
}

/**
 * A hat child (`movies` or `history`) read incrementally, so a hat that is
 * mostly what it was last time costs a few kilobytes rather than the node.
 *
 * Sentry "Large HTTP payload" (2026-10-08): the hat card on the Watchlist
 * re-read a whole hat whenever anything in it changed — The Movie Hat is
 * 620 KB, half of it draw history that only ever grows by one record. A
 * shallow read lists the keys (~25 bytes each); anything not already in
 * `known` is fetched in ONE range query from the lowest missing key up
 * (history keys sort oldest-first and new draws land at the end, so that is
 * normally just the new records), or as the whole node when nothing is
 * known yet. Keys the shallow read no longer lists are dropped, so a draw
 * leaving `movies` is seen too. `trim` keeps only what the caller displays,
 * which is what makes `known` cheap to carry between visits.
 */
export async function readHatChildIncrementally (title, dbKey, child, known = {}, { trim = (record) => record } = {}) {
  const base = `hats/${encodeURIComponent(title)}/${dbKey}/${child}`;
  const keys = Object.keys(await hatRequest(`${base}.json?shallow=true`) || {});
  const held = known && typeof known === 'object' ? known : {};
  const missing = keys.filter((key) => !(key in held));

  let fetched = {};
  if (missing.length && missing.length === keys.length) {
    fetched = await hatRequest(`${base}.json`) || {};
  } else if (missing.length) {
    const from = [...missing].sort()[0];
    fetched = await hatRequest(`${base}.json?orderBy=${encodeURIComponent('"$key"')}&startAt=${encodeURIComponent(JSON.stringify(from))}`) || {};
  }

  const records = {};
  keys.forEach((key) => {
    if (key in fetched) records[key] = trim(fetched[key], key);
    else if (key in held) records[key] = held[key];
    // Listed a moment ago, gone by the range read: it left the hat mid-read.
  });
  return records;
}

/** What the hat card shows of a draw — not the overview, backdrop or streamers. */
export function drawnSummary (record) {
  if (!record || typeof record !== 'object') return null;
  const { id, title, poster_path: posterPath, dateDrawn } = record;
  return { id: id ?? null, title: title ?? '', poster_path: posterPath ?? null, dateDrawn: dateDrawn ?? null };
}

/**
 * A card's worth of a hat: how many films are waiting (a shallow read of
 * `movies`, keys only) and every draw it has made, trimmed. `held` is the
 * previous card's `records`, so a repeat read brings down only new draws.
 */
export async function fetchHatCard (title, dbKey, held = null) {
  if (!dbKey) return null;
  const [waiting, records] = await Promise.all([
    hatRequest(`hats/${encodeURIComponent(title)}/${dbKey}/movies.json?shallow=true`),
    readHatChildIncrementally(title, dbKey, 'history', held || {}, { trim: drawnSummary })
  ]);
  return {
    title,
    dbKey,
    waiting: Object.keys(waiting || {}).length,
    history: Object.values(records).filter(Boolean),
    records
  };
}

export function addMovieToHat (title, dbKey, payload) {
  return hatRequest(`hats/${encodeURIComponent(title)}/${dbKey}/movies.json`, {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

/**
 * Complete a draw: the movie lands in history and leaves the hat in ONE
 * write, so no failure can strand it in both places (or, worse, neither).
 *
 * This used to be a POST followed by a DELETE, ordered so that a failure
 * between them was at least recoverable. Movie Hat moved its own draw to a
 * multi-path PATCH on 2026-08-17; this matches it exactly, down to the
 * `drawn-<timestamp>` history key, so a draw looks the same whichever app
 * performed it.
 */
export async function commitDraw (title, dbKey, movie, now = Date.now()) {
  const record = drawnRecord(movie, now);
  const updates = { [`history/drawn-${record.dateDrawn}`]: record };

  if (movie.dbKey) {
    updates[`movies/${movie.dbKey}`] = null;
  }

  await hatRequest(`hats/${encodeURIComponent(title)}/${dbKey}.json`, {
    method: 'PATCH',
    body: JSON.stringify(updates)
  });

  return movie;
}

/**
 * Which hats to look inside when asking "is this film already in a hat?".
 *
 * Bug report, 2026-09-29: "we should only show that button if the movie is
 * not already in any of the hats that I'm subscribed to". This used to read
 * only the hats linked in Cinema Roll's settings, so a film waiting in any
 * other hat you belong to still got a hat button and still got suggested.
 * Now it's every hat Movie Hat's own index says you're a member of, plus the
 * linked ones (in case the index is behind). A linked hat saved without a
 * key borrows the index's key; without one it can't be read at all.
 */
export function hatsToCheck (linked = [], indexed = []) {
  const byTitle = new Map();
  [...(indexed || []), ...(linked || [])].forEach((hat) => {
    if (!hat?.title) return;
    const known = byTitle.get(hat.title);
    const keys = known ? known.keys : new Set();
    if (hat.dbKey) keys.add(hat.dbKey);
    byTitle.set(hat.title, { title: hat.title, keys });
  });

  const hats = [];
  byTitle.forEach(({ title, keys }) => {
    if (!keys.size) hats.push({ title, dbKey: null });
    keys.forEach((dbKey) => hats.push({ title, dbKey }));
  });
  return hats;
}

/**
 * The TMDB ids waiting in every hat you belong to.
 *
 * `complete` is false when any hat (or the index itself) couldn't be read.
 * The caller must not cache an incomplete answer as if it were the truth —
 * that's what used to hide the gap for ten minutes at a time. `previousIds`
 * are kept on an incomplete read: a film you knew was in a hat a minute ago
 * is a better guess than forgetting it because one request failed.
 */
/**
 * `previous` is the per-hat cache from the last read — `{ [dbKey]: { byKey }
 * }`, storage key → TMDB id — so each hat costs a shallow key listing plus
 * whatever is new. The updated cache comes back as `cache`.
 */
export async function readHatContents ({ linked = [], email = null, previousIds = {}, previous = {} } = {}) {
  let complete = true;
  let accessError = null;
  const noteError = (error) => {
    complete = false;
    // One refusal explains all of them (they share a session), so the first
    // is kept rather than the last-to-land of several racing reads.
    if (isMovieHatAccessError(error)) {
      accessError = accessError || { reason: error.reason, email: error.email };
    }
  };

  let indexed = [];
  try {
    indexed = email ? await fetchMyHats(email) : [];
  } catch (error) {
    noteError(error);
    console.warn('[movie-hat] could not read the hat index', error.message);
  }

  const ids = {};
  const cache = {};
  await Promise.all(hatsToCheck(linked, indexed).map(async (hat) => {
    // Keyless means the index doesn't list it either: a hat you've left, or
    // one that's gone. If the index itself failed, complete is already false.
    if (!hat.dbKey) return;
    try {
      // Only the movies, and only the ones not read before: the whole hat,
      // history included, is ~2MB for six, and even the movies node of a
      // big hat is ~300 KB. `byKey` maps the hat's storage keys to TMDB ids.
      const held = previous?.[hat.dbKey];
      const byKey = await readHatChildIncrementally(hat.title, hat.dbKey, 'movies', held?.byKey || {}, { trim: (movie) => movie?.id ?? null });
      const hatIds = Object.values(byKey).filter((id) => id != null);
      hatIds.forEach((id) => { ids[id] = true; });
      cache[hat.dbKey] = { byKey };
    } catch (error) {
      noteError(error);
      console.warn('[movie-hat] could not read hat contents', hat.title, error.message);
    }
  }));

  return {
    ids: complete ? ids : { ...(previousIds || {}), ...ids },
    complete,
    accessError,
    cache: complete ? cache : { ...(previous || {}), ...cache }
  };
}
