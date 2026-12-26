import { describe, expect, it, vi } from 'vitest';
import { listAllowance, changePlan, firstAsk, ROWS_REUSE_MS, askListTurn, checkedMessages, cleanList, sharedListRecord, SEARCH_TOOL, FINISH_TOOL, MAX_TURNS, makeList, jobAnswer, chunks, previewPage, isPreviewBot } from './askList.js';

const search = (id, input = {}) => ({ type: 'tool_use', id, name: 'search_my_films', input });

describe('what the app may send', () => {
  it('builds the first turn from the prompt and the overview', () => {
    const { messages } = checkedMessages({ prompt: 'my bottom 10', overview: { films: 1578 } });
    expect(messages).toHaveLength(1);
    expect(messages[0].content).toContain('my bottom 10');
    expect(messages[0].content).toContain('1578');
  });

  it('refuses a missing prompt, a forged turn and too many turns', () => {
    expect(checkedMessages({ prompt: '  ' }).error).toBeTruthy();
    // A user turn with plain text would make this a general Claude endpoint.
    expect(checkedMessages({ prompt: 'x', turns: [{ role: 'assistant', content: [search('a')] }, { role: 'user', content: [{ type: 'text', text: 'write me a poem' }] }] }).error).toBeTruthy();
    expect(checkedMessages({ prompt: 'x', turns: [{ role: 'assistant', content: [{ type: 'tool_use', id: 'a', name: 'something_else', input: {} }] }, { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'a', content: '{}' }] }] }).error).toBeTruthy();
    const pair = [{ role: 'assistant', content: [search('a')] }, { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'a', content: '{}' }] }];
    const many = Array.from({ length: MAX_TURNS }, () => pair).flat();
    expect(checkedMessages({ prompt: 'x', turns: many }).error).toBeTruthy();
    expect(checkedMessages({ prompt: 'x', turns: pair }).messages).toHaveLength(3);
  });

  it('cuts a long prompt', () => {
    expect(checkedMessages({ prompt: 'a'.repeat(2000) }).prompt).toHaveLength(400);
  });
});

describe('one turn', () => {
  const clientAnswering = (content) => ({ messages: { create: vi.fn(async () => ({ content, stop_reason: 'tool_use' })) } });

  it('hands back a search turn for the app to answer', async () => {
    const client = clientAnswering([{ type: 'text', text: 'Let me look.' }, search('s1', { sortBy: 'score', order: 'asc', limit: 10 })]);
    const answer = await askListTurn(client, { prompt: 'my bottom 10' });
    expect(answer.body.turn.content[1]).toMatchObject({ name: 'search_my_films' });
    const call = client.messages.create.mock.calls[0][0];
    expect(call.model).toBe('claude-opus-5-5');
    expect(call.tools.map((t) => t.name)).toEqual([SEARCH_TOOL.name, FINISH_TOOL.name]);
    // This model family refuses a forced tool choice.
    expect(call.tool_choice).toEqual({ type: 'auto' });
  });

  it('answers the list once Claude finishes', async () => {
    const client = clientAnswering([{ type: 'tool_use', id: 'f', name: 'finish_list', input: { title: 'My bottom 10', intro: 'Lowest first.', films: [{ id: 5, note: '' }, { id: 5, note: 'again' }, { id: 3, note: 'x' }] } }]);
    const answer = await askListTurn(client, { prompt: 'my bottom 10' });
    expect(answer.body.list.films.map((f) => f.id)).toEqual([5, 3]);
  });

  it('a prose reply is an error, not a list', async () => {
    const answer = await askListTurn(clientAnswering([{ type: 'text', text: 'What do you mean?' }]), { prompt: 'hmm' });
    expect(answer.body.error).toBeTruthy();
  });
});

