// "Ask Claude for a list" (report 2026-12-21: "somebody's asking about my
// bottom 10 … it'd be great if there was a way for me to just voice ask for
// something and then be given that list to share"). Matt: "I want Claude to
// generate a list based on what I said, and it should be anything that I say
// from my movies".
//
// Claude gets two tools: it SEARCHES the films and FINISHES with the list.
// Since 2026-12-22 the whole list is made here, in the background (Matt: "I
// want to be able to close my phone ... and then have it still make my
// list"): POST /list-start takes the ask and one gzipped copy of the
// library's rows, a job runs every turn (makeList, searches answered by
// askListSearch.js, the twin of the phone's code), and a notification says
// when it's ready. Before that, the app ran the searches itself, one
// /list-ask call per turn, and leaving the app stopped the list; /list-ask
// stays for an app still open on that version.
// A finished list is saved by /list-share under a random id (never the
// account key, which is built from the email) and read by anyone with the
// link at GET /shared-list/<id>; GET /list/<id> is the preview page a
// shared link's plain address answers.
//
// Pure where it can be: the handler wiring lives in claude-ai.js.

const search = require('./askListSearch');

const MODEL = 'claude-opus-5-5';
const MAX_TURNS = 10;
// What a request may carry. A turn's tool result is at most 60 rows of short
// text; anything bigger is someone using this as a general Claude endpoint.
const MAX_PROMPT = 400;
const MAX_BODY_CHARS = 120000;
// A list's longest (was 100 until 2026-12-26, when "everything I saw for the first time this year", 339
// films, came back as a titled list of nothing). Claude names at most ~100 by hand; a longer list is
// "every film that search matched" (finish_list's allFrom), filled in here.
const MAX_FILMS = 500;
const MAX_BY_HAND = 150;

const SEARCH_TOOL = {
  name: 'search_my_films',
  description: 'Search the films he has rated. Every filter is optional and they combine (AND). Returns the search\'s name ("s1", "s2"...), the total that matched, and a page of matching rows, sorted. Each row: id, title, year, score (his score out of 10), rank (1 is his favourite), directors, genres, runtime, times watched, last watched, first watched when that is another day, mediums and tags of his viewings. Call it as often as you need.',
  // NOT strict (2026-12-26): a strict tool's fields must be written in the schema's order, so a search that
  // began with "tag" could no longer add the watched dates listed before it. Matt's "new to me in 2026" ask
  // spent nine searches on the tag alone that way, and the Dec 24 try ran out of turns. cleanSearch
  // (askListSearch.js) checks what arrives instead.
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
      firstWatch: { type: 'boolean', description: 'true: watchedFrom, watchedTo, medium and tag must fit the FIRST time he ever watched the film. "Films I saw for the first time in 2026" is firstWatch true with 2026\'s dates.' },
      minScore: { type: 'number' },
      maxScore: { type: 'number' },
      minRuntime: { type: 'integer', description: 'Minutes.' },
      maxRuntime: { type: 'integer' },
      minWatches: { type: 'integer', description: 'Seen at least this many times.' },
      sortBy: { type: 'string', enum: ['score', 'watched', 'firstWatched', 'released', 'title', 'watches', 'runtime', 'revenue'], description: 'Default score (best first).' },
      order: { type: 'string', enum: ['desc', 'asc'], description: 'asc gives worst, oldest, shortest first.' },
      limit: { type: 'integer', description: 'Rows in the page. Default 25, at most 100.' },
      offset: { type: 'integer', description: 'Skip this many rows, to read the next page of the same search.' }
    },
    required: []
  }
};

