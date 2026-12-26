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
const CATEGORIES = ['love', 'overall', 'story', 'direction', 'imagery', 'performance', 'soundtrack', 'stickiness'];
const AWARD_GIVERS = ['oscars', 'mine', 'golden globes', 'bafta', 'cannes', 'venice'];

/** The score a search means: his total, or one of his categories (`scoreOn`). */
const scoreFor = (row, q) => (q && CATEGORIES.includes(q.scoreOn) ? (row.cat ? row.cat[q.scoreOn] ?? null : null) : row.score);

/** The film's awards that fit the search's award words (all of them on the SAME award). */
function awardsThatFit (row, q = {}) {
  return (row.awards || []).filter((award) =>
    (!given(q.award) || q.award === 'any' || award.by === q.award) &&
    (!given(q.awardResult) || q.awardResult === 'any' || (q.awardResult === 'won') === Boolean(award.won)) &&
    (!given(q.awardCategory) || matches(q.awardCategory, award.category)) &&
    (!given(q.awardPerson) || has(award.who, q.awardPerson)) &&
    (!given(q.awardYear) || award.year === q.awardYear));
}
const asksAwards = (q) => ['award', 'awardResult', 'awardCategory', 'awardPerson', 'awardYear'].some((key) => given(q[key]));

/** How his score moved between his first scored viewing and his latest: null when seen (or scored) once. */
function scoreChange (row) {
  const scored = row.viewings.filter((v) => v.date && v.score != null);
  if (scored.length < 2) return null;
  return { first: scored[0].score, latest: scored[scored.length - 1].score, change: scored[scored.length - 1].score - scored[0].score };
}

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
    if ((given(q.minScore) || given(q.maxScore)) && !within(scoreFor(row, q), q.minScore, q.maxScore)) return false;
    if (CATEGORIES.includes(q.scoreOn) && scoreFor(row, q) === null) return false;
    if ((given(q.minBudget) || given(q.maxBudget)) && !within(row.budget || null, q.minBudget, q.maxBudget)) return false;
    if ((given(q.minRevenue) || given(q.maxRevenue)) && !within(row.revenue || null, q.minRevenue, q.maxRevenue)) return false;
    if (given(q.setIn) && !has(row.setIn, q.setIn)) return false;
    if (given(q.filmedIn) && !has(row.filmedIn, q.filmedIn)) return false;
    if ((given(q.storyYearFrom) || given(q.storyYearTo)) && !(row.periods || []).some((p) =>
      (!given(q.storyYearTo) || (p.start ?? p.end) <= q.storyYearTo) && (!given(q.storyYearFrom) || (p.end ?? p.start) >= q.storyYearFrom))) return false;
    if (asksAwards(q) && !awardsThatFit(row, q).length) return false;
    if (given(q.maxWatches) && row.viewings.length > q.maxWatches) return false;
    if (q.rescored === 'higher' || q.rescored === 'lower' || q.rescored === 'any') {
      const moved = scoreChange(row);
      if (!moved || (q.rescored === 'higher' && !(moved.change > 0)) || (q.rescored === 'lower' && !(moved.change < 0))) return false;
    }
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
  revenue: (a, b) => (b.revenue || 0) - (a.revenue || 0),
  budget: (a, b) => (b.budget || 0) - (a.budget || 0),
  // Biggest rise first; `asc` gives the biggest fall first.
  scoreChange: (a, b) => (scoreChange(b)?.change ?? -Infinity) - (scoreChange(a)?.change ?? -Infinity)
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
  const onCategory = (by === 'score' || !SORTS[by]) && q && CATEGORIES.includes(q.scoreOn);
  const awardCount = (row) => awardsThatFit(row, q || {}).length;
  const compare = narrowed ? (a, b) => when(b).localeCompare(when(a))
    : by === 'awards' ? (a, b) => awardCount(b) - awardCount(a) || SORTS.score(a, b)
      // A category score ties often (whole numbers), so his total breaks the tie.
      : onCategory ? (a, b) => (scoreFor(b, q) ?? -1) - (scoreFor(a, q) ?? -1) || SORTS.score(a, b)
        : (SORTS[by] || SORTS.score);
  const sorted = [...rows].sort(compare);
  const flip = by === 'title' ? order === 'desc' : order === 'asc';
  return flip ? sorted.reverse() : sorted;
}

