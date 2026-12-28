// The push sweep's reads of friends' feeds on other apps, once per FEED
// (Film Club issue #7, 2026-12-28).
//
// Before: every Cinema Roll account with a Movie Log friend read that
// friend's legacy body itself whenever its revision moved, so one change to
// Brian's feed cost his database one whole body (~1.5 MB) per subscriber.
// Now the sweep reads each feed the way the app does (spec §5.1: two head
// reads, a journal delta when it moved, a paged snapshot only on bootstrap),
// keeps one certified copy per feed across runs in a private S3 object, and
// hands that copy to every account that follows the feed. A feed that cannot
// be read as v2 falls back to the legacy path (revision child first, §3.2).
//
// Counters (agreed with Movie Log in issue #7): one log line per run with
// skipped checks (no request at all), requests by kind, unchanged results,
// deltas, snapshots, full bodies, 304s, failures and response bytes. The
// sweep never retries inside a run; a failed read waits for the next sweep.
const crypto = require('crypto');
const { refreshExternalFeed, feedFromSyncCache } = require('./filmClubSyncReader.js');
const { s3Store } = require('./keptReads.js');

const STORE_NAME = 'cinemaroll-push-feeds';

// The object is keyed by a hash, so the capability is never a key name.
const feedKey = (feedUrl) => crypto.createHash('sha256').update(String(feedUrl)).digest('hex').slice(0, 32);

function kindOf (url) {
  let path = '';
  try { path = new URL(url).pathname; } catch { return 'other'; }
  if (path.endsWith('/meta.json')) return 'head';
  if (path.endsWith('/revision.json')) return 'revisionCheck';
  if (path.endsWith('/awardsName.json')) return 'awardsName';
  if (path.endsWith('/movies.json')) return 'snapshotPage';
  if (path.endsWith('/changes.json')) return 'deltaPage';
  return 'fullBody';
}

function newCounters () {
  return {
    skipped: 0, // checks the cadence skipped: no request at all
    requests: 0,
    head: 0,
    revisionCheck: 0,
    awardsName: 0,
    snapshotPage: 0,
    deltaPage: 0,
    fullBody: 0,
    notModified: 0,
    failed: 0,
    bytes: 0,
    unchanged: 0,
    deltas: 0,
    snapshots: 0,
    fallbacks: {}, // reason → count: feeds read the legacy way this run
    accountsServed: 0 // account checks answered from a feed already read this run
  };
}

/** A fetch that counts each request by kind and the response bytes. */
function countingFetch (fetchImpl, counters) {
  return async (url, options) => {
    const kind = kindOf(url);
    counters.requests += 1;
    counters[kind] = (counters[kind] || 0) + 1;
    let res;
    try { res = await fetchImpl(url, options); } catch (error) { counters.failed += 1; throw error; }
    if (res.status === 304) { counters.notModified += 1; return res; }
    const text = await res.text();
    counters.bytes += Buffer.byteLength(text);
    if (!res.ok) counters.failed += 1;
    return { ok: res.ok, status: res.status, headers: res.headers, text: async () => text, json: async () => JSON.parse(text) };
  };
}

/**
 * { beginRun(), read(feedUrl), skipped(), fetch, summary(), save() }
 * read → { status: 'v2', feed, revision } | { status: 'v1', reason } |
 *        { status: 'unreachable' } | { status: 'revoked' }
 * `store` is { load() → [[key, cache]…], save(entries) }; tests pass a fake.
 */
function createExternalFeedReads ({ fetchImpl, store = s3Store(STORE_NAME), log = () => {} } = {}) {
  let caches = null;
  let storeOk = true;
  let dirty = false;
  let runs = new Map();
  let counters = newCounters();
  let fetch = countingFetch(fetchImpl, counters);

  async function load () {
    if (caches) return;
    try {
      caches = new Map(await store.load());
    } catch (error) {
      // Without the kept copies every run would bootstrap every feed: worse
      // than the legacy path. So this run reads the legacy way.
      storeOk = false;
      caches = new Map();
      log(`External feeds: kept copies unreadable (${error.message}); legacy reads this run`);
    }
  }

  async function readOnce (feedUrl) {
    await load();
    if (!storeOk) return { status: 'v1', reason: 'store-unreadable' };
    const key = feedKey(feedUrl);
    const cache = caches.get(key) || null;
    const pagesBefore = counters.snapshotPage;
    const result = await refreshExternalFeed({ feedUrl, cache, fetchFn: fetch });
    if (result.status === 'unchanged') {
      counters.unchanged += 1;
      return { status: 'v2', feed: feedFromSyncCache(cache), revision: cache.meta.bodyRevision };
    }
    if (result.status === 'updated') {
      if (counters.snapshotPage > pagesBefore) counters.snapshots += 1; else counters.deltas += 1;
      caches.set(key, result.cache);
      dirty = true;
      return { status: 'v2', feed: result.feed, revision: result.cache.meta.bodyRevision };
    }
    if (result.status === 'v1') {
      counters.fallbacks[result.reason || 'v1'] = (counters.fallbacks[result.reason || 'v1'] || 0) + 1;
      if (result.cache) caches.set(key, result.cache); else caches.delete(key);
      dirty = true;
      return { status: 'v1', reason: result.reason };
    }
    if (result.status === 'revoked') {
      caches.delete(key);
      dirty = true;
      return { status: 'revoked' };
    }
    return { status: 'unreachable' };
  }

  return {
    beginRun () {
      runs = new Map();
      counters = newCounters();
      fetch = countingFetch(fetchImpl, counters);
    },
    // Each feed is read at most once a run, whoever follows it.
    read (feedUrl) {
      if (runs.has(feedUrl)) { counters.accountsServed += 1; return runs.get(feedUrl); }
      const pending = readOnce(feedUrl).catch((error) => {
        log(`External feed read failed: ${error.message}`);
        return { status: 'unreachable' };
      });
      runs.set(feedUrl, pending);
      return pending;
    },
    skipped () { counters.skipped += 1; },
    // For the legacy path's own reads, so they are counted too.
    get fetch () { return fetch; },
    summary () { return { ...counters, fallbacks: { ...counters.fallbacks } }; },
    async save () {
      if (!dirty || !storeOk || !caches) return;
      try {
        await store.save([...caches.entries()]);
        dirty = false;
      } catch (error) {
        log(`External feeds: kept copies not saved (${error.message})`);
      }
    }
  };
}

module.exports = { createExternalFeedReads, countingFetch, kindOf, feedKey, newCounters, STORE_NAME };