// --- What a job's Claude can ask (2026-12-26, Matt: "I really want to be able to just ask it anything about
// my entire database"). The one-turn route keeps the plain tools above; a job gets these.
const MORE_FILTERS = {
  scoreOn: { type: 'string', enum: ['total', ...search.CATEGORIES], description: 'Which of his scores minScore, maxScore and sortBy "score" mean: his total (default) or one category he rates every film on (0 to 10; stickiness 0 to 5). "Best soundtracks" is scoreOn soundtrack.' },
  maxWatches: { type: 'integer', description: 'Seen at most this many times.' },
  rescored: { type: 'string', enum: ['higher', 'lower', 'any'], description: 'Films he has scored on more than one viewing, where the latest score is higher (or lower) than the first. Rows then show firstScore, latestScore and scoreChange; sortBy scoreChange puts the biggest rise first.' },
  award: { type: 'string', enum: ['any', ...search.AWARD_GIVERS], description: 'Films with an award from this giver. "mine" is the awards HE gives each year (the overview says what he calls them). The award fields all describe the SAME award.' },
  awardResult: { type: 'string', enum: ['any', 'won', 'nominated'], description: 'nominated means nominated and did not win.' },
  awardCategory: { type: 'string', description: 'Words from the category, e.g. "picture", "actress", "score".' },
  awardPerson: { type: 'string', description: 'The person the award names.' },
  awardYear: { type: 'integer', description: 'The awards year (the films\' year).' },
  setIn: { type: 'string', description: 'A place the story is set, e.g. "Paris", "New York City".' },
  filmedIn: { type: 'string', description: 'A place it was shot.' },
  storyYearFrom: { type: 'integer', description: 'The story takes place in or after this year.' },
  storyYearTo: { type: 'integer' },
  minBudget: { type: 'integer', description: 'US dollars.' },
  maxBudget: { type: 'integer' },
  minRevenue: { type: 'integer', description: 'Worldwide box office, US dollars.' },
  maxRevenue: { type: 'integer' }
};
const { sortBy: PLAIN_SORT, order: PLAIN_ORDER, limit: PLAIN_LIMIT, offset: PLAIN_OFFSET, ...FILTERS } = { ...SEARCH_TOOL.input_schema.properties, ...MORE_FILTERS };

const JOB_SEARCH_TOOL = {
  name: SEARCH_TOOL.name,
  description: `${SEARCH_TOOL.description} When a search asks about a category score, awards, places, story years or money, each row also shows that.`,
  input_schema: {
    type: 'object',
    additionalProperties: false,
    properties: { ...FILTERS, sortBy: { type: 'string', enum: [...PLAIN_SORT.enum, 'budget', 'awards', 'scoreChange'], description: 'Default score (best first; the scoreOn category when set). awards: most matching awards first. scoreChange: biggest rise between first and latest viewing first.' }, order: PLAIN_ORDER, limit: PLAIN_LIMIT, offset: PLAIN_OFFSET },
    required: []
  }
};

const COUNT_TOOL = {
  name: 'count_my_films',
  description: 'Count and measure his films, for questions about numbers or about people and things rather than films ("which directors have I seen most", "how many films did I watch each year", "my average score by decade", "how many hours of horror have I watched"). Takes the same filters as search_my_films. Returns the count\'s name ("c1", "c2"...), `all` (films, viewings, average score, hours with each film once, hoursCountingEveryViewing, and best film of everything that fits), and with groupBy the groups, each with its name, films, average score, hours and best film. The viewing kinds (watchYear, watchMonth, watchMonthOfYear, watchWeekday, medium, tag) also give viewings, counting each time he watched.',
  input_schema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      ...FILTERS,
      groupBy: { type: 'string', enum: search.GROUPS, description: 'What to group by. cast is actors; awardCategory, awardPerson, awardYear and awardGiver group the awards that fit the award filters; timesWatched and scoreBand group films by how often seen and by score.' },
      minFilms: { type: 'integer', description: 'Leave out groups with fewer films than this ("directors I have seen at least 5 films by, by average score").' },
      sortBy: { type: 'string', enum: ['films', 'viewings', 'averageScore', 'hours', 'name'], description: 'Default: most films (or viewings) first; dates in order.' },
      order: PLAIN_ORDER,
      limit: { type: 'integer', description: 'Groups in the page. Default 20, at most 100.' },
      offset: { type: 'integer' }
    },
    required: []
  }
};

const DETAILS_TOOL = {
  name: 'film_details',
  description: 'Everything he has on up to eight films, by id: every viewing with its date, medium, tags, the score he gave that time and each category score, the cast and crew, genres, keywords, places, story years, money and awards. For questions about one film or a few ("when did I first see Jaws and what did I give it each time").',
  input_schema: { type: 'object', additionalProperties: false, properties: { ids: { type: 'array', items: { type: 'integer' }, description: 'Film ids from search rows, at most eight.' } }, required: ['ids'] }
};

