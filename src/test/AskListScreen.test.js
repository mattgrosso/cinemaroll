// The Ask screen hands the ask and one copy of the library to the server,
// which makes the list in the background (Matt, 2026-12-22: "I want to be able
// to close my phone ... and then have it still make my list"). The screen
// reads the job back while it's open, opens a job from a notification's
// ?job=, and keeps the last few lists. Sharing is its own tap, and only then
// is anything saved.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { reactive } from 'vue';

const postToAi = vi.fn();
vi.mock('@/utils/aiRequest.js', () => ({
  postToAi: (...args) => postToAi(...args),
  describeAiFailure: () => ({ expected: true, reason: 'test' })
}));
vi.mock('@/assets/javascript/GetRating.js', () => ({
  getRating: (entry) => ({ calculatedTotal: entry.score }),
  getAllRatings: (entry) => entry.ratings.map(() => ({ calculatedTotal: entry.score }))
}));
vi.mock('@/assets/javascript/usageEvents.js', () => ({ trackWhenOnline: vi.fn() }));
const subscribed = { on: false };
const closed = [];
vi.mock('@/utils/push.js', () => ({
  deviceSubscribed: async () => subscribed.on,
  closeNotificationsWhere: (match) => closed.push(match)
}));
// jsdom can't gzip; the packing itself is tested in askListJobs.test.js.
vi.mock('@/utils/askListJobs.js', async (importOriginal) => ({ ...(await importOriginal()), gzipBase64: async () => null }));

import AskList from '@/components/AskList.vue';

const films = [
  { dbKey: 'a', score: 9.5, movie: { id: 1, title: 'Heat', release_date: '1995-12-15', runtime: 170, poster_path: '/h.jpg' }, ratings: [{ date: '2024-05-15' }] },
  { dbKey: 'b', score: 1.25, movie: { id: 2, title: 'Movie 43', release_date: '2013-01-25', runtime: 94, poster_path: '/m.jpg' }, ratings: [{ date: '2024-05-15' }] }
];

const replaced = [];
const mountScreen = (query = { q: 'my bottom 1' }) => mount(AskList, {
  global: {
    mocks: {
      $route: { query },
      $router: { replace: async (to) => { replaced.push(to); } },
      $store: {
        state: reactive({ dbLoaded: true, settings: { includeShorts: true } }),
        // His own awards load after the rest of the settings; the screen waits for them before building rows.
        dispatch: async () => true,
        getters: { allMoviesAsArray: films, overallRankByDbKey: new Map([['a', 1], ['b', 2]]) }
      }
    },
    stubs: { BackLink: true, RouterLink: { template: '<a><slot/></a>', props: ['to'] } }
  }
});

const job = (status, extra = {}) => ({ data: { id: 'job1234567890', prompt: 'my bottom 1', status, searches: 0, createdAt: Date.now(), list: null, error: null, ...extra } });
const bottom = { title: 'My bottom 1', intro: 'The lowest.', total: 2, films: [{ id: 2, title: 'Movie 43', year: 2013, poster: '/m.jpg', score: 1.25, rank: 2, note: 'the worst' }] };

beforeEach(() => {
  postToAi.mockReset();
  localStorage.clear();
  subscribed.on = false;
  closed.length = 0;
  replaced.length = 0;
  vi.useRealTimers();
});

