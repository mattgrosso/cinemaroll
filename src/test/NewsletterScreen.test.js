import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mount } from '@vue/test-utils';
import NewsletterScreen from '@/components/NewsletterScreen.vue';

vi.mock('axios', () => ({
  default: { get: vi.fn(() => Promise.resolve({ data: {} })), post: vi.fn(() => Promise.resolve({ data: {} })) }
}));

const pick = (over = {}) => ({
  id: 42,
  title: 'Look Back',
  year: 2024,
  director: 'Kiyotaka Oshiyama',
  posterPath: '/look-back.jpg',
  availability: 'Streaming on Amazon Prime Video',
  rottenTomatoes: 100,
  metacritic: 90,
  why: 'You rate animation highly and this is the best-reviewed thing all week.',
  tmdb: { id: 42, title: 'Look Back', poster_path: '/look-back.jpg', release_date: '2024-06-28' },
  ...over
});

const issue = (over = {}) => ({
  weekKey: '2026-09-18',
  builtAt: Date.UTC(2026, 8, 18),
  testing: false,
  intro: 'A quiet week, with one very loud exception.',
  picks: [pick()],
  feature: {
    id: 9,
    title: 'Down by Law',
    year: 1986,
    reason: 'anniversary',
    turning: 40,
    daysAway: 0,
    releaseDate: '1986-09-20',
    alsoTrending: false,
    headline: 'Three men, one cell, no plot',
    hook: 'Forty years on, it is still the funniest film about doing nothing.',
    article: 'First paragraph about the film.\n\nSecond paragraph about its influence.',
    tmdb: { id: 9, title: 'Down by Law', poster_path: '/dbl.jpg', release_date: '1986-09-20' }
  },
  ...over
});

function mountScreen ({ state = {}, dispatch = vi.fn(() => Promise.resolve()) } = {}) {
  const store = {
    state: {
      newsletterIssue: null,
      newsletterPrefs: null,
      newsletterLoaded: true,
      pushSubscribed: false,
      devMode: false,
      ...state
    },
    getters: { linkedMovieHats: [] },
    commit: vi.fn(),
    dispatch
  };
  return mount(NewsletterScreen, {
    global: {
      mocks: { $store: store },
      stubs: { SendToHat: true, RouterLink: { template: '<a><slot/></a>' } }
    }
  });
}

