// The Film Club page for Newsprinted (Matt, 2026-10-27: "I would love to get
// Letterboxd reviews in there. That's fun. And awards. I think there's a lot
// of stuff in Cinema Roll that we could probably bring over"): one JSON Feed
// of what the reader's friends have been up to, served by newsletter.js at
// /club/<FEED_TOKEN> for the account FEED_ACCOUNT names (never "the first
// account": a feed of personal data has to say whose it is).
//
// Four kinds of item, each with a stable id so the reader shows it once:
//   log      a Cinema Roll friend rated a film (their movieLog; the keys of
//            that node start with the entry's creation time, so a shallow
//            read finds the new entries without downloading the library —
//            a rewatch added to an old entry is the one thing this misses)
//   review   a friend's Letterboxd review (their synced letterboxd/reviews,
//            only entries with words)
//   awards   one year a week (Sunday 7 AM Eastern) from the pool of boards
//            new or changed since last told: every friend's board for that
//            year in one story, each under the name they gave their awards
//            (Natalie's Roses); see "the awards pool" below
//   external a Movie Log friend's log (their film-club feed, read only when
//            its revision changed, and remembered under paper/club so the
//            friend's Firebase bill isn't charged for every reader fetch),
//            and their awards, which join the same pool
//
// Pure builders take data and hand back items; `buildClubFeed` does the I/O
// through the handles it is given, so the tests need no network.

const DAY = 24 * 60 * 60 * 1000;
const WINDOW_DAYS = 21;
const MAX_ITEMS = 40;
const EXTERNAL_RECHECK_MS = 60 * 60 * 1000;
const SKIP_ACCOUNTS = new Set(['cinemaroll-tester-example-com']);
// Built ahead (EventBridge `cinemaroll-club-paper`, every 15 minutes) and served from the stored copy:
// built live it took 5 to 20 s, past Newsprinted's 12 s wait, so the feed failed for three weeks and
// then arrived all at once (Matt, 2026-12-06). A stored copy older than this is built afresh instead.
const CLUB_STORED_MAX_AGE_MS = 2 * 60 * 60 * 1000;

const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const firstName = (name) => String(name || '').trim().split(/\s+/)[0] || 'A friend';
const iso = (ms) => new Date(ms).toISOString();
const stars = (n) => {
  const v = Number(n);
  if (!Number.isFinite(v) || v <= 0) return '';
  return `${'★'.repeat(Math.floor(v))}${v % 1 >= 0.5 ? '½' : ''}`;
};
// The app's own categories, in the order its awards page shows them. A copy of
// PERSONAL_AWARD_CATEGORIES (src/assets/javascript/personalAwardsCategories.js);
// clubPaper.test.js fails if the two drift.
const CATEGORIES = [
  ['bestPicture', 'Best Picture', 'movie'], ['bestDirector', 'Best Director', 'person'], ['bestActor', 'Best Actor', 'person'],
  ['bestActress', 'Best Actress', 'person'], ['bestSupportingActor', 'Best Supporting Actor', 'person'],
  ['bestSupportingActress', 'Best Supporting Actress', 'person'], ['bestCasting', 'Best Casting', 'movie'],
  ['bestScreenplay', 'Best Screenplay or Writing', 'movie'],
  ['bestCinematography', 'Best Cinematography', 'movie'], ['bestEditing', 'Best Editing', 'movie'], ['bestScore', 'Best Score or Music', 'movie'],
  ['bestVisualEffects', 'Best Visual Effects or Production Design', 'movie'], ['bestAnimatedFeature', 'Best Animated Feature', 'movie'],
  ['bestDocumentaryFeature', 'Best Documentary Feature', 'movie'], ['bestInternationalFeature', 'Best International Feature', 'movie'],
  ['mostImportantMovie', 'Most Important Movie', 'movie']
].map(([key, name, type]) => ({ key, name, type }));
const CATEGORY_LABEL = Object.fromEntries(CATEGORIES.map((c) => [c.key, c.name]));
const categoryLabel = (key) => CATEGORY_LABEL[key] || key.replace(/^custom-/, '').replace(/^best/, 'Best ').replace(/([a-z])([A-Z])/g, '$1 $2');