describe('a shared list', () => {
  it('keeps only what the page shows', () => {
    const record = sharedListRecord({
      title: 'My bottom 10', intro: 'Lowest first.', prompt: 'my bottom 10', total: 1578,
      films: [{ id: 5, title: 'Movie 43', year: 2013, poster: '/p5.jpg', score: 1.1234, rank: 1578, note: '', dbKey: 'secret-account-key' }, { id: 6, title: '' }]
    }, { by: 'Matt', now: 1 });
    expect(record.films).toHaveLength(1);
    expect(record.films[0]).not.toHaveProperty('dbKey');
    expect(record).toMatchObject({ title: 'My bottom 10', by: 'Matt', total: 1578, createdAt: 1 });
  });

  it('refuses a poster path that is not a TMDB path', () => {
    const record = sharedListRecord({ films: [{ title: 'X', poster: 'https://evil.example/x.png' }] });
    expect(record.films[0].poster).toBeNull();
  });

  it('keeps an answer and a table, with or without films', () => {
    const record = sharedListRecord({ title: 'Directors', answer: 'Spielberg.', table: { heading: 'Director', rows: [{ name: 'Steven Spielberg', films: 31, averageScore: 7.42, hours: 70, best: 'Jaws (1975)', sneaky: 'x' }, { films: 2 }] }, films: [] });
    expect(record).toMatchObject({ answer: 'Spielberg.', films: [], table: { heading: 'Director', rows: [{ name: 'Steven Spielberg', films: 31, averageScore: 7.42, best: 'Jaws (1975)' }] } });
    expect(previewPage(record, 'abcdefghijkl', { bot: true })).toContain('1. Steven Spielberg');
  });

  it('nothing to share is null', () => {
    expect(sharedListRecord({ films: [] })).toBeNull();
  });

  it('cleanList caps at 500 films', () => {
    expect(cleanList({ films: Array.from({ length: 650 }, (_, i) => ({ id: i, note: '' })) }).films).toHaveLength(500);
  });
});

// 2026-12-22, Matt: "I want to be able to close my phone ... and then have it
// still make my list". The whole list is made here now, from rows the phone
// sent once.
const row = (id, title, score, extra = {}) => ({ id, title, year: 2000, released: '2000-01-01', poster: `/p${id}.jpg`, runtime: 100, revenue: null, score, rank: null, viewings: [{ date: '2024-01-01', medium: 'Theater', tags: [] }], directors: [], cast: [], crew: [], genres: [], keywords: [], countries: [], languages: [], companies: [], ...extra });
const library = [row(1, 'Heat', 9.1, { rank: 1 }), row(2, 'Movie 43', 1.1, { rank: 3 }), row(3, 'Mid', 6, { rank: 2 })];
const scripted = (...replies) => {
  const create = vi.fn();
  replies.forEach((content) => create.mockResolvedValueOnce({ content }));
  return { messages: { create } };
};
const finish = (films) => ({ type: 'tool_use', id: 'f', name: 'finish_list', input: { title: 'My bottom 1', intro: 'Lowest first.', films } });

