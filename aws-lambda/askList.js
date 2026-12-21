// "Ask Claude for a list" (report 2026-12-21: "somebody's asking about my
// bottom 10 … it'd be great if there was a way for me to just voice ask for
// something and then be given that list to share"). Matt: "I want Claude to
// generate a list based on what I said, and it should be anything that I say
// from my movies".
//
// The library never leaves the phone in bulk. Claude gets two tools: it
// SEARCHES the films (the app runs the search on the device and sends back
// the rows) and FINISHES with the list. Each /list-ask call is one model turn,
// so no call nears API Gateway's 30 seconds; the app loops, at most MAX_TURNS.
// A finished list is saved by /list-share under a random id (never the
// account key, which is built from the email) and read by anyone with the
// link at GET /shared-list/<id>.
//
// Pure where it can be: the handler wiring lives in claude-ai.js.

const MODEL = 'claude-opus-5-5';
const MAX_TURNS = 8;
// What a request may carry. A turn's tool result is at most 60 rows of short
// text; anything bigger is someone using this as a general Claude endpoint.
const MAX_PROMPT = 400;
const MAX_BODY_CHARS = 120000;
const MAX_FILMS = 100;

const SEARCH_TOOL = {
  name: 'search_my_films',
  description: 'Search the films he has rated. Every filter is optional and they combine (AND). Returns matching rows, sorted, with the total that matched. Each row: id, title, year, score (his score out of 10), rank (1 is his favourite), directors, genres, runtime, times watched, last watched, mediums and tags of his viewings. Call it as often as you need.',
  strict: true,
  input_schema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      title: { type: 'string', description: 'Words from the title.' },
      person: { type: 'string', description: 'Someone who worked on the film (actor, director, writer, composer, any crew).' },
      role: { type: 'string', enum: ['any', 'cast', 'director', 'writer', 'composer', 'cinematographer', 'editor', 'producer'], description: 'What `person` did. Default any.' },
      genre: { type: 'string' },
      keyword: { type: 'string', description: 'A subject or theme keyword, e.g. "heist", "time travel", "christmas".' },
      country: { type: 'string', description: 'Production country.' },
      language: { type: 'string' },
      company: { type: 'string', description: 'Production company or releaser, e.g. "A24", "Janus Films".' },
      releaseYearFrom: { type: 'integer' },
      releaseYearTo: { type: 'integer' },
      watchedFrom: { type: 'string', description: 'Watched on or after this day, YYYY-MM-DD.' },
      watchedTo: { type: 'string', description: 'Watched on or before this day, YYYY-MM-DD.' },
      medium: { type: 'string', description: 'How it was watched, e.g. "Theater".' },
      tag: { type: 'string', description: 'A tag he put on a viewing.' },
      minScore: { type: 'number' },
      maxScore: { type: 'number' },
      minRuntime: { type: 'integer', description: 'Minutes.' },
      maxRuntime: { type: 'integer' },
      minWatches: { type: 'integer', description: 'Seen at least this many times.' },
      sortBy: { type: 'string', enum: ['score', 'watched', 'firstWatched', 'released', 'title', 'watches', 'runtime', 'revenue'], description: 'Default score (best first).' },
      order: { type: 'string', enum: ['desc', 'asc'], description: 'asc gives worst, oldest, shortest first.' },
      limit: { type: 'integer', description: 'Default 25, at most 60.' }
    },
    required: []
  }
};

const FINISH_TOOL = {
  name: 'finish_list',
  description: 'Hand over the finished list. Call it once, last.',
  strict: true,
  input_schema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      title: { type: 'string', description: 'The list\'s title, under 60 characters, e.g. "My bottom 10".' },
      intro: { type: 'string', description: 'One plain sentence under 30 words saying what the list is and how it is ordered.' },
      films: {
        type: 'array',
        description: 'The films in the list\'s order. Ids only from search results.',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            id: { type: 'integer', description: 'The film\'s id from a search row.' },
            note: { type: 'string', description: 'Under 15 words, why it is here, from the rows only. Empty when the order says it all.' }
          },
          required: ['id', 'note']
        }
      }
    },
    required: ['title', 'intro', 'films']
  }
};

const system = (today) => `You make lists from one person's own film library in Cinema Roll, an app where he rates every film he watches. He asks in plain words, often by voice ("my bottom 10", "every Paul Newman film best to worst", "what I saw in theaters this year"). Today is ${today}.

Find the films with search_my_films, as many searches as it takes, then call finish_list once. Never answer in prose and never ask what he meant: if the ask is loose, choose the reading a friend would expect and say it in the intro.

- Only films that came back from a search, by their id. Never add a film from memory.
- "Best", "favourite", "top" means his score, highest first; "worst", "bottom", "least favourite" means lowest first. Keep the number he asked for; with no number, use 10, or all of them for a small set (up to ${MAX_FILMS}).
- A list ordered by something else (date, runtime) says so in the intro.
- The page already shows each film's title, year and score, so a note never repeats them. A note says something else from the rows (seen five times, first watched in a theater, his favourite of the director's) or is left empty; most notes on a plain ranked list are empty. No exclamation marks.
- The title is his, in the first person when natural ("My bottom 10").`;