// Another app's label onto the house order: a copy of categoryMatchKey and
// houseCategoryRank in src/assets/javascript/awardsShare.js (tested together).
const ALIASES = [
  [/^best (film|motion picture|feature film)$/, 'best picture'],
  [/^best (screenplay|writing)( or (writing|screenplay))?$/, 'best screenplay'],
  [/^best (film )?editing$/, 'best editing'],
  [/^best (original )?(score|music)( or music)?$/, 'best score'],
  [/^best visual effects( or production design)?$/, 'best visual effects'],
  [/^best animated( feature| film| feature film)?$/, 'best animated feature'],
  [/^best documentary( feature| film)?$/, 'best documentary'],
  [/^best (foreign( language)?|international)( feature)?( film)?$/, 'best international feature'],
  [/^best (actor|actress) in a (leading|supporting) role$/, (m, who, role) => `best ${role === 'supporting' ? 'supporting ' : ''}${who}`],
  [/^(best )?(directing|director)$/, 'best director']
];
function categoryMatchKey (label) {
  const base = String(label || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
  for (const [pattern, replacement] of ALIASES) {
    const match = base.match(pattern);
    if (match) return typeof replacement === 'function' ? replacement(...match) : replacement;
  }
  return base;
}
const HOUSE_ORDER = CATEGORIES.map((c) => categoryMatchKey(c.name));
function houseCategoryRank (label) {
  const key = categoryMatchKey(label);
  if (/^best (picture|motion picture|film)\b/.test(key)) return -1;
  const index = HOUSE_ORDER.indexOf(key);
  return index === -1 ? HOUSE_ORDER.length : index;
}
const PERSON_LABEL = /actor|actress|performance|director|directing|honorary|humanitarian|memorial|special award|breakthrough|newcomer|debut|star of/i;
const HOUSE_KIND = Object.fromEntries(CATEGORIES.map((c) => [categoryMatchKey(c.name), c.type]));
const labelKind = (label) => HOUSE_KIND[categoryMatchKey(label)] || (PERSON_LABEL.test(String(label || '')) ? 'person' : 'movie');

// What a friend calls their awards (Natalie's are "The Roses"): "Roses" for
// "Natalie's 1999 Roses". Placeholders and nothing at all read "awards".
const PLACEHOLDER_CEREMONY = /^(the |my )?(personal )?(awards?|oscars?)$/i;
function ceremonyWord (name) {
  const text = typeof name === 'string' ? name.trim().slice(0, 80) : '';
  if (!text || PLACEHOLDER_CEREMONY.test(text)) return 'awards';
  return text.replace(/^the\s+/i, '');
}

// Each story looks up at most this many film titles (winners first).
const MAX_TITLE_LOOKUPS = 40;

// A year's awards are still being decided until the next March (Matt,
// 2026-11-11: "only see those awards maybe starting in March of the following
// year"): a board for <year> is held until 1 March <year + 1>, midnight
// Eastern (always EST then, so 05:00 UTC). A year that isn't a number is never held.
function awardsReleaseAt (year) {
  const y = Number(year);
  return Number.isInteger(y) ? Date.UTC(y + 1, 2, 1, 5) : 0;
}

// Every category's winner gets a poster, in the board's order (Matt, 2026-11-11:
// "posters for the winners in every category, and then the nominees can just be
// the names in the text"); before that only picture, director and acting did.

/**
 * The poster grid that opens an awards story: one captioned poster a winning
 * film, every category (a film winning several shares one poster, its awards listed). `picks`
 * is [{ label, text, posterUrl }], `text` already escaped. Feeds lays two or
 * more captioned pictures in a row out three across. Pure.
 */
function posterGrid (picks) {
  const byPoster = new Map();
  for (const p of picks || []) {
    if (!p?.posterUrl || !/^https:\/\//.test(p.posterUrl)) continue;
    const seen = byPoster.get(p.posterUrl);
    if (seen) { seen.lines.push(p); continue; }
    byPoster.set(p.posterUrl, { lines: [p] });
  }
  if (!byPoster.size) return '';
  const figures = [...byPoster].map(([src, { lines }]) => {
    const film = lines[0].film || '';
    const caption = lines.map((l) => `<b>${esc(l.label)}</b>${l.person ? `<br>${l.person}` : ''}`).join('<br>');
    return `<figure><img src="${esc(src)}" alt="${esc(film)}" loading="lazy"><figcaption>${caption}</figcaption></figure>`;
  });
  return `<div>${figures.join('')}</div>`;
}

/**
 * One year's board as HTML: categories in order, the winner after the name,
 * the other nominees on a line beneath. `categories` is
 * [{ label, winners: [text], nominees: [text] }], texts already escaped.
 */
function boardHtml (categories) {
  return categories.map((c) => {
    const won = c.winners.join(', ');
    const rest = c.nominees.filter((n) => !c.winners.includes(n));
    const head = `<b>${esc(c.label)}</b>${won ? ` · ${won}` : ''}`;
    const nominated = rest.length ? `<br><small>${won ? 'Also nominated' : 'Nominees'}: ${rest.join(', ')}</small>` : '';
    return `<p>${head}${nominated}</p>`;
  }).join('');
}
// --- an awards story as an article (Matt, 2026-12-06, on Natalie's 1998 Roses:
// "really ugly … make it into an interesting article"): a paragraph built from the
// board, Best Picture's poster large with its nominees, then the rest under three
// headings, each with its own winners' posters. Nothing but the board: no model.
const plain = (html) => String(html || '').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
const andList = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const AWARD_GROUPS = [['acting', 'Directing and acting'], ['craft', 'Writing and craft'], ['rest', 'And the rest']];
/** Which part of the story a category goes in: picture, acting, craft or rest. Pure. */
function awardGroup (label) {
  const rank = houseCategoryRank(label);
  if (rank === -1) return 'picture';
  if (rank >= 1 && rank <= 5) return 'acting';
  if (rank >= 6 && rank <= 11) return 'craft';
  if (rank >= HOUSE_ORDER.length && labelKind(label) === 'person') return 'acting';
  return 'rest';
}
// TMDB serves bigger sizes under the same name; the lone poster is drawn wide.
const bigPoster = (url) => String(url || '').replace(/^(https:\/\/image\.tmdb\.org\/t\/p\/)w\d+\//, '$1w500/');

/**
 * The story's body and card summary from a board. `categories` is
 * [{ label, winners: [html], nominees: [html] }] in the house order, `picks`
 * [{ label, film, person (escaped), posterUrl }] one a winner. Pure.
 */
function awardsArticle ({ categories, picks = [], completed = true }) {
  const pickOf = (label) => picks.find((p) => p.label === label) || null;
  const picture = categories.find((c) => awardGroup(c.label) === 'picture' && c.winners.length) || null;
  const pictureFilm = picture ? (pickOf(picture.label)?.film || plain(picture.winners[0])) : null;
  const pictureRest = picture ? picture.nominees.filter((n) => !picture.winners.includes(n)) : [];

  // Wins by film, in board order for ties.
  const wins = new Map();
  for (const p of picks) {
    if (!p.film) continue;
    const w = wins.get(p.film) || [];
    w.push(p.label);
    wins.set(p.film, w);
  }
  const ranked = [...wins].sort((x, y) => y[1].length - x[1].length);
  const most = ranked.length ? ranked[0][1].length : 0;
  const leaders = ranked.filter(([, l]) => l.length === most);
  const decided = categories.filter((c) => c.winners.length).length;

  const said = [];
  if (picture) said.push(`${esc(picture.label)} goes to <i>${esc(pictureFilm)}</i>${pictureRest.length ? `, ahead of ${andList(pictureRest)}` : ''}.`);
  if (most >= 2 && leaders.length === 1) {
    const [film, labels] = leaders[0];
    const others = film === pictureFilm ? labels.filter((l) => awardGroup(l) !== 'picture') : labels;
    said.push(film === pictureFilm
      ? `It wins the most, ${most} in all, adding ${andList(others.map(esc))}.`
      : `<i>${esc(film)}</i> wins the most, ${most} in all: ${andList(labels.map(esc))}.`);
  } else if (most >= 2) {
    said.push(`${andList(leaders.map(([f]) => `<i>${esc(f)}</i>`))} win the most, ${most} each.`);
  }
  if (wins.size > 1 && decided > 1) said.push(`In all, ${wins.size} films take something home across ${decided} categories.`);
  if (!completed) said.push('The board isn\'t finished yet.');

  const acting = picks.filter((p) => p.person && awardGroup(p.label) === 'acting' && /act(or|ress)/i.test(p.label)).map((p) => plain(p.person));
  const summaryBits = [];
  if (pictureFilm) summaryBits.push(most >= 2 && leaders.length === 1 && leaders[0][0] === pictureFilm ? `${pictureFilm} takes ${picture.label} and ${most} awards in all.` : `${pictureFilm} takes ${picture.label}.`);
  else if (most >= 2 && leaders.length === 1) summaryBits.push(`${leaders[0][0]} wins the most, ${most} in all.`);
  if (acting.length) summaryBits.push(`${andList([...new Set(acting)])} win${acting.length === 1 ? 's' : ''} for acting.`);
  if (!summaryBits.length && decided) summaryBits.push(`${wins.size || decided} winners across ${decided} categories.`);

  let html = said.length ? `<p>${said.join(' ')}</p>` : '';
  if (picture) {
    const poster = pickOf(picture.label)?.posterUrl;
    if (poster && /^https:\/\//.test(poster)) html += `<figure><img src="${esc(bigPoster(poster))}" alt="${esc(pictureFilm)}" loading="lazy"><figcaption><b>${esc(picture.label)}</b> · ${picture.winners.join(', ')}</figcaption></figure>`;
    else html += `<p><b>${esc(picture.label)}</b> · ${picture.winners.join(', ')}</p>`;
    if (pictureRest.length) html += `<p><small>Also nominated: ${pictureRest.join(', ')}</small></p>`;
  }
  const otherPictureCats = categories.filter((c) => awardGroup(c.label) === 'picture' && c !== picture);
  for (const [group, heading] of AWARD_GROUPS) {
    const cats = [...(group === 'rest' ? otherPictureCats : []), ...categories.filter((c) => awardGroup(c.label) === group)];
    if (!cats.length) continue;
    const labels = new Set(cats.map((c) => c.label));
    const groupPicks = picks.filter((p) => labels.has(p.label));
    // A row needs two posters: Feeds draws a lone one the width of the page.
    const posters = new Set(groupPicks.map((p) => p.posterUrl).filter((u) => u && /^https:\/\//.test(u)));
    html += `<h3>${heading}</h3>${posters.size >= 2 ? posterGrid(groupPicks) : ''}${boardHtml(cats)}`;
  }
  return { html, summary: summaryBits.join(' ') };
}

const movieUrl = (tmdbId) => (Number.isFinite(Number(tmdbId)) && Number(tmdbId) > 0 ? `https://www.cinemaroll.org/movie/${Number(tmdbId)}` : 'https://www.cinemaroll.org/film-club');

/** A friend's Cinema Roll log entries rated since `since`: one item per viewing. Pure. */
function logItems ({ key, name, entries }, since) {
  const out = [];
  for (const [entryKey, entry] of Object.entries(entries || {})) {
    const movie = entry?.movie || {};
    (entry?.ratings || []).forEach((r, index) => {
      const at = Number(r?.date);
      if (!Number.isFinite(at) || at < since) return;
      const title = r.title || movie.title || 'a film';
      const year = r.year || (movie.release_date || '').slice(0, 4);
      const score = Number(r.rating);
      const bits = [];
      if (r.medium) bits.push(`On ${esc(r.medium)}.`);
      if (Number.isFinite(score)) bits.push(`Rated it ${score.toFixed(1)} out of 10.`);
      const tags = (r.tags || []).map((t) => t?.title).filter(Boolean);
      if (tags.length) bits.push(`Tagged ${esc(tags.join(', '))}.`);
      out.push({
        id: `log-${key}-${entryKey}-${index}`,
        url: movieUrl(r.id || movie.id),
        title: `${firstName(name)} watched ${title}${year ? ` (${year})` : ''}`,
        content_html: `<p>${bits.join(' ') || 'Logged it.'}</p>`,
        date_published: iso(at),
        image: movie.poster_path ? `https://image.tmdb.org/t/p/w500${movie.poster_path}` : undefined
      });
    });
  }
  return out;
}

/** A friend's Letterboxd reviews with words, since `since`. Pure. */
function reviewItems ({ key, name, reviews }, since) {
  const out = [];
  for (const [tmdbId, byDate] of Object.entries(reviews || {})) {
    for (const [entryKey, e] of Object.entries(byDate || {})) {
      if (!e?.review) continue;
      // publishedAt is epoch milliseconds from the sync (a string in older rows).
      const at = Number.isFinite(Number(e.publishedAt)) && Number(e.publishedAt) > 0 ? Number(e.publishedAt) : Date.parse(e.publishedAt || `${e.watchedDate || ''}T12:00:00Z`);
      if (!Number.isFinite(at) || at < since) continue;
      const rating = stars(e.rating);
      const paras = String(e.review).split(/\n\s*\n/).map((p) => `<p>${esc(p)}</p>`).join('');
      out.push({
        id: `review-${key}-${tmdbId}-${entryKey}`,
        url: e.url || movieUrl(tmdbId),
        title: `${firstName(name)} on ${e.title || 'a film'}${e.year ? ` (${e.year})` : ''}${rating ? `: ${rating}` : ''}`,
        content_html: `${e.spoilers ? '<p><i>Spoilers.</i></p>' : ''}${paras}`,
        date_published: iso(at)
      });
    }
  }
  return out;
}

/** A board's categories in the app's order: the standard ones, then the year's own (oldest first). Pure. */
function boardCategories (board) {
  const cats = board?.categories || {};
  const custom = Object.entries(board?.customCategories || {}).filter(([, c]) => c?.name)
    .sort(([, x], [, y]) => (Number(x.createdAt) || 0) - (Number(y.createdAt) || 0) || String(x.name).localeCompare(String(y.name)));
  const order = [...CATEGORIES.map((c) => c.key), ...custom.map(([key]) => key)];
  const names = Object.fromEntries(custom.map(([key, c]) => [key, String(c.name)]));
  const rest = Object.keys(cats).filter((k) => !order.includes(k)).sort();
  return [...order, ...rest].filter((k) => cats[k]).map((key) => ({ key, label: names[key] || categoryLabel(key), data: cats[key] }));
}

const listOf = (v) => (Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v) : []).filter((x) => x && typeof x === 'object');

/** The TMDB ids a board names, winners first, at most MAX_TITLE_LOOKUPS. Pure. */
function boardMovieIds (board) {
  const winners = [];
  const nominees = [];
  for (const { data } of boardCategories(board)) {
    if (data.noNominees) continue;
    if (data.winner) winners.push(data.winner.movieId);
    listOf(data.nominees).forEach((n) => nominees.push(n.movieId));
  }
  return [...new Set([...winners, ...nominees].filter((v) => Number.isFinite(Number(v))).map(Number))].slice(0, MAX_TITLE_LOOKUPS);
}

/**
 * A Cinema Roll friend's board as a piece of a story: its heading ("Natalie's
 * 1999 Roses"), Best Picture, the article and the card's summary. Shared by
 * awardsItem and the week's story. `titleOf` names a TMDB id. Pure.
 */
function crBoardPiece ({ name, year, board, awardsName }, titleOf, posterOf = () => null) {
  const pickText = (p) => {
    if (!p) return null;
    const film = titleOf(p.movieId) || null;
    if (p.type === 'person' || p.name) return p.name || p.id ? `${esc(p.name || p.id)}${film ? ` <i>(${esc(film)})</i>` : ''}` : null;
    return film ? esc(film) : null;
  };
  const categories = [];
  const picks = [];
  let picture = null;
  let pictureId = null;
  for (const { key: cat, label, data } of boardCategories(board)) {
    if (data.noNominees) continue;
    const winner = pickText(data.winner);
    const nominees = [...new Set(listOf(data.nominees).map(pickText).filter(Boolean))];
    if (!winner && !nominees.length) continue;
    if (cat === 'bestPicture' && data.winner) { picture = titleOf(data.winner.movieId) || null; pictureId = data.winner.movieId; }
    if (winner) {
      const w = data.winner;
      const isPerson = w.type === 'person' || w.name;
      picks.push({ label, film: titleOf(w.movieId) || '', person: isPerson && (w.name || w.id) ? esc(w.name || w.id) : '', posterUrl: posterOf(w.movieId) });
    }
    categories.push({ label, winners: winner ? [winner] : [], nominees });
  }
  if (!categories.length) return null;
  const poster = (pictureId != null && posterOf(pictureId)) || null;
  const story = awardsArticle({ categories, picks, completed: Boolean(board.completed) });
  return {
    who: firstName(name),
    word: ceremonyWord(awardsName),
    heading: `${firstName(name)}'s ${year} ${ceremonyWord(awardsName)}`,
    picture,
    pictureLabel: 'Best Picture',
    poster,
    image: poster || picks.map((p) => p.posterUrl).find(Boolean) || undefined,
    completed: Boolean(board.completed),
    html: story.html,
    summary: story.summary
  };
}

/** A piece's own title: "Knox's 1987 Ollie's: Empire of the Sun for Best Picture". Pure. */
const pieceTitle = (p) => `${p.heading}${p.picture ? `: ${p.picture} for ${p.pictureLabel}` : ''}${p.completed ? '' : ' (so far)'}`;

/**
 * A friend's awards board for one year as a story of its own, as touched at
 * `lastUpdated` (held until the March after). Pure.
 */
function awardsItem ({ key, name, year, board, awardsName, now = Date.now() }, titleOf, posterOf = () => null) {
  const touched = Number(board?.lastUpdated);
  if (!Number.isFinite(touched)) return null;
  // Held until the March after; a board last touched before then is told as of then.
  const release = awardsReleaseAt(year);
  if (now < release) return null;
  const at = Math.max(touched, release);
  const piece = crBoardPiece({ name, year, board, awardsName }, titleOf, posterOf);
  if (!piece) return null;
  return {
    id: `awards-${key}-${year}-${at}`,
    url: `https://www.cinemaroll.org/awards?year=${encodeURIComponent(year)}`,
    title: pieceTitle(piece),
    content_html: piece.html,
    ...(piece.summary ? { summary: piece.summary } : {}),
    image: piece.image,
    date_published: iso(at)
  };
}

/** A Movie Log friend's recent logs from their film-club feed watches. Pure. */
function externalItems ({ id, name, watches }, since) {
  return (watches || []).filter((w) => Number.isFinite(Number(w.watchedAt)) && Number(w.watchedAt) >= since).map((w) => ({
    id: `external-${id}-${w.tmdbId || w.title}-${w.watchedAt}`,
    url: movieUrl(w.tmdbId),
    title: `${firstName(name)} logged ${w.title}`,
    content_html: `<p>${Number.isFinite(Number(w.score)) ? `Rated it ${Number(w.score).toFixed(2)} out of 10.` : 'Logged it.'}</p>`,
    date_published: iso(Number(w.watchedAt))
  }));
}

// --- a Movie Log friend's awards -------------------------------------------
// Their feed carries each film's awards ({ year, category, label, result,
// name?, ceremony? }) and the ceremony's name. Folded into one board a
// ceremony and year; a short summary of each is remembered with the cached
// feed, and a board whose summary moved becomes a story. The first time a
// friend's awards are seen only their newest year is told, so a new friend
// doesn't arrive as a flood of every year they ever did.

/** The feed's ceremony: its awardsName, else a "Name: " prefix most labels share. Pure. */
function externalCeremony (awardsName, movies) {
  const named = typeof awardsName === 'string' ? awardsName.trim().slice(0, 80) : '';
  if (named && !PLACEHOLDER_CEREMONY.test(named)) return named;
  const counts = new Map();
  let total = 0;
  for (const m of movies || []) {
    for (const award of m.awards || []) {
      if (award.ceremony) continue;
      total += 1;
      const at = String(award.label || '').indexOf(': ');
      if (at > 0) { const p = award.label.slice(0, at).trim(); counts.set(p, (counts.get(p) || 0) + 1); }
    }
  }
  const [prefix, count] = [...counts].sort((x, y) => y[1] - x[1])[0] || [];
  return prefix && count * 2 > total ? prefix : null;
}

/**
 * Boards from a Movie Log feed's movies ([{ tmdbId, title, awards }]):
 * { '<ceremony>|<year>': { ceremony, year, categories: [{ label, winners, nominees }] } },
 * categories in the house order, texts escaped. Pure.
 */
function externalBoards (movies, awardsName) {
  const feedCeremony = externalCeremony(awardsName, movies);
  const boards = {};
  for (const m of movies || []) {
    const film = m?.title ? String(m.title) : null;
    if (!film) continue;
    for (const award of m.awards || []) {
      if (!Number.isInteger(award?.year) || !award.label || !['won', 'nominated'].includes(award.result)) continue;
      const ceremony = award.ceremony || feedCeremony || null;
      let label = String(award.label);
      if (ceremony && label.toLowerCase().startsWith(`${ceremony.toLowerCase()}: `)) label = label.slice(ceremony.length + 2).trim() || label;
      const boardKey = `${ceremony || ''}|${award.year}`;
      const board = boards[boardKey] || (boards[boardKey] = { ceremony, year: award.year, byLabel: {}, picks: [] });
      const cat = board.byLabel[award.category || label] || (board.byLabel[award.category || label] = { label, winners: [], nominees: [] });
      const text = labelKind(label) === 'person' && award.name ? `${esc(award.name)} <i>(${esc(film)})</i>` : esc(film);
      const list = award.result === 'won' ? cat.winners : cat.nominees;
      if (!list.includes(text)) list.push(text);
      if (award.result === 'won' && Number(m.tmdbId) > 0 && !board.picks.some((p) => p.label === label)) {
        board.picks.push({ label, film, person: labelKind(label) === 'person' && award.name ? esc(award.name) : '', tmdbId: Number(m.tmdbId) });
      }
    }
  }
  for (const board of Object.values(boards)) {
    board.categories = Object.values(board.byLabel)
      .map((c) => ({ ...c, nominees: c.nominees.filter((n) => !c.winners.includes(n)) }))
      .sort((x, y) => houseCategoryRank(x.label) - houseCategoryRank(y.label) || x.label.localeCompare(y.label));
    delete board.byLabel;
    board.picks.sort((x, y) => houseCategoryRank(x.label) - houseCategoryRank(y.label));
  }
  return boards;
}

const shortHash = (text) => require('crypto').createHash('sha1').update(String(text)).digest('hex').slice(0, 12);
// A Firebase-safe key for a board: ceremony names may hold . # $ / [ ].
const boardSlot = (board) => `y${board.year}-${shortHash(board.ceremony || '')}`;

/**
 * The remembered boards after a fresh read: every board kept whole (its
 * categories, picks and a hash of the categories), a year still under way
 * marked `held` until its March. Whether a board is told is the awards
 * pool's business (awardsQueue). Pure.
 */
function externalAwardYears (boards, now) {
  const next = {};
  for (const board of Object.values(boards || {})) {
    // The hash covers the categories only (the posters came later and mustn't re-tell every board).
    const sig = shortHash(JSON.stringify(board.categories));
    next[boardSlot(board)] = { ceremony: board.ceremony, year: board.year, sig, categories: board.categories, picks: board.picks || [], ...(now >= awardsReleaseAt(board.year) ? {} : { held: true }) };
  }
  return next;
}

/**
 * The remembered boards on a check with no fresh read: a held year whose March
 * has come is let go; a year not yet released is held. Hands back the same
 * object when nothing changed. Pure.
 */
function releaseAwardYears (years, now) {
  if (!years) return years;
  let changed = false;
  const next = {};
  for (const [slot, y] of Object.entries(years)) {
    const due = now >= awardsReleaseAt(y?.year);
    if (y?.held && due) { const { held, ...rest } = y; next[slot] = rest; changed = true; } // eslint-disable-line no-unused-vars
    else if (!due && !y?.held) { next[slot] = { ...y, held: true }; changed = true; }
    else next[slot] = y;
  }
  return changed ? next : years;
}

/** A Movie Log friend's remembered board as a piece of a story (see crBoardPiece). Pure. */
function mlBoardPiece ({ name, y }, posterOf = () => null) {
  if (!Array.isArray(y?.categories) || !y.categories.length) return null;
  const categories = y.categories.map((c) => ({ label: c.label, winners: c.winners || [], nominees: c.nominees || [] }));
  const best = categories.find((c) => houseCategoryRank(c.label) === -1 && c.winners.length);
  const picks = (Array.isArray(y.picks) ? y.picks : []).map((p) => ({ ...p, posterUrl: posterOf(p.tmdbId) }));
  const story = awardsArticle({ categories, picks });
  const bestPick = best ? picks.find((p) => p.label === best.label) : null;
  return {
    who: firstName(name),
    word: ceremonyWord(y.ceremony),
    heading: `${firstName(name)}'s ${y.year} ${ceremonyWord(y.ceremony)}`,
    picture: best ? plain(best.winners[0]) : null,
    pictureLabel: best ? best.label : 'Best Picture',
    poster: bestPick?.posterUrl || null,
    image: picks.map((p) => p.posterUrl).find(Boolean) || undefined,
    completed: true,
    html: story.html,
    summary: story.summary
  };
}

// --- the awards pool (Matt, 2026-12-13: a friend filling in old years landed a
// pile of awards stories in one day; "There's no reason for me to get more than
// one year a week … an award summary that shows all of my friends awards one
// year every week in a single story"). A board (one friend, one year) that is
// new or changed since it was last told puts its year in the pool, waiting
// since it was noticed. The first build after Sunday 7 AM Eastern takes the
// year that has waited longest (then the one with the most boards) and tells
// every friend's board for it in one story; the rest wait for later Sundays.
// A told year comes back only when a board in it changes. State at
// <account>/paper/club/awards { seeded, told: {boardId: sig}, waiting: {y<year>: ms}, week, stories (JSON) }.

const AWARDS_HOUR = 7;
const AWARDS_STORIES_KEPT = 8;

/** The Eastern date of the latest Sunday 7 AM at or before `now`: the week's slot. Pure. */
function awardsWeek (now) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: 'numeric', day: 'numeric', weekday: 'short', hour: 'numeric', hourCycle: 'h23' })
    .formatToParts(new Date(now)).map((p) => [p.type, p.value]));
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday);
  const back = weekday === 0 && Number(parts.hour) < AWARDS_HOUR ? 7 : weekday;
  return new Date(Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day) - back)).toISOString().slice(0, 10);
}

