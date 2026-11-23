// When a film's story is set, from Wikidata (Matt, 2026-11-23: "do for time
// setting the way what we did for location setting").
//
// The time twin of movieLocations.js, joined the same way (P4947, the TMDB
// movie id). P2408 is "set in period": an item like 1940s, World War II or
// the Victorian era, whose own start/end time (P580/P582) or point in time
// (P585) gives the years. Measured against the real library on 2026-11-23:
// 414 of 1,523 films have one, 409 of them dated. TMDB keywords ("1970s",
// "world war ii") add more without a lookup; settingTimes.js merges the two
// and does all the shaping. This file is only the fetch and the backfill.
//
// Stored as `movie.periods`: [{ name, start, end, id }], years as integers.
// `false` means "checked, found nothing". Not `[]`, which is what
// `locations` writes: Firebase stores an empty array as nothing at all, so
// on the next full download a checked film reads as never asked (measured
// 2026-11-23: every locationless film in the live library is `undefined`).
// About two thirds of films have no period, so it matters here.
export const NO_PERIODS = false;

import { runQuery, ID_BATCH_SIZE } from './movieLocations.js';

export const MAX_PERIODS_PER_MOVIE = 10;

export function buildPeriodsQuery (tmdbIds) {
  const values = tmdbIds.map((id) => `"${id}"`).join(' ');
  // A separate query rather than a third row in the locations VALUES block:
  // that one's shape was arrived at by measurement (see movieLocations.js)
  // and the OPTIONALs here would change its plan. This runs a 200-id batch
  // in 0.3 to 3s.
  return `SELECT ?tmdb ?period ?periodLabel ?start ?end ?pit WHERE {
  VALUES ?tmdb { ${values} }
  ?film wdt:P4947 ?tmdb ; wdt:P2408 ?period .
  OPTIONAL { ?period wdt:P580 ?start }
  OPTIONAL { ?period wdt:P582 ?end }
  OPTIONAL { ?period wdt:P585 ?pit }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
}`;
}

/** "1940-01-01T00:00:00Z" -> 1940, "-0500-01-01T00:00:00Z" -> -500. */
export function parseYear (value) {
  const match = /^(-?\d+)-/.exec(value || '');
  if (!match) return null;
  const year = Number(match[1]);
  return Number.isFinite(year) ? year : null;
}

function entityId (uri) {
  const match = /\/(Q\d+)$/.exec(uri || '');
  return match ? match[1] : null;
}

/**
 * SPARQL JSON -> { [tmdbId]: [{ name, start, end, id }] }.
 *
 * A period item can carry several start/end values (one row each), so rows
 * are folded per (film, period): the earliest start, the latest end. A
 * period with only a start ("1944", "1890s") ends where it starts, or nine
 * years on for a decade. Undated and unlabelled items are dropped: neither
 * can be put on a timeline or shown.
 */
export function parsePeriodsResponse (json) {
  const rows = json?.results?.bindings || [];
  const folded = {};

  rows.forEach((row) => {
    const tmdbId = row?.tmdb?.value;
    const name = row?.periodLabel?.value;
    const id = entityId(row?.period?.value);
    if (!tmdbId || !name || /^Q\d+$/.test(name)) return;

    const starts = [parseYear(row?.start?.value), parseYear(row?.pit?.value)].filter((y) => y != null);
    const ends = [parseYear(row?.end?.value), parseYear(row?.pit?.value)].filter((y) => y != null);
    const key = `${tmdbId}|${id || name}`;
    const entry = folded[key] || (folded[key] = { tmdbId, name, id, start: null, end: null });
    starts.forEach((y) => { entry.start = entry.start == null ? y : Math.min(entry.start, y); });
    ends.forEach((y) => { entry.end = entry.end == null ? y : Math.max(entry.end, y); });
  });

  const byMovie = {};
  Object.values(folded).forEach(({ tmdbId, name, id, start, end }) => {
    if (start == null) return;
    let last = end;
    if (last == null || last < start) {
      last = /^\d{3,4}s$/.test(name) ? start + 9 : start;
    }
    byMovie[tmdbId] = byMovie[tmdbId] || [];
    if (byMovie[tmdbId].length < MAX_PERIODS_PER_MOVIE) {
      byMovie[tmdbId].push({ name, start, end: last, id });
    }
  });
  Object.values(byMovie).forEach((list) => list.sort((a, b) => a.start - b.start || a.end - b.end));
  return byMovie;
}

/** Movies never checked: `periods` undefined, real (numeric) TMDB id. */
export function collectMoviesNeedingPeriods (movieLog) {
  return Object.entries(movieLog || {})
    .filter(([, entry]) => {
      const movie = entry?.movie;
      if (!movie || movie.id == null) return false;
      if (typeof movie.id === 'string' && !/^\d+$/.test(movie.id)) return false;
      return movie.periods === undefined;
    })
    .map(([dbKey, entry]) => ({ dbKey, entry, tmdbId: String(entry.movie.id) }));
}

/** { [tmdbId]: periods } for ids that had any; callers write NO_PERIODS for the rest. */
export async function fetchPeriodsForIds (tmdbIds, { fetchImpl = fetch } = {}) {
  const results = {};
  for (let index = 0; index < tmdbIds.length; index += ID_BATCH_SIZE) {
    const batch = tmdbIds.slice(index, index + ID_BATCH_SIZE);
    const json = await runQuery(buildPeriodsQuery(batch), fetchImpl);
    Object.assign(results, parsePeriodsResponse(json));
  }
  return results;
}

/**
 * Fill in `periods` across the library. Same shape as
 * backfillMovieLocations: query 200 at a time, write in chunks through
 * `writeBatchFn([{ dbKey, entry, periods }])`, and a failed batch stays
 * unmarked so the next run retries it.
 */
export async function backfillMoviePeriods (movieLog, writeBatchFn, options = {}) {
  const { onProgress, signal, batchSize = 50 } = options;
  const candidates = collectMoviesNeedingPeriods(movieLog);
  const total = candidates.length;
  let completed = 0;
  let withPeriods = 0;
  let failed = 0;

  const report = () => onProgress && onProgress({ completed, total, failed, withPeriods });
  report();

  for (let index = 0; index < candidates.length; index += ID_BATCH_SIZE) {
    if (signal?.aborted) break;
    const slice = candidates.slice(index, index + ID_BATCH_SIZE);

    let found = {};
    try {
      found = await fetchPeriodsForIds(slice.map((c) => c.tmdbId), options);
    } catch {
      failed += slice.length;
      completed += slice.length;
      report();
      continue;
    }

    for (let start = 0; start < slice.length; start += batchSize) {
      const chunk = slice.slice(start, start + batchSize).map((candidate) => ({
        dbKey: candidate.dbKey,
        entry: candidate.entry,
        periods: found[candidate.tmdbId] || NO_PERIODS
      }));
      try {
        await writeBatchFn(chunk);
        withPeriods += chunk.filter((item) => item.periods && item.periods.length).length;
      } catch {
        failed += chunk.length;
      }
      completed += chunk.length;
      report();
    }
  }

  return { total, completed, failed, withPeriods };
}