const round2 = (value) => (Number.isFinite(value) ? Math.round(value * 100) / 100 : null);

const awardLine = (award) => `${award.by === 'mine' ? (award.as || 'his own awards') : award.by} ${award.year || ''}: ${award.won ? 'WON' : 'nominated'} ${award.category}${(award.who || []).length ? ` (${award.who.join(', ')})` : ''}`.replace(/\s+/g, ' ');

/** A row as Claude reads it: short, nothing it doesn't need. What the search asked about rides along. */
function briefRow (row, q = {}) {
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
  if (CATEGORIES.includes(q.scoreOn) && row.cat) out[q.scoreOn] = row.cat[q.scoreOn];
  if (asksAwards(q) || q.sortBy === 'awards') out.awards = awardsThatFit(row, q).slice(0, 12).map(awardLine);
  if ((given(q.setIn) || given(q.storyYearFrom) || given(q.storyYearTo)) && (row.setIn || []).length) out.setIn = row.setIn.slice(0, 6);
  if (given(q.storyYearFrom) || given(q.storyYearTo)) out.storyYears = (row.periods || []).slice(0, 3).map((p) => (p.start === p.end || p.end == null ? `${p.start}` : `${p.start}-${p.end}`));
  if (given(q.filmedIn) && (row.filmedIn || []).length) out.filmedIn = row.filmedIn.slice(0, 6);
  if (given(q.rescored) || q.sortBy === 'scoreChange') {
    const moved = scoreChange(row);
    if (moved) Object.assign(out, { firstScore: round2(moved.first), latestScore: round2(moved.latest), scoreChange: round2(moved.change) });
  }
  if ((given(q.minBudget) || given(q.maxBudget) || q.sortBy === 'budget') && row.budget) out.budget = row.budget;
  if ((given(q.minRevenue) || given(q.maxRevenue) || q.sortBy === 'revenue') && row.revenue) out.revenue = row.revenue;
  return out;
}

/** Everything about one film, for film_details: every viewing with its own scores, the people, places and awards. */
function fullRow (row) {
  const jobs = Object.fromEntries(Object.entries(ROLES).map(([role, names]) => [role, [...new Set(row.crew.filter((p) => names.includes(p.job)).map((p) => p.name))].slice(0, 6)]).filter(([, names]) => names.length));
  const out = {
    id: row.id, title: row.title, released: row.released || row.year, runtime: row.runtime, score: round2(row.score), rank: row.rank,
    viewings: row.viewings.map((v) => ({ date: v.date, medium: v.medium, tags: v.tags, ...(v.score != null ? { score: round2(v.score) } : {}), ...(v.cat ? v.cat : {}) })),
    cast: row.cast.slice(0, 15), crew: jobs, genres: row.genres, keywords: row.keywords.slice(0, 25), countries: row.countries, languages: row.languages, companies: row.companies.slice(0, 6)
  };
  if (row.budget) out.budget = row.budget;
  if (row.revenue) out.revenue = row.revenue;
  if ((row.setIn || []).length) out.setIn = row.setIn;
  if ((row.filmedIn || []).length) out.filmedIn = row.filmedIn;
  if ((row.periods || []).length) out.storyYears = row.periods;
  if ((row.awards || []).length) out.awards = row.awards.map(awardLine);
  return out;
}

const MAX_TITLES = 2000;

/**
 * all_my_titles, answered: his films as short lines ("id|title|year|score"), every one that fits the
 * filters, so Claude can pick among them from what it knows about films (2026-12-26: "movies with a twist
 * ending", which no keyword reliably says). About a dozen tokens a film.
 */
function titleLines (rows, said = {}) {
  const args = cleanSearch(said);
  const found = allFilms(rows, args);
  const offset = Math.min(Math.max(Math.floor(Number(args.offset) || 0), 0), found.length);
  const page = found.slice(offset, offset + MAX_TITLES);
  return {
    total: found.length,
    ...(offset ? { offset } : {}),
    ...(offset + page.length < found.length ? { more: found.length - offset - page.length } : {}),
    format: 'id|title|year|his score',
    titles: page.map((row) => `${row.id}|${row.title}|${row.year || ''}|${row.score === null || row.score === undefined ? '' : Math.round(row.score * 10) / 10}`).join('\n')
  };
}