/**
 * The pool after looking at the boards out there now (`current`: [{ id, year,
 * sig }], released ones only): a year waits while any of its boards differs
 * from what was told, since the first time that was seen. The very first look
 * counts everything as told, so the pool starts empty. Pure.
 */
function awardsQueue (current, state, now) {
  const told = { ...(state?.told || {}) };
  if (!state?.seeded) {
    for (const b of current) told[b.id] = String(b.sig);
    return { seeded: true, told, waiting: {}, week: awardsWeek(now), stories: state?.stories || '[]' };
  }
  const before = state.waiting || {};
  const waiting = {};
  for (const b of current) {
    if (told[b.id] === String(b.sig)) continue;
    const slot = `y${b.year}`;
    waiting[slot] = Number(before[slot]) || now;
  }
  return { ...state, told, waiting };
}

/** The year to tell: the longest waiting, then the most boards, then the earliest. Pure. */
function pickAwardYear (waiting, current) {
  const count = (slot) => current.filter((b) => `y${b.year}` === slot).length;
  const [slot] = Object.keys(waiting || {}).sort((x, y) => Number(waiting[x]) - Number(waiting[y]) || count(y) - count(x) || x.localeCompare(y));
  return slot ? Number(slot.slice(1)) : null;
}

/**
 * One year's story from every friend's board for it (`pieces`, the new or
 * changed ones marked `fresh`). One board reads as before; several open on
 * each friend's Best Picture side by side, then each board in turn. Pure.
 */