describe('NewsletterScreen', () => {
  beforeEach(() => vi.clearAllMocks());

  it('asks for the issue on mount', () => {
    const dispatch = vi.fn(() => Promise.resolve());
    mountScreen({ dispatch });
    expect(dispatch).toHaveBeenCalledWith('loadNewsletter');
  });

  // An empty issue and an unread one look the same without this, so the
  // screen would flash "no issue yet" on every open.
  it('shows a spinner until the read comes back', () => {
    const wrapper = mountScreen({ state: { newsletterLoaded: false } });
    expect(wrapper.find('.newsletter-loading').exists()).toBe(true);
    expect(wrapper.find('.newsletter-empty').exists()).toBe(false);
  });

  // "Send me the newsletter" read as email — Matt, 2026-09-20: "What does it
  // mean to send it to me? Because like, where's it going to send it?"
  it('pitches the newsletter without implying anything gets emailed', () => {
    const wrapper = mountScreen();
    const text = wrapper.find('.newsletter-empty').text();
    expect(text).toContain('every Friday');
    expect(text).toContain('nothing gets emailed');
    expect(wrapper.find('.newsletter-optout').text()).toBe('Turn the newsletter on');
    expect(text).not.toContain('Send me');
  });

  it('opting in saves the pref', async () => {
    const dispatch = vi.fn(() => Promise.resolve());
    const wrapper = mountScreen({ dispatch });
    await wrapper.find('.newsletter-optout').trigger('click');
    expect(dispatch).toHaveBeenCalledWith('saveNewsletterPrefs', { newsletter: true });
  });

  describe('opted in with no issue yet', () => {
    const optedInEmpty = { newsletterPrefs: { newsletter: true } };

    // The dead end Matt hit: the build button lived only in a rendered
    // issue's footer, so opting in led to a screen with nothing to press.
    it('offers a way to build a first issue right now', async () => {
      const dispatch = vi.fn(() => Promise.resolve());
      const wrapper = mountScreen({ state: optedInEmpty, dispatch });
      const build = wrapper.find('.newsletter-empty .btn-primary');
      expect(build.exists()).toBe(true);
      expect(build.text()).toContain('Build this week');
      await build.trigger('click');
      expect(dispatch).toHaveBeenCalledWith('rebuildNewsletter');
    });

    it('does not offer to build for someone who has not opted in', () => {
      expect(mountScreen().find('.newsletter-empty .btn-primary').exists()).toBe(false);
    });

    it('says where the issue will appear, not that it will be sent', () => {
      const text = mountScreen({ state: optedInEmpty }).find('.newsletter-empty').text();
      expect(text).toContain('appears on this page');
    });

    // Promising a buzz that never comes is worse than saying nothing.
    it('tells the truth when notifications are off', () => {
      const text = mountScreen({ state: optedInEmpty }).find('.newsletter-quiet').text();
      expect(text).toContain('Notifications are off');
    });

    it('promises the buzz only when a device is actually subscribed', () => {
      const text = mountScreen({ state: { ...optedInEmpty, pushSubscribed: true } })
        .find('.newsletter-quiet').text();
      expect(text).toContain('buzz');
      expect(text).not.toContain('Notifications are off');
    });

    it('surfaces a failed first build', async () => {
      const dispatch = vi.fn((action) => (action === 'rebuildNewsletter'
        ? Promise.reject(new Error('Nothing built: nothing available'))
        : Promise.resolve()));
      const wrapper = mountScreen({ state: optedInEmpty, dispatch });
      await wrapper.find('.newsletter-empty .btn-primary').trigger('click');
      await new Promise((resolve) => setTimeout(resolve, 0));
      await wrapper.vm.$nextTick();
      expect(wrapper.find('.newsletter-error').text()).toContain('nothing available');
    });
  });

  it('opting out from a rendered issue turns it off again', async () => {
    const dispatch = vi.fn(() => Promise.resolve());
    const wrapper = mountScreen({
      state: { newsletterIssue: issue(), newsletterPrefs: { newsletter: true } },
      dispatch
    });
    await wrapper.find('.newsletter-optout').trigger('click');
    expect(dispatch).toHaveBeenCalledWith('saveNewsletterPrefs', { newsletter: false });
  });

  describe('a rendered issue', () => {
    it('renders the intro, the pick and the feature', () => {
      const wrapper = mountScreen({ state: { newsletterIssue: issue() } });
      const text = wrapper.text();
      expect(text).toContain('A quiet week');
      expect(text).toContain('Look Back');
      expect(text).toContain('You rate animation highly');
      expect(text).toContain('Down by Law turns 40');
      expect(text).toContain('Three men, one cell, no plot');
    });

    it('splits the article into real paragraphs rather than one block', () => {
      const wrapper = mountScreen({ state: { newsletterIssue: issue() } });
      const paras = wrapper.findAll('.newsletter-para');
      expect(paras).toHaveLength(2);
      expect(paras[1].text()).toContain('influence');
    });

    it('shows the poster and where to watch it', () => {
      const wrapper = mountScreen({ state: { newsletterIssue: issue() } });
      expect(wrapper.find('.newsletter-poster').exists()).toBe(true);
      expect(wrapper.find('.newsletter-where').text()).toBe('Streaming on Amazon Prime Video');
    });

    it('hands the hat button TMDB-shaped fields, not the display copy', () => {
      const wrapper = mountScreen({ state: { newsletterIssue: issue() } });
      const hat = wrapper.findComponent({ name: 'SendToHat' });
      expect(hat.exists()).toBe(true);
      // toHatMovie reads poster_path and release_date; a camelCase copy would
      // send a hat a film with no poster and no year.
      expect(hat.props('movies')).toMatchObject({ id: 42, poster_path: '/look-back.jpg' });
    });

    it('renders both critic scores when both exist', () => {
      const wrapper = mountScreen({ state: { newsletterIssue: issue() } });
      const scores = wrapper.find('.newsletter-scores').text();
      expect(scores).toContain('100% RT');
      expect(scores).toContain('90 Metacritic');
    });

    // A missing score is unknown, not zero — the whole reason criticScores
    // returns null. Rendering "0% RT" would be a lie about a real film.
    it('says so plainly when nothing has been scored, and never shows a zero', () => {
      const wrapper = mountScreen({
        state: { newsletterIssue: issue({ picks: [pick({ rottenTomatoes: null, metacritic: null })] }) }
      });
      const scores = wrapper.find('.newsletter-scores').text();
      expect(scores).toContain('No score yet');
      expect(scores).not.toContain('0%');
      expect(scores).not.toContain('RT');
    });

    it('shows only the score that exists when one is missing', () => {
      const wrapper = mountScreen({
        state: { newsletterIssue: issue({ picks: [pick({ rottenTomatoes: null, metacritic: 52 })] }) }
      });
      const scores = wrapper.find('.newsletter-scores').text();
      expect(scores).toContain('52 Metacritic');
      expect(scores).not.toContain('RT');
      expect(scores).not.toContain('No score yet');
    });

    // Matt, 2026-09-20: "it would be nice if there was a button at the bottom
    // of the article to add that movie to a hat like we do for the other new
    // releases."
    it('the feature gets its own hat button, with TMDB-shaped fields', () => {
      const wrapper = mountScreen({ state: { newsletterIssue: issue() } });
      const hats = wrapper.findAllComponents({ name: 'SendToHat' });
      expect(hats).toHaveLength(2);   // one pick, one feature
      expect(hats[1].props('movies')).toMatchObject({ id: 9, poster_path: '/dbl.jpg' });
    });

    it('does not offer a hat for a feature with no TMDB card', () => {
      const wrapper = mountScreen({
        state: { newsletterIssue: issue({ feature: { ...issue().feature, tmdb: null } }) }
      });
      expect(wrapper.findAllComponents({ name: 'SendToHat' })).toHaveLength(1);
    });

    // "How did you pick that movie?" should be answerable on the page.
    it('states the occasion that chose the film', () => {
      const why = mountScreen({ state: { newsletterIssue: issue() } })
        .find('.newsletter-feature-why').text();
      expect(why).toContain('40 years old this week');
      expect(why).toContain('September 20, 1986');
    });

    // The week is the unit — Matt, 2026-09-20: "I don't care so much that the
    // anniversary was exactly the day that the newsletter was being written."
    it('says "this week" even when the anniversary is today', () => {
      const why = mountScreen({
        state: { newsletterIssue: issue({ feature: { ...issue().feature, daysAway: 0 } }) }
      }).find('.newsletter-feature-why').text();
      expect(why).toContain('this week');
      expect(why).not.toContain('today');
    });

    it('names the person when a person\u2019s anniversary chose the film', () => {
      const why = mountScreen({
        state: {
          newsletterIssue: issue({
            feature: {
              ...issue().feature,
              reason: 'person',
              turning: null,
              person: 'Akira Kurosawa was born 110 years ago this week'
            }
          })
        }
      }).find('.newsletter-feature-why').text();
      expect(why).toContain('Akira Kurosawa was born 110 years ago');
    });

    it('names the new film when an original chose it', () => {
      const why = mountScreen({
        state: {
          newsletterIssue: issue({
            feature: { ...issue().feature, reason: 'original', turning: null, relatedTo: 'Moana (2026)' }
          })
        }
      }).find('.newsletter-feature-why').text();
      expect(why).toContain('the original behind Moana (2026)');
    });

    // A film that is simply back in circulation has no number to turn.
    it('handles a trending feature with no anniversary', () => {
      const wrapper = mountScreen({
        state: {
          newsletterIssue: issue({
            feature: {
              ...issue().feature,
              title: 'The Matrix',
              reason: 'trending',
              turning: null,
              daysAway: null,
              alsoTrending: true,
              releaseDate: '1999-03-31'
            }
          })
        }
      });
      // Scoped to the feature: .newsletter-section-title also matches the
      // picks section's heading, which comes first in the document.
      const title = wrapper.find('.newsletter-feature .newsletter-section-title').text();
      expect(title).toContain('The Matrix');
      expect(title).not.toContain('turns');
      expect(wrapper.find('.newsletter-feature-why').text()).toContain('most-watched');
    });

    it('renders an issue with no feature at all', () => {
      const wrapper = mountScreen({ state: { newsletterIssue: issue({ feature: null }) } });
      expect(wrapper.find('.newsletter-feature').exists()).toBe(false);
      expect(wrapper.text()).toContain('Look Back');
    });

    it('renders an issue with no picks at all', () => {
      const wrapper = mountScreen({ state: { newsletterIssue: issue({ picks: [] }) } });
      expect(wrapper.findAll('.newsletter-pick')).toHaveLength(0);
      expect(wrapper.text()).toContain('Down by Law');
    });
  });

  describe('the rebuild', () => {
    // NOT gated on devMode: devMode repoints databaseTopKey at
    // `testing-database` while the Lambda derives the account from the ID
    // token, so a devMode rebuild would poll a different node than the one it
    // writes and wait forever. Spend is bounded on the server instead.
    it('is offered to anyone opted in, whatever devMode says', () => {
      const wrapper = mountScreen({
        state: { newsletterIssue: issue(), newsletterPrefs: { newsletter: true }, devMode: false }
      });
      expect(wrapper.find('.btn-outline-warning').exists()).toBe(true);
    });

    it('is hidden for someone who has not opted in', () => {
      const wrapper = mountScreen({
        state: { newsletterIssue: issue(), newsletterPrefs: { newsletter: false } }
      });
      expect(wrapper.find('.btn-outline-warning').exists()).toBe(false);
    });

    it('rebuilds on tap', async () => {
      const dispatch = vi.fn(() => Promise.resolve({}));
      const wrapper = mountScreen({
        state: { newsletterIssue: issue(), newsletterPrefs: { newsletter: true } }, dispatch
      });
      await wrapper.find('.btn-outline-warning').trigger('click');
      expect(dispatch).toHaveBeenCalledWith('rebuildNewsletter');
    });

    it('surfaces a rebuild failure instead of failing silently', async () => {
      // Only the rebuild rejects — a blanket mockRejectedValue would also
      // reject mount's loadNewsletter, which is a different failure.
      const dispatch = vi.fn((action) => (action === 'rebuildNewsletter'
        ? Promise.reject(new Error('Nothing built: not opted in'))
        : Promise.resolve()));
      const wrapper = mountScreen({
        state: { newsletterIssue: issue(), newsletterPrefs: { newsletter: true } }, dispatch
      });
      await wrapper.find('.btn-outline-warning').trigger('click');
      await new Promise((resolve) => setTimeout(resolve, 0));
      await wrapper.vm.$nextTick();
      expect(wrapper.find('.newsletter-error').text()).toContain('not opted in');
    });

    // A rebuilt issue is otherwise indistinguishable from Friday's, which
    // makes every screenshot ambiguous.
    it('stamps an issue built for testing', () => {
      const wrapper = mountScreen({ state: { newsletterIssue: issue({ testing: true }) } });
      expect(wrapper.find('.newsletter-testing').exists()).toBe(true);
    });

    it('does not stamp a real Friday issue', () => {
      const wrapper = mountScreen({ state: { newsletterIssue: issue() } });
      expect(wrapper.find('.newsletter-testing').exists()).toBe(false);
    });
  });
});

