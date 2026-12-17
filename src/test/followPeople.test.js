import { describe, it, expect } from 'vitest';
import {
  followList, followCheckDue, followCredits, usReleaseDate, followUsDateWanted, followNews, composeFollowMessages,
  FOLLOW_CHECK_GAP_MS
} from '../../aws-lambda/pushCadence.js';
import { fitNotification } from '../../aws-lambda/pushFit.js';

// Matt, 2026-12-17: follow any person and hear when they have new work
// announced or released. Everything the push Lambda decides is here.

const TODAY = '2026-12-17';
const HOUR = 60 * 60 * 1000;

describe('followCheckDue', () => {
  const follows = { 525: { name: 'Christopher Nolan', addedAt: 1000 } };
  const now = 100 * 24 * HOUR;
  it('looks once a day inside the waking window', () => {
    expect(followCheckDue({ prefs: {}, follows, lastCheckedAt: 0, now, localHour: 10 })).toBe(true);
    expect(followCheckDue({ prefs: {}, follows, lastCheckedAt: now - HOUR, now, localHour: 10 })).toBe(false);
    expect(followCheckDue({ prefs: {}, follows, lastCheckedAt: now - FOLLOW_CHECK_GAP_MS, now, localHour: 10 })).toBe(true);
  });
  it('never at night, never with the switch or the master switch off, never with nobody followed', () => {
    expect(followCheckDue({ prefs: {}, follows, now, localHour: 3 })).toBe(false);
    expect(followCheckDue({ prefs: { follows: false }, follows, now, localHour: 10 })).toBe(false);
    expect(followCheckDue({ prefs: { enabled: false }, follows, now, localHour: 10 })).toBe(false);
    expect(followCheckDue({ prefs: {}, follows: {}, now, localHour: 10 })).toBe(false);
  });
  it('looks sooner when someone was followed since the last look', () => {
    const fresh = { ...follows, 1: { name: 'New', addedAt: now - 10 } };
    expect(followCheckDue({ prefs: {}, follows: fresh, lastCheckedAt: now - HOUR, now, localHour: 10 })).toBe(true);
  });
});

describe('followList', () => {
  it('keeps numeric ids with a row, oldest first', () => {
    expect(followList({ 2: { name: 'B', addedAt: 5 }, 1: { name: 'A', addedAt: 9 }, x: { name: 'bad' } }).map((p) => p.id)).toEqual([2, 1]);
  });
});

describe('followCredits', () => {
  it('merges cast and crew once per film, dropping appearances as themselves and thanks', () => {
    const rows = followCredits({
      cast: [
        { id: 1, title: 'Acted', release_date: '2020-05-01', character: 'Joe' },
        { id: 2, title: 'Doc', release_date: '2021-05-01', character: 'Self' },
        { id: 3, title: 'Both', release_date: '', character: 'Ann' }
      ],
      crew: [
        { id: 3, title: 'Both', release_date: '', job: 'Director' },
        { id: 4, title: 'Thanked', release_date: '2019-01-01', job: 'Thanks' }
      ]
    });
    expect(rows).toEqual([{ id: 3, title: 'Both', date: null }, { id: 1, title: 'Acted', date: '2020-05-01' }]);
  });
});

describe('usReleaseDate', () => {
  it('takes the earliest US theatrical/digital/TV date, not the festival premiere', () => {
    expect(usReleaseDate({ results: [
      { iso_3166_1: 'FR', release_dates: [{ type: 3, release_date: '2026-01-01T00:00:00.000Z' }] },
      { iso_3166_1: 'US', release_dates: [
        { type: 1, release_date: '2026-01-20T00:00:00.000Z' },
        { type: 4, release_date: '2026-04-01T00:00:00.000Z' },
        { type: 3, release_date: '2026-03-06T00:00:00.000Z' }
      ] }
    ] })).toBe('2026-03-06');
    expect(usReleaseDate({ results: [{ iso_3166_1: 'GB', release_dates: [] }] })).toBe(null);
  });
});

