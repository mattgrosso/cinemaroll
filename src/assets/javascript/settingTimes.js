// When the library's films are set: the time twin of places.js (Matt,
// 2026-11-23: "do for time setting the way what we did for location
// setting ... an interesting graph that shows like when movies are set").
//
// Two sources, merged per film:
//   - `movie.periods`, Wikidata's "set in period" (moviePeriods.js), and
//   - TMDB keywords that name a time ("1970s", "19th century",
//     "world war ii"), already stored on every film, no lookup needed.
// Measured 2026-11-23: about 540 of 1,523 films say when they're set this way.
//
// Everything here is pure; Insights, MovieDetail and search read it.

import { normalizeSearchText } from './searchText.js';
import { isShort } from './shorts.js';
import { memoByIdentity } from '../../utils/memoByIdentity.js';

// TMDB keywords for named stretches of history, with the years Wikidata gives
// the same items, so a keyword and a Wikidata period with one name agree.
const NAMED_KEYWORD_PERIODS = {
  'world war ii': { name: 'World War II', start: 1939, end: 1945 },
  'world war i': { name: 'World War I', start: 1914, end: 1918 },
  'great depression': { name: 'Great Depression', start: 1929, end: 1939 },
  'cold war': { name: 'Cold War', start: 1945, end: 1991 },
  'victorian era': { name: 'Victorian era', start: 1837, end: 1901 },
  'edwardian era': { name: 'Edwardian era', start: 1901, end: 1910 },
  'prohibition era': { name: 'Prohibition era', start: 1920, end: 1933 },
  'reconstruction era': { name: 'Reconstruction era', start: 1865, end: 1877 },
  'american civil war': { name: 'American Civil War', start: 1861, end: 1865 },
  'vietnam war': { name: 'Vietnam War', start: 1955, end: 1975 },
  'korean war': { name: 'Korean War', start: 1950, end: 1953 },
  'french revolution': { name: 'French Revolution', start: 1789, end: 1799 },
  'middle ages': { name: 'Middle Ages', start: 476, end: 1500 },
  'medieval times': { name: 'Middle Ages', start: 476, end: 1500 },
  'gilded age': { name: 'Gilded Age', start: 1870, end: 1900 }
};

function ordinal (n) {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' })[n % 10] || 'th'}`;
}

/**
 * A TMDB keyword as a period, or null. Decades ("1970s") and centuries
 * ("19th century") by pattern, a few named eras by list. Bare years are left
 * out on purpose: "1984" is a novel as often as a year.
 */
export function keywordPeriod (keyword) {
  const text = String(keyword || '').trim().toLowerCase();
  if (!text) return null;
  if (NAMED_KEYWORD_PERIODS[text]) return { ...NAMED_KEYWORD_PERIODS[text] };

  const decade = /^(\d{3,4})s$/.exec(text);
  if (decade && Number(decade[1]) % 10 === 0) {
    const start = Number(decade[1]);
    return { name: `${start}s`, start, end: start + 9 };
  }

  const century = /^(\d{1,2})(st|nd|rd|th) century$/.exec(text);
  if (century) {
    const n = Number(century[1]);
    if (n >= 1 && n <= 30) return { name: `${ordinal(n)} century`, start: (n - 1) * 100 + 1, end: n * 100 };
  }
  return null;
}

function keywordNames (movie) {
  const fromObjects = (movie?.keywords || []).map((keyword) => keyword?.name);
  return [...fromObjects, ...(movie?.flatKeywords || [])].filter((name) => typeof name === 'string');
}

/**
 * Every period one film is set in, Wikidata's first, then any keyword that
 * names a time Wikidata didn't already. Deduped by name, oldest first.
 */
export function moviePeriods (movie) {
  const raw = movie?.periods;
  const stored = (Array.isArray(raw) ? raw : Object.values(raw || {}))
    .filter((p) => p && typeof p.name === 'string' && p.name && Number.isFinite(p.start) && Number.isFinite(p.end));

  const seen = new Set();
  const periods = [];
  const add = (period) => {
    const key = period.name.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    periods.push({ name: period.name, start: period.start, end: period.end });
  };
  stored.forEach(add);
  keywordNames(movie).map(keywordPeriod).filter(Boolean).forEach(add);
  return periods.sort((a, b) => a.start - b.start || a.end - b.end);
}

const WIDE_SPAN = 90;

/**
 * The names to show on the movie page, oldest first. A century-wide period
 * that holds a narrower one the film also names is dropped: Casablanca reads
 * "World War II, 1940s", not "20th century, World War II, 1940s". The search
 * terms keep every name.
 */
export function periodNames (movie) {
  const periods = moviePeriods(movie);
  return periods
    .filter((wide) => wide.end - wide.start < WIDE_SPAN || !periods.some((other) =>
      other !== wide && other.end - other.start < WIDE_SPAN && other.start >= wide.start && other.end <= wide.end))
    .map((period) => period.name);
}

// The timeline's rows: centuries before 1900, decades from 1900, and the
// future. A decade row only takes a period narrow enough to belong to one
// decade (World War II yes, "the Cold War" or "the 20th century" no); a
// century row takes up to a century.
export const FUTURE_FROM = 2030;
const DECADE_SPAN = 30;
const CENTURY_SPAN = 110;
export const EARLY_LABEL = 'Before 1500';
export const FUTURE_LABEL = 'The future';

