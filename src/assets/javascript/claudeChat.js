// "Talk it over": a button on a film's page that starts a conversation with
// Claude about that film (Matt, 2026-12-13: "a button on a movie details page
// that starts a Claude chat about the movie … tells Claude to gather as much
// discourse as it can … then I can chat with Claude about my thoughts … I want
// Claude to be willing to push back on my takes … but the conversation should
// be fun. (Willing, not eager: see the note in buildPrompt.) Bonus points if we can have the conversation orally").
//
// It opens Claude itself (claude.ai/new?q=…, which the Claude app takes over
// on a phone) with the opening message written here. That gets everything
// asked for with nothing to run or pay for: Claude there can search the web
// for the discourse, the chat is saved with his others, and the app's voice
// mode is the talking-out-loud version. Cinema Roll's part is the prompt:
// which film, and what Matt already thinks of it by his own scores.

const LABELS = { direction: 'direction', imagery: 'imagery', story: 'story', performance: 'performances', soundtrack: 'soundtrack', love: 'how much I loved it', overall: 'overall', stickiness: 'how much it has stuck with me' };
const OUT_OF = { stickiness: 5 };

const score = (value) => {
  const n = parseFloat(value);
  return Number.isFinite(n) ? String(Math.round(n * 100) / 100) : null;
};

/** What I already think, in a sentence or two, from my rating. '' when unrated. */
export function myTake ({ rating = null, rank = '', watches = 0, lastWatched = '' } = {}) {
  const lines = [];
  const total = score(rating?.calculatedTotal);
  if (total) lines.push(`I scored it ${total} out of 10${rank ? `, which puts it ${rank} of everything I have rated` : ''}.`);
  if (rating) {
    const parts = Object.keys(LABELS)
      .map((key) => [key, score(rating[key])])
      .filter(([, value]) => value !== null)
      .map(([key, value]) => `${LABELS[key]} ${value}/${OUT_OF[key] || 10}`);
    if (parts.length) lines.push(`My scores by part: ${parts.join(', ')}.`);
  }
  if (watches > 1) lines.push(`I have seen it ${watches} times.`);
  if (lastWatched) lines.push(`I last watched it on ${lastWatched}.`);
  return lines.join(' ');
}

// What I wrote on Letterboxd, newest first, as a start on my opinion (Matt,
// 2026-12-13: "include my letterbox review, so at least it has sort of a
// start of my opinion"). The whole message travels in a link, so the reviews
// share REVIEW_ROOM characters between them: the newest in full if it fits,
// older ones while there is room, a long one cut at a word with "…".
export const REVIEW_ROOM = 2400;

export function myReviews (reviews = [], room = REVIEW_ROOM) {
  const written = reviews
    .map((entry) => ({ text: String(entry?.review || '').replace(/\s+/g, ' ').trim(), date: String(entry?.watchedDate || '') }))
    .filter((entry) => entry.text)
    .sort((a, b) => b.date.localeCompare(a.date));
  const out = [];
  let left = room;
  for (const entry of written) {
    if (left < 80) break;
    let text = entry.text;
    if (text.length > left) text = `${text.slice(0, left).replace(/\s+\S*$/, '')}…`;
    left -= text.length;
    out.push(`${entry.date ? `(${entry.date}) ` : ''}"${text}"`);
  }
  if (!out.length) return '';
  return `${out.length === 1 ? 'Here is what I wrote about it on Letterboxd' : 'Here is what I have written about it on Letterboxd, newest first'}:\n${out.join('\n')}\nTake that as where my thinking starts, not all of it. Do not quote it back at me.`;
}