describe('followNews', () => {
  const credits = [
    { id: 10, title: 'Old Hit', date: '2010-07-16' },
    { id: 11, title: 'Coming', date: '2027-07-17' },
    { id: 12, title: 'Rumoured', date: null }
  ];

  it('the first look is silent: everything already listed is old news', () => {
    const { news, next, seeded } = followNews({ credits, known: null, today: TODAY });
    expect(seeded).toBe(true);
    expect(news).toEqual([]);
    expect(next).toEqual({ m10: 'r', m11: 'a', m12: 'a' });
  });

  it('a film newly on the list and not out yet is announced, once', () => {
    const known = { m10: 'r', m11: 'a', m12: 'a' };
    const added = [...credits, { id: 13, title: 'The Next One', date: '2028-01-01' }];
    const first = followNews({ credits: added, known, today: TODAY });
    expect(first.news).toEqual([{ id: 13, title: 'The Next One', date: '2028-01-01', kind: 'announced' }]);
    expect(followNews({ credits: added, known: first.next, today: TODAY }).news).toEqual([]);
  });

  it('a known film is news the day it comes out, by the US date when there is one', () => {
    const known = { m11: 'a' };
    const out = [{ id: 11, title: 'Coming', date: '2026-12-10' }];
    // Out abroad on the 10th, US on the 25th: wait.
    const waiting = followNews({ credits: out, known, today: TODAY, usDates: { 11: '2026-12-25' } });
    expect(waiting.news).toEqual([]);
    expect(waiting.next.m11).toBe('a');
    const day = followNews({ credits: out, known, today: '2026-12-25', usDates: { 11: '2026-12-25' } });
    expect(day.news).toEqual([{ id: 11, title: 'Coming', date: '2026-12-25', kind: 'released' }]);
    expect(day.next.m11).toBe('r');
    expect(followNews({ credits: out, known: day.next, today: '2026-12-26' }).news).toEqual([]);
  });

  it('an old film TMDB only just listed is not news; a recent one is', () => {
    const known = { m10: 'r' };
    const list = [{ id: 20, title: 'Back Catalogue', date: '1999-03-01' }, { id: 21, title: 'Just Out', date: '2026-12-12' }];
    const { news, next } = followNews({ credits: list, known, today: TODAY });
    expect(news.map((f) => f.title)).toEqual(['Just Out']);
    expect(next).toMatchObject({ m20: 'r', m21: 'r' });
  });

  it('only asks for US dates of known films out somewhere already', () => {
    const known = { m10: 'r', m11: 'a' };
    const list = [{ id: 10, title: 'A', date: '2010-01-01' }, { id: 11, title: 'B', date: '2026-12-01' }, { id: 12, title: 'C', date: '2027-01-01' }];
    expect(followUsDateWanted(list, known, TODAY)).toEqual([11]);
    expect(followUsDateWanted(list, null, TODAY)).toEqual([]);
  });
});

describe('composeFollowMessages', () => {
  const nolan = { name: 'Christopher Nolan' };
  it('announces with the person first and opens the film', () => {
    const [m] = composeFollowMessages([{ person: nolan, film: { id: 7, title: 'The Odyssey', date: '2026-07-17', kind: 'announced' } }], TODAY);
    expect(m).toEqual({ title: 'Christopher Nolan', body: 'New film: The Odyssey, Jul 17, 2026', navigate: '/movie/7', tag: 'follow-7' });
  });
  it('a release leads with the film and says today when it is today', () => {
    const [m] = composeFollowMessages([{ person: nolan, film: { id: 7, title: 'The Odyssey', date: TODAY, kind: 'released' } }], TODAY);
    expect(m.title).toBe('The Odyssey');
    expect(m.body).toBe('Out today, new from Christopher Nolan');
  });
  it('one film two followed people share is one push naming both', () => {
    const film = { id: 8, title: 'Past Lives', date: null, kind: 'announced' };
    const msgs = composeFollowMessages([{ person: { name: 'Celine Song' }, film }, { person: { name: 'Greta Lee' }, film }], TODAY);
    expect(msgs).toHaveLength(1);
    expect(msgs[0].title).toBe('Celine Song & Greta Lee');
    expect(msgs[0].body).toBe('New film: Past Lives');
  });
  it('more than three becomes one summary', () => {
    const items = [1, 2, 3, 4, 5].map((id) => ({ person: nolan, film: { id, title: `Film ${id}`, date: null, kind: 'announced' } }));
    const msgs = composeFollowMessages(items, TODAY);
    expect(msgs).toHaveLength(1);
    expect(msgs[0]).toMatchObject({ title: 'People you follow', body: 'Film 1, Film 2, Film 3 and 2 more', navigate: '/movie/1' });
  });
  it('the usual case fits the Watch without cutting', () => {
    const [m] = composeFollowMessages([{ person: nolan, film: { id: 7, title: 'The Odyssey', date: '2026-07-17', kind: 'announced' } }], TODAY);
    expect(fitNotification({ title: m.title, body: m.body })).toEqual({ title: m.title, body: m.body });
  });
});
