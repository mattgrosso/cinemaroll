import { describe, it, expect } from 'vitest';
import { readTree, writeTree, restGetter, keptCopy } from '../../scripts/readDatabaseTree.mjs';

// 2026-12-12: the database passed what one read may return, the admin SDK
// hung on the refusal instead of failing, and the backup (and the deploy
// behind it) hung with it. The backup now reads in pieces.
const at = (tree, path) => path.split('/').filter(Boolean).reduce((node, key) => (node == null ? null : node[key]), tree);

// A database where any read of more than `limit` leaves is refused.
function fakeGet (tree, limit, log = []) {
  const leaves = (node) => (node !== null && typeof node === 'object' ? Object.values(node).reduce((n, child) => n + leaves(child), 0) : 1);
  return async (path, { shallow }) => {
    log.push(`${shallow ? 'list' : 'read'} /${path}`);
    const node = at(tree, path) ?? null;
    if (shallow) {
      if (node === null || typeof node !== 'object') return { ok: true, value: node };
      return { ok: true, value: Object.fromEntries(Object.entries(node).map(([key, child]) => [key, typeof child === 'object' ? true : child])) };
    }
    if (leaves(node) > limit) return { ok: false, tooLarge: true, message: '413 too large' };
    return { ok: true, value: node };
  };
}

const tree = {
  alice: { movieLog: { a: { title: 'A', score: 9 }, b: { title: 'B', score: 7 } }, settings: { lastTweak: 5 } },
  bob: { movieLog: { c: { title: 'C', score: 3 } } },
  version: 4,
  bugReports: { one: { text: 'hi' } }
};

describe('reading a database too large for one read', () => {
  it('comes back whole, whatever had to be split', async () => {
    for (const limit of [1, 2, 3, 5, 100]) {
      expect(await readTree(fakeGet(tree, limit), '', { whole: false }), `limit ${limit}`).toEqual(tree);
    }
  });

  it('never asks for the root in one go, and only splits what is refused', async () => {
    const log = [];
    const split = [];
    await readTree(fakeGet(tree, 3, log), '', { whole: false, onSplit: (path) => split.push(path) });
    expect(log).not.toContain('read /');
    expect(log[0]).toBe('list /');
    // alice is five leaves and her log four (both refused, split); bob is two (one read).
    expect(split).toEqual(['alice', 'alice/movieLog']);
    expect(log).toContain('read /bob');
    expect(log).not.toContain('list /bob');
    // A plain value at the top came with the listing: no read of its own.
    expect(log).not.toContain('read /version');
  });

  it('a failure that is not about size stops the backup rather than writing half of one', async () => {
    const broken = async (path, { shallow }) => (shallow ? { ok: true, value: { a: true } } : { ok: false, tooLarge: false, message: '401 nope' });
    await expect(readTree(broken, '', { whole: false })).rejects.toThrow(/reading \/a: 401 nope/);
  });

  it('an empty database is an empty backup', async () => {
    expect(await readTree(fakeGet({}, 10), '', { whole: false })).toEqual({});
  });
});

// The same day it also passed the longest string Node can make, so the text
// is written a piece at a time.
describe('writing the backup a piece at a time', () => {
  it('the pieces join into the same database, and no piece is a whole account', async () => {
    for (const limit of [1, 3, 100]) {
      const pieces = [];
      const keys = await writeTree(fakeGet(tree, limit), async (text) => { pieces.push(text); });
      expect(JSON.parse(pieces.join('')), `limit ${limit}`).toEqual(tree);
      expect(keys).toEqual(['alice', 'bob', 'version', 'bugReports']);
      expect(pieces.some((piece) => piece.includes('"movieLog"') && piece.includes('"settings"'))).toBe(false);
    }
  });

  it('awkward keys and values survive', async () => {
    const odd = { 'a "quoted" key': { 'x/y': [1, 2, { z: null }], t: 'tab\there' }, n: 0, f: false };
    const pieces = [];
    await writeTree(fakeGet(odd, 100), async (text) => { pieces.push(text); });
    expect(JSON.parse(pieces.join(''))).toEqual(odd);
  });
});

