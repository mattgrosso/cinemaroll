// Who made a film's music, split two ways (report 2026-12-14, Matt: "Quentin
// Tarantino being good at picking songs is not quite the same as John
// Williams being good at writing a score … maybe there's room there for more
// than one ranking").
//
//   Score: whoever WROTE the music. TMDB's "Original Music Composer", plain
//          "Composer", "Music" (how older films and Kill Bill credit the
//          score) and "Orchestrator" (kept from the old Composers list).
//   Songs: whoever PICKED the music. TMDB's "Music Supervisor", plus the
//          DIRECTOR of a film with no score credit at all: Tarantino is never
//          credited as a music supervisor (Mary Ramos is), but a film with
//          no composer is a film of chosen songs, and the director chose them.
//
// The director rule needs to know a film really has no score credit, and
// until 2026-12-14 "Music" and "Music Supervisor" were trimmed out of stored
// crew (storedEntry.js). So it only applies to films whose credits have been
// fetched since (`movie.musicCrewChecked`, set by AddRating and by the
// one-time backfillMusicCredits.js). Pure and store-free, tested directly.

import { dedupeAppearancesByFilm } from './personCredits.js';
import { logScore } from './logScore.js';

export const SCORE_JOBS = ['Original Music Composer', 'Composer', 'Music', 'Orchestrator'];
export const SONG_JOBS = ['Music Supervisor'];

// Matched EXACTLY when storing: a substring "Music" would keep every music
// editor and assistant, which is what trimming crew was for.
export const STORED_MUSIC_JOBS = ['Music', 'Music Supervisor'];

export function isScoreJob (job) {
  return SCORE_JOBS.includes(job);
}

export function isSongJob (job) {
  return SONG_JOBS.includes(job);
}

export function hasScoreCredit (movie) {
  return (movie?.crew || []).some((person) => isScoreJob(person?.job));
}

/** Names credited with a film's score. */
export function scorePeople (movie) {
  return uniqueNames((movie?.crew || []).filter((person) => isScoreJob(person?.job)));
}

/**
 * Names credited with a film's songs: its music supervisors, plus its
 * directors when the film's credits are known to carry no score at all.
 */
export function songPeople (movie) {
  const crew = movie?.crew || [];
  const pickers = crew.filter((person) => isSongJob(person?.job));
  if (movie?.musicCrewChecked && !hasScoreCredit(movie)) {
    pickers.push(...crew.filter((person) => person?.job === 'Director'));
  }
  return uniqueNames(pickers);
}

function uniqueNames (people) {
  return [...new Set(people.map((person) => person?.name).filter(Boolean))];
}

/**
 * The Soundtrack criterion of a film's latest rating, or null. A Letterboxd
 * import's criteria are its stars doubled, not a real soundtrack rating, so
 * an imported latest viewing has none.
 */
export function soundtrackScore (rating) {
  if (!rating || rating.importedFrom) return null;
  const value = parseFloat(rating.soundtrack);
  return Number.isFinite(value) ? value : null;
}

/** The library's average Soundtrack score, the Bayesian anchor. */
export function soundtrackAverage (entries, getRatingFn) {
  let sum = 0;
  let count = 0;
  (entries || []).forEach((entry) => {
    const value = soundtrackScore(getRatingFn(entry));
    if (value !== null) {
      sum += value;
      count += 1;
    }
  });
  return count ? sum / count : null;
}

/**
 * Everyone credited for a film's music of one `kind` ('score' or 'songs'):
 * [{ name, entries }], one film per person, in a fixed order.
 */
export function gatherMusicPeople (entries, kind) {
  const pick = kind === 'songs' ? songPeople : scorePeople;
  const byName = {};
  (entries || []).forEach((entry) => {
    pick(entry?.movie).forEach((name) => {
      if (!byName[name]) byName[name] = [];
      byName[name].push({ entry, billing: 0 });
    });
  });
  return Object.entries(byName).map(([name, appearances]) => ({
    name,
    entries: dedupeAppearancesByFilm(appearances)
      .map((appearance) => appearance.entry)
      .sort((a, b) => String(a?.movie?.title || '').localeCompare(String(b?.movie?.title || '')))
  }));
}

/** A person's Log Score over the Soundtrack scores of their films. */
export function musicPersonScore (person, getRatingFn, average, { rankWeight = 7, bayesianWeight = 7 } = {}) {
  const scores = (person?.entries || [])
    .map((entry) => soundtrackScore(getRatingFn(entry)))
    .filter((value) => value !== null);
  return logScore(scores, average, { rankWeight, bayesianWeight });
}
