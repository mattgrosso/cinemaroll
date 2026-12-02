// Which TMDB "popular" films the Rate suggestions may offer.
//
// Bug report, 2026-12-02: "Suggest more movies to rate" offered Avengers:
// Doomsday, which hadn't come out yet. TMDB's popular list mixes in upcoming
// films. A suggestion must be out already (release date today or earlier, in
// the device's local day) and not already in the library. No date at all
// means TMDB doesn't know, which is almost always an unannounced film, so it
// is dropped too.
//
// Uses TMDB's primary release_date: a film already out abroad but not yet in
// the US can still be offered.

function localToday (now) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Is this TMDB result out by today? Dates are "YYYY-MM-DD", so they compare as text. */
export function isReleased (movie, now = new Date()) {
  const date = movie?.release_date;
  if (!date || !/^\d{4}-\d{2}-\d{2}/.test(date)) return false;
  return date.slice(0, 10) <= localToday(now);
}

/** One page of TMDB results, minus unreleased films and films already rated. */
export function ratableSuggestions (results, ratedIds, now = new Date()) {
  const rated = new Set(ratedIds || []);
  return (results || []).filter((movie) => !rated.has(movie.id) && isReleased(movie, now));
}
