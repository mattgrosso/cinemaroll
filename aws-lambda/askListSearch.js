// GENERATED from src/assets/javascript — edit the ESM source and run scripts/sync-lambda-twins.mjs.
// "Ask Claude for a list": the search half, the same code on the phone and on
// the server. Claude (aws-lambda/askList.js) asks for searches over the
// library's rows (libraryRows in askList.js builds them on the phone); since
// 2026-12-22 the server answers them itself, from a copy of the rows the
// phone sends once, so a list keeps being made after the phone is put away
// (Matt: "I want to be able to close my phone ... and then have it still
// make my list"). Pure and import-free: scripts/sync-lambda-twins.mjs makes
// aws-lambda/askListSearch.js from this file.

const ROMAN = { ii: '2', iii: '3', iv: '4', vi: '6', vii: '7', viii: '8', ix: '9' };

/** Lower case, no accents or punctuation, "&" as "and", roman numerals as digits. */
const fold = (value) => String(value ?? '')
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/&/g, ' and ').replace(/['’`]/g, '')
  .replace(/[^a-z0-9]+/g, ' ').trim()
  .split(' ').map((word) => ROMAN[word] || word).join(' ');

/** Every word of `said` starts a word of `stored` ("newman" finds "Paul Newman"). */
function matches (said, stored) {
  const a = fold(said);
  const b = fold(stored);
  if (!a || !b) return false;
  if (b.includes(a)) return true;
  const words = b.split(' ');
  return a.split(' ').every((word) => words.some((w) => w === word || (word.length > 2 && w.startsWith(word))));
}

const ROLES = {
  director: ['Director'],
  writer: ['Screenplay', 'Writer', 'Story', 'Novel', 'Author', 'Original Story', 'Adaptation', 'Book', 'Short Story', 'Characters', 'Comic Book', 'Graphic Novel', 'Theatre Play', 'Screenstory', 'Teleplay'],
  composer: ['Original Music Composer', 'Music', 'Composer'],
  cinematographer: ['Director of Photography', 'Cinematography'],
  editor: ['Editor'],
  producer: ['Producer', 'Executive Producer']
};

const people = (row, role) => {
  if (role === 'cast') return row.cast;
  if (ROLES[role]) return row.crew.filter((p) => ROLES[role].includes(p.job)).map((p) => p.name);
  return [...row.cast, ...row.crew.map((p) => p.name)];
};
const has = (values, said) => (values || []).some((value) => matches(said, value));
const given = (value) => value !== undefined && value !== null && value !== '';
const within = (value, from, to) => value !== null && value !== undefined && (!given(from) || value >= from) && (!given(to) || value <= to);

/** The rows that fit the search (every field optional; the tool's schema). */
function filterRows (rows, q = {}) {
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
      // firstWatch: the dates, medium and tag must fit the FIRST time he saw it ("films I saw for the first time
      // this year"; report 2026-12-26: without it Claude sliced the year into searches and ran out of turns).
      const first = firstViewing(row);
      const seen = (q.firstWatch === true ? (first ? [first] : []) : row.viewings).some((v) =>
        (!given(q.watchedFrom) || (v.date && v.date >= q.watchedFrom)) &&
        (!given(q.watchedTo) || (v.date && v.date <= q.watchedTo)) &&
        (!given(q.medium) || matches(q.medium, v.medium)) &&
        (!given(q.tag) || has(v.tags, q.tag)));
      if (!seen) return false;
    }
    return true;
  });
}

const firstViewing = (row) => row.viewings.reduce((best, v) => (v.date && (!best || v.date < best.date) ? v : best), null);
const lastSeen = (row) => row.viewings.reduce((best, v) => (v.date && v.date > best ? v.date : best), '');
const firstSeen = (row) => firstViewing(row)?.date || '';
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

/**
 * `q`: the search's own words. Sorted by "watched" under a date, medium or tag
 * filter, a film is placed by its latest viewing that FITS the filter, not its
 * latest of all ("what I saw in a theater this year" put a film by a later
 * viewing at home).
 */