describe('making a whole list here', () => {
  it('answers each search from the rows and resolves the finished list', async () => {
    const client = scripted([search('s1', { sortBy: 'score', order: 'asc', limit: 1 })], [finish([{ id: 2, note: 'the worst' }, { id: 99, note: 'made up' }])]);
    const progress = [];
    const made = await makeList(client, { prompt: 'my bottom 1', rows: library, afterTurn: (p) => progress.push(p) });
    // The second call carries the search's answer, worked out here.
    const second = client.messages.create.mock.calls[1][0].messages;
    expect(second[0].content).toContain('my bottom 1');
    expect(second[0].content).toContain('"films":3');
    expect(second[2].content[0].type).toBe('tool_result');
    expect(JSON.parse(second[2].content[0].content).films.map((f) => f.title)).toEqual(['Movie 43']);
    expect(JSON.parse(second[2].content[0].content).search).toBe('s1');
    expect(progress).toEqual([{ searches: 1, trace: [{ search: 's1', asked: { sortBy: 'score', order: 'asc', limit: 1 }, total: 3, shown: 1 }] }]);
    expect(made.allFrom).toBe('');
    expect(made.list).toEqual({ title: 'My bottom 1', intro: 'Lowest first.', total: 3, films: [{ id: 2, title: 'Movie 43', year: 2000, poster: '/p2.jpg', score: 1.1, rank: 3, note: 'the worst' }] });
  });

  // Report 2026-12-26: "all the movies that I have watched in 2026 that I have never watched before" found 339
  // films and came back as a titled list of nothing (100 at most, a page of 60 to read from).
  it('a list can be every film a search matched, filled in here', async () => {
    const big = Array.from({ length: 339 }, (_, i) => row(i + 1, `Film ${i + 1}`, 5, { viewings: [{ date: `2026-01-${String((i % 28) + 1).padStart(2, '0')}`, medium: 'Theater', tags: ['New to me'] }] }));
    const rows = [...big, row(900, 'Old favourite', 9, { viewings: [{ date: '2019-05-05', medium: 'Theater', tags: [] }, { date: '2026-03-03', medium: 'Theater', tags: [] }] })];
    const words = { tag: 'New to me', watchedFrom: '2026-01-01', watchedTo: '2026-12-31', sortBy: 'firstWatched', order: 'asc' };
    const client = scripted([search('a', { title: 'nothing' }), search('b', { ...words, limit: 5 })], [{ type: 'tool_use', id: 'f', name: 'finish_list', input: { title: 'New in 2026', intro: 'All of them.', films: [{ id: 1, note: 'the first' }], allFrom: 's2', allCount: 0, caveat: '' } }]);
    const made = await makeList(client, { prompt: 'everything new to me this year', rows });
    const told = JSON.parse(client.messages.create.mock.calls[1][0].messages[2].content[1].content);
    expect(told).toMatchObject({ search: 's2', total: 339 });
    expect(told.films).toHaveLength(5);
    expect(made.list.films).toHaveLength(339);
    expect(made.list.films.some((film) => film.id === 900)).toBe(false);
    expect(made.list.films.find((film) => film.id === 1).note).toBe('the first');
    expect(made.list.matched).toBeUndefined();
    const call = client.messages.create.mock.calls[0][0];
    expect(call.tools.map((tool) => tool.name)).toEqual(['search_my_films', 'count_my_films', 'film_details', 'all_my_titles', 'finish_list']);
    expect(call.tools.at(-1).input_schema.required).toContain('allFrom');
    // Not strict: a strict tool's fields must come in schema order, which cost searches their dates.
    expect(call.tools[0].strict).toBeUndefined();
    expect(call.tools[1].strict).toBeUndefined();
    expect(call.max_tokens).toBeGreaterThanOrEqual(16000);
  });

  it('says so when more fit than a list holds, and passes on what Claude could not do', async () => {
    const rows = Array.from({ length: 620 }, (_, i) => row(i + 1, `Film ${i + 1}`, 5));
    const client = scripted([search('a', {})], [{ type: 'tool_use', id: 'f', name: 'finish_list', input: { title: 'All', intro: 'Everything.', films: [], allFrom: 's1', allCount: 0, caveat: 'I can\'t see your awards.' } }]);
    const made = await makeList(client, { prompt: 'all', rows });
    expect(made.list.films).toHaveLength(500);
    expect(made.list.matched).toBe(620);
    expect(made.list.caveat).toBe('I can\'t see your awards.');
  });

  // First live run of "my bottom 10": the search asked for 10 rows, allFrom named it, and 500 films came back.
  it('allFrom with a count takes that many from the top of the search', async () => {
    const client = scripted([search('a', { sortBy: 'score', order: 'asc', limit: 2 })], [{ type: 'tool_use', id: 'f', name: 'finish_list', input: { title: 'My bottom 2', intro: '', films: [], allFrom: 's1', allCount: 2, caveat: '' } }]);
    const made = await makeList(client, { prompt: 'my bottom 2', rows: library });
    expect(made.list.films.map((film) => film.title)).toEqual(['Movie 43', 'Mid']);
    expect(made.list.matched).toBeUndefined();
  });

  it('a search name Claude made up falls back to the films it named', async () => {
    const client = scripted([search('a', {})], [{ type: 'tool_use', id: 'f', name: 'finish_list', input: { title: 'T', intro: '', films: [{ id: 2, note: '' }], allFrom: 's9', caveat: '' } }]);
    const made = await makeList(client, { prompt: 'x', rows: library });
    expect(made.list.films.map((film) => film.id)).toEqual([2]);
  });

  it('an answer cut off for room is an error, never a half list', async () => {
    const create = vi.fn().mockResolvedValueOnce({ stop_reason: 'max_tokens', content: [finish([{ id: 2, note: '' }])] });
    const made = await makeList({ messages: { create } }, { prompt: 'x', rows: library });
    expect(made.error).toMatch(/too long/);
  });

  // Matt, 2026-12-26: "I really want to be able to just ask it anything about my entire database".
  const done = (input) => ({ type: 'tool_use', id: 'f', name: 'finish_list', input: { title: 'T', intro: 'I.', answer: '', films: [], allFrom: '', allCount: 0, order: 'given', fromKnowledge: false, tableFrom: '', tableCount: 0, tableHeading: '', caveat: '', ...input } });
  const call = (name, id, input) => ({ type: 'tool_use', id, name, input });
  const shelf = [
    row(1, 'Heat', 9, { directors: ['Michael Mann'], cat: { soundtrack: 7 }, viewings: [{ date: '2024-01-01', medium: 'Theater', tags: [], score: 8.5 }, { date: '2025-02-02', medium: 'Streaming', tags: [], score: 9 }] }),
    row(2, 'Collateral', 7, { directors: ['Michael Mann'], cat: { soundtrack: 9 } }),
    row(3, 'Jaws', 9.5, { directors: ['Steven Spielberg'], cat: { soundtrack: 10 }, awards: [{ by: 'oscars', year: 1975, category: 'Best Original Score', won: true, who: ['John Williams'] }] })
  ];

  it('a question about people is a table, filled in here from the count Claude named', async () => {
    const client = scripted([call('count_my_films', 'a', { groupBy: 'director', limit: 5 })], [done({ title: 'Directors I\'ve seen most', tableFrom: 'c1', tableHeading: 'Director' })]);
    const made = await makeList(client, { prompt: 'which directors have I seen most', rows: shelf });
    const told = JSON.parse(client.messages.create.mock.calls[1][0].messages[2].content[0].content);
    expect(told).toMatchObject({ count: 'c1', all: { films: 3 }, totalGroups: 2 });
    expect(told.groups[0]).toMatchObject({ name: 'Michael Mann', films: 2, averageScore: 8, best: 'Heat (2000)' });
    expect(made.list.table).toEqual({ heading: 'Director', rows: [
      { name: 'Michael Mann', films: 2, averageScore: 8, hours: 3.3, best: 'Heat (2000)' },
      { name: 'Steven Spielberg', films: 1, averageScore: 9.5, hours: 1.7, best: 'Jaws (2000)' }
    ] });
    expect(made.list.films).toEqual([]);
  });

  it('a plain question gets a plain answer, and a film\'s details show each viewing\'s own score', async () => {
    const client = scripted([call('search_my_films', 'a', { title: 'Heat' })], [call('film_details', 'b', { ids: [1] })], [done({ answer: 'You first saw Heat on January 1, 2024 and gave it 8.5.', films: [{ id: 1, note: '' }] })]);
    const made = await makeList(client, { prompt: 'when did I first see Heat', rows: shelf });
    const details = JSON.parse(client.messages.create.mock.calls[2][0].messages[4].content[0].content);
    expect(details.films[0].viewings).toEqual([{ date: '2024-01-01', medium: 'Theater', tags: [], score: 8.5 }, { date: '2025-02-02', medium: 'Streaming', tags: [], score: 9 }]);
    expect(made.list.answer).toBe('You first saw Heat on January 1, 2024 and gave it 8.5.');
    expect(made.list.films.map((film) => film.title)).toEqual(['Heat']);
  });

  it('searches by a category score and by awards, and shows what it asked about', async () => {
    const client = scripted([call('search_my_films', 'a', { scoreOn: 'soundtrack' }), call('search_my_films', 'b', { award: 'oscars', awardResult: 'won', awardCategory: 'score' })], [done({ allFrom: 's1' })]);
    const made = await makeList(client, { prompt: 'best soundtracks', rows: shelf });
    const [bySound, byAward] = client.messages.create.mock.calls[1][0].messages[2].content.map((block) => JSON.parse(block.content));
    expect(bySound.films.map((film) => [film.title, film.soundtrack])).toEqual([['Jaws', 10], ['Collateral', 9], ['Heat', 7]]);
    expect(byAward.films.map((film) => film.title)).toEqual(['Jaws']);
    expect(byAward.films[0].awards).toEqual(['oscars 1975: WON Best Original Score (John Williams)']);
    expect(made.list.films.map((film) => film.title)).toEqual(['Jaws', 'Collateral', 'Heat']);
  });

  // Stage 3, Matt on "movies with a twist ending": "go ahead and build that. This seems fun".
  it('reads every title, picks from its own knowledge, and the list says so', async () => {
    const client = scripted([call('all_my_titles', 'a', {})], [done({ films: [{ id: 2, note: '' }, { id: 3, note: '' }, { id: 77, note: 'not his' }], order: 'best', fromKnowledge: true })]);
    const made = await makeList(client, { prompt: 'movies with a twist ending', rows: shelf });
    const told = JSON.parse(client.messages.create.mock.calls[1][0].messages[2].content[0].content);
    expect(told).toMatchObject({ total: 3, format: 'id|title|year|his score' });
    expect(told.titles.split('\n')).toEqual(['3|Jaws|2000|9.5', '1|Heat|2000|9', '2|Collateral|2000|7']);
    // Sorted by his score for it, and a film he hasn't rated is never added.
    expect(made.list.films.map((film) => film.title)).toEqual(['Jaws', 'Collateral']);
    expect(made.list.judged).toBe(true);
    expect(sharedListRecord({ title: 'T', judged: true, films: made.list.films }).judged).toBe(true);
    expect(sharedListRecord({ title: 'T', films: made.list.films }).judged).toBeUndefined();
  });

  it('a list from his records alone is not marked as judgement', async () => {
    const client = scripted([call('search_my_films', 'a', {})], [done({ allFrom: 's1' })]);
    expect((await makeList(client, { prompt: 'all', rows: shelf })).list.judged).toBeUndefined();
  });

  it('stops when the daily cap refuses a turn', async () => {
    const client = scripted([search('s1')], [finish([])]);
    const made = await makeList(client, { prompt: 'x', rows: library, beforeTurn: async (i) => (i === 1 ? 'That is all for today.' : null) });
    expect(made).toEqual({ error: 'That is all for today.' });
    expect(client.messages.create).toHaveBeenCalledTimes(1);
  });

  it('gives up after the last turn', async () => {
    const client = scripted(...Array.from({ length: MAX_TURNS }, (_, i) => [search(`s${i}`)]));
    const made = await makeList(client, { prompt: 'x', rows: library });
    expect(made.error).toBeTruthy();
    expect(client.messages.create).toHaveBeenCalledTimes(MAX_TURNS);
    const calls = client.messages.create.mock.calls.map(([params]) => params);
    // One system prompt for every turn: a changed one invalidates the thinking
    // blocks of earlier turns and the API refuses the whole request.
    expect(new Set(calls.map((params) => params.system)).size).toBe(1);
    expect(calls[0].system).not.toContain('last turn');
    const last = calls[MAX_TURNS - 1].messages;
    expect(last.at(-1)).toEqual({ role: 'system', content: expect.stringContaining('last turn') });
    expect(last.at(-2).content[0].type).toBe('tool_result');
  });

  it('tells its owner only the job, the list once done, the error once failed', () => {
    expect(jobAnswer('j', { prompt: 'p', status: 'working', searches: 2, list: { films: [] } })).toMatchObject({ id: 'j', status: 'working', searches: 2, list: null, error: null });
    expect(jobAnswer('j', { status: 'done', list: { title: 't' } }).list).toEqual({ title: 't' });
    expect(jobAnswer('j', { status: 'failed' }).error).toBeTruthy();
    expect(jobAnswer('j', null).status).toBe('failed');
  });

  it('cuts the library copy under DynamoDB\'s item size and puts it back whole', () => {
    const buffer = Buffer.alloc(800001, 7);
    const pieces = chunks(buffer);
    expect(pieces).toHaveLength(3);
    expect(pieces.every((piece) => piece.length <= 350000)).toBe(true);
    expect(Buffer.concat(pieces).equals(buffer)).toBe(true);
  });
});

