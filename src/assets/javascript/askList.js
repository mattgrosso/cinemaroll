// "Ask Claude for a list": the device half. It builds the library's rows to
// search; the searching itself is askListSearch.js, which the server runs on a
// copy of these rows (aws-lambda/askListSearch.js is its generated twin).
// Pure: the store hands in the entries, their scores and ranks.
import { studioNamesFor } from './distributors.js';
import { fold, matches, ROLES, filterRows, sortRows, briefRow, searchFilms, allFilms, libraryOverview, resolveList, resolveAll, answerTurn, cleanRows } from './askListSearch.js';

export { fold, matches, ROLES, filterRows, sortRows, briefRow, searchFilms, allFilms, libraryOverview, resolveList, resolveAll, answerTurn, cleanRows };

const list = (value) => (Array.isArray(value) ? value : value && typeof value === 'object' ? Object.values(value) : []).filter(Boolean);
const names = (value) => list(value).map((item) => (typeof item === 'string' ? item : item.name || item.title || item.english_name)).filter(Boolean);
const dayOf = (when) => {
  if (when === null || when === undefined || when === '') return null;
  const date = new Date(typeof when === 'string' && /^\d+$/.test(when) ? Number(when) : when);
  if (Number.isNaN(date.getTime())) return null;
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

/**
 * The library as rows to search. `scoreOf(entry)` is the film's score as the
 * app shows it, `rankOf(entry)` its overall rank (null for an unranked short).
 */
export function libraryRows (entries, { scoreOf, rankOf = () => null } = {}) {
  return (entries || []).filter((entry) => entry?.movie?.title && Number.isFinite(Number(entry.movie.id))).map((entry) => {
    const movie = entry.movie;
    const viewings = list(entry.ratings).map((rating) => ({
      date: dayOf(rating.date),
      medium: rating.medium || null,
      tags: names(rating.tags)
    })).sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
    const crew = list(movie.crew).filter((person) => person.name).map((person) => ({ job: person.job || '', name: person.name }));
    const score = Number(scoreOf ? scoreOf(entry) : NaN);
    return {
      id: Number(movie.id),
      dbKey: entry.dbKey,
      title: movie.title,
      year: movie.release_date ? Number(String(movie.release_date).slice(0, 4)) || null : null,
      released: movie.release_date || null,
      poster: movie.poster_path || null,
      runtime: Number(movie.runtime) || null,
      revenue: Number(movie.revenue) || null,
      score: Number.isFinite(score) ? score : null,
      rank: rankOf(entry) || null,
      viewings,
      directors: [...new Set(crew.filter((p) => p.job === 'Director').map((p) => p.name))],
      cast: list(movie.cast).map((p) => p.name).filter(Boolean),
      crew,
      genres: names(movie.genres),
      keywords: [...new Set([...names(movie.keywords), ...names(movie.customKeywords), ...names(movie.chatGPTKeywords)])],
      countries: names(movie.production_countries),
      languages: names(movie.spoken_languages),
      companies: studioNamesFor(movie)
    };
  });
}

/** The public link for a shared list: a plain address, so a text message or
 * Slack can read its preview (the part after a "#" never reaches them). */
export const sharedListUrl = (id) => `https://www.cinemaroll.org/list/${id}`;