function sortRows (rows, by = 'score', order, q = null) {
  const narrowed = by === 'watched' && q && (given(q.watchedFrom) || given(q.watchedTo) || given(q.medium) || given(q.tag));
  const fits = (v) => v.date &&
    (!given(q.watchedFrom) || v.date >= q.watchedFrom) && (!given(q.watchedTo) || v.date <= q.watchedTo) &&
    (!given(q.medium) || matches(q.medium, v.medium)) && (!given(q.tag) || has(v.tags, q.tag));
  const when = (row) => row.viewings.reduce((best, v) => (fits(v) && v.date > best ? v.date : best), '') || lastSeen(row);
  const sorted = [...rows].sort(narrowed ? (a, b) => when(b).localeCompare(when(a)) : (SORTS[by] || SORTS.score));
  const flip = by === 'title' ? order === 'desc' : order === 'asc';
  return flip ? sorted.reverse() : sorted;
}

const round2 = (value) => (Number.isFinite(value) ? Math.round(value * 100) / 100 : null);

/** A row as Claude reads it: short, nothing it doesn't need. */
function briefRow (row) {
  const out = { id: row.id, title: row.title, year: row.year, score: round2(row.score), rank: row.rank };
  if (row.directors.length) out.directors = row.directors.slice(0, 3);
  if (row.genres.length) out.genres = row.genres.slice(0, 4);
  if (row.runtime) out.runtime = row.runtime;
  out.watched = row.viewings.length;
  const last = lastSeen(row);
  if (last) out.lastWatched = last;
  const first = firstSeen(row);
  if (first && first !== last) out.firstWatched = first;
  const mediums = [...new Set(row.viewings.map((v) => v.medium).filter(Boolean))];
  if (mediums.length) out.mediums = mediums;
  const tags = [...new Set(row.viewings.flatMap((v) => v.tags))];
  if (tags.length) out.tags = tags.slice(0, 6);
  return out;
}

const TEXT_FIELDS = ['title', 'person', 'role', 'genre', 'keyword', 'country', 'language', 'company', 'watchedFrom', 'watchedTo', 'medium', 'tag', 'sortBy', 'order'];
const NUMBER_FIELDS = ['releaseYearFrom', 'releaseYearTo', 'minScore', 'maxScore', 'minRuntime', 'maxRuntime', 'minWatches', 'limit', 'offset'];

/**
 * A search's words, checked: the tool isn't strict (a strict tool's fields
 * must come in the schema's order, which cost searches their dates), so a
 * number sent as text is made a number and anything unknown or empty is
 * dropped.
 */
function cleanSearch (args) {
  const out = {};
  if (!args || typeof args !== 'object') return out;
  TEXT_FIELDS.forEach((key) => { if (typeof args[key] === 'string' && args[key].trim()) out[key] = args[key].trim().slice(0, 200); });
  NUMBER_FIELDS.forEach((key) => { if (given(args[key]) && Number.isFinite(Number(args[key]))) out[key] = Number(args[key]); });
  if (args.firstWatch === true || args.firstWatch === 'true') out.firstWatch = true;
  return out;
}

/** One search_my_films call, answered. */
function searchFilms (rows, said = {}) {
  const args = cleanSearch(said);
  const found = allFilms(rows, args);
  const limit = Math.min(Math.max(Number(args.limit) || 25, 1), MAX_SEARCH_ROWS);
  const offset = Math.min(Math.max(Math.floor(Number(args.offset) || 0), 0), found.length);
  const out = { total: found.length, films: found.slice(offset, offset + limit).map(briefRow) };
  if (offset) out.offset = offset;
  return out;
}

const MAX_SEARCH_ROWS = 100;

/** Every row a search matches, in its order: what `limit` and `offset` cut a page from. */
function allFilms (rows, said = {}) {
  const args = cleanSearch(said);
  return sortRows(filterRows(rows, args), args.sortBy, args.order, args);
}

