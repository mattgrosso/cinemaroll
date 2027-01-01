// "Watched in 2026": films with a viewing in one calendar year.
//
// Matt, 2027-01-01: "how can I filter to just movies I watched in a
// specific year?" A year chip means the year a film was RELEASED; nothing
// asked about the year it was watched. The date lives on the VIEWING, so a
// film matches if ANY viewing fell in that year: one first seen in 2019 and
// rewatched in 2026 is in both. The year is the device's local one, the way
// Wrapped counts a year.

import { viewingTime } from './watchNumbers.js';

const ratingsOf = (entryOrRatings) => {
  const ratings = entryOrRatings?.ratings ?? entryOrRatings;
  if (Array.isArray(ratings)) return ratings;
  return ratings && typeof ratings === 'object' ? Object.values(ratings) : [];
};

/** The local calendar year of one viewing, or null when it has no date. */
export function viewingYear (rating) {
  const at = viewingTime(rating);
  return at === null ? null : new Date(at).getFullYear();
}

/** Did any of this film's viewings fall in `year`? */
export function watchedInYear (entryOrRatings, year) {
  const wanted = Number(year);
  if (!Number.isFinite(wanted)) return false;
  return ratingsOf(entryOrRatings).some((rating) => viewingYear(rating) === wanted);
}

/**
 * "watched 2026", "watched in 2026", "seen in 2026", "viewed 2026" -> 2026.
 * Not "watch 2026": that is your 2,026th watch (watchNumbers.js).
 */
export function parseWatchedYearQuery (text, now = new Date()) {
  const match = String(text ?? '').trim().toLowerCase()
    .match(/^(?:watched|seen|viewed|saw|logged)\s+(?:in\s+)?(\d{4})$/);
  if (!match) return null;
  const year = parseInt(match[1], 10);
  return year >= 1900 && year <= now.getFullYear() ? year : null;
}

/** [{ year, count }] newest first; count is films, not viewings. */
export function watchedYearCounts (entries) {
  const counts = new Map();
  (entries || []).forEach((entry) => {
    const years = new Set(ratingsOf(entry).map(viewingYear).filter((year) => year !== null));
    years.forEach((year) => counts.set(year, (counts.get(year) || 0) + 1));
  });
  return [...counts.entries()]
    .map(([year, count]) => ({ year, count }))
    .sort((a, b) => b.year - a.year);
}

export function watchedYearChip (year) {
  return { type: 'watchedYear', value: String(year), display: `Watched in ${year}` };
}