// Stage 3 (2026-12-26; Matt on "movies with a twist ending": "go ahead and build that. This seems fun"): Claude may
// read every title and choose among HIS films from what it knows about films, when his records can't answer. It
// still never adds a film he hasn't rated, and the page says the choice was Claude's judgement (list.judged).
const TITLES_TOOL = {
  name: 'all_my_titles',
  description: 'Every film he has rated that fits the filters (the same filters as search_my_films; none gives the whole library), as short lines "id|title|year|his score", best first. For asks his records cannot answer but your own knowledge of films can ("movies with a twist ending", "films where the dog dies", "something cozy to rewatch"): read the titles and pick the ones you are confident fit. Narrow it with filters when the ask allows (a decade, a genre).',
  input_schema: { type: 'object', additionalProperties: false, properties: { ...FILTERS, offset: { type: 'integer', description: 'Skip this many, when the reply said there are more.' } }, required: [] }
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

// The finish tool a job gets: the same, plus allFrom, which only the server can fill in.
const JOB_FINISH_TOOL = {
  name: FINISH_TOOL.name,
  description: 'Hand over the finished answer: a list of films, a table of people or things with numbers, a plain answer to a question, or any of them together. Call it once, last.',
  strict: true,
  input_schema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      title: { type: 'string', description: 'The title, under 60 characters, e.g. "My bottom 10", "Directors I\'ve seen most".' },
      intro: { type: 'string', description: 'One plain sentence under 30 words saying what this is and how it is ordered.' },
      answer: { type: 'string', description: 'When he asked a QUESTION ("how many...", "which year...", "when did I first see..."), the answer itself in plain sentences, under 80 words, numbers from the tool results only. Empty for a plain list.' },
      films: FINISH_TOOL.input_schema.properties.films,
      allFrom: { type: 'string', description: 'The name of one of your searches ("s3") when the list is that search\'s films in its order: they are filled in for you, however many, so `films` holds only the few that get a note (or none). Empty string when you are naming the films yourself or there is no film list.' },
      allCount: { type: 'integer', description: 'With allFrom: how many films to take from the top of that search. 0 takes every film it matched ("all my horror films"); 10 takes its first ten ("my bottom 10"). 0 when allFrom is empty.' },
      order: { type: 'string', enum: ['given', 'best', 'worst', 'newest', 'oldest'], description: 'For films you named yourself: given keeps your order; best or worst sorts them by his score for you; newest or oldest by release year. Ignored with allFrom.' },
      fromKnowledge: { type: 'boolean', description: 'true when you chose or left out films using your own knowledge of films (all_my_titles, or judging search rows by what you know of them) and not only his records. The page then tells him so.' },
      tableFrom: { type: 'string', description: 'The name of one of your counts ("c2") when the answer is its groups as a ranked table (directors, years, genres, actors...), in that count\'s order. Empty string for no table.' },
      tableCount: { type: 'integer', description: 'With tableFrom: how many groups to show from the top. 0 shows all of them (up to 100).' },
      tableHeading: { type: 'string', description: 'With tableFrom: what the groups are, one or two words, e.g. "Director", "Year", "Actor". Else empty.' },
      caveat: { type: 'string', description: 'Empty when this is what he asked for. Otherwise one or two plain sentences, to him, saying what you could not do and why, or what this leaves out (shown on his page, not on the shared one).' }
    },
    required: ['title', 'intro', 'answer', 'films', 'allFrom', 'allCount', 'order', 'fromKnowledge', 'tableFrom', 'tableCount', 'tableHeading', 'caveat']
  }
};

const JOB_RULES = `
- A list of everything that fits ("all the films I saw this year", "every horror film I own") or of more than ${MAX_BY_HAND} films: make ONE search whose filters and sort are the list, then finish with allFrom set to that search's name and allCount 0. (allFrom with a count also works for a plain ranked list, "my bottom 10": allCount 10.) You never need to read every row or page through them, and you cannot name more than ${MAX_BY_HAND} films yourself. Up to ${MAX_FILMS} films are filled in; say so in the intro if the search matched more.
- Use offset only when you really must read past the first page to choose.
- When his tags include one for a first-time watch (like "New to me"), "never seen before", "new to me" or "first time" means a viewing carrying that tag, not the date of his first logged viewing: he saw many films before he kept this log. Without such a tag, use firstWatch.
- Questions about numbers, or about people and things rather than films, go to count_my_films: never count rows yourself, and never work out an average or a total by hand. A ranking of people or things ("directors I've seen most", "my best years") is a table: finish with tableFrom. A single fact ("how many films did I see in 2024?") is an answer: say it in answer, and add the films or table behind it when that helps.
- Questions about one film or a few (when he saw it, what he gave it each time, who was in it) go to film_details, answered in answer with the film in films.
- His score for a film is its total; scoreOn switches a search or a count to one of the categories he scores (love, overall, story, direction, imagery, performance, soundtrack, stickiness).
- When his records can answer, use them: they are his and they are exact. When they can't (the ask is about what happens in a film, its style, tone, reputation, anything no field holds, or a keyword search is clearly patchy), use all_my_titles and choose from what you know about films. Then: include only films you are confident fit, and leave out ones you don't know well (recent releases especially) rather than guess; never state a fact about a film in a note unless you are sure of it; set fromKnowledge true; and say in the intro that this is your reading of his films, and in caveat if you probably missed some. A keyword search and your own reading can be combined. This never lets you add a film he hasn't rated.
- "About the library" lists what this copy carries under "has". Be honest about limits: if the ask needs something that isn't there (has says no awards, say; or it needs something no tool offers, like streaming services, critics' ratings or films he hasn't logged), never fake it or guess. Give the closest honest answer and say in caveat what it is missing, or, if nothing useful can be made, finish empty and say why in caveat and what he could ask instead.`;