export function buildPrompt ({ title, year = '', directors = [], rating = null, rank = '', watches = 0, lastWatched = '', reviews = [] } = {}) {
  const wrote = myReviews(reviews);
  const film = `${title}${year ? ` (${year})` : ''}${directors.length ? `, directed by ${directors.join(' and ')}` : ''}`;
  const take = myTake({ rating, rank, watches, lastWatched });
  return [
    `I want to talk about the film ${film}.`,
    take ? `Where I stand so far: ${take}` : (wrote ? 'I have not scored it yet.' : 'I have not rated it yet, so ask me what I made of it.'),
    wrote,
    'First, search the web and gather as much of the discourse around it as you can: what critics praised and attacked, the arguments people keep having about it, interviews with the people who made it, how its reputation has moved since it came out, and the good essays and video essays. Read widely before you answer, and remember where each idea came from so you can tell me when I ask.',
    wrote
      ? 'Do not hand me a report. Open with two or three sentences that put what I wrote next to the most interesting thing other people have said about this film, then ask me something that takes it further.'
      : 'Do not hand me a report. Open with two or three sentences on the most interesting thing people have said about this film, then ask me what I made of it.',
    'After that, talk with me like a friend who loves movies and has done the reading. Keep your turns short, a few sentences, because I may be talking to you out loud. Bring in what you found when it bears on what I just said.',
    // Softened 2026-12-13. The first version said "Push back on me … make me
    // defend myself", and Claude took it as the job: Matt, after the first
    // chat, "it sort of set a tone in its responses of looking for conflict.
    // And that's not really what I want." Disagreement is allowed, not assigned.
    'Be honest with me rather than agreeable. Where you see it the way I do, say so and build on it; where you see it differently, or the people who have written about it do, tell me that too. But do not go looking for a disagreement: most of the time I want you to be curious about what I noticed, add what you found, and take the thought somewhere new. Keep it fun, like two friends talking a film over on the way home.',
    'Spoilers are fine. I have seen it.'
  ].filter(Boolean).join('\n\n');
}

// claude.ai fills the message box from ?q=. Kept well under what a link can
// carry; the prompt is about 1,500 characters.
export const CLAUDE_NEW_CHAT = 'https://claude.ai/new';

export function claudeChatUrl (prompt) {
  return `${CLAUDE_NEW_CHAT}?q=${encodeURIComponent(prompt)}`;
}

// ---------------------------------------------------------------------------
// "Talk it over" before seeing it (2026-12-15, a Workbench idea Matt took):
// the same Claude chat, opened from the sheet for a film he HASN'T rated
// (MoviePreview: Watchlist, Film Club, a friend's page). No spoilers past the
// setup, and the question is whether it's for him, so the message carries his
// taste as Cinema Roll knows it: his scores for the director's other films,
// for the leads' other films, and a few of his best that share its genre and
// decade. The whole message travels in the link, so every list is capped
// (TASTE_CAPS) and the total stays near the rated prompt's size.

export const TASTE_CAPS = { perDirector: 4, director: 5, leads: 3, perLead: 2, lead: 6, alike: 3 };

