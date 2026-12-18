// The "New showtimes" push says how many films it named, in its tag
// (`listings<n>-<first slug>`, aws-lambda/pushCadence.js
// composeListingMessages). The iOS shell hands the page only each delivered
// notification's id and tag, so the tag is where the number has to ride.
//
// Report 2026-12-18: the icon said 3, and Home's Watchlist button said
// nothing, because the count waits on a fresh board read and that took ~6.5
// seconds after the phone had been put away for a while. The pushes still
// on the phone when the app comes forward are read first, so the button has
// its number at once; the board read then replaces it with the real count.

const TAG = /^listings(\d*)-(.+)$/;

/** { count, slug } for a listings push's tag, else null. An old tag (no number) counts 1. */
export function parseListingsTag (tag) {
  const m = TAG.exec(String(tag || ''));
  if (!m) return null;
  return { count: m[1] ? Math.max(1, Number(m[1])) : 1, slug: m[2] };
}

/** Films named by the listings pushes still on the phone. */
export function showtimesPushCount (tags) {
  return (Array.isArray(tags) ? tags : []).reduce((n, tag) => n + (parseListingsTag(tag)?.count || 0), 0);
}

/** Is this the listings push that named `slug` first (any count)? */
export function isListingsTagFor (tag, slug) {
  return parseListingsTag(tag)?.slug === slug;
}