function clubAwardsStory ({ year, pieces, at, week }) {
  const list = [...pieces].filter(Boolean).sort((x, y) => Number(Boolean(y.fresh)) - Number(Boolean(x.fresh)) || x.who.localeCompare(y.who));
  if (!list.length) return null;
  const base = { id: `club-awards-${year}-${week}`, url: `https://www.cinemaroll.org/awards?year=${encodeURIComponent(year)}`, date_published: iso(at) };
  if (list.length === 1) {
    const [p] = list;
    return { ...base, title: pieceTitle(p), content_html: p.html, ...(p.summary ? { summary: p.summary } : {}), image: p.image };
  }
  const owner = (p) => `${p.who}'s ${p.word}`;
  let html = `<p>${list.length} friends have their ${year} boards in: ${andList(list.map((p) => esc(owner(p))))}.`;
  const fresh = list.filter((p) => p.fresh);
  if (fresh.length && fresh.length < list.length) html += ` New since the club last saw ${year}: ${andList(fresh.map((p) => esc(owner(p))))}.`;
  html += '</p>';
  // Best Picture, film by film.
  const byFilm = new Map();
  for (const p of list) if (p.picture) byFilm.set(p.picture, [...(byFilm.get(p.picture) || []), p]);
  const films = [...byFilm].sort((x, y) => y[1].length - x[1].length);
  if (films.length === 1 && films[0][1].length === list.length) html += `<p>Everyone agrees on the top prize: <i>${esc(films[0][0])}</i>.</p>`;
  else if (films.length) html += `<p>${films.map(([film, ps]) => `<i>${esc(film)}</i> for ${andList(ps.map((p) => esc(p.who)))}`).join('; ')}.</p>`;
  const posters = list.filter((p) => p.picture && p.poster && /^https:\/\//.test(p.poster));
  if (new Set(posters.map((p) => p.poster)).size >= 2) html += posterGrid(posters.map((p) => ({ label: p.who, film: p.picture, person: '', posterUrl: p.poster })));
  else if (posters.length) html += `<figure><img src="${esc(bigPoster(posters[0].poster))}" alt="${esc(posters[0].picture)}" loading="lazy"><figcaption><b>${esc(posters[0].pictureLabel)}</b> · ${esc(posters[0].picture)}</figcaption></figure>`;
  for (const p of list) html += `<h3>${esc(p.heading)}${p.completed ? '' : ' (so far)'}</h3>${p.html.replace(/<(\/?)h3>/g, '<$1h4>')}`;
  const summary = films.length ? `${films.map(([film, ps]) => `${film} (${andList(ps.map((p) => p.who))})`).join(', ')} for the top prize.` : '';
  return {
    ...base,
    title: `${year}: the club's awards`,
    content_html: html,
    ...(summary ? { summary } : {}),
    image: (byFilm.size && films[0][1].find((p) => p.poster)?.poster) || list.map((p) => p.image).find(Boolean) || undefined
  };
}

// --- the week's year as a written article (Matt, 2026-12-20, on "2006: the club's
// awards": "write them as real articles, not just these like lists with pictures …
// look back at their previous awards for interesting comparisons and trends … like
// when they watch stuff"). On the Sunday turn the year's boards, each friend's other
// years, the Academy's picks and when each friend logged their winners go on one
// fact sheet (`awardsSheet`), Opus writes the piece from it (`writeAwardsStory`),
// and the full boards follow at the foot (`writtenAwardsItem`). Any failure on the
// way tells the year the old way (clubAwardsStory). One call a week, ~10 cents.

// Dates as a paper prints them (the first trial, 2026-12-20, wrote "logged it on 2014-11-13").
const ISO_DAY = (ms) => new Date(ms).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'America/New_York' });
const yearOfTitle = (title) => { const m = String(title || '').match(/\((\d{4})\)\s*$/); return m ? Number(m[1]) : null; };
const ACADEMY_KEYS = ['best picture', 'best director', 'best actor', 'best actress', 'best supporting actor', 'best supporting actress'];