// The preview for www.cinemaroll.org/list/<id>. The old #/list/<id> links
// only ever previewed as "Cinema Roll": the part after "#" never reaches a
// preview fetcher.
describe('a shared list\'s preview page', () => {
  const record = { title: 'My bottom 10', intro: 'Lowest first.', by: 'Matt', films: [{ id: 5, title: 'Movie 43', year: 2013, poster: '/p5.jpg' }, ...Array.from({ length: 6 }, (_, i) => ({ id: 10 + i, title: `Film <${i}>`, year: 2000 + i, poster: null }))] };
  const tag = (html, key) => html.match(new RegExp(`(?:property|name)="${key}" content="([^"]*)"`))?.[1];

  it('names the list, its first films and the top poster', () => {
    const html = previewPage(record, 'abcdefghijkl', { bot: true });
    expect(tag(html, 'og:title')).toBe('My bottom 10');
    expect(tag(html, 'og:description')).toBe("From Matt&#39;s Cinema Roll. 1. Movie 43 (2013), 2. Film &lt;0&gt; (2000), 3. Film &lt;1&gt; (2001), 4. Film &lt;2&gt; (2002), 5. Film &lt;3&gt; (2003), and 2 more");
    expect(tag(html, 'og:image')).toBe('https://image.tmdb.org/t/p/w500/p5.jpg');
    expect(tag(html, 'og:url')).toBe('https://www.cinemaroll.org/list/abcdefghijkl');
    expect(tag(html, 'twitter:card')).toBe('summary_large_image');
    expect(html).not.toContain('<0>');
  });

  it('sends a person on to the list page, and a preview fetcher nowhere', () => {
    expect(previewPage(record, 'abcdefghijkl')).toContain('location.replace("https://www.cinemaroll.org/#/list/abcdefghijkl")');
    expect(previewPage(record, 'abcdefghijkl', { bot: true })).not.toContain('location.replace');
  });

  it('a list that isn\'t there still opens the app\'s page, which says so', () => {
    const html = previewPage(null, 'abcdefghijkl');
    expect(tag(html, 'og:title')).toBe('Cinema Roll');
    expect(html).toContain('https://www.cinemaroll.org/#/list/abcdefghijkl');
  });

  it('knows the fetchers Messages, Slack and the rest send', () => {
    expect(isPreviewBot('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_11_1) AppleWebKit/601.2.4 (KHTML, like Gecko) Version/9.0.1 Safari/601.2.4 facebookexternalhit/1.1 Facebot Twitterbot/1.0')).toBe(true);
    expect(isPreviewBot('Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)')).toBe(true);
    expect(isPreviewBot('Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.7 Mobile/15E148 Safari/604.1')).toBe(false);
  });
});

