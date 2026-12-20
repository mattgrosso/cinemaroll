import { describe, expect, it } from 'vitest';
import { awardGroup, awardsItem, awardsQueue, awardsWeek, boardMovieIds, buildClubFeed, CATEGORIES, categoryMatchKey, clubAwardsStory, crBoardPiece, mlBoardPiece, pickAwardYear, externalAwardYears, externalBoards, externalItems, releaseAwardYears, awardsReleaseAt, posterGrid, houseCategoryRank, logItems, reviewItems } from './clubPaper.js';
import { PERSONAL_AWARD_CATEGORIES } from '../src/assets/javascript/personalAwardsCategories.js';
import { categoryMatchKey as appMatchKey, houseCategoryRank as appRank } from '../src/assets/javascript/awardsShare.js';

const since = Date.parse('2026-10-06T00:00:00Z');
const iso = (ms) => new Date(ms).toISOString();

describe('club paper items', () => {
  it('a friend\'s new viewings become one item each, old ones stay out', () => {
    const entries = {
      '1792808221530-x-Film': { movie: { id: 7, title: 'Film', poster_path: '/p.jpg' }, ratings: [{ date: Date.parse('2026-10-20T00:00:00Z'), rating: 8.25, medium: 'Theater', title: 'Film', year: 2026, id: 7, tags: [{ title: 'New' }] }] },
      '1709866106769-y-Old': { movie: { id: 8, title: 'Old' }, ratings: [{ date: Date.parse('2024-03-01T00:00:00Z'), rating: 5 }] }
    };
    const items = logItems({ key: 'seth', name: 'Seth Hopper', entries }, since);
    expect(items).toHaveLength(1);
    expect(items[0].title).toBe('Seth watched Film (2026)');
    expect(items[0].content_html).toBe('<p>On Theater. Rated it 8.3 out of 10. Tagged New.</p>');
    expect(items[0].url).toBe('https://www.cinemaroll.org/movie/7');
    expect(items[0].image).toBe('https://image.tmdb.org/t/p/w500/p.jpg');
  });

  it('a Letterboxd review carries its stars, words and spoiler warning', () => {
    const reviews = { 4232: { a: { title: 'Scream', year: 1996, rating: 2.5, review: 'First one.\n\nScary <b>', spoilers: true, publishedAt: Date.parse('2026-10-25T20:00:00Z'), url: 'https://letterboxd.com/x' }, b: { title: 'Scream', rating: 3, publishedAt: '2026-10-26T20:00:00Z' } } };
    const items = reviewItems({ key: 'nat', name: 'Natalie Grosso', reviews }, since);
    expect(items).toHaveLength(1);
    expect(items[0].title).toBe('Natalie on Scream (1996): ★★½');
    expect(items[0].content_html).toBe('<p><i>Spoilers.</i></p><p>First one.</p><p>Scary &lt;b&gt;</p>');
    expect(items[0].url).toBe('https://letterboxd.com/x');
  });

  it('an awards board lists winners by category with the film in brackets for people', () => {
    const board = { lastUpdated: Date.parse('2026-10-10T00:00:00Z'), completed: false, categories: { bestPicture: { winner: { movieId: 745, type: 'movie' } }, bestActor: { winner: { id: 'Bruce Willis', name: 'Bruce Willis', movieId: 745, type: 'person' } }, bestScore: { noNominees: true } } };
    const item = awardsItem({ key: 'nat', name: 'Natalie', year: '1999', board }, (id) => (id === 745 ? 'The Sixth Sense' : null));
    expect(item.title).toBe("Natalie's 1999 awards: The Sixth Sense for Best Picture (so far)");
    expect(item.content_html).toBe('<p>Best Picture goes to <i>The Sixth Sense</i>. It wins the most, 2 in all, adding Best Actor. The board isn\'t finished yet.</p>' +
      '<p><b>Best Picture</b> · The Sixth Sense</p>' +
      '<h3>Directing and acting</h3><p><b>Best Actor</b> · Bruce Willis <i>(The Sixth Sense)</i></p>');
    expect(item.summary).toBe('The Sixth Sense takes Best Picture and 2 awards in all. Bruce Willis wins for acting.');
    expect(awardsItem({ key: 'n', name: 'N', year: '1', board: { lastUpdated: 1, categories: {} } }, () => null)).toBeNull();
  });

  it('an awards board carries its name, the nominees, and the app\'s order with custom awards last', () => {
    // Stored in the database's (alphabetical) order, as Firebase hands it back.
    const board = {
      lastUpdated: 5, completed: true,
      customCategories: { 'custom-b': { name: 'Best Dog', createdAt: 2 }, 'custom-a': { name: 'Biggest Scare', createdAt: 1 } },
      categories: {
        'custom-a': { winner: { movieId: 745, type: 'movie' }, nominees: [{ movieId: 745 }] },
        'custom-b': { nominees: { 0: { movieId: 2 } } },
        bestActress: { winner: { name: 'Toni Collette', movieId: 745, type: 'person' }, nominees: [{ name: 'Toni Collette', movieId: 745, type: 'person' }, { name: 'Hilary Swank', movieId: 3, type: 'person' }] },
        bestPicture: { winner: { movieId: 745, type: 'movie' }, nominees: [{ movieId: 2 }, { movieId: 745 }, { movieId: 99 }] },
        bestScreenplay: { winner: { movieId: 2 }, nominees: [{ movieId: 2 }] }
      }
    };
    const titles = { 745: 'The Sixth Sense', 2: 'Magnolia', 3: 'Boys Don\'t Cry' };
    const item = awardsItem({ key: 'nat', name: 'Natalie Grosso', year: '1999', board, awardsName: 'The Roses' }, (id) => titles[id] || null);
    expect(item.title).toBe("Natalie's 1999 Roses: The Sixth Sense for Best Picture");
    expect(item.content_html).toBe(
      '<p>Best Picture goes to <i>The Sixth Sense</i>, ahead of Magnolia. It wins the most, 3 in all, adding Best Actress and Biggest Scare. In all, 2 films take something home across 4 categories.</p>' +
      '<p><b>Best Picture</b> · The Sixth Sense</p><p><small>Also nominated: Magnolia</small></p>' +
      '<h3>Directing and acting</h3><p><b>Best Actress</b> · Toni Collette <i>(The Sixth Sense)</i><br><small>Also nominated: Hilary Swank <i>(Boys Don&#39;t Cry)</i></small></p>'.replace('&#39;', "'") +
      '<h3>Writing and craft</h3><p><b>Best Screenplay or Writing</b> · Magnolia</p>' +
      '<h3>And the rest</h3><p><b>Biggest Scare</b> · The Sixth Sense</p>' +
      '<p><b>Best Dog</b><br><small>Nominees: Magnolia</small></p>'
    );
    expect(awardsItem({ key: 'n', name: 'N', year: '1', board: { ...board }, awardsName: 'Oscar' }, () => 'X').title).toBe("N's 1 awards: X for Best Picture");
    expect(boardMovieIds(board)).toEqual([745, 2, 99, 3]);
  });

  it('the Lambda\'s copy of the categories and their order matches the app', () => {
    expect(CATEGORIES).toEqual(PERSONAL_AWARD_CATEGORIES.map(({ key, name, type }) => ({ key, name, type })));
    for (const label of ['Best Film', 'Best Writing', 'Best Actress in a Supporting Role', 'Directing', 'Best Motion Picture – Drama', 'Best Original Score', 'Worst Hair', 'Most Important Movie']) {
      expect(categoryMatchKey(label)).toBe(appMatchKey(label));
      expect(houseCategoryRank(label)).toBe(appRank(label));
    }
  });

  it('a Movie Log friend\'s awards fold into boards, kept whole, a change moving only its year\'s hash', () => {
    const movies = [
      { tmdbId: 1, title: 'Arrival', awards: [{ year: 2016, category: 'pic', label: 'Brians: Best Film', result: 'won' }, { year: 2016, category: 'act', label: 'Brians: Best Actress', result: 'won', name: 'Amy Adams' }] },
      { tmdbId: 2, title: 'Moonlight', awards: [{ year: 2016, category: 'pic', label: 'Brians: Best Film', result: 'nominated', name: 'A Producer' }, { year: 2015, category: 'pic', label: 'Brians: Best Film', result: 'won' }] }
    ];
    const boards = externalBoards(movies, null);
    const b2016 = boards['Brians|2016'];
    expect(b2016.categories.map((c) => c.label)).toEqual(['Best Film', 'Best Actress']);
    expect(b2016.categories[0]).toEqual({ label: 'Best Film', winners: ['Arrival'], nominees: ['Moonlight'] });
    expect(b2016.categories[1].winners).toEqual(['Amy Adams <i>(Arrival)</i>']);
    // Every category's winner is a poster pick, not only the main six.
    const edited = externalBoards([{ tmdbId: 3, title: 'Hell or High Water', awards: [{ year: 2016, category: 'ed', label: 'Brians: Best Editing', result: 'won' }] }, ...movies], null);
    expect(edited['Brians|2016'].picks.map((p) => p.label)).toEqual(['Best Film', 'Best Actress', 'Best Editing']);

    const T = Date.parse('2026-11-11T00:00:00Z');
    const years = externalAwardYears(boards, T);
    expect(Object.values(years).map((y) => y.year).sort()).toEqual([2015, 2016]);
    expect(Object.values(years).every((y) => y.categories.length && !y.held)).toBe(true);
    const y2016 = Object.values(years).find((y) => y.year === 2016);
    const piece = mlBoardPiece({ name: 'Brian Goegan', y: y2016 });
    expect(piece.heading).toBe("Brian's 2016 Brians");
    expect(piece.picture).toBe('Arrival');
    expect(piece.html).toBe('<p>Best Film goes to <i>Arrival</i>, ahead of Moonlight. It wins the most, 2 in all, adding Best Actress.</p>' +
      '<p><b>Best Film</b> · Arrival</p><p><small>Also nominated: Moonlight</small></p>' +
      '<h3>Directing and acting</h3><p><b>Best Actress</b> · Amy Adams <i>(Arrival)</i></p>');
    expect(piece.summary).toBe('Arrival takes Best Film and 2 awards in all. Amy Adams wins for acting.');
    // A change moves only that year's hash.
    movies[1].awards.push({ year: 2015, category: 'act', label: 'Brians: Best Actor', result: 'won', name: 'Someone' });
    const moved = externalAwardYears(externalBoards(movies, null), T + 300);
    const sig = (ys, yr) => Object.values(ys).find((y) => y.year === yr).sig;
    expect(sig(moved, 2016)).toBe(sig(years, 2016));
    expect(sig(moved, 2015)).not.toBe(sig(years, 2015));
    expect(Object.keys(moved).every((k) => /^[A-Za-z0-9-]+$/.test(k))).toBe(true);
  });

  it('a year\'s awards are held until 1 March of the next year, Eastern', () => {
    expect(new Date(awardsReleaseAt('2026')).toISOString()).toBe('2027-03-01T05:00:00.000Z');
    const board = { lastUpdated: Date.parse('2026-11-10T00:00:00Z'), categories: { bestPicture: { winner: { movieId: 1, type: 'movie' } } } };
    const make = (now) => awardsItem({ key: 'k', name: 'Knox', year: '2026', board, now }, () => 'Project Hail Mary (2026)');
    expect(make(Date.parse('2027-02-28T23:59:00-05:00'))).toBeNull();
    const out = make(Date.parse('2027-03-01T00:00:00-05:00'));
    expect(out.date_published).toBe('2027-03-01T05:00:00.000Z');
    expect(out.id).toBe(`awards-k-2026-${awardsReleaseAt(2026)}`);
    // Touched after its March: told as of the touch, as before.
    const later = Date.parse('2027-04-02T00:00:00Z');
    expect(awardsItem({ key: 'k', name: 'Knox', year: '2026', board: { ...board, lastUpdated: later }, now: later + 1 }, () => 'X').date_published).toBe(iso(later));
  });

  it('a Movie Log friend\'s year under way is held until its March', () => {
    const movies = [{ tmdbId: 9, title: 'Project Hail Mary', awards: [{ year: 2026, category: 'pic', label: 'Ollies: Best Picture', result: 'won' }] }];
    const nov = Date.parse('2026-11-11T12:00:00Z');
    const held = externalAwardYears(externalBoards(movies, null), nov);
    const [slot] = Object.keys(held);
    expect(held[slot].held).toBe(true);
    // Still February: unchanged (same object).
    const feb = Date.parse('2027-02-28T23:00:00-05:00');
    expect(releaseAwardYears(held, feb)).toBe(held);
    const mar = Date.parse('2027-03-01T08:00:00-05:00');
    const out = releaseAwardYears(held, mar);
    expect(out[slot].held).toBeUndefined();
    expect(releaseAwardYears(out, mar + 1000)).toBe(out);
    // Released after its March by a fresh read too.
    expect(externalAwardYears(externalBoards(movies, null), mar)[slot].held).toBeUndefined();
    const piece = mlBoardPiece({ name: 'Knox', y: out[slot] }, (id) => (id === 9 ? 'https://image.tmdb.org/t/p/w342/phm.jpg' : null));
    expect(piece.poster).toBe('https://image.tmdb.org/t/p/w342/phm.jpg');
    expect(piece.html).toContain('<figure><img src="https://image.tmdb.org/t/p/w500/phm.jpg" alt="Project Hail Mary"');
  });

  it('an awards story opens on every category winner\'s poster, a film winning twice on one poster', () => {
    const board = { lastUpdated: Date.parse('2026-10-10T00:00:00Z'), completed: true, categories: {
      bestPicture: { winner: { movieId: 745, type: 'movie' } },
      bestActor: { winner: { name: 'Bruce Willis', movieId: 745, type: 'person' } },
      bestActress: { winner: { name: 'Hilary Swank', movieId: 3, type: 'person' } },
      bestScreenplay: { winner: { movieId: 2 } } } };
    const titles = { 745: 'The Sixth Sense', 2: 'Magnolia', 3: 'Boys Don\'t Cry' };
    const posters = { 745: 'https://image.tmdb.org/t/p/w342/ss.jpg', 2: 'https://image.tmdb.org/t/p/w342/m.jpg', 3: 'https://image.tmdb.org/t/p/w342/b.jpg' };
    const item = awardsItem({ key: 'nat', name: 'Natalie', year: '1999', board }, (id) => titles[id], (id) => posters[id]);
    expect(item.image).toBe(posters[745]);
    // Best Picture's poster alone and large; each group's winners in a row of their own.
    expect(item.content_html).toContain('<figure><img src="https://image.tmdb.org/t/p/w500/ss.jpg" alt="The Sixth Sense" loading="lazy"><figcaption><b>Best Picture</b> · The Sixth Sense</figcaption></figure>');
    expect(item.content_html).toContain('<h3>Directing and acting</h3><div>' +
      '<figure><img src="https://image.tmdb.org/t/p/w342/ss.jpg" alt="The Sixth Sense" loading="lazy"><figcaption><b>Best Actor</b><br>Bruce Willis</figcaption></figure>' +
      '<figure><img src="https://image.tmdb.org/t/p/w342/b.jpg" alt="Boys Don\'t Cry" loading="lazy"><figcaption><b>Best Actress</b><br>Hilary Swank</figcaption></figure>' +
      '</div>');
    // A group with one poster has no row (Feeds would draw it the page's width).
    expect(item.content_html).toContain('<h3>Writing and craft</h3><p>');
    expect(item.content_html).not.toContain('m.jpg');
    // Nominees stay names in the text, never posters.
    const nominated = { ...board, categories: { ...board.categories, bestScreenplay: { winner: { movieId: 2 }, nominees: { a: { movieId: 9 } } } } };
    const withNominee = awardsItem({ key: 'nat', name: 'Natalie', year: '1999', board: nominated }, (id) => ({ ...titles, 9: 'Election' })[id], (id) => ({ ...posters, 9: 'https://image.tmdb.org/t/p/w342/e.jpg' })[id]);
    expect(withNominee.content_html).not.toContain('e.jpg');
    expect(withNominee.content_html).toContain('Also nominated: Election');
    // No posters known: words alone.
    expect(awardsItem({ key: 'nat', name: 'Natalie', year: '1999', board }, (id) => titles[id]).content_html).not.toContain('<img');
    expect(posterGrid([{ label: 'Best Picture', posterUrl: 'javascript:alert(1)' }])).toBe('');
  });

  it('categories fall into the story\'s parts', () => {
    expect(['Best Picture', 'Best Film', 'Best Director', 'Best Supporting Actress', 'Best Casting', 'Best Original Score', 'Best Animated Feature', 'Most Important Movie', 'Best Dog', 'Breakthrough Performance']
      .map(awardGroup)).toEqual(['picture', 'picture', 'acting', 'acting', 'craft', 'craft', 'rest', 'rest', 'rest', 'acting']);
  });

  it('a Movie Log friend\'s watches in the window become logs', () => {
    const items = externalItems({ id: 'ext-1', name: 'Brian Goegan', watches: [{ tmdbId: 568, title: 'Apollo 13', watchedAt: Date.parse('2026-10-21T00:00:00Z'), score: 9.97 }, { tmdbId: 1, title: 'Old', watchedAt: 1, score: 1 }] }, since);
    expect(items.map((i) => i.title)).toEqual(['Brian logged Apollo 13']);
    expect(items[0].content_html).toBe('<p>Rated it 9.97 out of 10.</p>');
  });

  it('buildClubFeed reads shallow keys, skips the tester, caches an external feed by its revision', async () => {
    const now = Date.parse('2026-10-27T00:00:00Z');
    const data = {
      'social/friends/me': { seth: true, 'cinemaroll-tester-example-com': true },
      'social/directory/seth/name': 'Seth Hopper',
      'seth/movieLog': { '1792808221530-x-Film': true, '1709866106769-y-Old': true },
      'seth/movieLog/1792808221530-x-Film': { movie: { id: 7, title: 'Film' }, ratings: [{ date: now - 1000, rating: 7, title: 'Film', id: 7 }] },
      'seth/settings/letterboxdUsername': null,
      'me/settings/externalFriends': { 'ext-1': { name: 'Brian Goegan', feedUrl: 'https://x/clubFeed/a/b.json' } }
    };
    const reads = [];
    const writes = {};
    const db = { get: async (p, q) => { reads.push(q ? `${p}?${q}` : p); return p in writes ? writes[p] : data[p] ?? null; }, set: async (p, v) => { writes[p] = v; } };
    const feed = await buildClubFeed({ topKey: 'me', db, now, readExternal: async () => ({ revision: 'r1', watches: [{ tmdbId: 568, title: 'Apollo 13', watchedAt: now - 2000, score: 9.9 }], awards: [] }), titleOf: async () => null });
    expect(feed.items.map((i) => i.title)).toEqual(['Seth watched Film', 'Brian logged Apollo 13']);
    expect(reads).toContain('seth/movieLog?shallow=true');
    expect(reads).not.toContain('seth/movieLog/1709866106769-y-Old');
    expect(reads.some((r) => r.startsWith('cinemaroll-tester-example-com'))).toBe(false);
    expect(writes['me/paper/club/external/ext-1'].revision).toBe('r1');
    expect(writes['me/paper/club/external/ext-1'].awardsKept).toBe(true);
  });

  it('friends\' awards wait in a pool and come out one year a week, every friend\'s board in one story', async () => {
    // Sunday 13 December 2026, afternoon: the pool's first look counts what's out there as told.
    const sun = Date.parse('2026-12-13T20:00:00Z');
    const data = {
      'social/friends/me': { knox: true, nat: true },
      'social/directory/knox/name': 'Knox Smith',
      'social/directory/nat/name': 'Natalie Grosso',
      'knox/personalAwards': { 1987: true },
      'knox/personalAwards/1987/lastUpdated': sun - 1000,
      'knox/personalAwards/1987': { lastUpdated: sun - 1000, completed: true, categories: { bestPicture: { winner: { movieId: 1, type: 'movie' } } } },
      'knox/settings/personalAwardName': "Ollie's",
      'nat/personalAwards': { 1987: true },
      'nat/personalAwards/1987/lastUpdated': 5,
      'nat/personalAwards/1987': { lastUpdated: 5, completed: true, categories: { bestPicture: { winner: { movieId: 2, type: 'movie' } } } },
      'nat/settings/personalAwardName': 'The Roses'
    };
    const writes = {};
    const db = { get: async (p) => (p in writes ? writes[p] : data[p] ?? null), set: async (p, v) => { writes[p] = v; } };
    const titles = { 1: 'Empire of the Sun (1987)', 2: 'Wings of Desire (1987)', 3: 'Broadcast News (1987)', 4: 'Raising Arizona (1987)' };
    const titleOf = async (id) => ({ title: titles[id], poster: `https://image.tmdb.org/t/p/w342/${id}.jpg` });
    const build = (now) => buildClubFeed({ topKey: 'me', db, now, readExternal: async () => null, titleOf });
    const awardsOf = (feed) => feed.items.filter((i) => i.id.startsWith('club-awards-'));

    expect(awardsOf(await build(sun))).toEqual([]);
    expect(writes['me/paper/club/awards'].seeded).toBe(true);

    // Knox fills in three old years on Monday: nothing that week.
    const mon = Date.parse('2026-12-14T15:00:00Z');
    Object.assign(data, {
      'knox/personalAwards': { 1987: true, 1988: true, 1989: true },
      'knox/personalAwards/1987/lastUpdated': mon,
      'knox/personalAwards/1987': { lastUpdated: mon, completed: true, categories: { bestPicture: { winner: { movieId: 3, type: 'movie' } } } },
      'knox/personalAwards/1988/lastUpdated': mon + 1,
      'knox/personalAwards/1988': { lastUpdated: mon + 1, completed: true, categories: { bestPicture: { winner: { movieId: 4, type: 'movie' } } } },
      'knox/personalAwards/1989/lastUpdated': mon + 2,
      'knox/personalAwards/1989': { lastUpdated: mon + 2, completed: true, categories: { bestPicture: { winner: { movieId: 4, type: 'movie' } } } }
    });
    expect(awardsOf(await build(mon))).toEqual([]);
    expect(awardsOf(await build(mon + 3 * 86400000))).toEqual([]);
    // Sunday before 7 AM Eastern: still nothing. After: one year, both friends in it.
    expect(awardsOf(await build(Date.parse('2026-12-20T06:30:00-05:00')))).toEqual([]);
    const first = awardsOf(await build(Date.parse('2026-12-20T07:15:00-05:00')));
    expect(first.map((i) => i.title)).toEqual(["1987: the club's awards"]);
    expect(first[0].content_html).toContain("2 friends have their 1987 boards in: Knox's Ollie's and Natalie's Roses. New since the club last saw 1987: Knox's Ollie's.");
    expect(first[0].content_html).toContain('<i>Broadcast News (1987)</i> for Knox; <i>Wings of Desire (1987)</i> for Natalie.');
    expect(first[0].content_html).toContain("<h3>Knox's 1987 Ollie's</h3>");
    expect(first[0].content_html).toContain('3.jpg');
    expect(first[0].content_html).toContain('2.jpg');
    // The rest of the day and week: the same one story.
    expect(awardsOf(await build(Date.parse('2026-12-22T12:00:00Z'))).map((i) => i.id)).toEqual([first[0].id]);
    // The next Sunday: one more year, told alone as before.
    const second = awardsOf(await build(Date.parse('2026-12-27T08:00:00-05:00')));
    expect(second.map((i) => i.title)).toEqual(["Knox's 1988 Ollie's: Raising Arizona (1987) for Best Picture", "1987: the club's awards"]);
    const third = awardsOf(await build(Date.parse('2027-01-03T08:00:00-05:00')));
    expect(third[0].title).toBe("Knox's 1989 Ollie's: Raising Arizona (1987) for Best Picture");
    // Nothing waiting: no story that week, and a told year doesn't come back unchanged.
    expect(awardsOf(await build(Date.parse('2027-01-10T08:00:00-05:00'))).some((i) => i.id.endsWith('2027-01-10'))).toBe(false);
    // Natalie edits 1987 again: it waits for a Sunday and comes back.
    data['nat/personalAwards/1987/lastUpdated'] = Date.parse('2027-01-12T12:00:00Z');
    expect(awardsOf(await build(Date.parse('2027-01-17T08:00:00-05:00')))[0].id).toBe('club-awards-1987-2027-01-17');
  });
});