/**
 * A board as plain facts: [{ label, key, winner: { film, filmId, person } | null, nominees: [text] }].
 * `cr` is a Cinema Roll board (titleOf names a TMDB id); `ml` a remembered Movie Log board. Pure.
 */
function boardFacts ({ cr, ml }, titleOf = () => null) {
  const out = [];
  if (cr) {
    const textOf = (p) => {
      if (!p) return null;
      const film = titleOf(p.movieId) || null;
      if (p.type === 'person' || p.name) return p.name || p.id ? `${p.name || p.id}${film ? ` (${film})` : ''}` : null;
      return film;
    };
    for (const { label, data } of boardCategories(cr)) {
      if (data.noNominees) continue;
      const w = data.winner;
      const winner = w && textOf(w) ? { film: titleOf(w.movieId) || null, filmId: Number(w.movieId) || null, person: (w.type === 'person' || w.name) ? String(w.name || w.id || '') || null : null } : null;
      const nominees = [...new Set(listOf(data.nominees).map(textOf).filter(Boolean))].filter((n) => !winner || n !== textOf(w));
      if (!winner && !nominees.length) continue;
      out.push({ label, key: categoryMatchKey(label), winner, nominees });
    }
  } else if (ml && Array.isArray(ml.categories)) {
    for (const c of ml.categories) {
      const pick = (ml.picks || []).find((p) => p.label === c.label) || null;
      const first = (c.winners || [])[0];
      const isPerson = labelKind(c.label) === 'person';
      const filmId = Number(pick?.tmdbId) || null;
      const film = (filmId && titleOf(filmId)) || pick?.film || (isPerson ? plain(first).replace(/^.*\((.*)\)$/, '$1') : plain(first));
      const winner = first ? { film, filmId, person: pick?.person ? plain(pick.person) : (isPerson ? plain(first).replace(/\s*\(.*\)$/, '') : null) } : null;
      out.push({ label: c.label, key: categoryMatchKey(c.label), winner, nominees: (c.nominees || []).map(plain) });
    }
  }
  return out;
}

/** When a friend logged each film: { tmdbId: { first, last, times, rating } }, from a Cinema Roll movieLog. Pure. */
function watchesFromLog (movieLog) {
  const out = {};
  for (const entry of Object.values(movieLog || {})) {
    const movieId = Number(entry?.movie?.id);
    for (const r of listOf(entry?.ratings)) {
      const id = Number(r.id) || movieId;
      const at = Number(r.date);
      if (!id || !Number.isFinite(at) || at <= 0) continue;
      const w = out[id] || (out[id] = { first: at, last: at, times: 0, rating: null });
      w.times += 1;
      if (at <= w.first) w.first = at;
      if (at >= w.last) { w.last = at; if (Number.isFinite(Number(r.rating))) w.rating = Number(r.rating); }
    }
  }
  return out;
}

/** The same from a Movie Log feed's movies ([{ tmdbId, rating, viewings: [{ watchedAt }] }]). Pure. */
function watchesFromMovies (movies) {
  const out = {};
  for (const m of movies || []) {
    const id = Number(m?.tmdbId);
    const times = (m?.viewings || []).map((v) => Number(v?.watchedAt)).filter((t) => Number.isFinite(t) && t > 0);
    if (!id || !times.length) continue;
    out[id] = { first: Math.min(...times), last: Math.max(...times), times: times.length, rating: Number.isFinite(Number(m.rating)) ? Number(m.rating) : null };
  }
  return out;
}

/** The Academy's year from the app's academy-awards.json records: { '<match key>': { won: [..], nominated: [..] } }, each { filmId, title, names }. Pure. */
function academyYear (records, year) {
  const out = {};
  for (const r of records || []) {
    if (Number(r?.year) !== Number(year)) continue;
    const key = categoryMatchKey(r.category);
    if (!ACADEMY_KEYS.includes(key)) continue;
    const slot = out[key] || (out[key] = { won: [], nominated: [] });
    const row = { filmId: Number(r.tmdb) || null, title: String(r.title || ''), names: (r.names || []).map((n) => String(n?.name || '')).filter(Boolean) };
    (String(r.isWinner) === '1' ? slot.won : slot.nominated).push(row);
  }
  return out;
}

/** Best Picture by film year, the Academy's: { year: filmId }. Pure. */
function academyBestPictures (records) {
  const out = {};
  for (const r of records || []) if (String(r?.isWinner) === '1' && categoryMatchKey(r.category) === 'best picture' && Number(r.tmdb)) out[Number(r.year)] = Number(r.tmdb);
  return out;
}

const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** What the Academy did with a friend's winner in one of the six big categories, or null. Pure. */
function academyVerdict (cat, academy) {
  const slot = academy?.[cat.key];
  if (!slot || !cat.winner) return null;
  const hit = (row) => (cat.winner.person ? row.names.some((n) => fold(n) === fold(cat.winner.person)) : false) || (!cat.winner.person && cat.winner.filmId && row.filmId === cat.winner.filmId);
  if (slot.won.some(hit)) return 'won the Oscar';
  if (slot.nominated.some(hit)) return 'Oscar-nominated, did not win';
  return 'not nominated by the Academy';
}

/**
 * The writer's fact sheet for one year. `friends` is [{ who, awardsName, fresh,
 * completed, touched, cats (boardFacts), others: [{ year, cats }], watches }];
 * `academy` academyYear's answer, `academyPictures` academyBestPictures',
 * `posters` { film title: url }. Hands back { facts, posterChoices }. Pure.
 */