const nameKey = (name) => String(name || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

// A person is the same person by TMDB id when both sides carry one, else by name.
const samePerson = (a, b) => (a.id != null && b.id != null ? String(a.id) === String(b.id) : nameKey(a.name) === nameKey(b.name));

/**
 * What the library says about a film not yet seen. `library` is ranked best
 * first: [{ title, year, score, rank, directors: [{id,name}], cast: [{id,name}],
 * genres: [name] }]. `film` is { year, directors, leads, genres } with people
 * as { id, name }. Returns { byDirector, byLead, alike }, each a short list.
 */
export function tasteFor ({ film = {}, library = [], caps = TASTE_CAPS } = {}) {
  const used = new Set();
  const take = (entry) => { used.add(entry); return entry; };

  const byDirector = [];
  for (const director of film.directors || []) {
    const theirs = library.filter((entry) => !used.has(entry) && (entry.directors || []).some((person) => samePerson(person, director)));
    theirs.slice(0, caps.perDirector).forEach((entry) => {
      if (byDirector.length < caps.director) byDirector.push({ person: director.name, ...take(entry) });
    });
  }

  const byLead = [];
  for (const lead of (film.leads || []).slice(0, caps.leads)) {
    const theirs = library.filter((entry) => !used.has(entry) && (entry.cast || []).some((person) => samePerson(person, lead)));
    theirs.slice(0, caps.perLead).forEach((entry) => {
      if (byLead.length < caps.lead) byLead.push({ person: lead.name, ...take(entry) });
    });
  }

  // Genre AND decade first; then genre alone, then decade alone, so a film
  // from a decade he rarely watches still gets company.
  const genres = new Set((film.genres || []).map(nameKey));
  const decade = (year) => (Number.isFinite(Number(year)) && String(year).length >= 4 ? Math.floor(Number(year) / 10) : null);
  const filmDecade = decade(film.year);
  const sharesGenre = (entry) => (entry.genres || []).some((genre) => genres.has(nameKey(genre)));
  const sharesDecade = (entry) => filmDecade !== null && decade(entry.year) === filmDecade;
  const alike = [];
  for (const test of [(e) => sharesGenre(e) && sharesDecade(e), sharesGenre, sharesDecade]) {
    for (const entry of library) {
      if (alike.length >= caps.alike) break;
      if (!used.has(entry) && test(entry)) alike.push(take(entry));
    }
  }
  return { byDirector, byLead, alike };
}

const filmLine = (entry) => `${entry.title}${entry.year ? ` (${entry.year})` : ''}: ${entry.score}${entry.rank ? `, ${entry.rank}` : ''}`;

/** The taste lines, or '' when the library says nothing about this film. */
export function tasteLines ({ byDirector = [], byLead = [], alike = [] } = {}, libraryCount = 0) {
  const lines = [];
  const grouped = (list) => {
    const people = [...new Set(list.map((entry) => entry.person))];
    return people.map((person) => `${person}: ${list.filter((entry) => entry.person === person).map(filmLine).join('; ')}`);
  };
  if (byDirector.length) lines.push(`Other films by the director that I have rated:\n${grouped(byDirector).join('\n')}`);
  if (byLead.length) lines.push(`Films with its leads that I have rated:\n${grouped(byLead).join('\n')}`);
  if (alike.length) lines.push(`Some of my favourites of the same kind or era:\n${alike.map(filmLine).join('\n')}`);
  if (!lines.length) return '';
  const scale = `scores out of 10${libraryCount ? `, ranks out of the ${libraryCount.toLocaleString('en-US')} films I have rated` : ''}`;
  return `What I thought of nearby films (${scale}):\n\n${lines.join('\n\n')}`;
}

export function buildPreviewPrompt ({ title, year = '', directors = [], leads = [], genres = [], taste = null, libraryCount = 0 } = {}) {
  const film = `${title}${year ? ` (${year})` : ''}${directors.length ? `, directed by ${directors.join(' and ')}` : ''}`;
  const about = [
    leads.length ? `It stars ${leads.join(', ')}.` : '',
    genres.length ? `TMDB calls it ${genres.join(', ').toLowerCase()}.` : ''
  ].filter(Boolean).join(' ');
  const known = taste ? tasteLines(taste, libraryCount) : '';
  return [
    `I am thinking about watching ${film}. I have not seen it yet.${about ? ` ${about}` : ''}`,
    'No spoilers past the setup: nothing about how it ends, its twists, or anything the trailer keeps back. If something matters to your answer and would spoil it, say there is something there without saying what.',
    known,
    'First, search the web and gather what critics and ordinary viewers said about it: what they praised, what they found hard going, the arguments people have about it, and how its reputation has moved since it came out.',
    known
      ? 'Then tell me honestly, from my own scores above, whether this is for me. Point to the films in my list it is most like and least like, and do not just tell me it is great. If my scores say I will probably bounce off it, say so.'
      : 'Then tell me honestly whether it sounds like it is for me, and ask me a question or two about what I like if you need to.',
    'If I go, what should I watch for? A few things to notice that would make it a better watch, still without spoilers.',
    'Keep your turns short, a few sentences, because I may be talking to you out loud. Talk with me like a friend who loves movies and has done the reading, and keep it fun.'
  ].filter(Boolean).join('\n\n');
}
