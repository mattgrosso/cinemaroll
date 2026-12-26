import { describe, it, expect, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { reactive } from 'vue';
import StickinessInline from '@/components/StickinessInline.vue';

// Report 2026-12-24: "When I update stickiness. Sometimes that can push a
// movie into another star (or half star) rating ... it would be nice if
// Cinemaroll suggested I go update my Letterboxd rating ... a direct link."
//
// The mock's normalized rating is 8 plus the stickiness, so a stickiness of
// 0 is 4 stars and a 1 is 4.5 stars: picking 1 crosses a half star.
vi.mock('@/assets/javascript/GetRating.js', () => ({
  getRating: (media) => {
    if (!media?.ratings?.length) return { calculatedTotal: 0 };
    const latest = media.ratings[media.ratings.length - 1];
    const stickiness = Number(latest.stickiness) || 0;
    return { ...latest, calculatedTotal: 8 + stickiness, normalizedRating: 8 + stickiness };
  }
}));


function daysAgo (days) {
  return new Date(Date.now() - days * 86400000).toISOString();
}

function entry (id) {
  return {
    dbKey: `key-${id}`,
    movie: { id, title: `Movie ${id}`, poster_path: '/p.jpg' },
    ratings: [{ date: daysAgo(30), love: 5, overall: 5, stickiness: 0 }]
  };
}

function factory (list, { settings = { letterboxdConnected: true, letterboxdUsername: 'matt' }, diary = {} } = {}) {
  const entries = reactive(list);
  const dispatch = vi.fn((action, dbEntry) => {
    if (action !== 'writeDurably' || !dbEntry?.path?.startsWith('movieLog/')) return;
    const target = entries.find((e) => e.dbKey === dbEntry.path.split('movieLog/')[1]);
    if (target) target.ratings = dbEntry.value.ratings;
  });
  const wrapper = mount(StickinessInline, {
    global: {
      mocks: {
        $store: {
          commit: vi.fn(),
          state: { currentLog: 'movieLog', settings, letterboxdReviews: diary },
          getters: { allMoviesAsArray: entries },
          dispatch
        }
      }
    },
    props: { allEntriesWithFlatKeywordsAdded: entries, showStickinessModal: true, now: Date.now() }
  });
  return { wrapper, dispatch };
}

async function openAndPick (wrapper, value) {
  await wrapper.find('.prompt-card').trigger('click');
  const choice = wrapper.findAll('.stickiness-choice').find((button) => button.text() === value);
  await choice.trigger('click');
}

async function lockIn (wrapper, value) {
  await openAndPick(wrapper, value);
  await wrapper.find('.stickiness-lock').trigger('click');
}

const inDiary = (id, rating = 4) => ({ [id]: { r1: { watchedDate: '2026-11-24', rating } } });

// Since 2026-12-26 the stars are told only AFTER the score is locked in, in
// the result, beside the words saying which way the score moved.
describe('Stickiness and Letterboxd stars', () => {
  it('shows no stars while choosing', async () => {
    const { wrapper } = factory([entry(1), entry(2)], { diary: inDiary(1) });
    await openAndPick(wrapper, '1');
    expect(wrapper.text()).not.toContain('★');
    expect(wrapper.find('.letterboxd-stars-note').exists()).toBe(false);
  });

  it('once locked in, says the score went up and links the film on Letterboxd', async () => {
    const { wrapper, dispatch } = factory([entry(1), entry(2)], { diary: inDiary(1) });
    await lockIn(wrapper, '1');

    expect(dispatch).toHaveBeenCalledWith('writeDurably', expect.objectContaining({ path: 'movieLog/key-1' }));
    expect(wrapper.find('.stickiness-verdict-up').exists()).toBe(true);
    const note = wrapper.find('.letterboxd-stars-note');
    expect(note.exists()).toBe(true);
    expect(note.text()).toContain("It's now ★★★★½");
    expect(note.text()).toContain('Letterboxd still has ★★★★');
    expect(note.find('a').attributes('href')).toBe('https://letterboxd.com/tmdb/1/');

    await wrapper.find('.stickiness-next').trigger('click');
    expect(wrapper.find('.letterboxd-stars-note').exists()).toBe(false);
    expect(wrapper.text()).toContain('Movie 2');
  });

  it('says nothing about Letterboxd when the stars do not move', async () => {
    const { wrapper } = factory([entry(1), entry(2)], { diary: inDiary(1) });
    await lockIn(wrapper, '0');
    expect(wrapper.find('.stickiness-verdict-same').exists()).toBe(true);
    expect(wrapper.find('.letterboxd-stars-note').exists()).toBe(false);
  });

  it('says nothing for a film not in the Letterboxd diary, or with no username linked', async () => {
    const notInDiary = factory([entry(1), entry(2)], { diary: {} }).wrapper;
    await lockIn(notInDiary, '1');
    expect(notInDiary.find('.letterboxd-stars-note').exists()).toBe(false);

    const unlinked = factory([entry(1), entry(2)], { settings: {}, diary: inDiary(1) }).wrapper;
    await lockIn(unlinked, '1');
    expect(unlinked.find('.letterboxd-stars-note').exists()).toBe(false);
  });

  it('offers Letterboxd on the last film too, since the result stays up', async () => {
    const { wrapper } = factory([entry(1)], { diary: inDiary(1) });
    await lockIn(wrapper, '1');
    await wrapper.vm.$nextTick();
    expect(wrapper.find('.letterboxd-stars-note a').attributes('href')).toBe('https://letterboxd.com/tmdb/1/');
    expect(wrapper.find('.stickiness-done').exists()).toBe(true);
  });
});