describe('the awards pool', () => {
  it('a week starts Sunday 7 AM Eastern', () => {
    expect(awardsWeek(Date.parse('2026-12-20T06:59:00-05:00'))).toBe('2026-12-13');
    expect(awardsWeek(Date.parse('2026-12-20T07:00:00-05:00'))).toBe('2026-12-20');
    expect(awardsWeek(Date.parse('2026-12-26T23:00:00-05:00'))).toBe('2026-12-20');
    expect(awardsWeek(Date.parse('2026-07-05T07:30:00-04:00'))).toBe('2026-07-05');
  });
  it('a changed board puts its year in the pool, waiting since first seen; the oldest wait goes first, then the most boards', () => {
    const seeded = awardsQueue([{ id: 'a', year: 1987, sig: '1' }], null, 100);
    expect(seeded.waiting).toEqual({});
    const current = [{ id: 'a', year: 1987, sig: '2' }, { id: 'b', year: 1990, sig: '1' }, { id: 'c', year: 1990, sig: '1' }];
    const q = awardsQueue(current, seeded, 200);
    expect(q.waiting).toEqual({ y1987: 200, y1990: 200 });
    expect(pickAwardYear(q.waiting, current)).toBe(1990);
    expect(awardsQueue(current, { ...q, waiting: { y1987: 150 } }, 300).waiting).toEqual({ y1987: 150, y1990: 300 });
    expect(pickAwardYear({ y1987: 150, y1990: 300 }, current)).toBe(1987);
    expect(pickAwardYear({}, current)).toBeNull();
  });
  it('everyone agreeing reads as one line and one big poster', () => {
    const piece = (who) => ({ who, word: 'awards', heading: `${who}'s 1999 awards`, picture: 'Magnolia', pictureLabel: 'Best Picture', poster: 'https://image.tmdb.org/t/p/w342/m.jpg', completed: true, html: '<p>x</p><h3>And the rest</h3>', summary: '' });
    const story = clubAwardsStory({ year: 1999, pieces: [piece('Nat'), piece('Knox')], at: 0, week: '2026-12-20' });
    expect(story.content_html).toContain('Everyone agrees on the top prize: <i>Magnolia</i>.');
    expect(story.content_html).toContain('w500/m.jpg');
    expect(story.content_html).toContain('<h4>And the rest</h4>');
    expect(story.summary).toBe('Magnolia (Knox and Nat) for the top prize.');
  });
});