const system = (today, job = false) => `You ${job ? 'answer questions and make lists' : 'make lists'} from one person's own film library in Cinema Roll, an app where he rates every film he watches. He asks in plain words, often by voice ("my bottom 10", "every Paul Newman film best to worst", "what I saw in theaters this year"${job ? ', "which directors have I seen most", "how many films did I watch in 2024"' : ''}). Today is ${today}.

${job ? 'Use search_my_films, count_my_films and film_details, as many calls as it takes' : 'Find the films with search_my_films, as many searches as it takes'}, then call finish_list once. Never answer in prose and never ask what he meant: if the ask is loose, choose the reading a friend would expect and say it in the intro.

- Only films ${job ? 'that came back from a tool' : 'that came back from a search'} (or, when he is changing a list, films already on it), by their id. Never add a film ${job ? 'that is not in his library' : 'from memory'}.
- When he is changing a list you made, keep everything he didn't ask to change (its order, its length, its notes) and search only for what the change needs.
- "Best", "favourite", "top" means his score, highest first; "worst", "bottom", "least favourite" means lowest first. Keep the number he asked for; with no number, use 10, or all of them for a small set (up to ${MAX_BY_HAND}).
- A list ordered by something else (date, runtime) says so in the intro.
- The page already shows each film's title, year and score, so a note never repeats them. A note says something else from the rows (seen five times, first watched in a theater, his favourite of the director's) or is left empty; most notes on a plain ranked list are empty. No exclamation marks.
- The title is his, in the first person when natural ("My bottom 10").${job ? JOB_RULES : ''}`;

const LAST_TURN_NOTE = { role: 'system', content: 'This is your last turn: call finish_list now with what you have.' };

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
 * One model turn over `messages`. Answers { turn } (the model's content, to
 * be answered with search results), { list } once it has finished, or
 * { error }.
 */
async function modelTurn (client, messages, { lastTurn = false, now = Date.now(), job = false } = {}) {
  const message = await client.messages.create({
    model: MODEL,
    max_tokens: job ? 16000 : 6000,
    // The system prompt must be the same on every turn: Opus binds its thinking
    // blocks to it, and a changed one 400s with "Invalid `signature` in `thinking`
    // block" (Sentry, 2026-12-25). The last-turn note goes in as a
    // mid-conversation system message after the search results instead.
    system: system(todayIn(now), job),
    tools: job ? [JOB_SEARCH_TOOL, COUNT_TOOL, DETAILS_TOOL, TITLES_TOOL, JOB_FINISH_TOOL] : [SEARCH_TOOL, FINISH_TOOL],
    // Forced tool choice is refused by this model family; the prompt names the tools and `strict` keeps the shape.
    tool_choice: { type: 'auto' },
    messages: lastTurn && messages.length > 1 ? [...messages, LAST_TURN_NOTE] : messages
  });
  const content = (message.content || []).filter((block) => ['text', 'tool_use', 'thinking', 'redacted_thinking'].includes(block?.type));
  // Out of room mid-answer: a half-written list must never pass for a finished one.
  if (message.stop_reason === 'max_tokens') return { error: 'That list was too long to write out. Try asking for fewer films.' };
  const finish = content.find((block) => block.type === 'tool_use' && block.name === FINISH_TOOL.name);
  if (finish) return { list: cleanList(finish.input), ...tableAsked(finish.input), order: typeof finish.input?.order === 'string' ? finish.input.order : 'given', judged: finish.input?.fromKnowledge === true, answer: typeof finish.input?.answer === 'string' ? finish.input.answer.trim().slice(0, 700) : '', allCount: Number.isInteger(finish.input?.allCount) && finish.input.allCount > 0 ? finish.input.allCount : 0, caveat: typeof finish.input?.caveat === 'string' ? finish.input.caveat.trim().slice(0, 400) : '', allFrom: typeof finish.input?.allFrom === 'string' ? finish.input.allFrom.trim() : '' };
  const asks = job ? [SEARCH_TOOL.name, COUNT_TOOL.name, DETAILS_TOOL.name, TITLES_TOOL.name] : [SEARCH_TOOL.name];
  const searches = content.filter((block) => block.type === 'tool_use' && asks.includes(block.name));
  if (!searches.length || lastTurn) return { error: 'No list came back. Try asking another way.' };
  return { turn: { role: 'assistant', content } };
}

/**
 * One model turn for an app that runs the searches itself (POST /list-ask,
 * the way lists were made before 2026-12-22; kept for an app still open on
 * the old version). Answers { turn } or { list }.
 */
