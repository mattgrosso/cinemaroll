// Which films on the Showtimes board are already in your library.
//
// Workbench idea Matt took (2026-11-29): the board showed each film's poster,
// times and theater but nothing Cinema Roll knows about you, so a repertory
// screening of a film you gave a 9.1 looked the same as one you'd never heard
// of. A card for a film you've logged now carries your score and how many
// times you've seen it, and tapping that opens the film's page.
//
// Matching is by title and year against the library, on the device: no
// lookups of its own. A theater's programme title is cleaned the way the
// rest of Showtimes cleans it (titleKey: no "(1978)", "in 35mm",
// "restoration"), then, if that misses, with the event wrapped around the
// film taken off ("Seven Samurai 70th Anniversary", "Manhunter: The Final
// Cut", "Heat w/ Thief"). A remake must not borrow the original's score, so
// a known year has to agree (within one: festival vs release dates); with no
// year at all, only a title the library holds once counts.
import { titleKey } from './showtimesUnread.js';
import { memoByIdentity } from '../../utils/memoByIdentity.js';

const yearOf = (date) => {
  const m = /^(\d{4})/.exec(String(date || ''));
  return m ? Number(m[1]) : null;
};

// Event words a theater adds after a film's title (on a titleKey: lower
// case, punctuation as spaces). "70th anniversary" may trail more words;
// the rest only end a title, so "The Anniversary Party" keeps its name.
const EVENT_SUFFIX = /\s+(?:\d+(?:st|nd|rd|th)\s+anniversary\b.*|(?:anniversary(?:\s+(?:screening|edition))?|quote\s+along|sing\s+along|movie\s+party|double\s+feature|special\s+edition|director s cut|extended\s+(?:cut|edition)|re\s*release|fathom\s+events?))$/;

/** The keys to try for a listing's title, most literal first. */
export function listingTitleKeys (title) {
  const raw = String(title || '');
  const keys = [];
  const add = (value) => {
    const key = titleKey(value);
    if (key && !keys.includes(key)) keys.push(key);
  };
  add(raw);
  const base = titleKey(raw);
  add(base.replace(EVENT_SUFFIX, ''));
  // "Manhunter: The Final Cut", "THE RIVER TRAIN w/ FOR THE OPPONENTS",
  // "Alien + Aliens": the film is the part before the programme's words.
  const head = (/^(.+?)\s*(?::|\s+[-–—]\s+|\s+w\/\s+|\s+\+\s+)/.exec(raw) || [])[1];
  if (head && head.trim().length >= 3) {
    add(head);
    add(titleKey(head).replace(EVENT_SUFFIX, ''));
  }
  return keys;
}

/** titleKey -> [{ entry, id, year }], over both the title and the original title. */
export const libraryTitleIndex = memoByIdentity((entries) => {
  const index = new Map();
  const byId = new Map();
  (entries || []).forEach((entry) => {
    const movie = entry?.movie;
    if (!movie || !Array.isArray(entry.ratings) || !entry.ratings.length) return;
    const row = { entry, id: movie.id, year: yearOf(movie.release_date) };
    if (typeof movie.id === 'number') byId.set(movie.id, row);
    const keys = new Set([titleKey(movie.title), titleKey(movie.original_title)].filter(Boolean));
    keys.forEach((key) => {
      if (!index.has(key)) index.set(key, []);
      index.get(key).push(row);
    });
  });
  return { index, byId };
});

/**
 * The library entry a listing is, or null.
 * `year` is the best year known for the listing (the feed's, the bracketed
 * one in its title, or the TMDB lookup's); `tmdbId` the lookup's, if any.
 */
export function matchListing (library, { title, year = null, tmdbId = null }) {
  if (!library) return null;
  if (typeof tmdbId === 'number' && library.byId.has(tmdbId)) return library.byId.get(tmdbId).entry;
  const bracketYear = Number((/\((\d{4})\)/.exec(String(title || '')) || [])[1]) || null;
  const wanted = bracketYear || (Number.isInteger(year) ? year : null);
  for (const key of listingTitleKeys(title)) {
    const rows = library.index.get(key);
    if (!rows || !rows.length) continue;
    if (wanted == null) {
      // No year to tell a remake from its original: only an unambiguous title.
      const distinct = new Set(rows.map((r) => r.entry));
      return distinct.size === 1 ? rows[0].entry : null;
    }
    const close = rows
      .filter((r) => r.year != null && Math.abs(r.year - wanted) <= 1)
      .sort((a, b) => Math.abs(a.year - wanted) - Math.abs(b.year - wanted));
    if (close.length) return close[0].entry;
    // The title is in the library, but as a different film.
    return null;
  }
  return null;
}

/** "seen 3×" for a rewatch, nothing for a single viewing. */
export function viewingsLabel (count) {
  return count > 1 ? `seen ${count}×` : '';
}
