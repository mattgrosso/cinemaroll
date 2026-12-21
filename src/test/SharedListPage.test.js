// The page a shared list's link opens: for anyone, signed in or not, read
// from the AI service's public list route, never the database.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';

const fetchWithTimeout = vi.fn();
vi.mock('@/utils/networkHealth.js', () => ({ fetchWithTimeout: (...args) => fetchWithTimeout(...args) }));

import SharedList from '@/components/SharedList.vue';

const mountPage = () => mount(SharedList, {
  global: { mocks: { $route: { params: { id: 'abcdefghijkl' } }, $store: { commit: vi.fn() } } }
});

describe('a shared list page', () => {
  beforeEach(() => fetchWithTimeout.mockReset());

  it('shows the list in order with two-decimal scores', async () => {
    fetchWithTimeout.mockResolvedValue({ ok: true, json: async () => ({ title: 'My bottom 2', by: 'Matt', total: 1578, intro: 'Lowest first.', films: [{ id: 5, title: 'Movie 43', year: 2013, poster: '/p.jpg', score: 1.1, note: 'the worst' }, { id: 3, title: 'Cars 3', year: 2017, poster: null, score: 3.2567, note: '' }] }) });
    const wrapper = mountPage();
    await flushPromises();
    expect(fetchWithTimeout.mock.calls[0][0]).toMatch(/\/shared-list\/abcdefghijkl$/);
    expect(wrapper.find('.shared-list-title').text()).toBe('My bottom 2');
    expect(wrapper.find('.shared-list-by').text()).toBe("From Matt's Cinema Roll of 1,578 films");
    const rows = wrapper.findAll('.shared-film');
    expect(rows.map((r) => r.find('.shared-name').text())).toEqual(['Movie 43 (2013)', 'Cars 3 (2017)']);
    expect(rows[0].find('.shared-score').text()).toBe('1.10');
    expect(rows[1].find('.shared-score').text()).toBe('3.26');
    expect(rows[0].find('img').attributes('src')).toBe('https://image.tmdb.org/t/p/w154/p.jpg');
    expect(rows[0].find('a').attributes('href')).toBe('https://letterboxd.com/tmdb/5/');
  });

  it('says so when the list is gone', async () => {
    fetchWithTimeout.mockResolvedValue({ ok: false, status: 404, json: async () => ({}) });
    const wrapper = mountPage();
    await flushPromises();
    expect(wrapper.find('.missing-title').text()).toBe("This list isn't here.");
  });
});