/** A little about the library, sent with the ask so Claude knows the words in it. */
function libraryOverview (rows) {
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
function resolveList (rows, list) {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const films = (list?.films || []).map((pick) => {
    const row = byId.get(Number(pick.id));
    if (!row) return null;
    return { id: row.id, dbKey: row.dbKey, title: row.title, year: row.year, poster: row.poster, score: row.score, rank: row.rank, note: pick.note || '' };
  }).filter(Boolean);
  return { title: list?.title || 'My list', intro: list?.intro || '', films };
}

/**
 * A list that is EVERY film a search matched, in that search's order (report
 * 2026-12-26: 339 first-time watches came back as a titled list of nothing,
 * since Claude sees a page of rows and could name 100 films at most). The
 * server fills it in from the search's own words; `list.films` only lends its
 * notes. At most `max` films.
 */
function resolveAll (rows, args, list, max = 500) {
  const notes = new Map((list?.films || []).map((pick) => [Number(pick.id), pick.note || '']));
  const found = allFilms(rows, args);
  const films = found.slice(0, max).map((row) => ({ id: row.id, dbKey: row.dbKey, title: row.title, year: row.year, poster: row.poster, score: row.score, rank: row.rank, note: notes.get(row.id) || '' }));
  return { title: list?.title || 'My list', intro: list?.intro || '', films, matched: found.length };
}

/** The tool results for one model turn: every search it asked for, answered. */
function answerTurn (rows, turn) {
  return {
    role: 'user',
    content: (turn?.content || []).filter((block) => block.type === 'tool_use').map((block) => ({
      type: 'tool_result',
      tool_use_id: block.id,
      content: JSON.stringify(searchFilms(rows, block.input || {}))
    }))
  };
}

const strings = (value, max = 400) => (Array.isArray(value) ? value : []).filter((item) => typeof item === 'string' && item).slice(0, max).map((item) => item.slice(0, 200));
const number = (value) => (Number.isFinite(Number(value)) && value !== null && value !== '' ? Number(value) : null);
const shortText = (value, max = 300) => (typeof value === 'string' && value ? value.slice(0, max) : null);

/**
 * Rows in exactly the shape the search reads, every field checked. The phone
 * sends these (no dbKey: the server never needs to know where a film lives in
 * the account), and the server cleans what it receives the same way, so a
 * malformed row can't break a search.
 */
function cleanRows (rows) {
  return (Array.isArray(rows) ? rows : []).filter((row) => row && typeof row.title === 'string' && Number.isFinite(Number(row.id))).map((row) => ({
    id: Number(row.id),
    title: row.title.slice(0, 300),
    year: number(row.year),
    released: shortText(row.released, 20),
    poster: shortText(row.poster, 100),
    runtime: number(row.runtime),
    revenue: number(row.revenue),
    score: number(row.score),
    rank: number(row.rank),
    viewings: (Array.isArray(row.viewings) ? row.viewings : []).filter(Boolean).slice(0, 200).map((v) => ({
      date: shortText(v.date, 10),
      medium: shortText(v.medium, 60),
      tags: strings(v.tags, 30)
    })),
    directors: strings(row.directors, 10),
    cast: strings(row.cast),
    crew: (Array.isArray(row.crew) ? row.crew : []).filter((p) => p && typeof p.name === 'string').slice(0, 400).map((p) => ({ job: typeof p.job === 'string' ? p.job.slice(0, 60) : '', name: p.name.slice(0, 200) })),
    genres: strings(row.genres, 20),
    keywords: strings(row.keywords, 200),
    countries: strings(row.countries, 30),
    languages: strings(row.languages, 30),
    companies: strings(row.companies, 60)
  }));
}

module.exports = { matches, filterRows, sortRows, briefRow, cleanSearch, searchFilms, allFilms, libraryOverview, resolveList, resolveAll, answerTurn, cleanRows, fold, ROLES, MAX_SEARCH_ROWS };