function awardsSheet ({ year, friends, academy = {}, academyPictures = {}, posters = {} }) {
  const describeWatch = (w, film) => {
    if (!w) return null;
    const released = yearOfTitle(film);
    const firstYear = new Date(w.first).getUTCFullYear();
    return {
      firstLogged: ISO_DAY(w.first),
      ...(released ? { yearsAfterRelease: firstYear - released } : {}),
      timesLogged: w.times,
      ...(w.times > 1 ? { lastLogged: ISO_DAY(w.last) } : {}),
      ...(w.rating != null ? { latestRating: Math.round(w.rating * 100) / 100 } : {})
    };
  };
  const winnerText = (c) => (c.winner ? (c.winner.person ? `${c.winner.person}${c.winner.film ? ` (${c.winner.film})` : ''}` : c.winner.film) : null);
  const out = friends.map((f) => {
    const picks = f.cats.map((c) => {
      const verdict = academyVerdict(c, academy);
      const watch = c.winner?.filmId ? describeWatch(f.watches?.[c.winner.filmId], c.winner.film) : null;
      return {
        category: c.label,
        winner: winnerText(c) || 'no winner picked',
        ...(c.nominees.length ? { alsoNominated: c.nominees } : {}),
        ...(verdict ? { academy: verdict } : {}),
        ...(watch ? { winnerWatched: watch } : {})
      };
    });
    // Their other years: Best Pictures, repeat winners, how often they sided with the Academy.
    const others = [...(f.others || [])].filter((o) => Number(o.year) !== Number(year)).sort((a, b) => a.year - b.year);
    const bestPictures = others.map((o) => ({ year: o.year, film: o.cats.find((c) => c.key === 'best picture')?.winner?.film || null })).filter((b) => b.film).slice(-40);
    const personWins = new Map();
    for (const o of [...others, { year: Number(year), cats: f.cats }]) {
      for (const c of o.cats) {
        const name = c.winner?.person;
        if (!name) continue;
        const list = personWins.get(fold(name)) || [];
        list.push({ year: o.year, category: c.label, ...(c.winner.film ? { film: c.winner.film } : {}), name });
        personWins.set(fold(name), list);
      }
    }
    const repeatWinners = [...personWins.values()].filter((l) => l.length > 1 && l.some((x) => x.year === Number(year)))
      .map((l) => ({ name: l[0].name, wins: l.map(({ name, ...rest }) => rest).sort((a, b) => a.year - b.year) })); // eslint-disable-line no-unused-vars
    const mostHonored = [...personWins.values()].filter((l) => l.length >= 3).sort((a, b) => b.length - a.length).slice(0, 5).map((l) => ({ name: l[0].name, wins: l.length }));
    let sided = 0;
    let comparable = 0;
    for (const o of [...others, { year: Number(year), cats: f.cats }]) {
      const id = o.cats.find((c) => c.key === 'best picture')?.winner?.filmId;
      if (!id || !academyPictures[o.year]) continue;
      comparable += 1;
      if (academyPictures[o.year] === id) sided += 1;
    }
    return {
      friend: f.who,
      theirAwardsAreCalled: ceremonyWord(f.awardsName),
      ...(f.fresh ? { newOrChangedSinceLastTold: true } : {}),
      ...(f.completed === false ? { boardNotFinished: true } : {}),
      ...(f.touched ? { boardLastEdited: ISO_DAY(f.touched) } : {}),
      picks,
      otherYears: {
        count: others.length,
        ...(others.length ? { span: `${others[0].year}–${others[others.length - 1].year}` } : {}),
        ...(bestPictures.length ? { bestPictures } : {}),
        ...(repeatWinners.length ? { winnersWhoWonInOtherYearsToo: repeatWinners } : {}),
        ...(mostHonored.length ? { mostHonoredPeopleAcrossAllTheirYears: mostHonored } : {})
      },
      ...(comparable ? { bestPictureSameAsAcademy: `${sided} of ${comparable} years they and the Academy both have` } : {})
    };
  });

  // Where the friends agree: a category two or more picked the same winner in.
  const byCat = new Map();
  for (const f of friends) for (const c of f.cats) {
    const text = winnerText(c);
    if (!text) continue;
    const m = byCat.get(c.key) || { label: c.label, picks: new Map() };
    m.picks.set(text, [...(m.picks.get(text) || []), f.who]);
    byCat.set(c.key, m);
  }
  const agreements = [];
  const splits = [];
  for (const { label, picks } of byCat.values()) {
    const total = [...picks.values()].reduce((n, l) => n + l.length, 0);
    if (total < 2) continue;
    for (const [winner, who] of picks) if (who.length >= 2) agreements.push({ category: label, winner, friends: who });
    if (picks.size === total && ACADEMY_KEYS.includes(categoryMatchKey(label))) splits.push(label);
  }
  const theAcademy = {};
  for (const key of ACADEMY_KEYS) {
    const slot = academy[key];
    if (!slot?.won?.length) continue;
    const name = CATEGORIES.find((c) => categoryMatchKey(c.name) === key)?.name || key;
    const show = (r) => (key === 'best picture' ? r.title : `${r.names.join(', ')} (${r.title})`);
    theAcademy[name] = { won: slot.won.map(show), ...(slot.nominated.length && key === 'best picture' ? { nominated: slot.nominated.map(show) } : {}) };
  }
  const filmsOnBoards = new Set(friends.flatMap((f) => f.cats.map((c) => c.winner?.film).filter(Boolean)));
  const posterChoices = Object.keys(posters).filter((t) => filmsOnBoards.has(t));
  return {
    facts: {
      filmYear: Number(year),
      friendsWithABoard: friends.length,
      friends: out,
      ...(agreements.length ? { agreements } : {}),
      ...(splits.length > 0 && friends.length > 1 ? { bigCategoriesWhereEveryoneDisagrees: splits } : {}),
      ...(Object.keys(theAcademy).length ? { theAcademyThatYear: theAcademy } : {}),
      ...(posterChoices.length ? { posterChoices } : {})
    },
    posterChoices
  };
}

const AWARDS_TOOL = {
  name: 'write_awards_story',
  description: 'The finished awards column for the paper. Call it once, with the whole piece.',
  strict: true,
  input_schema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      angle: { type: 'string', description: 'A few words naming the angle you took, for the record.' },
      headline: { type: 'string', description: 'Under 80 characters. A newspaper headline that names something specific from this year; no colon gimmicks, no exclamation marks.' },
      dek: { type: 'string', description: 'One sentence under 200 characters for the front page card: the news of the piece.' },
      paragraphs: {
        type: 'array',
        description: 'Four to eight paragraphs, 350 to 650 words in all.',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            heading: { type: 'string', description: 'A short subheading to set above this paragraph, or "" for none. Use one or two in the whole piece at most.' },
            text: { type: 'string', description: 'The paragraph, plain prose. Film titles in *asterisks*.' },
            poster: { type: 'string', description: 'A film from posterChoices, copied exactly, to show after this paragraph because the paragraph is about it; "" for none. At most four in the piece, each once.' }
          },
          required: ['heading', 'text', 'poster']
        }
      }
    },
    required: ['angle', 'headline', 'dek', 'paragraphs']
  }
};

const AWARDS_SYSTEM = `You write the Film Club's awards column in one person's own morning paper. His friends keep their own personal film awards in Cinema Roll, a year at a time, each friend under a name they chose for their awards (Natalie's are the Roses, say). This week's column announces every friend's winners for one film year, as a good arts page would announce a ceremony's winners: warm, specific, a little fun, written with care. It is not a list. The full boards are printed below your piece, so you do not have to name every category: lead with the top prizes and the winners worth talking about, and tell the story of the year through them.

Find the angle. The sheet gives you what to work with: where friends agree and split; how this year's picks compare with each friend's other years (their Best Picture picks over time, people they keep honoring); how they line up with the Academy; and when each friend logged their winners in their film diary (firstLogged, how many years after the film came out, how many times, their latest rating out of 10). Watching habits make good material: a winner first logged decades after release, a winner logged many times, a winner logged days before the board was last edited. Note that firstLogged is when it entered their diary, which may be later than a first viewing long ago; say "logged", never "first saw". Pick the two or three most telling threads; do not march through the sheet. Use numbers sparingly: a rating or a date only where it tells something, and usually the month and year or "twenty years later" rather than the exact day.

The hard rule: the sheet is the whole world. Use only names, titles, years, dates, numbers and ratings that appear in it. Add no trivia, plots, reputations, quotes or Oscar facts that are not on the sheet, even if you are sure of them. Do not invent what anyone thought or felt; their picks and ratings are what they thought. Refer to friends by first name. The reader is not one of the friends on the sheet; do not call him "you" for their picks.

No exclamation marks, no rhetorical questions, no "delve", "journey", "testament", "tapestry", no listicle shapes. A list of recent headlines and angles is given so this week reads differently. Hand the piece over with one write_awards_story call and no other reply.`;