async function askListTurn (client, body, { now = Date.now() } = {}) {
  const checked = checkedMessages(body);
  if (checked.error) return { status: 400, body: { error: checked.error } };
  const lastTurn = checked.messages.length >= MAX_TURNS * 2 - 1;
  return { status: 200, body: await modelTurn(client, checked.messages, { lastTurn, now }) };
}

/**
 * A whole list, made here (since 2026-12-22, Matt: "I want to be able to
 * close my phone ... and then have it still make my list"). `rows` are the
 * library's rows the phone sent once (cleaned by cleanRows); every search
 * Claude asks for is answered from them by the same code the phone used.
 * `beforeTurn(i)` may refuse a turn with a message (the daily cap);
 * `afterTurn({ searches })` hears progress. Answers { list } (resolved
 * against the rows: titles, posters, scores) or { error }.
 */
async function makeList (client, { prompt, rows, earlier = null, now = Date.now(), beforeTurn = async () => null, afterTurn = async () => {} }) {
  const ask = String(prompt || '').trim().slice(0, MAX_PROMPT);
  if (!ask) return { error: 'No prompt' };
  const overview = JSON.stringify(search.libraryOverview(rows)).slice(0, 4000);
  const messages = [{ role: 'user', content: firstAsk(ask, overview, earlier) }];
  let searches = 0;
  const asked = new Map(); // "s3" → that search's words, for a list that is all of it
  const trace = []; // every search and how many it found, kept on the job for troubleshooting (ask-list-try prints it)
  for (let i = 0; i < MAX_TURNS; i++) {
    const refused = await beforeTurn(i);
    if (refused) return { error: refused };
    const answer = await modelTurn(client, messages, { lastTurn: i === MAX_TURNS - 1, now, job: true });
    if (answer.list) {
      const whole = /^s\d+$/.test(answer.allFrom) ? asked.get(answer.allFrom) : null;
      const resolved = whole ? search.resolveAll(rows, whole, answer.list, Math.min(answer.allCount || MAX_FILMS, MAX_FILMS)) : search.resolveList(rows, answer.list);
      const counted = /^c\d+$/.test(answer.tableFrom) ? asked.get(answer.tableFrom) : null;
      const table = counted ? tableFrom(rows, counted, answer) : null;
      return {
        allFrom: whole ? answer.allFrom : '',
        list: {
          title: resolved.title,
          intro: resolved.intro,
          total: rows.length,
          ...(answer.answer ? { answer: answer.answer } : {}),
          ...(table ? { table } : {}),
          ...(whole && !answer.allCount && resolved.matched > resolved.films.length ? { matched: resolved.matched } : {}),
          ...(answer.caveat ? { caveat: answer.caveat } : {}),
          ...(answer.judged ? { judged: true } : {}),
          films: (whole ? resolved.films : search.sortPicked(resolved.films, answer.order)).map(({ id, title, year, poster, score, rank, note }) => ({ id, title, year, poster, score, rank, note }))
        }
      };
    }
    if (answer.error) return { error: answer.error };
    const results = answerNamed(rows, answer.turn, asked, trace);
    searches += results.content.length;
    messages.push(answer.turn, results);
    await afterTurn({ searches, trace });
  }
  return { error: 'That took too many tries. Try asking more simply.' };
}

/**
 * A turn's calls answered. Searches are named "s1", "s2"... and counts "c1", "c2"..., so finish_list can
 * say "all of s3" or "the table is c2" and the films or groups are filled in here, never copied out by Claude.
 */
function answerNamed (rows, turn, asked, trace = null) {
  const next = (letter) => `${letter}${[...asked.keys()].filter((name) => name.startsWith(letter)).length + 1}`;
  return {
    role: 'user',
    content: (turn?.content || []).filter((block) => block.type === 'tool_use').map((block) => {
      const said = block.input || {};
      const reply = (content) => ({ type: 'tool_result', tool_use_id: block.id, content: JSON.stringify(content) });
      if (block.name === TITLES_TOOL.name) {
        const found = search.titleLines(rows, said);
        if (trace) trace.push({ titles: found.total, asked: said });
        return reply(found);
      }
      if (block.name === DETAILS_TOOL.name) {
        const found = search.filmDetails(rows, said.ids);
        if (trace) trace.push({ details: found.films.map((film) => film.title) });
        return reply(found);
      }
      const { limit, offset, ...words } = said;
      if (block.name === COUNT_TOOL.name) {
        const name = next('c');
        const found = search.countFilms(rows, said);
        asked.set(name, words);
        if (trace) trace.push({ count: name, asked: said, total: found.all.films, groups: found.totalGroups ?? null, top: (found.groups || []).slice(0, 3).map((group) => `${group.name} ${group.viewings ?? group.films}`) });
        return reply({ count: name, ...found });
      }
      const name = next('s');
      const found = search.searchFilms(rows, said);
      asked.set(name, words);
      if (trace) trace.push({ search: name, asked: said, total: found.total, shown: found.films.length });
      return reply({ search: name, ...found });
    })
  };
}

