// One-time catch-up for the Score / Songs split (2026-12-14, musicCredits.js).
//
// Until then, stored crew dropped every credit without "Composer" in its title
// (storedEntry.js), so no film in the library knew its music supervisor, and
// films that credit their score as plain "Music" looked like they had none.
// This asks TMDB for each older film's credits once, adds the music credits it
// was missing to the stored crew, and marks the film `musicCrewChecked` so it
// is never asked again (a film with no music credits at all is still marked).
// Same engine as the other per-film backfills (tmdbBackfill.js).
import axios from 'axios';
import { runTmdbBackfill, hasRealTmdbId } from './tmdbBackfill.js';
import { STORED_MUSIC_JOBS } from './musicCredits.js';

export function collectMoviesNeedingMusicCredits (movieLog) {
  return Object.keys(movieLog || {})
    .map((dbKey) => ({ dbKey, entry: movieLog[dbKey] }))
    .filter(({ entry }) => hasRealTmdbId(entry) && !entry.movie.musicCrewChecked);
}

export async function fetchMusicCredits (tmdbId, fetchFn = axios.get) {
  const apiKey = process.env.VUE_APP_TMDB_API_KEY;
  const response = await fetchFn(`https://api.themoviedb.org/3/movie/${tmdbId}/credits?api_key=${apiKey}`);
  return (response.data?.crew || [])
    .filter((person) => STORED_MUSIC_JOBS.includes(person?.job) && person?.name)
    .map((person) => ({ job: person.job, name: person.name }));
}

/** The stored crew plus any of `additions` it doesn't already hold. */
export function mergeCrew (crew, additions) {
  const existing = Array.isArray(crew) ? crew : [];
  const seen = new Set(existing.map((person) => `${person?.job}|${person?.name}`));
  const added = (additions || []).filter((person) => {
    const key = `${person.job}|${person.name}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return added.length ? [...existing, ...added] : existing;
}

// writeBatchFn(batch) receives [{ dbKey, entry, fields: { crew?, musicCrewChecked } }].
// `crew` is only written when something was added.
export async function backfillMusicCredits (movieLog, writeBatchFn, options = {}) {
  const { fetchFn = axios.get, ...rest } = options;

  return runTmdbBackfill(collectMoviesNeedingMusicCredits(movieLog), {
    ...rest,
    writeBatchFn,
    fetchOne: (entry) => fetchMusicCredits(entry.movie.id, fetchFn),
    makeItem: ({ dbKey, entry }, credits) => {
      const crew = mergeCrew(entry.movie.crew, credits);
      const fields = crew === entry.movie.crew || (Array.isArray(entry.movie.crew) && crew.length === entry.movie.crew.length)
        ? { musicCrewChecked: true }
        : { crew, musicCrewChecked: true };
      return { dbKey, entry, fields };
    }
  });
}
