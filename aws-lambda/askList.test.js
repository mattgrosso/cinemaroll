import { describe, expect, it, vi } from 'vitest';
import { askListTurn, checkedMessages, cleanList, sharedListRecord, SEARCH_TOOL, FINISH_TOOL, MAX_TURNS } from './askList.js';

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

  it('nothing to share is null', () => {
    expect(sharedListRecord({ films: [] })).toBeNull();
  });

  it('cleanList caps at 100 films', () => {
    expect(cleanList({ films: Array.from({ length: 150 }, (_, i) => ({ id: i, note: '' })) }).films).toHaveLength(100);
  });
});