const tableAsked = (input) => ({
  tableFrom: typeof input?.tableFrom === 'string' ? input.tableFrom.trim() : '',
  tableCount: Number.isInteger(input?.tableCount) && input.tableCount > 0 ? input.tableCount : 0,
  tableHeading: typeof input?.tableHeading === 'string' ? input.tableHeading.trim().slice(0, 30) : ''
});

/** A count's groups as the table the page shows: worked out again here, so every number is the library's. */
function tableFrom (rows, words, { tableCount = 0, tableHeading = '' } = {}) {
  const { q, groups } = search.allGroups(rows, words);
  if (!groups || !groups.length) return null;
  const shown = groups.slice(0, Math.min(tableCount || search.MAX_GROUP_ROWS, search.MAX_GROUP_ROWS));
  return {
    heading: tableHeading || 'Name',
    ...(search.CATEGORIES.includes(q.scoreOn) ? { scoreOn: q.scoreOn } : {}),
    ...(groups.length > shown.length && !tableCount ? { matched: groups.length } : {}),
    rows: shown.map(({ name, films, viewings, averageScore, hours, best }) => ({ name, films, ...(viewings != null ? { viewings } : {}), averageScore, hours, best: best || '' }))
  };
}

// --- Changing a list (2026-12-22) -------------------------------------------
// "Change this list" under a finished list: the change goes to /list-start
// with the job it builds on (`from`). The new job starts with the earlier asks
// and the finished list in its FIRST message, so Opus usually needs only a
// search or two. This is the only way extra words from the person reach the
// model, and only through a job: /list-ask's checkedMessages still allows no
// user text after the ask.
const MAX_ASKS = 6;
// A day's library copy, less an hour so a job started late still finds it.
const ROWS_REUSE_MS = 23 * 3600 * 1000;

const listLine = (film, i) => `${i + 1}. ${film.title}${film.year ? ` (${film.year})` : ''} [id ${film.id}]${Number.isFinite(film.score) ? ` score ${film.score}` : ''}${film.note ? ` (${film.note})` : ''}`;

/** The first message: the ask, or the earlier asks, the list they made and the change. */
function firstAsk (ask, overview, earlier) {
  const about = `\n\nAbout the library: ${overview}`;
  if (!earlier?.list) return `${ask}${about}`;
  const asks = (earlier.asks || []).slice(-MAX_ASKS);
  const list = earlier.list;
  return [
    asks.length ? `Earlier he asked: "${asks[0]}"` : 'Earlier you made him a list.',
    ...asks.slice(1).map((said) => `Then he changed it: "${said}"`),
    '',
    'The list you made last time:',
    `Title: ${list.title || 'My list'}`,
    list.intro ? `Intro: ${list.intro}` : null,
    ...(list.films || []).map(listLine),
    (list.films || []).length ? null : '(It had no films.)',
    '',
    `Now he wants it changed: "${ask}"`,
    'Make the changed list with finish_list.'
  ].filter((line) => line !== null).join('\n') + about;
}

/**
 * Whether a change can build on `earlier` (the job record it names) and where
 * its library copy comes from. `rowsSig` is the phone's fingerprint of its
 * rows now; when it matches the earlier job's and that copy is under a day
 * old, the copy is reused and nothing is uploaded again. Answers { error,
 * status } (not this person's, not finished), { needRows: true } (send the
 * rows), or { context, rowsId, rowsAt, pieces, rowsSig }.
 */
