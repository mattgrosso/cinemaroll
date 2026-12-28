import { describe, it, expect, beforeEach } from 'vitest';
import { createRequire } from 'module';
import { publishFeedV2 } from '@/assets/javascript/filmClubSyncPublisher.js';
import { pushId, firebaseKeyCompare } from '@/assets/javascript/filmClubSync.js';

// The push sweep's per-feed reader (Film Club issue #7): one read per feed
// per run whoever follows it, deltas once a copy is kept, counted.
const require = createRequire(import.meta.url);
const { createExternalFeedReads, kindOf } = require('../../aws-lambda/externalFeedReads.js');

const DB = 'https://db.firebaseio.com';
const OWNER = 'brian';
const SECRET = 'feedsecret1234567890';
const FEED_URL = `${DB}/clubFeed/${OWNER}/${SECRET}.json`;
const movie = (id, rating = 7) => ({ tmdbId: id, title: `Film ${id}`, rating, posterPath: null, year: 2000 });
const many = (n, rating = 7) => Array.from({ length: n }, (_, i) => movie(i + 1, rating));
const feedOf = (movies) => ({ format: 'film-club/1', source: 'movielog', name: 'Brian', marker: 1, movieCount: movies.length, movies });

class FakeDb {
  constructor () { this.tree = {}; this.log = []; this.deny = null; this.onRead = null; this.clock = 1700000000000; }
  parts (path) { return String(path).split('/').filter(Boolean); }
  get (path) { let node = this.tree; for (const part of this.parts(path)) { if (node == null || typeof node !== 'object') return null; node = node[part]; } return node === undefined ? null : node; }
  set (path, value) {
    const parts = this.parts(path); let node = this.tree;
    for (const part of parts.slice(0, -1)) { if (node[part] == null || typeof node[part] !== 'object') node[part] = {}; node = node[part]; }
    const last = parts[parts.length - 1];
    if (value === null || value === undefined) delete node[last]; else node[last] = JSON.parse(JSON.stringify(value));
  }
  update (updates) { this.log.push({ update: Object.keys(updates) }); for (const [path, value] of Object.entries(updates)) this.set(path, value); }
  io () {
    const self = this;
    return {
      get: (path) => Promise.resolve(self.get(path)),
      firstIndexKeys: (path) => Promise.resolve(Object.keys(self.get(path) || {}).sort(firebaseKeyCompare).slice(0, 2)),
      update: (updates) => { self.update(updates); return Promise.resolve(); },
      newKey: () => { self.clock += 1; return pushId(self.clock, () => 7); },
      randomHex: () => 'e'.repeat(31) + ((self.log.length % 16).toString(16))
    };
  }
  // REST: /path.json?orderBy="$key"&startAt="k"&endAt="k"&limitToFirst=N
  fetch () {
    const self = this;
    return async (url) => {
      self.log.push({ fetch: url.replace(DB, '') });
      const u = new URL(url);
      const path = u.pathname.replace(/\.json$/, '');
      if (self.drop && path.startsWith(self.drop)) throw new TypeError('Load failed');
      if (self.deny && path.startsWith(self.deny.path)) return { ok: false, status: self.deny.status, json: async () => null };
      // The live database refuses an empty key bound (Sentry, 2026-10-11).
      if (['startAt', 'endAt'].some((p) => u.searchParams.get(p) === '""')) return { ok: false, status: 400, json: async () => null };
      let value = self.get(path);
      if (u.searchParams.get('orderBy') === '"$key"' && value && typeof value === 'object') {
        let keys = Object.keys(value).sort(firebaseKeyCompare);
        const startAt = u.searchParams.get('startAt'); const endAt = u.searchParams.get('endAt'); const limit = Number(u.searchParams.get('limitToFirst'));
        if (startAt) keys = keys.filter((k) => firebaseKeyCompare(k, JSON.parse(startAt)) >= 0);
        if (endAt) keys = keys.filter((k) => firebaseKeyCompare(k, JSON.parse(endAt)) <= 0);
        if (limit) keys = keys.slice(0, limit);
        value = Object.fromEntries(keys.map((k) => [k, value[k]]));
      }
      if (self.onRead) await self.onRead(path);
      return { ok: true, status: 200, headers: new Map(), json: async () => value, text: async () => JSON.stringify(value) };
    };
  }
  reads (kind) { return this.log.filter((e) => e.fetch && e.fetch.includes(`/${kind}`)).length; }
  resetLog () { this.log = []; }
}