/** Today as Matt's calendar day. */
const todayIn = (now = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now));

/**
 * The conversation the app sent, checked. The first turn is the ask (built
 * here from `prompt` and `overview`); after that the app may only send back
 * what the model said and the tool results for it. Returns { messages } or
 * { error }.
 */
function checkedMessages (body) {
  const prompt = String(body?.prompt || '').trim().slice(0, MAX_PROMPT);
  if (!prompt) return { error: 'No prompt' };
  const overview = body?.overview && typeof body.overview === 'object' ? JSON.stringify(body.overview).slice(0, 4000) : '';
  const later = Array.isArray(body?.turns) ? body.turns : [];
  if (later.length > (MAX_TURNS - 1) * 2) return { error: 'Too many turns' };
  if (JSON.stringify(later).length > MAX_BODY_CHARS) return { error: 'Too much' };
  for (let i = 0; i < later.length; i++) {
    const turn = later[i];
    const role = i % 2 === 0 ? 'assistant' : 'user';
    if (!turn || turn.role !== role || !Array.isArray(turn.content)) return { error: 'Bad turn' };
    const allowed = role === 'assistant' ? ['text', 'tool_use', 'thinking', 'redacted_thinking'] : ['tool_result'];
    if (turn.content.some((block) => !block || !allowed.includes(block.type))) return { error: 'Bad turn' };
    if (role === 'assistant' && turn.content.some((block) => block.type === 'tool_use' && block.name !== SEARCH_TOOL.name)) return { error: 'Bad turn' };
  }
  if (later.length && later.length % 2 !== 0) return { error: 'Bad turn' };
  const first = { role: 'user', content: `${prompt}${overview ? `\n\nAbout the library: ${overview}` : ''}` };
  return { messages: [first, ...later], prompt };
}

/**
 * One model turn. Answers { turn } (the model's content, to send back with
 * the search results) or { list } once it has finished.
 */
async function askListTurn (client, body, { now = Date.now() } = {}) {
  const checked = checkedMessages(body);
  if (checked.error) return { status: 400, body: { error: checked.error } };
  const lastTurn = checked.messages.length >= MAX_TURNS * 2 - 1;
  const message = await client.messages.create({
    model: MODEL,
    max_tokens: 6000,
    system: system(todayIn(now)) + (lastTurn ? '\n\nThis is your last turn: call finish_list now with what you have.' : ''),
    tools: [SEARCH_TOOL, FINISH_TOOL],
    // Forced tool choice is refused by this model family; the prompt names the tools and `strict` keeps the shape.
    tool_choice: { type: 'auto' },
    messages: checked.messages
  });
  const content = (message.content || []).filter((block) => ['text', 'tool_use', 'thinking', 'redacted_thinking'].includes(block?.type));
  const finish = content.find((block) => block.type === 'tool_use' && block.name === FINISH_TOOL.name);
  if (finish) return { status: 200, body: { list: cleanList(finish.input) } };
  const searches = content.filter((block) => block.type === 'tool_use' && block.name === SEARCH_TOOL.name);
  if (!searches.length || lastTurn) return { status: 200, body: { error: 'No list came back. Try asking another way.' } };
  return { status: 200, body: { turn: { role: 'assistant', content } } };
}

/** The finished list, bounded. Films are checked against the library by the app. */
function cleanList (input) {
  const seen = new Set();
  const films = (Array.isArray(input?.films) ? input.films : [])
    .filter((film) => Number.isInteger(film?.id) && !seen.has(film.id) && seen.add(film.id))
    .slice(0, MAX_FILMS)
    .map((film) => ({ id: film.id, note: String(film.note || '').slice(0, 160) }));
  return {
    title: String(input?.title || 'My list').slice(0, 80),
    intro: String(input?.intro || '').slice(0, 300),
    films
  };
}

const text = (value, max) => (typeof value === 'string' ? value.slice(0, max) : '');
const num = (value) => (Number.isFinite(Number(value)) ? Number(value) : null);

/**
 * What a shared list keeps: no account key, no email, only what the page
 * shows. Null when there is nothing to share.
 */
function sharedListRecord (body, { by = '', now = Date.now() } = {}) {
  const films = (Array.isArray(body?.films) ? body.films : []).slice(0, MAX_FILMS).map((film) => ({
    id: num(film?.id),
    title: text(film?.title, 200),
    year: num(film?.year),
    poster: /^\/[\w.-]+$/.test(film?.poster || '') ? film.poster : null,
    score: num(film?.score),
    rank: num(film?.rank),
    note: text(film?.note, 160)
  })).filter((film) => film.title);
  if (!films.length) return null;
  return {
    title: text(body?.title, 80) || 'My list',
    intro: text(body?.intro, 300),
    prompt: text(body?.prompt, MAX_PROMPT),
    by: text(by, 60),
    total: num(body?.total),
    createdAt: now,
    films
  };
}

module.exports = { MODEL, MAX_TURNS, MAX_FILMS, SEARCH_TOOL, FINISH_TOOL, checkedMessages, askListTurn, cleanList, sharedListRecord, todayIn };