/** Writes the week's sheet into a piece with the model; `recent` is the last few { headline, angle }. */
async function writeAwardsStory (client, facts, recent = [], { model = 'claude-opus-5-5' } = {}) {
  // Forced tool choice is refused by this model family; the prompt names the tool and `strict` keeps the shape.
  const ask = () => client.messages.create({
    model,
    max_tokens: 6000,
    system: AWARDS_SYSTEM,
    tools: [AWARDS_TOOL],
    tool_choice: { type: 'auto' },
    messages: [{ role: 'user', content: `Recent columns (take a different angle):\n${recent.map((r) => `- ${r.headline} [${r.angle}]`).join('\n') || '- none yet'}\n\nFact sheet:\n${JSON.stringify(facts, null, 1)}\n\nWrite the column and hand it over with one write_awards_story call.` }]
  }, { timeout: 180000 });
  let message = await ask();
  let call = (message?.content || []).find((b) => b?.type === 'tool_use' && b.name === AWARDS_TOOL.name);
  if (!call) {
    message = await ask();
    call = (message?.content || []).find((b) => b?.type === 'tool_use' && b.name === AWARDS_TOOL.name);
  }
  const input = call?.input;
  const paragraphs = (Array.isArray(input?.paragraphs) ? input.paragraphs : []).map((p) => ({ heading: String(p?.heading || '').trim(), text: String(p?.text || '').trim(), poster: String(p?.poster || '').trim() })).filter((p) => p.text);
  if (!input?.headline || paragraphs.length < 2) throw new Error(`No awards story came back (${message?.stop_reason || 'no reply'})`);
  return { headline: String(input.headline).slice(0, 120), angle: String(input.angle || '').slice(0, 120), dek: String(input.dek || '').slice(0, 300), paragraphs: paragraphs.slice(0, 10) };
}

// *Title* → <i>Title</i>, the rest escaped.
const proseHtml = (text) => esc(text).replace(/\*([^*\n]{1,200})\*/g, '<i>$1</i>');

/**
 * The feed item for a written year: the piece with its posters, then "The full
 * boards", each friend's board under its own heading. `posters` maps a film
 * title to its poster; `pieces` are the boards as crBoardPiece/mlBoardPiece. Pure.
 */
function writtenAwardsItem ({ year, week, at, story, pieces, posters = {}, image, idSuffix = '' }) {
  const used = new Set();
  let html = '';
  for (const p of story.paragraphs) {
    if (p.heading) html += `<h3>${esc(p.heading)}</h3>`;
    html += `<p>${proseHtml(p.text)}</p>`;
    const src = posters[p.poster];
    if (src && /^https:\/\//.test(src) && !used.has(src) && used.size < 4) {
      used.add(src);
      html += `<figure><img src="${esc(bigPoster(src))}" alt="${esc(p.poster)}" loading="lazy"><figcaption>${esc(p.poster)}</figcaption></figure>`;
    }
  }
  const list = [...pieces].filter(Boolean).sort((x, y) => x.who.localeCompare(y.who));
  if (list.length) {
    html += `<hr><h3>The full ${list.length === 1 ? 'board' : 'boards'}</h3>`;
    for (const p of list) html += `<h4>${esc(p.heading)}${p.completed ? '' : ' (so far)'}</h4>${p.html.replace(/<(\/?)h3>/g, '<$1h5>')}`;
  }
  return {
    id: `club-awards-${year}-${week}${idSuffix}`,
    url: `https://www.cinemaroll.org/awards?year=${encodeURIComponent(year)}`,
    title: story.headline,
    content_html: html,
    ...(story.dek ? { summary: story.dek } : {}),
    ...(image ? { image } : {}),
    date_published: iso(at)
  };
}

/**
 * The week's fact sheet, with the I/O: each friend's other years (Cinema Roll's
 * whole personalAwards; a Movie Log friend's remembered boards), their whole log
 * for when they logged the winners (read only here, once a week), and the
 * Academy's year. Any one of those failing leaves it off the sheet.
 */
async function gatherAwardsFacts ({ year, friends, current, db, filmOf, films, readExternalMovies, academyRecords, log }) {
  let academy = {};
  let academyPictures = {};
  if (academyRecords) {
    try {
      const records = await academyRecords();
      academy = academyYear(records, year);
      academyPictures = academyBestPictures(records);
    } catch (error) { log(`club paper: academy awards read failed: ${error.message}`); }
  }
  const titleOf = (id) => films[id]?.title || null;
  for (const f of friends) {
    const { b } = f;
    f.others = [];
    try {
      if (b.y) {
        for (const o of current.filter((c) => c.mlId === b.mlId && c.year !== year)) {
          const best = (o.y.picks || []).find((p) => houseCategoryRank(p.label) === -1);
          if (best) await filmOf(best.tmdbId);
          f.others.push({ year: o.year, cats: boardFacts({ ml: o.y }, titleOf) });
        }
      } else {
        const all = (await db.get(`${b.key}/personalAwards`)) || {};
        const years = Object.keys(all).filter((y) => /^\d{1,4}$/.test(y) && Number(y) !== year && all[y] && typeof all[y] === 'object').slice(-40);
        for (const y of years) {
          const id = all[y]?.categories?.bestPicture?.winner?.movieId;
          if (id != null) await filmOf(id);
          f.others.push({ year: Number(y), cats: boardFacts({ cr: all[y] }, titleOf) });
        }
      }
    } catch (error) { log(`club paper: ${b.id} other years failed: ${error.message}`); }
    try {
      if (b.y) f.watches = readExternalMovies && b.feedUrl ? watchesFromMovies(await readExternalMovies(b.feedUrl)) : {};
      else f.watches = watchesFromLog(await db.get(`${b.key}/movieLog`));
    } catch (error) { f.watches = {}; log(`club paper: ${b.id} log read failed: ${error.message}`); }
  }
  const posters = {};
  for (const f of friends) for (const c of f.cats) {
    const id = c.winner?.filmId;
    if (id && films[id]?.poster && films[id]?.title) posters[films[id].title] = films[id].poster;
  }
  const sheet = awardsSheet({ year, friends, academy, academyPictures, posters });
  return { facts: sheet.facts, posters };
}

const sortNewest = (items) => items.sort((a, b) => String(b.date_published).localeCompare(String(a.date_published)));

/**
 * The whole feed for one account. `db` is { get(path), set(path, value) };
 * `readExternal(feedUrl, cached)` returns { revision, watches } or null;
 * `titleOf(tmdbId)` is async and may return null.
 */