describe('the stored club feed', () => {
  const { storedClubBody, CLUB_STORED_MAX_AGE_MS } = require('./clubPaper.js');
  const now = Date.UTC(2026, 11, 6, 12);
  it('serves a fresh stored copy', () => {
    expect(storedClubBody({ builtAt: now - 20 * 60 * 1000, body: '{"items":[]}' }, now)).toBe('{"items":[]}');
  });
  it('builds afresh when the copy is stale, missing or odd', () => {
    expect(storedClubBody({ builtAt: now - CLUB_STORED_MAX_AGE_MS - 1, body: '{}' }, now)).toBeNull();
    expect(storedClubBody(null, now)).toBeNull();
    expect(storedClubBody({ builtAt: now, body: '' }, now)).toBeNull();
    expect(storedClubBody({ builtAt: now + 10 * 60 * 1000, body: '{}' }, now)).toBeNull();
  });
});

describe('the awards column', () => {
  const { awardsSheet, boardFacts, watchesFromLog, academyYear, academyBestPictures, writtenAwardsItem } = require('./clubPaper.js');
  const titles = { 1: 'The Departed (2006)', 2: 'Children of Men (2006)', 3: 'No Country for Old Men (2007)', 4: 'There Will Be Blood (2007)' };
  const titleOf = (id) => titles[id] || null;
  const academy = [
    { year: 2006, category: 'Best Picture', isWinner: '1', tmdb: '1', title: 'The Departed', names: [] },
    { year: 2006, category: 'Best Picture', isWinner: '0', tmdb: '9', title: 'Babel', names: [] },
    { year: 2006, category: 'Best Director', isWinner: '1', tmdb: '1', title: 'The Departed', names: [{ name: 'Martin Scorsese' }] },
    { year: 2007, category: 'Best Picture', isWinner: '1', tmdb: '3', title: 'No Country for Old Men', names: [] }
  ];
  const board = (picture, director) => ({ completed: true, lastUpdated: Date.parse('2026-12-01T00:00:00Z'), categories: { bestPicture: { winner: { movieId: picture, type: 'movie' }, nominees: [{ movieId: 2, type: 'movie' }] }, bestDirector: { winner: { movieId: picture, type: 'person', name: director } } } });

  it('puts the boards, their other years, the Academy and when they logged the winners on one sheet', () => {
    const knox = { who: 'Knox', awardsName: "Ollie's", fresh: true, completed: true, touched: Date.parse('2026-12-01T00:00:00Z'), cats: boardFacts({ cr: board(1, 'Martin Scorsese') }, titleOf), others: [{ year: 2007, cats: boardFacts({ cr: board(3, 'Martin Scorsese') }, titleOf) }], watches: watchesFromLog({ a: { movie: { id: 1 }, ratings: [{ date: Date.parse('2016-05-01T16:00:00Z'), rating: 8 }, { date: Date.parse('2026-11-28T16:00:00Z'), rating: 9.25 }] } }) };
    const nat = { who: 'Natalie', awardsName: 'The Roses', completed: true, cats: boardFacts({ cr: board(1, 'Alfonso Cuarón') }, titleOf), others: [], watches: {} };
    const { facts, posterChoices } = awardsSheet({ year: 2006, friends: [knox, nat], academy: academyYear(academy, 2006), academyPictures: academyBestPictures(academy), posters: { 'The Departed (2006)': 'https://image.tmdb.org/t/p/w342/1.jpg', 'Zodiac (2007)': 'https://x/z.jpg' } });
    const k = facts.friends[0];
    expect(k.theirAwardsAreCalled).toBe("Ollie's");
    expect(k.picks[0]).toMatchObject({ category: 'Best Picture', winner: 'The Departed (2006)', alsoNominated: ['Children of Men (2006)'], academy: 'won the Oscar', winnerWatched: { firstLogged: 'May 1, 2016', yearsAfterRelease: 10, timesLogged: 2, lastLogged: 'November 28, 2026', latestRating: 9.25 } });
    expect(k.picks[1]).toMatchObject({ winner: 'Martin Scorsese (The Departed (2006))', academy: 'won the Oscar' });
    expect(facts.friends[1].picks[1].academy).toBe('not nominated by the Academy');
    expect(k.otherYears.bestPictures).toEqual([{ year: 2007, film: 'No Country for Old Men (2007)' }]);
    expect(k.otherYears.winnersWhoWonInOtherYearsToo[0].name).toBe('Martin Scorsese');
    expect(k.bestPictureSameAsAcademy).toBe('2 of 2 years they and the Academy both have');
    expect(facts.agreements).toEqual([{ category: 'Best Picture', winner: 'The Departed (2006)', friends: ['Knox', 'Natalie'] }]);
    expect(facts.theAcademyThatYear['Best Picture']).toEqual({ won: ['The Departed'], nominated: ['Babel'] });
    expect(posterChoices).toEqual(['The Departed (2006)']);
  });

  it('a Movie Log board reads the same way', () => {
    const cats = boardFacts({ ml: { categories: [{ label: 'Best Director', winners: ['Martin Scorsese <i>(The Departed)</i>'], nominees: [] }], picks: [{ label: 'Best Director', film: 'The Departed', person: 'Martin Scorsese', tmdbId: 1 }] } }, titleOf);
    expect(cats[0].winner).toEqual({ film: 'The Departed (2006)', filmId: 1, person: 'Martin Scorsese' });
  });

  it('the written piece keeps its posters and puts the full boards at the foot', () => {
    const item = writtenAwardsItem({
      year: 2006,
      week: '2026-12-27',
      at: 0,
      story: { headline: 'Everyone goes to Boston', dek: 'The club agrees.', paragraphs: [{ heading: '', text: 'All for *The Departed* & more.', poster: 'The Departed (2006)' }, { heading: 'Then', text: 'Again.', poster: 'The Departed (2006)' }] },
      pieces: [{ who: 'Knox', heading: "Knox's 2006 Ollie's", completed: true, html: '<h3>And the rest</h3><p>x</p>' }],
      posters: { 'The Departed (2006)': 'https://image.tmdb.org/t/p/w342/1.jpg' },
      image: 'https://image.tmdb.org/t/p/w342/1.jpg'
    });
    expect(item.id).toBe('club-awards-2006-2026-12-27');
    expect(item.title).toBe('Everyone goes to Boston');
    expect(item.summary).toBe('The club agrees.');
    expect(item.content_html).toContain('<p>All for <i>The Departed</i> &amp; more.</p><figure><img src="https://image.tmdb.org/t/p/w500/1.jpg"');
    expect(item.content_html.match(/<figure>/g)).toHaveLength(1);
    expect(item.content_html).toContain("<hr><h3>The full board</h3><h4>Knox's 2006 Ollie's</h4><h5>And the rest</h5>");
  });

  it("on the Sunday turn the writer gets the sheet; a failure tells the year plainly; a reader's live build never turns the week", async () => {
    const sun = Date.parse('2026-12-13T20:00:00Z');
    const data = {
      'social/friends/me': { knox: true },
      'social/directory/knox/name': 'Knox Smith',
      'knox/personalAwards': { 2006: true },
      'knox/personalAwards/2006/lastUpdated': 5,
      'knox/personalAwards/2006': board(1, 'Martin Scorsese'),
      'knox/movieLog': { a: { movie: { id: 1 }, ratings: [{ date: Date.parse('2016-05-01T16:00:00Z'), rating: 8 }] } }
    };
    const writes = {};
    const db = { get: async (p) => (p in writes ? writes[p] : data[p] ?? null), set: async (p, v) => { writes[p] = v; } };
    const filmTitle = async (id) => ({ title: titles[id], poster: `https://image.tmdb.org/t/p/w342/${id}.jpg` });
    const sheets = [];
    let fail = false;
    const writeAwards = async (facts, recent) => {
      sheets.push({ facts, recent });
      if (fail) throw new Error('model down');
      return { headline: `Boston, ${facts.filmYear}`, angle: 'the Academy agrees', dek: 'Knox and the Academy.', paragraphs: [{ heading: '', text: 'One.', poster: 'The Departed (2006)' }, { heading: '', text: 'Two.', poster: '' }] };
    };
    const build = (now, extra = {}) => buildClubFeed({ topKey: 'me', db, now, readExternal: async () => null, titleOf: filmTitle, writeAwards, academyRecords: async () => academy, ...extra });
    const awardsOf = (feed) => feed.items.filter((i) => i.id.startsWith('club-awards-'));
    await build(sun);
    data['knox/personalAwards/2006/lastUpdated'] = sun + 1000;
    // A live build (turnWeek false) on the Sunday: nothing, and the week is still open.
    expect(awardsOf(await build(Date.parse('2026-12-20T08:00:00-05:00'), { turnWeek: false }))).toEqual([]);
    expect(sheets).toHaveLength(0);
    const first = awardsOf(await build(Date.parse('2026-12-20T08:15:00-05:00')));
    expect(first.map((i) => i.title)).toEqual(['Boston, 2006']);
    expect(first[0].content_html).toContain('<h4>Knox\'s 2006 awards</h4>');
    expect(sheets[0].facts.friends[0].picks[0]).toMatchObject({ academy: 'won the Oscar', winnerWatched: { firstLogged: 'May 1, 2016', yearsAfterRelease: 10 } });
    expect(writes['me/paper/club/awards'].recent).toEqual([{ headline: 'Boston, 2006', angle: 'the Academy agrees' }]);
    // By hand: the year again, under an id of its own, the pool untouched.
    const again = awardsOf(await build(Date.parse('2026-12-20T09:00:00-05:00'), { rewriteYear: 2006 }));
    expect(again).toHaveLength(2);
    expect(again[0].id).toMatch(/^club-awards-2006-2026-12-20-r/);
    expect(sheets[1].recent).toEqual([{ headline: 'Boston, 2006', angle: 'the Academy agrees' }]);
    // The writer failing: the old story, so the year is never lost.
    fail = true;
    data['knox/personalAwards/2006/lastUpdated'] = sun + 5000;
    const plainWeek = awardsOf(await build(Date.parse('2026-12-27T08:00:00-05:00')));
    expect(plainWeek[0].title).toBe("Knox's 2006 awards: The Departed (2006) for Best Picture");
  });
});
