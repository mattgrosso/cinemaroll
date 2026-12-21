// "Ask Claude for a list": the device half. Claude (aws-lambda/askList.js)
// asks for searches; this file answers them from the library on the phone,
// so the library is never sent in bulk. Pure: the store hands in the entries,
// their scores and ranks.
import { studioNamesFor } from './distributors.js';

const ROMAN = { ii: '2', iii: '3', iv: '4', vi: '6', vii: '7', viii: '8', ix: '9' };

/** Lower case, no accents or punctuation, "&" as "and", roman numerals as digits. */
export const fold = (value) => String(value ?? '')
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/&/g, ' and ').replace(/['’`]/g, '')
  .replace(/[^a-z0-9]+/g, ' ').trim()
  .split(' ').map((word) => ROMAN[word] || word).join(' ');

/** Every word of `said` starts a word of `stored` ("newman" finds "Paul Newman"). */
export function matches (said, stored) {
  const a = fold(said);
  const b = fold(stored);
  if (!a || !b) return false;
  if (b.includes(a)) return true;
  const words = b.split(' ');
  return a.split(' ').every((word) => words.some((w) => w === word || (word.length > 2 && w.startsWith(word))));
}

const list = (value) => (Array.isArray(value) ? value : value && typeof value === 'object' ? Object.values(value) : []).filter(Boolean);
const names = (value) => list(value).map((item) => (typeof item === 'string' ? item : item.name || item.title || item.english_name)).filter(Boolean);
const dayOf = (when) => {
  if (when === null || when === undefined || when === '') return null;
  const date = new Date(typeof when === 'string' && /^\d+$/.test(when) ? Number(when) : when);
  if (Number.isNaN(date.getTime())) return null;
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

export const ROLES = {
  director: ['Director'],
  writer: ['Screenplay', 'Writer', 'Story', 'Novel', 'Author', 'Original Story', 'Adaptation', 'Book', 'Short Story', 'Characters', 'Comic Book', 'Graphic Novel', 'Theatre Play', 'Screenstory', 'Teleplay'],
  composer: ['Original Music Composer', 'Music', 'Composer'],
  cinematographer: ['Director of Photography', 'Cinematography'],
  editor: ['Editor'],
  producer: ['Producer', 'Executive Producer']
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

const people = (row, role) => {
  if (role === 'cast') return row.cast;
  if (ROLES[role]) return row.crew.filter((p) => ROLES[role].includes(p.job)).map((p) => p.name);
  return [...row.cast, ...row.crew.map((p) => p.name)];
};
const has = (values, said) => (values || []).some((value) => matches(said, value));
const given = (value) => value !== undefined && value !== null && value !== '';
const within = (value, from, to) => value !== null && value !== undefined && (!given(from) || value >= from) && (!given(to) || value <= to);

/** The rows that fit the search (every field optional; the tool's schema). */
export function filterRows (rows, q = {}) {
  return rows.filter((row) => {
    if (given(q.title) && !matches(q.title, row.title)) return false;
    if (given(q.person) && !has(people(row, q.role === 'any' ? undefined : q.role), q.person)) return false;
    if (given(q.genre) && !has(row.genres, q.genre)) return false;
    if (given(q.keyword) && !has(row.keywords, q.keyword)) return false;
    if (given(q.country) && !has(row.countries, q.country)) return false;
    if (given(q.language) && !has(row.languages, q.language)) return false;
    if (given(q.company) && !has(row.companies, q.company)) return false;
    if ((given(q.releaseYearFrom) || given(q.releaseYearTo)) && !within(row.year, q.releaseYearFrom, q.releaseYearTo)) return false;
    if ((given(q.minScore) || given(q.maxScore)) && !within(row.score, q.minScore, q.maxScore)) return false;
    if ((given(q.minRuntime) || given(q.maxRuntime)) && !within(row.runtime, q.minRuntime, q.maxRuntime)) return false;
    if (given(q.minWatches) && row.viewings.length < q.minWatches) return false;
    if (given(q.watchedFrom) || given(q.watchedTo) || given(q.medium) || given(q.tag)) {
      const seen = row.viewings.some((v) =>
        (!given(q.watchedFrom) || (v.date && v.date >= q.watchedFrom)) &&
        (!given(q.watchedTo) || (v.date && v.date <= q.watchedTo)) &&
        (!given(q.medium) || matches(q.medium, v.medium)) &&
        (!given(q.tag) || has(v.tags, q.tag)));
      if (!seen) return false;
    }
    return true;
  });
}

const lastSeen = (row) => row.viewings.reduce((best, v) => (v.date && v.date > best ? v.date : best), '');
const firstSeen = (row) => row.viewings.find((v) => v.date)?.date || '';
// Each sort's natural order is "most first" (title: A first); `asc` flips it.
const SORTS = {
  score: (a, b) => (b.score ?? -1) - (a.score ?? -1),
  watched: (a, b) => lastSeen(b).localeCompare(lastSeen(a)),
  firstWatched: (a, b) => firstSeen(b).localeCompare(firstSeen(a)),
  released: (a, b) => String(b.released || b.year || '').localeCompare(String(a.released || a.year || '')),
  title: (a, b) => fold(a.title).localeCompare(fold(b.title)),
  watches: (a, b) => b.viewings.length - a.viewings.length,
  runtime: (a, b) => (b.runtime || 0) - (a.runtime || 0),
  revenue: (a, b) => (b.revenue || 0) - (a.revenue || 0)
};

export function sortRows (rows, by = 'score', order) {
  const sorted = [...rows].sort(SORTS[by] || SORTS.score);
  const flip = by === 'title' ? order === 'desc' : order === 'asc';
  return flip ? sorted.reverse() : sorted;
}

const round2 = (value) => (Number.isFinite(value) ? Math.round(value * 100) / 100 : null);

/** A row as Claude reads it: short, nothing it doesn't need. */
export function briefRow (row) {
  const out = { id: row.id, title: row.title, year: row.year, score: round2(row.score), rank: row.rank };
  if (row.directors.length) out.directors = row.directors.slice(0, 3);
  if (row.genres.length) out.genres = row.genres.slice(0, 4);
  if (row.runtime) out.runtime = row.runtime;
  out.watched = row.viewings.length;
  const last = lastSeen(row);
  if (last) out.lastWatched = last;
  const mediums = [...new Set(row.viewings.map((v) => v.medium).filter(Boolean))];
  if (mediums.length) out.mediums = mediums;
  const tags = [...new Set(row.viewings.flatMap((v) => v.tags))];
  if (tags.length) out.tags = tags.slice(0, 6);
  return out;
}

/** One search_my_films call, answered. */
export function searchFilms (rows, args = {}) {
  const found = sortRows(filterRows(rows, args), args.sortBy, args.order);
  const limit = Math.min(Math.max(Number(args.limit) || 25, 1), 60);
  return { total: found.length, films: found.slice(0, limit).map(briefRow) };
}

/** A little about the library, sent with the ask so Claude knows the words in it. */
export function libraryOverview (rows) {
  const count = (pick) => {
    const counts = new Map();
    rows.forEach((row) => [...new Set(pick(row))].forEach((name) => counts.set(name, (counts.get(name) || 0) + 1)));
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => name);
  };
  const years = rows.map((row) => row.year).filter(Boolean);
  return {
    films: rows.length,
    releasedFrom: years.length ? Math.min(...years) : null,
    releasedTo: years.length ? Math.max(...years) : null,
    mediums: count((row) => row.viewings.map((v) => v.medium).filter(Boolean)).slice(0, 12),
    tags: count((row) => row.viewings.flatMap((v) => v.tags)).slice(0, 40),
    genres: count((row) => row.genres).slice(0, 25)
  };
}

/**
 * The finished list, matched back to the library. A film Claude named that
 * isn't in the library (it shouldn't, but) is dropped, not shown.
 */
export function resolveList (rows, list) {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const films = (list?.films || []).map((pick) => {
    const row = byId.get(Number(pick.id));
    if (!row) return null;
    return { id: row.id, dbKey: row.dbKey, title: row.title, year: row.year, poster: row.poster, score: row.score, rank: row.rank, note: pick.note || '' };
  }).filter(Boolean);
  return { title: list?.title || 'My list', intro: list?.intro || '', films };
}

/** The tool results for one model turn: every search it asked for, answered. */
export function answerTurn (rows, turn) {
  return {
    role: 'user',
    content: (turn?.content || []).filter((block) => block.type === 'tool_use').map((block) => ({
      type: 'tool_result',
      tool_use_id: block.id,
      content: JSON.stringify(searchFilms(rows, block.input || {}))
    }))
  };
}

/** The public link for a shared list. */
export const sharedListUrl = (id) => `https://www.cinemaroll.org/#/list/${id}`;
