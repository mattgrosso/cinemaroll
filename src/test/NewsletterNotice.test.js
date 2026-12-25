import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mount } from '@vue/test-utils';
import NewsletterNotice from '@/components/NewsletterNotice.vue';

const READ_KEY = 'cinemaRoll.newsletter.lastRead';

const issue = (over = {}) => ({
  weekKey: '2026-09-18',
  picks: [{ id: 1 }, { id: 2 }, { id: 3 }],
  feature: { title: 'Down by Law', turning: 40 },
  ...over
});

function mountNotice ({ state = {}, push = vi.fn() } = {}) {
  const store = {
    state: { newsletterIssue: null, newsletterPrefs: null, ...state },
    dispatch: vi.fn(() => Promise.resolve()),
    commit: vi.fn(),
    getters: {}
  };
  const wrapper = mount(NewsletterNotice, {
    global: { mocks: { $store: store, $router: { push } } }
  });
  return { wrapper, store, push };
}

describe('NewsletterNotice', () => {
  beforeEach(() => localStorage.clear());

  it('shows an unread issue in Home’s notice space', () => {
    const { wrapper } = mountNotice({
      state: { newsletterIssue: issue(), newsletterPrefs: { newsletter: true } }
    });
    expect(wrapper.find('.prompt-card').exists()).toBe(true);
    expect(wrapper.text()).toContain('3 new films worth your time');
    expect(wrapper.text()).toContain('Down by Law at 40');
  });

  // Matt, 2026-10-09: "plus The Cable Guy at undefined". Only an anniversary
  // piece has an age.
  it('names a feature that is not an anniversary without an age', () => {
    const { wrapper } = mountNotice({
      state: { newsletterIssue: issue({ feature: { title: 'The Cable Guy' } }), newsletterPrefs: { newsletter: true } }
    });
    expect(wrapper.text()).toContain('a piece on The Cable Guy');
    expect(wrapper.text()).not.toMatch(/undefined|null/);
  });

  // Matt, 2026-12-25: "sort of a boring box … put a poster in there".
  it('puts the issue’s own picture behind the words: the feature’s still first', () => {
    const { wrapper } = mountNotice({
      state: { newsletterIssue: issue({ feature: { title: 'The General', turning: 100, hero: '/general.jpg' }, spotlight: { hero: '/other.jpg' } }), newsletterPrefs: { newsletter: true } }
    });
    expect(wrapper.find('.prompt-card--art').exists()).toBe(true);
    expect(wrapper.find('img.prompt-art').attributes('src')).toMatch(/\/w780\/general\.jpg$/);
  });

  it('falls back to another story’s still, then to the first pick’s poster', () => {
    const other = mountNotice({ state: { newsletterIssue: issue({ boxOffice: { hero: '/box.jpg' } }), newsletterPrefs: { newsletter: true } } });
    expect(other.wrapper.find('img.prompt-art').attributes('src')).toMatch(/box\.jpg$/);
    const poster = mountNotice({ state: { newsletterIssue: issue({ picks: [{ id: 1 }, { id: 2, posterPath: '/pick.jpg' }] }), newsletterPrefs: { newsletter: true } } });
    expect(poster.wrapper.find('img.prompt-art').attributes('src')).toMatch(/pick\.jpg$/);
  });

  it('is the plain card when the issue has no picture, or the picture fails to load', async () => {
    const none = mountNotice({ state: { newsletterIssue: issue(), newsletterPrefs: { newsletter: true } } });
    expect(none.wrapper.find('.prompt-card--art').exists()).toBe(false);
    const broken = mountNotice({ state: { newsletterIssue: issue({ feature: { title: 'X', hero: '/gone.jpg' } }), newsletterPrefs: { newsletter: true } } });
    await broken.wrapper.find('img.prompt-art').trigger('error');
    expect(broken.wrapper.find('.prompt-card--art').exists()).toBe(false);
    expect(broken.wrapper.find('.prompt-card').exists()).toBe(true);
  });

  it('stays out of the way for anyone who has not opted in', () => {
    const { wrapper } = mountNotice({
      state: { newsletterIssue: issue(), newsletterPrefs: { newsletter: false } }
    });
    expect(wrapper.find('.prompt-card').exists()).toBe(false);
  });

  it('shows nothing when there is no issue', () => {
    const { wrapper } = mountNotice({ state: { newsletterPrefs: { newsletter: true } } });
    expect(wrapper.find('.prompt-card').exists()).toBe(false);
  });

  it('hides an issue already read on this device', () => {
    localStorage.setItem(READ_KEY, '2026-09-18');
    const { wrapper } = mountNotice({
      state: { newsletterIssue: issue(), newsletterPrefs: { newsletter: true } }
    });
    expect(wrapper.find('.prompt-card').exists()).toBe(false);
  });

  it('comes back for the NEXT issue', () => {
    localStorage.setItem(READ_KEY, '2026-09-11');
    const { wrapper } = mountNotice({
      state: { newsletterIssue: issue(), newsletterPrefs: { newsletter: true } }
    });
    expect(wrapper.find('.prompt-card').exists()).toBe(true);
  });

  it('opening marks it read and navigates', async () => {
    const { wrapper, push } = mountNotice({
      state: { newsletterIssue: issue(), newsletterPrefs: { newsletter: true } }
    });
    await wrapper.find('.prompt-card').trigger('click');
    expect(push).toHaveBeenCalledWith('/newsletter');
    expect(localStorage.getItem(READ_KEY)).toBe('2026-09-18');
    expect(wrapper.find('.prompt-card').exists()).toBe(false);
  });

  it('asks for the newsletter, since Home does not otherwise read it', () => {
    const { store } = mountNotice({ state: { newsletterPrefs: { newsletter: true } } });
    expect(store.dispatch).toHaveBeenCalledWith('loadNewsletter');
  });

  it('phrases a single-pick issue in the singular', () => {
    const { wrapper } = mountNotice({
      state: {
        newsletterIssue: issue({ picks: [{ id: 1 }], feature: null }),
        newsletterPrefs: { newsletter: true }
      }
    });
    expect(wrapper.text()).toContain('1 new film worth your time');
    expect(wrapper.text()).not.toContain('films');
  });

  it('handles an issue that is only a feature', () => {
    const { wrapper } = mountNotice({
      state: { newsletterIssue: issue({ picks: [] }), newsletterPrefs: { newsletter: true } }
    });
    expect(wrapper.text()).toContain('Down by Law at 40');
    expect(wrapper.text()).not.toContain('0 new');
  });

  // A notice card must never be what takes Home down — localStorage throws
  // outright in a locked-down private window.
  it('survives localStorage throwing on read and on write', async () => {
    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
    try {
      const { wrapper, push } = mountNotice({
        state: { newsletterIssue: issue(), newsletterPrefs: { newsletter: true } }
      });
      expect(wrapper.find('.prompt-card').exists()).toBe(true);
      await wrapper.find('.prompt-card').trigger('click');
      expect(push).toHaveBeenCalledWith('/newsletter');
    } finally {
      getItem.mockRestore();
      setItem.mockRestore();
    }
  });
});