function changePlan (earlier, { owner, rowsSig = '', uploaded = false, now = Date.now() } = {}) {
  if (!earlier || earlier.owner !== owner) return { status: 404, error: 'No such list' };
  const job = earlier.job || {};
  if (job.status !== 'done' || !job.list) return { status: 409, error: 'That list isn\'t finished yet.' };
  const context = {
    asks: [...(Array.isArray(job.asks) ? job.asks : []), job.prompt].filter((said) => typeof said === 'string' && said).slice(-MAX_ASKS).map((said) => said.slice(0, MAX_PROMPT)),
    list: {
      title: text(job.list.title, 80) || 'My list',
      intro: text(job.list.intro, 300),
      films: (Array.isArray(job.list.films) ? job.list.films : []).slice(0, MAX_FILMS).map((film) => ({ id: num(film?.id), title: text(film?.title, 200), year: num(film?.year), score: num(film?.score), note: text(film?.note, 160) })).filter((film) => film.id !== null)
    },
    fromTitle: text(job.list.title, 80) || 'My list'
  };
  if (uploaded) return { context };
  const rowsAt = Number(job.rowsAt || job.createdAt) || 0;
  const fresh = now - rowsAt < ROWS_REUSE_MS;
  if (!rowsSig || job.rowsSig !== rowsSig || !fresh) return { needRows: true };
  return { context, rowsId: job.rowsId || earlier.id, rowsAt, pieces: job.pieces || 1, rowsSig };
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
  // Since 2026-12-26 an answer can be a table of people or things, or a plain answer, with or without films.
  const rows = (Array.isArray(body?.table?.rows) ? body.table.rows : []).slice(0, 100).map((group) => ({
    name: text(group?.name, 120),
    films: num(group?.films),
    ...(group?.viewings !== undefined && group?.viewings !== null && num(group.viewings) !== null ? { viewings: num(group.viewings) } : {}),
    averageScore: group?.averageScore === null || group?.averageScore === undefined ? null : num(group.averageScore),
    best: text(group?.best, 200)
  })).filter((group) => group.name && group.films !== null);
  const table = rows.length ? { heading: text(body.table.heading, 30) || 'Name', ...(text(body.table.scoreOn, 20) ? { scoreOn: text(body.table.scoreOn, 20) } : {}), rows } : null;
  const answer = text(body?.answer, 700);
  if (!films.length && !table && !answer) return null;
  const judged = body?.judged === true;
  return {
    title: text(body?.title, 80) || 'My list',
    intro: text(body?.intro, 300),
    ...(answer ? { answer } : {}),
    ...(table ? { table } : {}),
    ...(judged ? { judged } : {}),
    prompt: text(body?.prompt, MAX_PROMPT),
    by: text(by, 60),
    total: num(body?.total),
    createdAt: now,
    films
  };
}

// --- The daily allowance (2026-12-26) ----------------------------------------
// Every turn is a paid Opus call on Matt's key, and anyone signed in can ask.
// Matt: "limit my friends' options, but not mine, or at least make my limit
// very high, so we don't ever have a runaway thing that just spends down my
// whole Claude usage, but doesn't limit me most of the time." So: a friend
// gets 80 turns a day (an ask is 2 or 3, a hard one up to MAX_TURNS) out of a
// pool of 400 for all friends together; the owner gets 400 of his own, a
// ceiling a runaway loop would hit and he never should; the test account
// (scripts/ask-list-try.mjs) gets 150 of its own. Neither of those two draws
// on the friends' pool: a morning of testing once used a quarter of it.
const OWNER_EMAIL = 'mattgrosso@gmail.com';
const TESTER_UID = 'cinemaroll-tester';
const ALLOWANCE = { friend: 80, friendsTogether: 400, owner: 400, tester: 150 };

/** { perDay, pool }: this person's turns a day, and whether they also count against the friends' pool. */
function listAllowance ({ uid = '', email = '' } = {}) {
  if (uid === TESTER_UID) return { perDay: ALLOWANCE.tester, pool: null };
  if (email && email.toLowerCase() === OWNER_EMAIL) return { perDay: ALLOWANCE.owner, pool: null };
  return { perDay: ALLOWANCE.friend, pool: ALLOWANCE.friendsTogether };
}

// --- Jobs and the preview page ---------------------------------------------

/** What GET-ing a job tells its owner. */
function jobAnswer (id, record) {
  return {
    id,
    prompt: record?.prompt || '',
    status: ['queued', 'working', 'done', 'failed'].includes(record?.status) ? record.status : 'failed',
    searches: Number(record?.searches) || 0,
    createdAt: Number(record?.createdAt) || null,
    asks: Array.isArray(record?.asks) ? record.asks : [],
    trace: Array.isArray(record?.trace) ? record.trace.slice(0, 80) : [],
    from: record?.from ? { id: record.from, title: record.fromTitle || '' } : null,
    list: record?.status === 'done' ? record.list || null : null,
    error: record?.status === 'failed' ? record.error || 'Something went wrong making the list. Try again.' : null
  };
}

/** A buffer in pieces under DynamoDB's 400 KB an item. */
function chunks (buffer, size = 350000) {
  const out = [];
  for (let at = 0; at < buffer.length; at += size) out.push(buffer.subarray(at, at + size));
  return out.length ? out : [buffer];
}

const SITE = 'https://www.cinemaroll.org';
const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const filmLine = (film, i) => `${i + 1}. ${film.title}${film.year ? ` (${film.year})` : ''}`;