async function buildClubFeed ({ topKey, db, readExternal, titleOf, now = Date.now(), log = () => {}, writeAwards = null, readExternalMovies = null, academyRecords = null, turnWeek = true, rewriteYear = null }) {
  const since = now - WINDOW_DAYS * DAY;
  const items = [];
  const friendKeys = Object.keys((await db.get(`social/friends/${topKey}`).catch(() => null)) || {}).filter((k) => !SKIP_ACCOUNTS.has(k));
  const names = {};
  for (const key of friendKeys) {
    names[key] = (await db.get(`social/directory/${key}/name`).catch(() => null)) || (await db.get(`${key}/settings/social/displayName`).catch(() => null)) || 'A friend';
  }

  // Logs: shallow keys first, the entries that may be new second.
  for (const key of friendKeys) {
    try {
      const keys = Object.keys((await db.get(`${key}/movieLog`, 'shallow=true')) || {});
      const fresh = keys.filter((k) => Number(k.split('-')[0]) >= since);
      const entries = {};
      for (const k of fresh) entries[k] = await db.get(`${key}/movieLog/${k}`);
      items.push(...logItems({ key, name: names[key], entries }, since));
    } catch (error) {
      log(`club paper: ${key} log read failed: ${error.message}`);
    }
  }

  // Letterboxd reviews of the friends who connected an account.
  for (const key of friendKeys) {
    try {
      const username = await db.get(`${key}/settings/letterboxdUsername`);
      if (!username) continue;
      items.push(...reviewItems({ key, name: names[key], reviews: await db.get(`${key}/letterboxd/reviews`) }, since));
    } catch (error) {
      log(`club paper: ${key} reviews read failed: ${error.message}`);
    }
  }

  // Awards: every released board out there now goes to the pool (awardsQueue);
  // one year a week comes out as a story (clubAwardsStory).
  // titleOf may answer a title or { title, poster }.
  const films = {};
  const filmOf = async (id) => {
    if (!Number.isFinite(Number(id))) return null;
    if (!(id in films)) {
      const found = await titleOf(Number(id)).catch(() => null);
      films[id] = typeof found === 'string' ? { title: found } : found && typeof found === 'object' ? found : null;
    }
    return films[id];
  };
  const posterOf = (id) => films[id]?.poster || null;
  const current = [];
  for (const key of friendKeys) {
    try {
      const years = Object.keys((await db.get(`${key}/personalAwards`, 'shallow=true')) || {}).filter((y) => /^\d{1,4}$/.test(y));
      for (const year of years) {
        if (now < awardsReleaseAt(year)) continue;
        const touched = Number(await db.get(`${key}/personalAwards/${year}/lastUpdated`));
        if (!Number.isFinite(touched)) continue;
        current.push({ id: `cr-${key}-y${year}`, year: Number(year), sig: String(touched), key });
      }
    } catch (error) {
      log(`club paper: ${key} awards read failed: ${error.message}`);
    }
  }

  // Movie Log friends: their feed, read when its revision moved, remembered.
  const external = (await db.get(`${topKey}/settings/externalFriends`).catch(() => null)) || {};
  for (const [id, friend] of Object.entries(external)) {
    if (!friend?.feedUrl) continue;
    try {
      const cachePath = `${topKey}/paper/club/external/${id}`;
      const cached = (await db.get(cachePath).catch(() => null)) || null;
      let watches = cached?.watches || [];
      let awardYears = cached?.awardYears || null;
      // A cache from before every board was kept whole is read afresh once.
      const kept = Boolean(cached?.awardsKept);
      if (!cached || !kept || now - Number(cached.checkedAt || 0) > EXTERNAL_RECHECK_MS) {
        const read = await readExternal(friend.feedUrl, kept ? cached : null);
        if (read) {
          watches = read.watches;
          awardYears = externalAwardYears(externalBoards(read.awards || [], read.awardsName), now);
          await db.set(cachePath, { revision: read.revision || null, watches: watches.slice(0, 40), awardYears, awardsRead: true, awardsKept: true, checkedAt: now });
        } else if (cached) {
          await db.set(`${cachePath}/checkedAt`, now);
        }
      }
      // A held year whose March came moves without a fresh read.
      const settled = releaseAwardYears(awardYears, now);
      if (settled !== awardYears) { awardYears = settled; await db.set(`${cachePath}/awardYears`, awardYears); }
      items.push(...externalItems({ id, name: friend.name, watches }, since));
      for (const [slot, y] of Object.entries(awardYears || {})) {
        if (y?.held || !Number.isInteger(y?.year) || !Array.isArray(y.categories) || !y.categories.length) continue;
        current.push({ id: `ml-${id}-${slot}`, year: y.year, sig: String(y.sig), name: friend.name, y, mlId: id, feedUrl: friend.feedUrl });
      }
    } catch (error) {
      log(`club paper: external ${id} failed: ${error.message}`);
    }
  }

  try {
    const statePath = `${topKey}/paper/club/awards`;
    const stored = (await db.get(statePath).catch(() => null)) || null;
    const state = awardsQueue(current, stored, now);
    let stories = [];
    try { stories = JSON.parse(state.stories || '[]'); } catch { stories = []; }
    const week = awardsWeek(now);
    // By hand ({ clubPaper: true, awardsYear }): that year written again under an id of its own; the pool doesn't move.
    const turning = rewriteYear == null && turnWeek && state.week !== week;
    const year = rewriteYear != null ? Number(rewriteYear) : turning ? pickAwardYear(state.waiting, current) : null;
    if (turning) state.week = week;
    if (year != null) {
      const boards = current.filter((b) => b.year === year);
      const pieces = [];
      const friends = [];
      for (const b of boards) {
        const fresh = rewriteYear != null || state.told[b.id] !== b.sig;
        try {
          if (b.y) {
            for (const p of (b.y.picks || []).slice(0, MAX_TITLE_LOOKUPS)) await filmOf(p.tmdbId);
            const piece = mlBoardPiece({ name: b.name, y: b.y }, posterOf);
            if (piece) {
              pieces.push({ ...piece, fresh });
              friends.push({ who: piece.who, awardsName: b.y.ceremony, fresh, completed: true, b, cats: boardFacts({ ml: b.y }, (id) => films[id]?.title || null) });
            }
          } else {
            const board = await db.get(`${b.key}/personalAwards/${year}`);
            for (const filmId of boardMovieIds(board)) await filmOf(filmId);
            const awardsName = (await db.get(`${b.key}/settings/personalAwardName`).catch(() => null)) || null;
            const piece = board && crBoardPiece({ name: names[b.key], year, board, awardsName }, (filmId) => films[filmId]?.title || null, posterOf);
            if (piece) {
              pieces.push({ ...piece, fresh });
              friends.push({ who: piece.who, awardsName, fresh, completed: Boolean(board.completed), touched: Number(board.lastUpdated) || null, b, cats: boardFacts({ cr: board }, (id) => films[id]?.title || null) });
            }
          }
        } catch (error) {
          log(`club paper: ${b.id} board read failed: ${error.message}`);
        }
        if (rewriteYear == null) state.told[b.id] = b.sig;
      }
      if (rewriteYear == null) delete state.waiting[`y${year}`];
      const plainStory = clubAwardsStory({ year, pieces, at: now, week });
      let story = null;
      if (writeAwards && plainStory) {
        try {
          const facts = await gatherAwardsFacts({ year, friends, current, db, filmOf, films, readExternalMovies, academyRecords, log });
          const recent = Array.isArray(state.recent) ? state.recent : [];
          const written = await writeAwards(facts.facts, recent.slice(-8));
          story = writtenAwardsItem({ year, week, at: now, story: written, pieces, posters: facts.posters, image: plainStory.image, idSuffix: rewriteYear != null ? `-r${now.toString(36)}` : '' });
          state.recent = [...recent, { headline: written.headline, angle: written.angle }].slice(-12);
          log(`club paper: wrote ${year}: ${written.headline} [${written.angle}]`);
        } catch (error) {
          log(`club paper: writing ${year} failed, told plainly: ${error.message}`);
        }
      }
      if (!story && plainStory) story = rewriteYear != null ? { ...plainStory, id: `${plainStory.id}-r${now.toString(36)}` } : plainStory;
      if (story) stories = [story, ...stories];
    }
    stories = stories.filter((s) => Date.parse(s.date_published) >= since).slice(0, AWARDS_STORIES_KEPT);
    const next = { ...state, stories: JSON.stringify(stories) };
    if (JSON.stringify(next) !== JSON.stringify(stored)) await db.set(statePath, next);
    items.push(...stories);
  } catch (error) {
    log(`club paper: awards pool failed: ${error.message}`);
  }

  return {
    version: 'https://jsonfeed.org/version/1.1',
    title: 'Film Club',
    home_page_url: 'https://www.cinemaroll.org/film-club',
    items: sortNewest(items).slice(0, MAX_ITEMS)
  };
}

/** The stored feed's body if it is fresh enough to serve, else null. Pure. */
function storedClubBody (stored, now = Date.now()) {
  const builtAt = Number(stored?.builtAt);
  if (!Number.isFinite(builtAt) || typeof stored?.body !== 'string' || !stored.body) return null;
  if (now - builtAt > CLUB_STORED_MAX_AGE_MS || builtAt > now + 60 * 1000) return null;
  return stored.body;
}

module.exports = { boardFacts, watchesFromLog, watchesFromMovies, academyYear, academyBestPictures, academyVerdict, awardsSheet, writeAwardsStory, writtenAwardsItem, AWARDS_TOOL, buildClubFeed, storedClubBody, CLUB_STORED_MAX_AGE_MS, logItems, reviewItems, awardsItem, crBoardPiece, mlBoardPiece, clubAwardsStory, awardsQueue, awardsWeek, pickAwardYear, boardMovieIds, externalItems, externalBoards, externalAwardYears, releaseAwardYears, awardsReleaseAt, posterGrid, awardsArticle, awardGroup, categoryMatchKey, houseCategoryRank, CATEGORIES, WINDOW_DAYS };
