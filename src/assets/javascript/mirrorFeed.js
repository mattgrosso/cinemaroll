// Magic Mirror feed (bug report -P-7I-bLDAUWmPJm7WtS, 2026-08-16).
//
// Matt's Magic Mirror used to read his whole movieLog over unauthenticated
// REST. The 2026-08-14 rules lockdown denies that — correctly — so instead
// of reopening the library, Cinema Roll PUBLISHES a small feed with exactly
// what the mirror renders. Same publish-don't-peek shape as the social
// profile: the private branch stays private, and a few KB of derived data
// is readable at an unguessable path.
//
// Payload is deliberately shaped like the entries the mirror's components
// already consume (`entry.movie.poster_path`), so the mirror needed almost
// no rewriting.

const DAY_MS = 1000 * 60 * 60 * 24;

// Raise when the feed gains something a reader is waiting for: Home publishes
// again at once when the phone's last publish was an older shape, instead of
// waiting out its six hours. 2 = board films carry the day they were last rated.
// 3 = every score also comes normalized (0 to 10), which is what the board shows.
export const MIRROR_FEED_SHAPE = 3;

function mostRecentRatingDate (entry) {
  const times = (entry?.ratings || [])
    .map((rating) => new Date(rating?.date ?? NaN).getTime())
    .filter(Number.isFinite);
  return times.length ? Math.max(...times) : null;
}

function compact (entry, rating, watchedAt, normalized) {
  return {
    ...(Number.isFinite(normalized) ? { normalized: Math.round(normalized * 100) / 100 } : {}),
    movie: {
      id: entry.movie.id,
      title: entry.movie.title || '',
      poster_path: entry.movie.poster_path || null
    },
    rating: Number.isFinite(rating) ? Math.round(rating * 100) / 100 : null,
    watchedAt: watchedAt ?? null
  };
}

export function buildMirrorFeed (entries, getRatingFn, { now = Date.now(), recentCount = 8, monthCount = 5 } = {}) {
  const rated = [];
  const ratedIds = [];

  (entries || []).forEach((entry) => {
    const id = entry?.movie?.id;
    if (id == null) return;
    ratedIds.push(id);
    const got = getRatingFn(entry);
    const rating = got?.calculatedTotal;
    rated.push({ entry, rating, normalized: got?.normalizedRating, watchedAt: mostRecentRatingDate(entry) });
  });

  const withDates = rated.filter((row) => row.watchedAt != null);

  const recent = [...withDates]
    .sort((a, b) => b.watchedAt - a.watchedAt)
    .slice(0, recentCount)
    .map((row) => compact(row.entry, row.rating, row.watchedAt, row.normalized));

  // "This month" matches the mirror's own rule: rated within the last 30
  // days, best score first.
  const topThisMonth = withDates
    .filter((row) => (now - row.watchedAt) / DAY_MS <= 30)
    .filter((row) => Number.isFinite(row.rating))
    .sort((a, b) => b.rating - a.rating)
    .slice(0, monthCount)
    .map((row) => compact(row.entry, row.rating, row.watchedAt, row.normalized));

  // The Vestaboard's numbers (audit 2026-10-29: its server read the whole 12 MB
  // log 37 times a day to show one of these). Every rated film as [title, score,
  // day last rated] (the day is days since 1970, left off when no rating has a
  // date; Matt, 2026-12-11: the board draws only from films "rated in the last
  // 12 months", which it can't tell without it), the counts, and the rating streak, a few tens of KB in all; the server
  // reads this node instead and never opens the log.
  const films = rated
    .filter((row) => Number.isFinite(row.rating) && row.entry.movie.title)
    .map((row) => {
      const film = [row.entry.movie.title, Math.round(row.rating * 100) / 100];
      const normal = Number.isFinite(row.normalized);
      // The day, or 0 for "no date" when a fourth value follows it.
      if (row.watchedAt != null) film.push(Math.floor(row.watchedAt / DAY_MS));
      else if (normal) film.push(0);
      // The normalized score, 0 to 10: what the Vestaboard shows since
      // 2026-12-14 (Matt: "get rid of the decimals and we'll just do the
      // normalized numbers").
      if (normal) film.push(Math.round(row.normalized * 100) / 100);
      return film;
    });
  const year = new Date(now).getFullYear();
  const ratedThisYear = withDates.filter((row) => new Date(row.watchedAt).getFullYear() === year).length;
  const days = new Set();
  (entries || []).forEach((entry) => (entry?.ratings || []).forEach((r) => { const t = new Date(r?.date ?? NaN).getTime(); if (Number.isFinite(t)) days.add(dayKey(t)); }));
  let streakDays = 0;
  for (let i = 0; i < 400; i++) { if (days.has(dayKey(now - i * DAY_MS))) streakDays++; else break; }

  return {
    updatedAt: now,
    recent,
    topThisMonth,
    // Lets the mirror answer "has this Movie Hat pick been rated yet?"
    // locally, without any further reads.
    ratedIds,
    board: { count: ratedIds.length, ratedThisYear, streakDays, films }
  };
}

/** A local calendar day, YYYY-MM-DD, in the phone's own time zone (the streak is the rater's days). */
function dayKey (ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