/** Films Claude picked by hand, put in the order it asked for. */
function sortPicked (films, by) {
  const sorts = {
    best: (a, b) => (b.score ?? -1) - (a.score ?? -1),
    worst: (a, b) => (a.score ?? 11) - (b.score ?? 11),
    newest: (a, b) => (b.year || 0) - (a.year || 0),
    oldest: (a, b) => (a.year || 9999) - (b.year || 9999)
  };
  return sorts[by] ? [...films].sort(sorts[by]) : films;
}

/** film_details, answered: up to eight films by id. */
function filmDetails (rows, ids) {
  const want = new Set((Array.isArray(ids) ? ids : []).map(Number).filter(Number.isFinite).slice(0, 8));
  return { films: rows.filter((row) => want.has(row.id)).map(fullRow) };
}

const TEXT_FIELDS = ['title', 'person', 'role', 'genre', 'keyword', 'country', 'language', 'company', 'watchedFrom', 'watchedTo', 'medium', 'tag', 'sortBy', 'order', 'scoreOn', 'award', 'awardResult', 'awardCategory', 'awardPerson', 'setIn', 'filmedIn', 'groupBy', 'rescored'];
const NUMBER_FIELDS = ['releaseYearFrom', 'releaseYearTo', 'minScore', 'maxScore', 'minRuntime', 'maxRuntime', 'minWatches', 'maxWatches', 'limit', 'offset', 'minBudget', 'maxBudget', 'minRevenue', 'maxRevenue', 'storyYearFrom', 'storyYearTo', 'awardYear', 'minFilms'];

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
  ['scoreOn', 'award', 'awardResult', 'rescored'].forEach((key) => { if (out[key]) out[key] = out[key].toLowerCase(); });
  return out;
}

/** One search_my_films call, answered. */
function searchFilms (rows, said = {}) {
  const args = cleanSearch(said);
  const found = allFilms(rows, args);
  const limit = Math.min(Math.max(Number(args.limit) || 25, 1), MAX_SEARCH_ROWS);
  const offset = Math.min(Math.max(Math.floor(Number(args.offset) || 0), 0), found.length);
  const out = { total: found.length, films: found.slice(offset, offset + limit).map((row) => briefRow(row, args)) };
  if (offset) out.offset = offset;
  return out;
}

const MAX_SEARCH_ROWS = 100;

/** Every row a search matches, in its order: what `limit` and `offset` cut a page from. */
function allFilms (rows, said = {}) {
  const args = cleanSearch(said);
  return sortRows(filterRows(rows, args), args.sortBy, args.order, args);
}

// --- Counting (2026-12-26, Matt: "ask it anything about my entire database") ---
// "Which directors have I seen most", "how many films did I watch each year",
// "my average score by decade": the same filters as a search, then the films
// (or, for the viewing kinds, the viewings) put into groups and measured.

const decade = (year) => (year ? `${Math.floor(year / 10) * 10}s` : null);
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const weekday = (day) => WEEKDAYS[new Date(`${day}T12:00:00Z`).getUTCDay()];
const crewOf = (role) => (row) => row.crew.filter((p) => ROLES[role].includes(p.job)).map((p) => p.name);

/** What each film belongs to, per kind of group. */
const FILM_GROUPS = {
  director: (row) => row.directors.length ? row.directors : crewOf('director')(row),
  cast: (row) => row.cast,
  writer: crewOf('writer'),
  composer: crewOf('composer'),
  cinematographer: crewOf('cinematographer'),
  editor: crewOf('editor'),
  producer: crewOf('producer'),
  genre: (row) => row.genres,
  keyword: (row) => row.keywords,
  country: (row) => row.countries,
  language: (row) => row.languages,
  company: (row) => row.companies,
  releaseYear: (row) => (row.year ? [String(row.year)] : []),
  releaseDecade: (row) => (row.year ? [decade(row.year)] : []),
  firstWatchYear: (row) => (firstSeen(row) ? [firstSeen(row).slice(0, 4)] : []),
  setIn: (row) => row.setIn || [],
  filmedIn: (row) => row.filmedIn || [],
  timesWatched: (row) => [String(row.viewings.length)],
  scoreBand: (row, q) => (scoreFor(row, q) === null ? [] : [`${Math.floor(Math.min(scoreFor(row, q), 9.9999))}-${Math.floor(Math.min(scoreFor(row, q), 9.9999)) + 1}`]),
  awardCategory: (row, q) => awardsThatFit(row, q).map((award) => award.category),
  awardPerson: (row, q) => awardsThatFit(row, q).flatMap((award) => award.who || []),
  awardYear: (row, q) => awardsThatFit(row, q).map((award) => String(award.year)),
  awardGiver: (row, q) => awardsThatFit(row, q).map((award) => (award.by === 'mine' ? award.as || 'his own awards' : award.by))
};
/** What each VIEWING belongs to: these groups count viewings, and a film once per group. */
const VIEWING_GROUPS = {
  watchYear: (v) => (v.date ? [v.date.slice(0, 4)] : []),
  watchMonth: (v) => (v.date ? [v.date.slice(0, 7)] : []),
  watchMonthOfYear: (v) => (v.date ? [v.date.slice(5, 7)] : []),
  watchWeekday: (v) => (v.date ? [weekday(v.date)] : []),
  medium: (v) => (v.medium ? [v.medium] : []),
  tag: (v) => v.tags || []
};
const GROUPS = [...Object.keys(FILM_GROUPS), ...Object.keys(VIEWING_GROUPS)];