/** The timeline row a single period sits in, or null if it's too vague. */
export function bucketFor (period) {
  if (!period || !Number.isFinite(period.start) || !Number.isFinite(period.end)) return null;
  const span = period.end - period.start;
  const middle = Math.floor((period.start + period.end) / 2);

  if (period.start >= FUTURE_FROM) return { key: 'future', label: FUTURE_LABEL, order: 99999 };
  if (middle < 1500) return { key: 'early', label: EARLY_LABEL, order: -99999 };
  if (middle < 1900) {
    if (span > CENTURY_SPAN) return null;
    const n = Math.floor((middle - 1) / 100) + 1;
    return { key: `c${n}`, label: `${ordinal(n)} century`, order: (n - 1) * 100 };
  }
  if (span > DECADE_SPAN) return null;
  if (middle >= FUTURE_FROM) return { key: 'future', label: FUTURE_LABEL, order: 99999 };
  const decade = Math.floor(middle / 10) * 10;
  return { key: `d${decade}`, label: `${decade}s`, order: decade };
}

/** Every timeline row one film sits in (two timelines, two rows). */
export function movieBuckets (movie) {
  const byKey = {};
  moviePeriods(movie).forEach((period) => {
    const bucket = bucketFor(period);
    if (bucket) byKey[bucket.key] = bucket;
  });
  return Object.values(byKey).sort((a, b) => a.order - b.order);
}

function releaseYear (movie) {
  const year = Number(String(movie?.release_date || '').slice(0, 4));
  return Number.isFinite(year) && year > 1800 ? year : null;
}

// Ten years back is a period piece; five years on is the future. Between,
// it's set in its own time.
export const LOOKS_BACK_YEARS = 10;
export const LOOKS_AHEAD_YEARS = 5;

/**
 * 'past' (set ten years or more before it came out), 'present', 'future'
 * (more than five years after),
 * or null when the film doesn't say, or says something too vague to tell
 * ("the 20th century" for a film from 1995).
 */
export function settingRelation (movie) {
  const released = releaseYear(movie);
  const periods = moviePeriods(movie);
  if (!released || !periods.length) return null;

  const specific = periods.filter((period) => bucketFor(period));
  const used = specific.length ? specific : periods;
  // By each period's middle: Boogie Nights (1997) is "1970s, 1980s", and
  // the 1980s' last year is too close to call it a period piece by ends.
  const middles = used.map((p) => (p.start + p.end) / 2);

  if (Math.max(...middles) < released - LOOKS_BACK_YEARS) return 'past';
  if (Math.min(...middles) > released + LOOKS_AHEAD_YEARS) return 'future';
  const start = Math.min(...used.map((p) => p.start));
  const end = Math.max(...used.map((p) => p.end));
  if (end - start > DECADE_SPAN) return null;
  return 'present';
}

/**
 * What a `setDuring` search chip matches against: the film's period names
 * and its timeline rows, normalized. So "World War II" from the movie page
 * and "1940s" from the Insights chart are both one exact lookup.
 */
export function settingSearchTerms (movie) {
  const terms = new Set();
  moviePeriods(movie).forEach((period) => terms.add(normalizeSearchText(period.name)));
  movieBuckets(movie).forEach((bucket) => terms.add(normalizeSearchText(bucket.label)));
  return [...terms];
}

/**
 * How many films carry each period name, for the movie page's (N) marks,
 * shorts by the setting. Cached on the library's identity (memoByIdentity).
 */
export const countPeriods = memoByIdentity((entries, includeShorts = false) => {
  const counts = {};
  (entries || []).forEach((entry) => {
    if (!entry?.movie || (!includeShorts && isShort(entry.movie))) return;
    periodNames(entry.movie).forEach((name) => { counts[name] = (counts[name] || 0) + 1; });
  });
  return counts;
});

/**
 * The Insights chart: one row per timeline bucket, oldest first, with how
 * many films sit there and their average score. Every decade from the 1900s
 * to the 2020s is a row even when empty (it's a timeline; a gap is a fact);
 * centuries, the far past and the future appear only with films in them.
 *
 * `scoreOf(entry)` returns the film's score or null. Also returns the
 * looks-back / own-time / looks-ahead tally over the same films.
 */
export function settingTimeline (entries, scoreOf = () => null, { thisYear = new Date().getFullYear() } = {}) {
  const rows = {};
  const tally = { past: 0, present: 0, future: 0 };
  let known = 0;
  let library = 0;

  for (let decade = 1900; decade <= Math.floor(Math.min(thisYear, FUTURE_FROM - 1) / 10) * 10; decade += 10) {
    rows[`d${decade}`] = { key: `d${decade}`, label: `${decade}s`, order: decade, films: 0, scoreSum: 0, scored: 0 };
  }

  (entries || []).forEach((entry) => {
    const movie = entry?.movie;
    if (!movie) return;
    library += 1;
    if (!moviePeriods(movie).length) return;
    known += 1;

    const relation = settingRelation(movie);
    if (relation) tally[relation] += 1;

    const score = scoreOf(entry);
    movieBuckets(movie).forEach((bucket) => {
      const row = rows[bucket.key] || (rows[bucket.key] = { ...bucket, films: 0, scoreSum: 0, scored: 0 });
      row.films += 1;
      if (Number.isFinite(score)) {
        row.scoreSum += score;
        row.scored += 1;
      }
    });
  });

  const list = Object.values(rows)
    .sort((a, b) => a.order - b.order)
    .map(({ key, label, films, scoreSum, scored }) => ({ key, label, films, average: scored ? scoreSum / scored : null }));
  const most = Math.max(0, ...list.map((row) => row.films));
  return { rows: list, most, known, library, ...tally };
}