const memoryStore = () => { let saved = []; return { saves: 0, load: async () => saved, save: async function (entries) { this.saves += 1; saved = JSON.parse(JSON.stringify(entries)); } }; };

let db;
let lastPublished;
const publish = async (movies) => { const r = await publishFeedV2({ owner: OWNER, secret: SECRET, feed: feedOf(movies), databaseUrl: DB, io: db.io(), lastPublished, now: 123 }); lastPublished = r?.published ?? r; return r; };

beforeEach(() => { db = new FakeDb(); lastPublished = undefined; });

describe('the push sweep reading a friend\'s feed', () => {
  it('takes one snapshot, then only head reads, then a delta, and shares each read between subscribers', async () => {
    db.set(`clubFeed/${OWNER}/${SECRET}/revision`, null);
    await publish(many(300));
    const store = memoryStore();
    const reads = createExternalFeedReads({ fetchImpl: db.fetch(), store });

    reads.beginRun();
    const [a, b] = await Promise.all([reads.read(FEED_URL), reads.read(FEED_URL)]);
    expect(a.status).toBe('v2');
    expect(b).toBe(a);
    expect(a.feed.movies).toHaveLength(300);
    let s = reads.summary();
    expect(s.snapshots).toBe(1);
    expect(s.snapshotPage).toBe(2);
    expect(s.accountsServed).toBe(1);
    expect(s.fullBody).toBe(0);
    expect(s.bytes).toBeGreaterThan(0);
    await reads.save();

    // A cold start: a fresh reader over the kept copy reads only the heads.
    const cold = createExternalFeedReads({ fetchImpl: db.fetch(), store });
    cold.beginRun();
    expect((await cold.read(FEED_URL)).revision).toBe(a.revision);
    s = cold.summary();
    expect(s).toMatchObject({ unchanged: 1, snapshotPage: 0, deltaPage: 0, fullBody: 0, requests: 2 });

    await publish([...many(299), movie(300, 9)]);
    cold.beginRun();
    const moved = await cold.read(FEED_URL);
    expect(moved.revision).not.toBe(a.revision);
    expect(moved.feed.movies.find((m) => m.tmdbId === 300).rating).toBe(9);
    expect(cold.summary()).toMatchObject({ deltas: 1, snapshots: 0, snapshotPage: 0, fullBody: 0 });
  });

  it('reads the legacy way when its kept copies cannot be loaded, rather than bootstrapping every run', async () => {
    await publish(many(3));
    const reads = createExternalFeedReads({ fetchImpl: db.fetch(), store: { load: async () => { throw new Error('denied'); }, save: async () => {} } });
    reads.beginRun();
    expect(await reads.read(FEED_URL)).toEqual({ status: 'v1', reason: 'store-unreadable' });
    expect(reads.summary().requests).toBe(0);
  });

  it('names each request by kind', () => {
    expect(kindOf(`${DB}/clubFeedSync/o/s/meta.json`)).toBe('head');
    expect(kindOf(`${DB}/clubFeed/o/s/revision.json`)).toBe('revisionCheck');
    expect(kindOf(`${DB}/clubFeedSync/o/s/movies.json?orderBy=%22%24key%22`)).toBe('snapshotPage');
    expect(kindOf(`${DB}/clubFeedSync/o/s/changes.json?x=1`)).toBe('deltaPage');
    expect(kindOf(FEED_URL)).toBe('fullBody');
  });
});