const viewingFits = (v, q) =>
  (!given(q.watchedFrom) || (v.date && v.date >= q.watchedFrom)) && (!given(q.watchedTo) || (v.date && v.date <= q.watchedTo)) &&
  (!given(q.medium) || matches(q.medium, v.medium)) && (!given(q.tag) || has(v.tags, q.tag));

const measure = (rows, q, viewings = null, minutes = null) => {
  const scores = rows.map((row) => scoreFor(row, q)).filter((value) => value !== null && value !== undefined);
  const best = [...rows].sort((a, b) => (scoreFor(b, q) ?? -1) - (scoreFor(a, q) ?? -1))[0];
  const out = { films: rows.length };
  if (viewings !== null) out.viewings = viewings;
  out.averageScore = scores.length ? round2(scores.reduce((sum, value) => sum + value, 0) / scores.length) : null;
  // Counting viewings, the hours count each time he watched; counting films, each film once.
  out.hours = Math.round((minutes ?? rows.reduce((sum, row) => sum + (row.runtime || 0), 0)) / 6) / 10;
  if (best) out.best = `${best.title}${best.year ? ` (${best.year})` : ''}`;
  return out;
};

const GROUP_SORTS = {
  films: (a, b) => b.films - a.films || (b.averageScore ?? -1) - (a.averageScore ?? -1) || a.name.localeCompare(b.name),
  viewings: (a, b) => (b.viewings ?? b.films) - (a.viewings ?? a.films) || a.name.localeCompare(b.name),
  averageScore: (a, b) => (b.averageScore ?? -1) - (a.averageScore ?? -1) || b.films - a.films,
  hours: (a, b) => b.hours - a.hours,
  name: (a, b) => a.name.localeCompare(b.name, 'en', { numeric: true })
};

/** Every group a count makes, measured and sorted (what a table is filled from). */
function allGroups (rows, said = {}) {
  const q = cleanSearch(said);
  const found = filterRows(rows, q);
  const byFilm = FILM_GROUPS[q.groupBy];
  const byViewing = VIEWING_GROUPS[q.groupBy];
  if (!byFilm && !byViewing) return { q, found, groups: null };
  const members = new Map(); // name → { rows: Set, viewings, minutes }
  const add = (name, row, viewing) => {
    if (!name) return;
    const group = members.get(name) || members.set(name, { rows: new Set(), viewings: 0, minutes: 0 }).get(name);
    group.rows.add(row);
    if (viewing) { group.viewings += 1; group.minutes += row.runtime || 0; }
  };
  found.forEach((row) => {
    if (byFilm) [...new Set(byFilm(row, q))].forEach((name) => add(name, row, false));
    else row.viewings.filter((v) => viewingFits(v, q)).forEach((v) => byViewing(v).forEach((name) => add(name, row, true)));
  });
  const minFilms = Math.max(Number(q.minFilms) || 1, 1);
  const groups = [...members.entries()]
    .filter(([, group]) => group.rows.size >= minFilms)
    .map(([name, group]) => ({ name, ...measure([...group.rows], q, byViewing ? group.viewings : null, byViewing ? group.minutes : null) }));
  // Dates read forwards unless he asks otherwise; everything else is biggest first.
  const dated = ['releaseYear', 'releaseDecade', 'firstWatchYear', 'watchYear', 'watchMonth', 'watchMonthOfYear', 'awardYear'].includes(q.groupBy);
  const by = GROUP_SORTS[q.sortBy] ? q.sortBy : dated ? 'name' : byViewing ? 'viewings' : 'films';
  groups.sort(GROUP_SORTS[by]);
  const flip = by === 'name' ? q.order === 'desc' : q.order === 'asc';
  if (flip) groups.reverse();
  return { q, found, groups };
}

