// Wrapped announces itself (Matt, 2027-01-01: "I was expecting my cinema roll
// wrapped to appear in my app this morning, but it did not arrive", then "this
// needs to announce itself to everyone"). A year's Wrapped opens at the start
// of Dec 31 (wrapped.js) and until now said nothing: it sat under Settings.
//
// Two announcements, one rule each:
//   - a card in Home's notice slot (homeNotices.js, id 'wrapped'), from the
//     day it opens through the next 31 days, for anyone with a viewing that
//     year who hasn't opened it on this device;
//   - one push from the sweep (aws-lambda/pushCadence.js shouldSendWrapped,
//     the same window), which needs no open app to send.
// Opening Wrapped for that year, or putting the card away with its X, is
// "seen": remembered per device, and sent along in the push digest so the
// Lambda doesn't announce what has already been opened.
//
// Pure apart from the two localStorage helpers at the bottom.

import { isShort } from './shorts.js';
import { wrappedReleaseAt } from './wrapped.js';

export const WRAPPED_SEEN_KEY = 'cinemaroll.wrappedSeen';
export const WRAPPED_ANNOUNCE_DAYS = 31;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The year whose Wrapped is being announced right now, or null. */
export function wrappedYearToAnnounce (now = Date.now()) {
  const thisYear = new Date(now).getFullYear();
  return [thisYear, thisYear - 1].find((year) => {
    const opened = wrappedReleaseAt(year).getTime();
    return now >= opened && now < opened + WRAPPED_ANNOUNCE_DAYS * DAY_MS;
  }) ?? null;
}

/**
 * How many viewings the library holds in a year. Light on purpose: Home asks
 * this, and getAllRatings (which normalizes every rating) is not needed to
 * read a date. Ratings store `date` as epoch ms or a string of it.
 */
export function viewingsIn (entries, year, { includeShorts = false } = {}) {
  let count = 0;
  (entries || []).forEach((entry) => {
    const movie = entry?.movie;
    if (!movie || (!includeShorts && isShort(movie))) return;
    Object.values(entry.ratings || {}).forEach((rating) => {
      if (rating?.date == null) return;
      const ms = typeof rating.date === 'number' ? rating.date : parseInt(rating.date, 10);
      if (Number.isFinite(ms) && new Date(ms).getFullYear() === year) count += 1;
    });
  });
  return count;
}

/**
 * Home's notice: what the card is about (the year, as a string) while it is
 * due, else null. `seenYear` is the newest year this device has opened.
 */
export function wrappedNoticeSignature ({ now = Date.now(), viewings = 0, seenYear = 0 } = {}) {
  const year = wrappedYearToAnnounce(now);
  if (!year || !viewings || Number(seenYear) >= year) return null;
  return String(year);
}

/** "You logged 214 viewings in 2026. Your year in films is ready." */
export function wrappedNoticeText (year, viewings) {
  const count = Number(viewings) || 0;
  return `You logged ${count.toLocaleString('en-US')} ${count === 1 ? 'viewing' : 'viewings'} in ${year}. Your year in films is ready to play.`;
}

// Per device, like the newsletter's "read" mark. Wrapped in try/catch:
// localStorage throws in a locked-down private window, and a notice must
// never be what takes Home down.
export function readWrappedSeen () {
  try {
    const year = Number(localStorage.getItem(WRAPPED_SEEN_KEY));
    return Number.isFinite(year) ? year : 0;
  } catch {
    return 0;
  }
}

/** Remember that this year's Wrapped has been opened (never moves back). */
export function markWrappedSeen (year) {
  const seen = Math.max(readWrappedSeen(), Number(year) || 0);
  try {
    localStorage.setItem(WRAPPED_SEEN_KEY, String(seen));
  } catch {
    // A device that can't remember it shows the card again. Harmless.
  }
  return seen;
}
