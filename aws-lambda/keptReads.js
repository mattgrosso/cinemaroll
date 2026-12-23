// The last answer to each database read, kept between runs, so a read can be
// asked for "only if changed" (2026-12-23).
//
// The database gives every answer a tag (`X-Firebase-ETag: true` asks for it);
// a repeat read that carries the tag back (`If-None-Match`) gets 304 and no
// body when the node has not moved, and Google bills only what it sends. The
// quarter-hour sweeps read the same nodes every run: with nobody awake they
// were about 12 MB an hour, 290 MB a day, most of the database's download.
//
// Keeping the answers in memory was not enough: these functions run fifteen
// minutes apart and Lambda starts a fresh copy nearly every time (measured:
// the push function started cold on 9 of 9 runs). So the answers live in one
// small private object per function, s3://cinemaroll-lambda-cache/<name>.json.gz
// (same region, so reading it is free; deleted after a week if a function
// stops using it). One read of it on a cold start, one write at the end of a
// run that learned something new.
//
// It can only save a download, never change an answer: a 304 means the kept
// text IS what the database holds. Every failure (no bucket, no permission,
// a damaged file) falls back to plain reads.
const zlib = require('zlib');

const BUCKET = process.env.KEPT_READS_BUCKET || 'cinemaroll-lambda-cache';

// The AWS SDK is part of the Lambda runtime, not of the bundle, so it is
// loaded only when first used (the deploy's load check runs without it).
function s3Store (name, { bucket = BUCKET } = {}) {
  let client = null;
  const s3 = () => {
    const { S3Client, GetObjectCommand, PutObjectCommand } = require('@aws-sdk/client-s3');
    client = client || new S3Client({});
    return { client, GetObjectCommand, PutObjectCommand };
  };
  const Key = `${name}.json.gz`;
  return {
    async load () {
      const { client: c, GetObjectCommand } = s3();
      let res;
      try { res = await c.send(new GetObjectCommand({ Bucket: bucket, Key })); } catch (error) {
        if (error && (error.name === 'NoSuchKey' || error.$metadata?.httpStatusCode === 404)) return [];
        throw error;
      }
      const bytes = Buffer.from(await res.Body.transformToByteArray());
      return JSON.parse(zlib.gunzipSync(bytes).toString('utf8'));
    },
    async save (entries) {
      const { client: c, PutObjectCommand } = s3();
      await c.send(new PutObjectCommand({ Bucket: bucket, Key, Body: zlib.gzipSync(JSON.stringify(entries)), ContentType: 'application/json', ContentEncoding: 'gzip' }));
    }
  };
}

/**
 * { get(path) → { etag, text } | null, set(path, etag, text), drop(path), save() }.
 * `store` is { load() → [[path, { etag, text }]…], save(entries) }; tests pass a fake.
 */
// The store gets a deadline of its own: a sweep must never wait on it.
const within = (promise, ms, what) => Promise.race([
  promise,
  new Promise((resolve, reject) => { const t = setTimeout(() => reject(new Error(`${what} took over ${ms / 1000}s`)), ms); if (t.unref) t.unref(); })
]);

// The cap is on entries, well above what a run reads: at 150 the newsletter
// sweep (one read per friend's log entry) filled it within the hour, pushed out
// answers it needed again on the next run and re-downloaded them every time.
function createKeptReads ({ name, store = s3Store(name), maxEntries = 2500,maxBytes = 2e6, maxTotal = 8e6, deadlineMs = 4000, log = () => {} } = {}) {
  let map = null;
  let loading = null;
  let dirty = false;
  // What this run asked for, for one log line at the end: the only honest measure of what the sweeps download.
  let tally = { asked: 0, unchanged: 0, bytes: 0, big: [] };
  const load = () => {
    loading = loading || Promise.resolve()
      .then(() => within(store.load(), deadlineMs, 'loading'))
      .then((entries) => { map = new Map(Array.isArray(entries) ? entries.filter((e) => Array.isArray(e) && e[1] && typeof e[1].etag === 'string' && typeof e[1].text === 'string') : []); })
      .catch((error) => { log(`kept reads: could not load (${error.message}); reading plainly`); map = new Map(); });
    return loading;
  };
  return {
    // A read moves its entry to the back, so what gets trimmed is what no run asks for any more.
    async get (path) {
      await load();
      const had = map.get(path);
      if (!had) return null;
      map.delete(path); map.set(path, had);
      return had;
    },
    set (path, etag, text) {
      if (!map) return;
      map.delete(path); // newest last, so the oldest is trimmed first
      if (!etag || typeof text !== 'string' || text.length > maxBytes) { dirty = true; return; }
      map.set(path, { etag, text });
      while (map.size > maxEntries) map.delete(map.keys().next().value);
      dirty = true;
    },
    note (path, bytes) {
      tally.asked++;
      if (bytes === null) { tally.unchanged++; return; }
      tally.bytes += bytes;
      if (bytes > 50000) tally.big.push(`${path.split('/').slice(1, 4).join('/') || path} ${Math.round(bytes / 1000)}KB`);
    },
    drop (path) { if (map && map.delete(path)) dirty = true; },
    /** Write the answers back if this run learned any. Never throws. */
    async save () {
      if (tally.asked) log(`kept reads: ${tally.asked} asked, ${tally.unchanged} unchanged, ${Math.round(tally.bytes / 1000)} KB downloaded${tally.big.length ? ` (${tally.big.slice(0, 8).join('; ')})` : ''}`);
      tally = { asked: 0, unchanged: 0, bytes: 0, big: [] };
      if (!map || !dirty) return false;
      dirty = false;
      let total = 0;
      for (const v of map.values()) total += v.text.length;
      while (total > maxTotal && map.size) { const k = map.keys().next().value; total -= map.get(k).text.length; map.delete(k); }
      try { await within(store.save([...map.entries()]), deadlineMs, 'saving'); return true; } catch (error) { log(`kept reads: could not save (${error.message})`); return false; }
    },
    size: () => (map ? map.size : 0)
  };
}

/**
 * One "only if changed" read. `fetchJson(headers)` does the request and hands
 * back the Response. Returns the parsed value; throws what `onError(res)` makes
 * for a failed read.
 */
async function readIfChanged (kept, path, fetchJson, onError) {
  const had = await kept.get(path);
  const headers = { 'X-Firebase-ETag': 'true' };
  if (had) headers['If-None-Match'] = had.etag;
  const res = await fetchJson(headers);
  if (res.status === 304 && had) { if (kept.note) kept.note(path, null); return JSON.parse(had.text); }
  if (!res.ok) throw onError(res);
  const text = await res.text();
  if (kept.note) kept.note(path, text.length);
  const etag = res.headers && typeof res.headers.get === 'function' ? res.headers.get('etag') : null;
  kept.set(path, etag, text);
  return JSON.parse(text);
}

module.exports = { createKeptReads, readIfChanged, s3Store };