describe('the REST reader', () => {
  it('asks for the right address with the token, and knows a size refusal from any other', async () => {
    const asked = [];
    const fetchImpl = async (url, options) => {
      asked.push([url, options.headers.Authorization]);
      if (url.includes('big')) return { ok: false, status: 400, text: async () => '{"error":"Payload is too large"}' };
      if (url.includes('gone')) return { ok: false, status: 401, text: async () => 'Unauthorized' };
      return { ok: true, json: async () => ({ fine: 1 }) };
    };
    const get = restGetter('https://db.example', async () => 'tok', { fetchImpl });
    expect(await get('users/a b/log', { shallow: true })).toEqual({ ok: true, value: { fine: 1 } });
    expect(asked[0]).toEqual(['https://db.example/users/a%20b/log.json?shallow=true', 'Bearer tok']);
    expect((await get('big', { shallow: false })).tooLarge).toBe(true);
    const refused = await get('gone', { shallow: false });
    expect(refused.ok).toBe(false);
    expect(refused.tooLarge).toBe(false);
    expect((await get('', { shallow: true })).ok).toBe(true);
    expect(asked[3][0]).toBe('https://db.example/.json?shallow=true');
  });
});

// 2026-12-23: every backup downloaded the whole database (~100 MB) two or
// three times a day, more than half of what the database sent out. A backup
// now asks each place "only if changed" against the last one.
describe('a backup that downloads only what changed', () => {
  const tagOf = (value) => `t${JSON.stringify(value ?? null).length}-${JSON.stringify(value ?? null)}`;
  // A database over REST that hands out tags and honours If-None-Match.
  function fakeRest (db) {
    const log = [];
    const fetchImpl = async (url, { headers }) => {
      const path = decodeURIComponent(url.replace('https://db.example/', '').replace(/\.json.*$/, ''));
      const shallow = url.includes('shallow=true');
      const node = at(db, path) ?? null;
      if (shallow) {
        log.push(`list /${path}`);
        const value = node !== null && typeof node === 'object' ? Object.fromEntries(Object.entries(node).map(([k, v]) => [k, typeof v === 'object' && v !== null ? true : v])) : node;
        return { ok: true, status: 200, json: async () => value };
      }
      const tag = tagOf(node);
      if (headers['If-None-Match'] === tag) { log.push(`304 /${path}`); return { ok: false, status: 304, text: async () => '' }; }
      const text = JSON.stringify(node);
      log.push(`200 /${path} ${text.length}`);
      return { ok: true, status: 200, text: async () => text, json: async () => node, headers: { get: (h) => (h === 'etag' ? tag : null) } };
    };
    return { fetchImpl, log };
  }
  const backup = async (db, last) => {
    const { fetchImpl, log } = fakeRest(db);
    const kept = keptCopy({ splitAboveBytes: 60, ...last });
    const pieces = [];
    await writeTree(restGetter('https://db.example', async () => 'tok', { fetchImpl, kept }), async (t) => { pieces.push(t); }, { splitFirst: kept.splitFirst });
    return { value: JSON.parse(pieces.join('')), etags: kept.etags(), tally: kept.tally, log };
  };

  const day1 = {
    alice: { movieLog: { a: { title: 'Alien', score: 9.1 }, b: { title: 'Brazil', score: 7.4 }, c: { title: 'Casablanca', score: 9.6 } }, settings: { tweak: 5 } },
    bob: { movieLog: { d: { title: 'Dune' } } },
    version: 4
  };

  it('a second backup of an unchanged database downloads nothing and is the same backup', async () => {
    const first = await backup(day1, { prior: day1, etags: {} });
    expect(first.value).toEqual(day1);
    expect(first.tally.bytes).toBeGreaterThan(0);
    const second = await backup(day1, { prior: first.value, etags: first.etags });
    expect(second.value).toEqual(day1);
    expect(second.tally.bytes).toBe(0);
    expect(second.log.some((line) => line.startsWith('200'))).toBe(false);
  });

  it('one new rating downloads that film alone, and the backup holds the new database', async () => {
    const first = await backup(day1, { prior: day1, etags: {} });
    const day2 = structuredClone(day1);
    day2.alice.movieLog.e = { title: 'Eraserhead', score: 8 };
    day2.alice.movieLog.a.score = 9.2;
    delete day2.alice.movieLog.b;
    delete day2.bob;
    const second = await backup(day2, { prior: first.value, etags: first.etags });
    expect(second.value).toEqual(day2);
    const downloaded = second.log.filter((line) => line.startsWith('200')).map((line) => line.split(' ')[1]);
    expect(downloaded.sort()).toEqual(['/alice/movieLog/a', '/alice/movieLog/e']);
    // Next time those are known too.
    const third = await backup(day2, { prior: second.value, etags: second.etags });
    expect(third.tally.bytes).toBe(0);
  });

  it('with no last backup it is a plain whole read', async () => {
    const { value, tally, log } = await backup(day1, {});
    expect(value).toEqual(day1);
    expect(tally.unchanged).toBe(0);
    expect(log).toContain(`200 /alice ${JSON.stringify(day1.alice).length}`);
  });
});