describe('Ask Claude for a list', () => {
  it('starts with what was typed on Home', () => {
    const wrapper = mountScreen();
    expect(wrapper.find('textarea').element.value).toBe('my bottom 1');
  });

  it('sends the ask and the library once, says you can leave, then shows the list the server made', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    postToAi
      .mockResolvedValueOnce(job('queued'))
      .mockResolvedValueOnce(job('working', { searches: 2 }))
      .mockResolvedValueOnce(job('done', { searches: 2, list: bottom }));
    const wrapper = mountScreen();
    await wrapper.find('form').trigger('submit');
    await flushPromises();

    const [route, payload] = postToAi.mock.calls[0];
    expect(route).toBe('/list-start');
    expect(payload.prompt).toBe('my bottom 1');
    expect(payload.rows.map((row) => row.title)).toEqual(['Heat', 'Movie 43']);
    expect(payload.rows[1]).toMatchObject({ id: 2, score: 1.25, rank: 2, poster: '/m.jpg' });
    // The server never learns where a film lives in the account.
    expect(payload.rows[0]).not.toHaveProperty('dbKey');
    expect(replaced).toEqual([{ query: { job: 'job1234567890' } }]);
    expect(wrapper.find('.ask-list-leave:not(.ask-list-usual)').text()).toContain('You can leave Cinema Roll or lock your phone');
    expect(wrapper.find('.ask-list-leave:not(.ask-list-usual)').text()).toContain('Turn on notifications');

    vi.advanceTimersByTime(4000);
    await flushPromises();
    expect(postToAi.mock.calls[1]).toEqual(['/list-job', { id: 'job1234567890' }]);
    expect(wrapper.find('[role="progressbar"]').exists()).toBe(true);

    vi.advanceTimersByTime(4000);
    await flushPromises();
    expect(wrapper.find('.result-title').text()).toBe('My bottom 1');
    const rows = wrapper.findAll('.result-film');
    expect(rows).toHaveLength(1);
    expect(rows[0].text()).toContain('Movie 43');
    expect(rows[0].text()).toContain('1.25');
    expect(rows[0].text()).toContain('the worst');
    expect(rows[0].find('img').attributes('src')).toContain('/m.jpg');
    expect(wrapper.find('.ask-list-leave:not(.ask-list-usual)').exists()).toBe(false);
    // Its notification, if one is still showing, is taken down.
    expect(closed[0]('list-job1234567890')).toBe(true);
    // Nothing shared until asked.
    expect(postToAi.mock.calls.some(([r]) => r === '/list-share')).toBe(false);
    wrapper.unmount();
  });

  it('promises a notification when this device has them on', async () => {
    subscribed.on = true;
    postToAi.mockResolvedValueOnce(job('queued'));
    const wrapper = mountScreen();
    await flushPromises();
    await wrapper.find('form').trigger('submit');
    await flushPromises();
    expect(wrapper.find('.ask-list-leave:not(.ask-list-usual)').text()).toContain('A notification will say when it\'s ready');
    wrapper.unmount();
  });

  it('opens the list a notification points at', async () => {
    postToAi.mockResolvedValueOnce(job('done', { list: bottom }));
    const wrapper = mountScreen({ job: 'job1234567890' });
    await flushPromises();
    expect(postToAi.mock.calls[0]).toEqual(['/list-job', { id: 'job1234567890' }]);
    expect(wrapper.find('.result-title').text()).toBe('My bottom 1');
    expect(wrapper.find('textarea').element.value).toBe('my bottom 1');
  });

  it('picks up a list still being made when the screen is opened again', async () => {
    localStorage.setItem('cinemaroll.askLists', JSON.stringify([{ id: 'job1234567890', prompt: 'my bottom 1', status: 'working', createdAt: Date.now() }]));
    postToAi.mockResolvedValueOnce(job('working', { searches: 1, trace: [{ search: 's1', asked: { order: 'asc' }, total: 2, shown: 1 }] }));
    const wrapper = mountScreen({});
    await flushPromises();
    expect(postToAi.mock.calls[0][0]).toBe('/list-job');
    expect(wrapper.find('.ask-list-status').text()).toContain('Working out the answer');
    expect(wrapper.find('[data-testid="progress-steps"]').text()).toContain('Searched your films: 2 films');
    wrapper.unmount();
  });

  it('keeps finished lists to open again without asking the server', async () => {
    localStorage.setItem('cinemaroll.askLists', JSON.stringify([{ id: 'job1234567890', prompt: 'my bottom 1', status: 'done', createdAt: 1, list: bottom }]));
    const wrapper = mountScreen({});
    await flushPromises();
    const item = wrapper.find('.recent-item');
    expect(item.text()).toContain('My bottom 1');
    await item.trigger('click');
    await flushPromises();
    expect(postToAi).not.toHaveBeenCalled();
    expect(wrapper.find('.result-title').text()).toBe('My bottom 1');
  });

  it('says what went wrong when the list did not finish', async () => {
    postToAi.mockResolvedValueOnce(job('failed', { error: 'No list came back. Try asking another way.' }));
    const wrapper = mountScreen({ job: 'job1234567890' });
    await flushPromises();
    expect(wrapper.find('.ask-list-error').text()).toContain('No list came back');
  });

  it('says the daily limit in its own words', async () => {
    postToAi.mockRejectedValueOnce(Object.assign(new Error('429'), { response: { status: 429, data: { error: "That's all the lists for today. They reset tomorrow." } } }));
    const wrapper = mountScreen();
    await wrapper.find('form').trigger('submit');
    await flushPromises();
    expect(wrapper.find('.ask-list-error').text()).toContain("That's all the lists for today");
  });

  // Report 2026-12-26: a list beyond the feature came back as a title over nothing, with no word why.
  it('says what Claude could not do, and when more films fit than the list holds', async () => {
    postToAi.mockResolvedValueOnce(job('done', { list: { ...bottom, caveat: "I can't see your awards, so this is by score.", matched: 620, films: [{ id: 1, title: 'Heat', year: 1995, poster: '/h.jpg', score: 9.5, rank: 1, note: '' }] } }));
    const wrapper = mountScreen({ job: 'job1234567890' });
    await flushPromises();
    expect(wrapper.find('[data-testid="list-caveat"]').text()).toContain("can't see your awards");
    expect(wrapper.find('[data-testid="list-cut"]').text()).toContain('the first 1 of 620');
  });

  // Matt, 2026-12-26: "ask it anything about my entire database": an answer can be a sentence or a table of people.
  it('shows a plain answer and a table of people, and shares them', async () => {
    const table = { heading: 'Director', rows: [{ name: 'Steven Spielberg', films: 31, averageScore: 7.42, hours: 70, best: 'Jaws (1975)' }, { name: 'Michael Mann', films: 9, averageScore: 6.9, hours: 20, best: 'Heat (1995)' }] };
    postToAi
      .mockResolvedValueOnce(job('done', { list: { ...bottom, answer: 'Spielberg, by a long way.', table, films: [] } }))
      .mockResolvedValueOnce({ data: { id: 'abcdefghijkl' } });
    const wrapper = mountScreen({ job: 'job1234567890' });
    await flushPromises();
    expect(wrapper.find('[data-testid="list-answer"]').text()).toBe('Spielberg, by a long way.');
    const rows = wrapper.findAll('.result-group');
    expect(rows).toHaveLength(2);
    expect(rows[0].text()).toContain('Steven Spielberg');
    expect(rows[0].text()).toContain('31');
    expect(rows[0].text()).toContain('Best: Jaws (1975)');
    expect(wrapper.find('.result-empty').exists()).toBe(false);
    expect(wrapper.find('.result-films').exists()).toBe(false);
    await wrapper.find('.share-button').trigger('click');
    await flushPromises();
    expect(postToAi.mock.calls[1][1]).toMatchObject({ answer: 'Spielberg, by a long way.', table });
  });

  it('says when the films were Claude\'s own judgement, and shares that', async () => {
    postToAi
      .mockResolvedValueOnce(job('done', { list: { ...bottom, judged: true } }))
      .mockResolvedValueOnce({ data: { id: 'abcdefghijkl' } });
    const wrapper = mountScreen({ job: 'job1234567890' });
    await flushPromises();
    expect(wrapper.find('[data-testid="list-judged"]').text()).toContain('not from your records');
    await wrapper.find('.share-button').trigger('click');
    await flushPromises();
    expect(postToAi.mock.calls[1][1].judged).toBe(true);
  });

  // Matt, 2026-12-26: "a little progress bar as it fills up, or at least ... a clear indication".
  it('shows a bar, what it is doing, and each lookup so far while the answer is made', async () => {
    postToAi.mockResolvedValueOnce(job('working', { searches: 2, trace: [{ search: 's1', asked: { keyword: 'twist ending' }, total: 8, shown: 8 }, { titles: 1585, asked: {} }] }));
    const wrapper = mountScreen({ job: 'job1234567890' });
    await flushPromises();
    expect(wrapper.find('[role="progressbar"]').exists()).toBe(true);
    expect(wrapper.find('.ask-list-status').text()).toContain('Choosing the films that fit');
    expect(wrapper.findAll('[data-testid="progress-steps"] li').map((li) => li.text())).toEqual(['Searched twist ending: 8 films', 'Read 1,585 titles']);
    wrapper.unmount();
  });

  it('a list with no films shows why, not "nothing matched"', async () => {
    postToAi.mockResolvedValueOnce(job('done', { list: { ...bottom, caveat: 'I can only list films, not directors.', films: [] } }));
    const wrapper = mountScreen({ job: 'job1234567890' });
    await flushPromises();
    expect(wrapper.find('[data-testid="list-caveat"]').text()).toContain('only list films');
    expect(wrapper.find('.result-empty').exists()).toBe(false);
  });

  it('makes a plain link only when asked, so a text message can show its preview', async () => {
    postToAi
      .mockResolvedValueOnce(job('done', { list: { ...bottom, films: [{ id: 1, title: 'Heat', year: 1995, poster: '/h.jpg', score: 9.5, rank: 1, note: '' }] } }))
      .mockResolvedValueOnce({ data: { id: 'abcdefghijkl' } });
    const wrapper = mountScreen({ job: 'job1234567890' });
    await flushPromises();
    await wrapper.find('.share-button').trigger('click');
    await flushPromises();

    const [route, payload] = postToAi.mock.calls[1];
    expect(route).toBe('/list-share');
    expect(payload.films[0]).toEqual({ id: 1, title: 'Heat', year: 1995, poster: '/h.jpg', score: 9.5, rank: 1, note: '' });
    expect(wrapper.find('.share-url').text()).toBe('https://www.cinemaroll.org/list/abcdefghijkl');
  });

  it('changes the list on screen without sending the library again, and keeps the old one', async () => {
    postToAi
      .mockResolvedValueOnce(job('done', { list: bottom }))
      .mockResolvedValueOnce({ data: { id: 'change1234567', prompt: 'make it 2', status: 'queued', searches: 0, createdAt: Date.now() + 1 } });
    const wrapper = mountScreen({ job: 'job1234567890' });
    await flushPromises();
    await wrapper.find('.change-input').setValue('make it 2');
    await wrapper.find('.ask-list-change').trigger('submit');
    await flushPromises();

    const [route, payload] = postToAi.mock.calls[1];
    expect(route).toBe('/list-start');
    expect(payload).toMatchObject({ prompt: 'make it 2', from: 'job1234567890' });
    expect(payload.rowsSig).toMatch(/^[0-9a-z]+-[0-9a-z]+$/);
    expect(payload).not.toHaveProperty('rows');
    expect(payload).not.toHaveProperty('rowsGz');
    // The list it changed is still there to open.
    const kept = JSON.parse(localStorage.getItem('cinemaroll.askLists'));
    expect(kept.map((item) => item.id)).toEqual(['change1234567', 'job1234567890']);
    wrapper.unmount();
  });

  it('sends the library when the server no longer has a copy that matches', async () => {
    postToAi
      .mockResolvedValueOnce(job('done', { list: bottom }))
      .mockRejectedValueOnce(Object.assign(new Error('409'), { response: { status: 409, data: { needRows: true } } }))
      .mockResolvedValueOnce({ data: { id: 'change1234567', prompt: 'make it 2', status: 'queued', searches: 0, createdAt: Date.now() } });
    const wrapper = mountScreen({ job: 'job1234567890' });
    await flushPromises();
    await wrapper.find('.change-input').setValue('make it 2');
    await wrapper.find('.ask-list-change').trigger('submit');
    await flushPromises();

    const [route, payload] = postToAi.mock.calls[2];
    expect(route).toBe('/list-start');
    expect(payload).toMatchObject({ prompt: 'make it 2', from: 'job1234567890' });
    expect(payload.rows.map((row) => row.title)).toEqual(['Heat', 'Movie 43']);
    wrapper.unmount();
  });

  it('a changed list says what it changed, and Ask again asks the first ask', async () => {
    postToAi.mockResolvedValueOnce(job('done', { prompt: 'make it 2', asks: ['my bottom 1'], from: { id: 'job0000000000', title: 'My bottom 1' }, list: bottom }));
    const wrapper = mountScreen({ job: 'job1234567890' });
    await flushPromises();
    expect(wrapper.find('.result-from').text()).toBe('Changed from "My bottom 1"');
    expect(wrapper.find('textarea').element.value).toBe('my bottom 1');
  });
});