// The audience beside the critics (2026-09-29).
describe('NewsletterScreen — Letterboxd', () => {
  it('shows the crowd rating chip on a pick and the feature line with the reader\'s review date', () => {
    const wrapper = mountScreen({
      state: {
        newsletterIssue: issue({
          picks: [pick({ rottenTomatoes: null, metacritic: null, letterboxdRating: 3.85 })],
          feature: { ...issue().feature, letterboxdRating: 4.32, yourReviewDate: '2026-09-27' }
        })
      }
    });
    expect(wrapper.text()).toContain('★ 3.85 Letterboxd');
    expect(wrapper.text()).not.toContain('No score yet');
    expect(wrapper.find('.newsletter-feature-crowd').text()).toContain('★ 4.32 on Letterboxd');
    expect(wrapper.find('.newsletter-feature-crowd').text()).toContain('you reviewed it September 27, 2026');
  });

  it('says "No score yet" only when nobody — critics or crowd — has scored it', () => {
    const wrapper = mountScreen({ state: { newsletterIssue: issue({ picks: [pick({ rottenTomatoes: null, metacritic: null, letterboxdRating: null })] }) } });
    expect(wrapper.text()).toContain('No score yet');
  });
});

// The newsletter as a magazine (Matt, 2026-11-20): pictures, a pull quote,
// and more than one story.
describe('NewsletterScreen — the magazine', () => {
  const longArticle = ['One.', 'Two is the line worth pulling out in big type.', 'Three.', 'Four.', 'Five.', 'Six.'].join('\n\n');
  const magazine = () => issue({
    feature: { ...issue().feature, article: longArticle, hero: '/hero.jpg', stills: ['/s1.jpg', '/s2.jpg'], pullQuote: 'Two is the line worth pulling out in big type.' },
    spotlight: { personId: 3, name: 'Penélope Cruz', reason: 'birthday', years: 52, readerFilms: 4, headline: 'The volcano', hook: 'She turns 52.', article: 'A.\n\nB.', headshot: '/pc.jpg', hero: '/vb.jpg', heroTitle: 'Volver', stills: [] },
    boxOffice: { weekend: 'November 13-15, 2026', headline: 'A Dickens of a weekend', article: 'It opened.', hero: '/eb.jpg', heroTitle: 'Ebenezer', chart: [{ rank: 1, title: 'Ebenezer', gross: 19012017, change: null, isNew: true, tmdbId: 77 }, { rank: 2, title: 'The Cat in the Hat', gross: 11300531, change: -43.5, isNew: false, tmdbId: null }], url: 'https://boxofficehistory.com/weekend/2026W46' },
    fromYourLog: { headline: 'Your week', article: 'You went out twice.', hero: '/w.jpg', heroTitle: 'Better', viewings: [{ title: 'Better', year: 2026, score: 9.1 }] }
  });

  it('opens the feature on the film’s own picture, with stills and the pull quote inside', () => {
    const feature = mountScreen({ state: { newsletterIssue: magazine() } }).find('.newsletter-feature');
    expect(feature.find('.newsletter-hero img').attributes('src')).toBe('https://image.tmdb.org/t/p/w1280/hero.jpg');
    expect(feature.findAll('.newsletter-still img').map((i) => i.attributes('src'))).toEqual([
      'https://image.tmdb.org/t/p/w1280/s1.jpg', 'https://image.tmdb.org/t/p/w1280/s2.jpg'
    ]);
    expect(feature.find('.newsletter-pullquote').text()).toBe('Two is the line worth pulling out in big type.');
    expect(feature.find('.newsletter-para--lead').text()).toBe('One.');
  });

  it('runs the spotlight, the box office and the reader’s own week, with a contents box', () => {
    const wrapper = mountScreen({ state: { newsletterIssue: magazine() } });
    expect(wrapper.find('.newsletter-spotlight .newsletter-headshot').attributes('src')).toBe('https://image.tmdb.org/t/p/w185/pc.jpg');
    expect(wrapper.find('.newsletter-spotlight .newsletter-feature-why').text()).toBe('Penélope Cruz · turns 52 this week · you’ve rated 4 of their films'.replace('’', "'"));
    const rows = wrapper.findAll('.newsletter-chart-row');
    expect(rows[0].text()).toContain('New');
    expect(rows[1].text()).toContain('-43%');
    expect(wrapper.find('.newsletter-source a').attributes('href')).toBe('https://boxofficehistory.com/weekend/2026W46');
    expect(wrapper.find('.newsletter-viewings').text()).toContain('9.10');
    const contents = wrapper.findAll('.newsletter-contents-item').map((b) => b.text());
    expect(contents).toHaveLength(5);
    expect(contents[3]).toContain('A Dickens of a weekend');
  });

  // Report 2026-12-18: "Brad Pitt in Fight Club" over a still of Edward Norton
  // and Marla. A film's own backdrop names only the film; a picture tagged with
  // the person names them too.
  it('names the person in the spotlight caption only when the picture is tagged with them', () => {
    const caption = (spotlight) => mountScreen({ state: { newsletterIssue: { ...magazine(), spotlight: { ...magazine().spotlight, ...spotlight } } } })
      .find('.newsletter-spotlight .newsletter-hero figcaption').text();
    expect(caption({})).toBe('Volver');
    expect(caption({ heroShowsPerson: false })).toBe('Volver');
    expect(caption({ heroShowsPerson: true })).toBe('Penélope Cruz in Volver');
  });

  // Older issues have none of it, and must read exactly as they did.
  it('leaves out every new section, and the contents box, on an older issue', () => {
    const wrapper = mountScreen({ state: { newsletterIssue: issue({ picks: [] }) } });
    expect(wrapper.find('.newsletter-spotlight').exists()).toBe(false);
    expect(wrapper.find('.newsletter-box-office').exists()).toBe(false);
    expect(wrapper.find('.newsletter-your-log').exists()).toBe(false);
    expect(wrapper.find('.newsletter-contents').exists()).toBe(false);
    expect(wrapper.find('.newsletter-hero').exists()).toBe(false);
    expect(wrapper.findAll('.newsletter-para')).toHaveLength(2);
  });
});
