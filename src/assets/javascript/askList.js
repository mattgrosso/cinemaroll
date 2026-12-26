// "Ask Claude for a list": the device half. It builds the library's rows to
// search; the searching itself is askListSearch.js, which the server runs on a
// copy of these rows (aws-lambda/askListSearch.js is its generated twin).
// Pure: the store hands in the entries, their scores and ranks.
import { studioNamesFor } from './distributors.js';
import { placeNames } from './places.js';
import { fold, matches, ROLES, CATEGORIES, filterRows, sortRows, briefRow, searchFilms, countFilms, filmDetails, titleLines, sortPicked, allFilms, allGroups, libraryOverview, resolveList, resolveAll, answerTurn, cleanRows } from './askListSearch.js';

export { fold, matches, ROLES, CATEGORIES, filterRows, sortRows, briefRow, searchFilms, countFilms, filmDetails, titleLines, sortPicked, allFilms, allGroups, libraryOverview, resolveList, resolveAll, answerTurn, cleanRows };

const list = (value) => (Array.isArray(value) ? value : value && typeof value === 'object' ? Object.values(value) : []).filter(Boolean);
const names = (value) => list(value).map((item) => (typeof item === 'string' ? item : item.name || item.title || item.english_name)).filter(Boolean);
const dayOf = (when) => {
  if (when === null || when === undefined || when === '') return null;
  const date = new Date(typeof when === 'string' && /^\d+$/.test(when) ? Number(when) : when);
  if (Number.isNaN(date.getTime())) return null;
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

/** One viewing's own category scores, as numbers (they are stored as text). */
const categoriesOf = (rating) => {
  const out = {};
  CATEGORIES.forEach((name) => {
    const value = Number(rating?.[name]);
    if (rating?.[name] !== undefined && rating?.[name] !== null && rating?.[name] !== '' && Number.isFinite(value)) out[name] = value;
  });
  return Object.keys(out).length ? out : null;
};

/**
 * The library as rows to search. `scoreOf(entry)` is the film's score as the
 * app shows it, `rankOf(entry)` its overall rank (null for an unranked short).
 * Since 2026-12-26 (Matt: "ask it anything about my entire database") a row
 * also carries what each viewing scored and its category scores
 * (`viewingScoresOf(entry)`: one score per stored rating, in stored order),
 * the budget, where the story is set and was shot, and the film's awards
 * (`awardsOf(entry)`: [{ by, as?, year, category, won, who }], see filmAwards).
 */
export function libraryRows (entries, { scoreOf, rankOf = () => null, viewingScoresOf = null, awardsOf = () => [] } = {}) {
  return (entries || []).filter((entry) => entry?.movie?.title && Number.isFinite(Number(entry.movie.id))).map((entry) => {
    const movie = entry.movie;
    const stored = Array.isArray(entry.ratings) ? entry.ratings : entry.ratings && typeof entry.ratings === 'object' ? Object.values(entry.ratings) : [];
    const viewingScores = viewingScoresOf ? viewingScoresOf(entry) || [] : [];
    const viewings = stored.map((rating, index) => {
      if (!rating) return null;
      const own = Number(viewingScores[index]);
      const cat = categoriesOf(rating);
      return {
        date: dayOf(rating.date),
        medium: rating.medium || null,
        tags: names(rating.tags),
        ...(Number.isFinite(own) && viewingScores[index] !== null && viewingScores[index] !== undefined ? { score: own } : {}),
        ...(cat ? { cat } : {})
      };
    }).filter(Boolean).sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
    // The film's category scores are its latest dated viewing's, as its score is.
    const scoring = [...viewings].reverse().find((v) => v.cat) || null;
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
      ...(scoring ? { cat: scoring.cat } : {}),
      budget: Number(movie.budget) || null,
      setIn: placeNames(movie, 'narrative').slice(0, 12),
      filmedIn: placeNames(movie, 'filming').slice(0, 12),
      periods: list(movie.periods).filter((p) => p && Number.isFinite(Number(p.start))).slice(0, 5).map((p) => ({ name: p.name || null, start: Number(p.start), end: Number.isFinite(Number(p.end)) ? Number(p.end) : null })),
      awards: awardsOf(entry) || [],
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

const OTHER_GIVERS = [['golden globe', 'golden globes'], ['bafta', 'bafta'], ['british academy', 'bafta'], ['cannes', 'cannes'], ['venice', 'venice']];

/**
 * Every film's awards, by TMDB id, in the rows' shape. `academy` is the
 * Oscars file's records, `mine` his own awards as collectAwardEntries gives
 * them ({ wins, nominations } of { year, categoryKey, expanded }) with
 * `categoryNames` (awardCategoryNameMap) and `awardsName` what he calls them,
 * `otherOf(movie)` the Globes/BAFTA/Cannes/Venice lookup.
 */
export function filmAwards (entries, { academy = [], mine = null, categoryNames = {}, awardsName = '', otherOf = null } = {}) {
  const byFilm = new Map();
  const add = (id, award) => {
    const key = Number(id);
    if (!Number.isFinite(key)) return;
    if (!byFilm.has(key)) byFilm.set(key, []);
    byFilm.get(key).push(award);
  };
  const inLibrary = new Set((entries || []).map((entry) => Number(entry?.movie?.id)));
  academy.forEach((record) => {
    if (!inLibrary.has(Number(record.tmdb))) return;
    add(record.tmdb, { by: 'oscars', year: Number(record.year) || null, category: record.category || record.original_category || '', won: record.isWinner === '1' || record.isWinner === 1 || record.isWinner === true, who: list(record.names).map((p) => p.name).filter(Boolean).slice(0, 6) });
  });
  const own = (items, won) => (items || []).forEach(({ year, categoryKey, expanded }) => {
    const id = expanded?.movie?.id ?? expanded?.movieId;
    add(id, { by: 'mine', ...(awardsName ? { as: awardsName } : {}), year: Number(year) || null, category: categoryNames[categoryKey] || String(categoryKey || '').replace(/^custom-/, ''), won, who: expanded?.name ? [expanded.name] : [] });
  });
  if (mine) {
    own(mine.wins, true);
    // A winner is stored among its category's nominees too: one award, not two.
    const winKeys = new Set((mine.wins || []).map(({ year, categoryKey, expanded }) => `${year}|${categoryKey}|${expanded?.movie?.id ?? expanded?.movieId}|${expanded?.name || ''}`));
    own((mine.nominations || []).filter(({ year, categoryKey, expanded }) => !winKeys.has(`${year}|${categoryKey}|${expanded?.movie?.id ?? expanded?.movieId}|${expanded?.name || ''}`)), false);
  }
  if (otherOf) {
    (entries || []).forEach((entry) => {
      const found = otherOf(entry.movie) || {};
      const put = (records, won) => (records || []).forEach((record) => {
        const giver = OTHER_GIVERS.find(([word]) => String(record.ceremony || '').toLowerCase().includes(word));
        if (giver) add(entry.movie.id, { by: giver[1], year: Number(record.year) || null, category: record.category || '', won, who: [] });
      });
      put(found.wins, true);
      put(found.nominations, false);
    });
  }
  return byFilm;
}

/** The public link for a shared list: a plain address, so a text message or
 * Slack can read its preview (the part after a "#" never reaches them). */
export const sharedListUrl = (id) => `https://www.cinemaroll.org/list/${id}`;