const MAX_GROUP_ROWS = 100;

/** One count_my_films call, answered: the whole set measured, and its groups when it asked for them. */
function countFilms (rows, said = {}) {
  const { q, found, groups } = allGroups(rows, said);
  const times = (row) => row.viewings.filter((v) => viewingFits(v, q)).length;
  const viewings = found.reduce((sum, row) => sum + times(row), 0);
  const out = { all: { ...measure(found, q, viewings), hoursCountingEveryViewing: Math.round(found.reduce((sum, row) => sum + times(row) * (row.runtime || 0), 0) / 6) / 10 } };
  if (given(q.groupBy) && !groups) return { ...out, error: `groupBy must be one of: ${GROUPS.join(', ')}` };
  if (!groups) return out;
  const limit = Math.min(Math.max(Number(q.limit) || 20, 1), MAX_GROUP_ROWS);
  const offset = Math.min(Math.max(Math.floor(Number(q.offset) || 0), 0), groups.length);
  return { ...out, groupedBy: q.groupBy, totalGroups: groups.length, ...(offset ? { offset } : {}), groups: groups.slice(offset, offset + limit) };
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
    genres: count((row) => row.genres).slice(0, 25),
    // What this copy of the library carries, so Claude never promises what isn't there (an app still open
    // on an older version sends rows without these).
    has: {
      categoryScores: rows.some((row) => row.cat),
      scoreOfEachViewing: rows.some((row) => row.viewings.some((v) => v.score != null)),
      budgets: rows.filter((row) => row.budget).length,
      filmsWithPlaces: rows.filter((row) => (row.setIn || []).length || (row.filmedIn || []).length).length,
      filmsWithStoryYears: rows.filter((row) => (row.periods || []).length).length,
      awards: Object.fromEntries(AWARD_GIVERS.map((by) => [by, rows.filter((row) => (row.awards || []).some((award) => award.by === by)).length]).filter(([, n]) => n))
    },
    hisOwnAwardsAreCalled: rows.flatMap((row) => row.awards || []).find((award) => award.by === 'mine' && award.as)?.as || null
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
const cleanCat = (cat) => {
  if (!cat || typeof cat !== 'object') return null;
  const out = {};
  CATEGORIES.forEach((name) => { if (number(cat[name]) !== null) out[name] = number(cat[name]); });
  return Object.keys(out).length ? out : null;
};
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
      tags: strings(v.tags, 30),
      ...(number(v.score) !== null ? { score: number(v.score) } : {}),
      ...(cleanCat(v.cat) ? { cat: cleanCat(v.cat) } : {})
    })),
    ...(cleanCat(row.cat) ? { cat: cleanCat(row.cat) } : {}),
    budget: number(row.budget),
    setIn: strings(row.setIn, 12),
    filmedIn: strings(row.filmedIn, 12),
    periods: (Array.isArray(row.periods) ? row.periods : []).filter((p) => p && number(p.start) !== null).slice(0, 5).map((p) => ({ name: shortText(p.name, 80), start: number(p.start), end: number(p.end) })),
    awards: (Array.isArray(row.awards) ? row.awards : []).filter((award) => award && AWARD_GIVERS.includes(award.by) && typeof award.category === 'string').slice(0, 60).map((award) => ({
      by: award.by,
      ...(award.by === 'mine' && shortText(award.as, 60) ? { as: shortText(award.as, 60) } : {}),
      year: number(award.year),
      category: award.category.slice(0, 80),
      won: award.won === true,
      who: strings(award.who, 6)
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

module.exports = { matches, awardsThatFit, scoreChange, filterRows, sortRows, briefRow, fullRow, titleLines, sortPicked, filmDetails, cleanSearch, searchFilms, allFilms, allGroups, countFilms, libraryOverview, resolveList, resolveAll, answerTurn, cleanRows, fold, ROLES, CATEGORIES, AWARD_GIVERS, MAX_TITLES, MAX_SEARCH_ROWS, GROUPS, MAX_GROUP_ROWS };