/**
 * The page a shared list's plain link answers (www.cinemaroll.org/list/<id>,
 * which CloudFront sends here). Messages, Slack and the rest read a link's
 * preview from the page's tags and never run the app, and the part of an
 * address after "#" never reaches them, so the old #/list/<id> links could
 * only ever preview as "Cinema Roll". This page names the list, its first
 * films and the top film's poster, and sends a person on to the list page.
 * `record` null is a list that isn't there; the app's page says so. A
 * preview fetcher (`bot`, isPreviewBot) gets no redirect, so one that runs
 * scripts still reads this page's tags rather than the app's bare ones.
 */
function previewPage (record, id, { bot = false } = {}) {
  const app = `${SITE}/#/list/${encodeURIComponent(id)}`;
  const films = Array.isArray(record?.films) ? record.films : [];
  const title = record ? record.title || 'My list' : 'Cinema Roll';
  const groups = Array.isArray(record?.table?.rows) ? record.table.rows : [];
  // A table's first names stand in when there are no films; a plain answer is the description itself.
  const first = films.length ? films.slice(0, 5).map(filmLine).join(', ') : groups.length ? groups.slice(0, 5).map((group, i) => `${i + 1}. ${group.name}`).join(', ') : record?.answer || '';
  const more = films.length > 5 ? `, and ${films.length - 5} more` : !films.length && groups.length > 5 ? `, and ${groups.length - 5} more` : '';
  const from = record?.by ? `From ${record.by}'s Cinema Roll. ` : record ? 'From a Cinema Roll library. ' : '';
  const description = record ? `${from}${first}${more}` : 'A list made with Cinema Roll.';
  const posterFilm = films.find((film) => film.poster);
  const image = posterFilm ? `https://image.tmdb.org/t/p/w500${posterFilm.poster}` : `${SITE}/icon.png`;
  const meta = [
    ['og:type', 'website'],
    ['og:site_name', 'Cinema Roll'],
    ['og:title', title],
    ['og:description', description],
    ['og:url', `${SITE}/list/${encodeURIComponent(id)}`],
    ['og:image', image],
    ['twitter:card', posterFilm ? 'summary_large_image' : 'summary'],
    ['twitter:title', title],
    ['twitter:description', description],
    ['twitter:image', image]
  ].map(([key, value]) => `<meta ${key.startsWith('og:') ? 'property' : 'name'}="${key}" content="${escapeHtml(value)}">`).join('\n');
  const items = films.map((film, i) => `<li>${escapeHtml(filmLine(film, i).replace(/^\d+\. /, ''))}</li>`).join('');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(record ? `${title} · Cinema Roll` : 'Cinema Roll')}</title>
<meta name="description" content="${escapeHtml(description)}">
${meta}
<link rel="canonical" href="${escapeHtml(`${SITE}/list/${encodeURIComponent(id)}`)}">
<style>body{background:#111;color:#eee;font-family:-apple-system,system-ui,sans-serif;margin:0 auto;max-width:640px;padding:1rem}a{color:#9cf}</style>
${bot ? '' : `<script>location.replace(${JSON.stringify(app).replace(/</g, '\\u003c')});</script>\n`}</head>
<body>
<h1>${escapeHtml(title)}</h1>
${record?.intro ? `<p>${escapeHtml(record.intro)}</p>` : ''}
${record?.answer ? `<p>${escapeHtml(record.answer)}</p>` : ''}
${groups.length ? `<ol>${groups.map((group) => `<li>${escapeHtml(group.name)}</li>`).join('')}</ol>` : ''}
${items ? `<ol>${items}</ol>` : ''}
<p><a href="${escapeHtml(app)}">Open ${record ? 'the list' : 'Cinema Roll'}</a></p>
</body>
</html>
`;
}

// iMessage's fetcher calls itself "facebookexternalhit ... Twitterbot".
const isPreviewBot = (userAgent) => /facebookexternalhit|facebot|twitterbot|slackbot|slack-imgproxy|discordbot|whatsapp|telegrambot|linkedinbot|skypeuripreview|applebot|embedly|pinterest|redditbot|mastodon|googlebot|bingbot/i.test(String(userAgent || ''));

module.exports = { TITLES_TOOL, listAllowance, ALLOWANCE, JOB_FINISH_TOOL, JOB_SEARCH_TOOL, COUNT_TOOL, DETAILS_TOOL, tableFrom, MAX_BY_HAND, answerNamed, MODEL, MAX_TURNS, ROWS_REUSE_MS, firstAsk, changePlan, MAX_FILMS, MAX_PROMPT, SEARCH_TOOL, FINISH_TOOL, checkedMessages, modelTurn, askListTurn, makeList, cleanList, sharedListRecord, todayIn, jobAnswer, chunks, previewPage, isPreviewBot };
