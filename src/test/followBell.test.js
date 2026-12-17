import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createStore } from 'vuex';

vi.mock('../utils/personLookup.js', () => ({ lookupPerson: vi.fn(async (name) => (name === 'Celine Song' ? { id: 1407535 } : null)) }));
vi.mock('../assets/javascript/usageEvents.js', () => ({ trackWhenOnline: vi.fn() }));

import FollowBell from '../components/FollowBell.vue';
import FollowPeopleSheet from '../components/FollowPeopleSheet.vue';

// Matt, 2026-12-17: follow a person for new-film pushes. The bell writes
// push/follows/<tmdbPersonId>; the push Lambda does the rest.
function makeStore ({ follows = {}, subscribed = true } = {}) {
  const calls = [];
  const store = createStore({
    state: { pushFollows: follows, pushSubscribed: subscribed },
    mutations: { setFollows (state, v) { state.pushFollows = v; } },
    actions: {
      followPerson ({ state, commit }, { id, name }) {
        calls.push(['follow', id, name]);
        commit('setFollows', { ...state.pushFollows, [id]: { name, addedAt: 1 } });
      },
      unfollowPerson ({ state, commit }, id) {
        calls.push(['unfollow', id]);
        const rest = { ...state.pushFollows };
        delete rest[id];
        commit('setFollows', rest);
      }
    }
  });
  return { store, calls };
}

describe('FollowBell', () => {
  beforeEach(() => vi.clearAllMocks());

  it('a name with no id is looked up on TMDB and followed by its id', async () => {
    const { store, calls } = makeStore();
    const wrapper = mount(FollowBell, { props: { name: 'Celine Song' }, global: { plugins: [store] } });
    expect(wrapper.text()).toContain('Follow');
    await wrapper.find('button').trigger('click');
    await flushPromises();
    expect(calls).toEqual([['follow', 1407535, 'Celine Song']]);
    expect(wrapper.text()).toContain('Following');
    expect(wrapper.find('button').attributes('aria-pressed')).toBe('true');
  });

  it('shows Following for someone already followed, and a tap unfollows', async () => {
    const { store, calls } = makeStore({ follows: { 525: { name: 'Christopher Nolan' } } });
    const wrapper = mount(FollowBell, { props: { name: 'Christopher Nolan' }, global: { plugins: [store] } });
    expect(wrapper.text()).toContain('Following');
    await wrapper.find('button').trigger('click');
    await flushPromises();
    expect(calls).toEqual([['unfollow', 525]]);
    expect(wrapper.text()).not.toContain('Following');
  });

  it('says so when notifications are off on every device', async () => {
    const { store } = makeStore({ subscribed: false });
    const wrapper = mount(FollowBell, { props: { name: 'Greta Lee', personId: 7 }, global: { plugins: [store] } });
    await wrapper.find('button').trigger('click');
    await flushPromises();
    expect(wrapper.text()).toContain('Turn on notifications in Settings');
  });

  it('says so when TMDB has nobody by that name', async () => {
    const { store, calls } = makeStore();
    const wrapper = mount(FollowBell, { props: { name: 'Nobody Atall' }, global: { plugins: [store] } });
    await wrapper.find('button').trigger('click');
    await flushPromises();
    expect(calls).toEqual([]);
    expect(wrapper.text()).toContain("Couldn't find them");
  });
});

describe('FollowPeopleSheet', () => {
  it('lists each person with their roles and a bell', () => {
    const { store } = makeStore();
    const wrapper = mount(FollowPeopleSheet, {
      props: { people: [{ name: 'Celine Song', id: null, roles: ['Director', 'Writer'] }, { name: 'Greta Lee', id: 7, roles: ['Cast'] }] },
      global: { plugins: [store], stubs: { teleport: true } }
    });
    const rows = wrapper.findAll('.follow-sheet-row');
    expect(rows).toHaveLength(2);
    expect(rows[0].text()).toContain('Director, Writer');
    expect(rows[1].findComponent(FollowBell).exists()).toBe(true);
    wrapper.unmount();
  });
});
