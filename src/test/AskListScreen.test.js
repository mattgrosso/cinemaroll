// The Ask screen drives Claude's turns: each search Claude asks for is
// answered from the library on the device and sent back, until a list comes.
// Sharing is its own tap, and only then is anything saved.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { reactive } from 'vue';

const postToAi = vi.fn();
vi.mock('@/utils/aiRequest.js', () => ({
  postToAi: (...args) => postToAi(...args),
  describeAiFailure: () => ({ expected: true, reason: 'test' })
}));
vi.mock('@/assets/javascript/GetRating.js', () => ({
  getRating: (entry) => ({ calculatedTotal: entry.score })
}));
vi.mock('@/assets/javascript/usageEvents.js', () => ({ trackWhenOnline: vi.fn() }));

import AskList from '@/components/AskList.vue';

const films = [
  { dbKey: 'a', score: 9.5, movie: { id: 1, title: 'Heat', release_date: '1995-12-15', runtime: 170, poster_path: '/h.jpg' }, ratings: [{ date: '2024-05-15' }] },
  { dbKey: 'b', score: 1.25, movie: { id: 2, title: 'Movie 43', release_date: '2013-01-25', runtime: 94, poster_path: '/m.jpg' }, ratings: [{ date: '2024-05-15' }] }
];

const mountScreen = (query = { q: 'my bottom 1' }) => mount(AskList, {
  global: {
    mocks: {
      $route: { query },
      $store: {
        state: reactive({ dbLoaded: true, settings: { includeShorts: true } }),
        getters: { allMoviesAsArray: films, overallRankByDbKey: new Map([['a', 1], ['b', 2]]) }
      }
    },
    stubs: { BackLink: true, RouterLink: { template: '<a><slot/></a>', props: ['to'] } }
  }
});

describe('Ask Claude for a list', () => {
  beforeEach(() => postToAi.mockReset());

  it('starts with what was typed on Home', () => {
    const wrapper = mountScreen();
    expect(wrapper.find('textarea').element.value).toBe('my bottom 1');
  });

  it('answers a search turn, then shows the finished list in its order', async () => {
    const turn = { role: 'assistant', content: [{ type: 'tool_use', id: 's1', name: 'search_my_films', input: { sortBy: 'score', order: 'asc', limit: 1 } }] };
    postToAi
      .mockResolvedValueOnce({ data: { turn } })
      .mockResolvedValueOnce({ data: { list: { title: 'My bottom 1', intro: 'The lowest.', films: [{ id: 2, note: 'the worst' }] } } });
    const wrapper = mountScreen();
    await wrapper.find('form').trigger('submit');
    await flushPromises();

    const second = postToAi.mock.calls[1];
    expect(second[0]).toBe('/list-ask');
    expect(second[1].turns[0]).toEqual(turn);
    const results = JSON.parse(second[1].turns[1].content[0].content);
    expect(results.films.map((f) => f.title)).toEqual(['Movie 43']);

    expect(wrapper.find('.result-title').text()).toBe('My bottom 1');
    const rows = wrapper.findAll('.result-film');
    expect(rows).toHaveLength(1);
    expect(rows[0].text()).toContain('Movie 43');
    expect(rows[0].text()).toContain('1.25');
    expect(rows[0].find('img').attributes('src')).toContain('/m.jpg');
    // Nothing saved until asked.
    expect(postToAi.mock.calls.some(([route]) => route === '/list-share')).toBe(false);
  });

  it('makes a link only when asked, under a random id', async () => {
    postToAi
      .mockResolvedValueOnce({ data: { list: { title: 'Best', intro: '', films: [{ id: 1, note: '' }] } } })
      .mockResolvedValueOnce({ data: { id: 'abcdefghijkl' } });
    const wrapper = mountScreen();
    await wrapper.find('form').trigger('submit');
    await flushPromises();
    await wrapper.find('.share-button').trigger('click');
    await flushPromises();

    const [route, payload] = postToAi.mock.calls[1];
    expect(route).toBe('/list-share');
    expect(payload.films[0]).toEqual({ id: 1, title: 'Heat', year: 1995, poster: '/h.jpg', score: 9.5, rank: 1, note: '' });
    expect(payload.films[0]).not.toHaveProperty('dbKey');
    expect(wrapper.find('.share-url').text()).toBe('https://www.cinemaroll.org/#/list/abcdefghijkl');
  });

  it('says what went wrong when no list comes back', async () => {
    postToAi.mockResolvedValueOnce({ data: { error: 'No list came back. Try asking another way.' } });
    const wrapper = mountScreen();
    await wrapper.find('form').trigger('submit');
    await flushPromises();
    expect(wrapper.find('.ask-list-error').text()).toContain('No list came back');
  });
});

describe('a slow first turn', () => {
  beforeEach(() => postToAi.mockReset());

  it('asks a timed-out turn once more instead of giving up', async () => {
    postToAi
      .mockRejectedValueOnce(Object.assign(new Error('timeout'), { response: { status: 503 } }))
      .mockResolvedValueOnce({ data: { list: { title: 'Best', intro: '', films: [{ id: 1, note: '' }] } } });
    const wrapper = mountScreen();
    await wrapper.find('form').trigger('submit');
    await flushPromises();
    expect(postToAi).toHaveBeenCalledTimes(2);
    expect(wrapper.find('.result-title').text()).toBe('Best');
  });
});