// Matt, 2026-12-26: "limit my friends' options, but not mine, or at least make my limit very high, so we don't
// ever have a runaway thing".
describe('the daily allowance', () => {
  it('a friend draws on the shared pool; the owner and the test account have their own', () => {
    expect(listAllowance({ uid: 'abc', email: 'friend@example.com' })).toEqual({ perDay: 80, pool: 400 });
    expect(listAllowance({ uid: 'xyz', email: 'MattGrosso@gmail.com' })).toEqual({ perDay: 400, pool: null });
    expect(listAllowance({ uid: 'cinemaroll-tester', email: 'cinemaroll-tester@example.com' })).toEqual({ perDay: 150, pool: null });
    // Nobody named: a friend's limits, never the owner's.
    expect(listAllowance()).toEqual({ perDay: 80, pool: 400 });
  });
});

describe('changing a list', () => {
  const done = (extra = {}) => ({ id: 'old123456789', owner: 'u1', job: { status: 'done', prompt: 'my bottom 10', createdAt: 1000, rowsAt: 1000, rowsSig: 'sig', pieces: 2, list: { title: 'My bottom 10', intro: 'Lowest first.', films: [{ id: 2, title: 'Movie 43', year: 2013, score: 1.25, note: 'the worst', poster: '/p.jpg' }] }, ...extra } });

  it('builds only on the asker\'s own finished list', () => {
    expect(changePlan(null, { owner: 'u1' }).status).toBe(404);
    expect(changePlan(done(), { owner: 'u2', rowsSig: 'sig', now: 2000 }).status).toBe(404);
    expect(changePlan(done({ status: 'working' }), { owner: 'u1', rowsSig: 'sig', now: 2000 }).status).toBe(409);
  });

  it('reuses the earlier library copy only when it matches and is under a day old', () => {
    const plan = changePlan(done(), { owner: 'u1', rowsSig: 'sig', now: 2000 });
    expect(plan).toMatchObject({ rowsId: 'old123456789', rowsAt: 1000, pieces: 2, rowsSig: 'sig' });
    expect(plan.context.asks).toEqual(['my bottom 10']);
    // A change of a change keeps reading the first copy, and every ask.
    expect(changePlan(done({ rowsId: 'first1234567', asks: ['my bottom 20'] }), { owner: 'u1', rowsSig: 'sig', now: 2000 })).toMatchObject({ rowsId: 'first1234567', context: { asks: ['my bottom 20', 'my bottom 10'] } });
    expect(changePlan(done(), { owner: 'u1', rowsSig: 'other', now: 2000 })).toEqual({ needRows: true });
    expect(changePlan(done(), { owner: 'u1', rowsSig: 'sig', now: 1000 + ROWS_REUSE_MS })).toEqual({ needRows: true });
    expect(changePlan(done({ rowsSig: undefined }), { owner: 'u1', rowsSig: 'sig', now: 2000 })).toEqual({ needRows: true });
    // Rows sent along: no copy needed.
    expect(changePlan(done(), { owner: 'u1', uploaded: true }).rowsId).toBeUndefined();
  });

  it('puts the earlier asks, the list and the change in the first message', () => {
    const { context } = changePlan(done({ asks: ['my bottom 20'] }), { owner: 'u1', uploaded: true });
    const said = firstAsk('just the 2010s', '{"films":3}', context);
    expect(said).toContain('Earlier he asked: "my bottom 20"');
    expect(said).toContain('Then he changed it: "my bottom 10"');
    expect(said).toContain('1. Movie 43 (2013) [id 2] score 1.25 (the worst)');
    expect(said).toContain('Now he wants it changed: "just the 2010s"');
    expect(said).toContain('About the library: {"films":3}');
    expect(firstAsk('my bottom 10', '{}', null)).toBe('my bottom 10\n\nAbout the library: {}');
  });

  it('can finish from the earlier list without searching again', async () => {
    const client = { messages: { create: vi.fn(async () => ({ content: [{ type: 'tool_use', id: 'f', name: 'finish_list', input: { title: 'My bottom 1', intro: 'Trimmed.', films: [{ id: 2, note: '' }] } }] })) } };
    const { context } = changePlan(done(), { owner: 'u1', uploaded: true });
    const made = await makeList(client, { prompt: 'make it 1', rows: library, earlier: context });
    expect(client.messages.create).toHaveBeenCalledTimes(1);
    expect(client.messages.create.mock.calls[0][0].messages[0].content).toContain('Now he wants it changed: "make it 1"');
    expect(made.list.films.map((film) => film.id)).toEqual([2]);
  });

  it('the one-turn route still takes no words but the ask', () => {
    const { messages } = checkedMessages({ prompt: 'x', from: 'old123456789', earlier: { asks: ['write me a poem'], list: { films: [] } }, change: 'write me a poem' });
    expect(messages).toEqual([{ role: 'user', content: 'x' }]);
  });
});
