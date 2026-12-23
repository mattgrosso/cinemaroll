// Reads a whole Realtime Database in pieces.
//
// The backup used to ask for the root in one read. On 2026-12-12 the
// database passed what one read may return (256 MB) and the answer became
// "The specified payload is too large, please request a location with less
// data". The admin SDK only logs that and waits for ever, so the backup hung,
// and the deploy that runs it first hung with it. No backup had been taken
// since 12:48 that day when it was noticed.
//
// So: list a place's children (a "shallow" read, which is tiny), read each
// child on its own, and if a child is itself too large, do the same to it.
// `get(path, { shallow })` does the reading and resolves to
// `{ ok: true, value }` or `{ ok: false, tooLarge: true|false, message }`,
// so this file has no network in it and can be tested.

export const PARALLEL = 4;

async function inBatches (items, size, work) {
  const out = new Array(items.length);
  let next = 0;
  const lane = async () => {
    while (next < items.length) {
      const index = next++;
      out[index] = await work(items[index], index);
    }
  };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, lane));
  return out;
}

const join = (path, key) => (path ? `${path}/${key}` : key);

/**
 * The value at `path` ('' is the root). `whole: false` skips the attempt to
 * read the place in one go (the root is known to be too large).
 */
export async function readTree (get, path = '', { whole = true, onSplit = () => {}, splitFirst = () => false } = {}) {
  // `splitFirst(path)` true: go straight to the children (the kept copy's
  // call: a big place is cheaper asked for piece by piece "only if changed").
  if (whole && !splitFirst(path)) {
    const all = await get(path, { shallow: false });
    if (all.ok) return all.value;
    if (!all.tooLarge) throw new Error(`reading /${path}: ${all.message}`);
    onSplit(path);
  }
  const listing = await get(path, { shallow: true });
  if (!listing.ok) throw new Error(`listing /${path}: ${listing.message}`);
  const shallow = listing.value;
  // Nothing there, or a single value and not a place with children.
  if (shallow === null || typeof shallow !== 'object') return shallow;
  const keys = Object.keys(shallow);
  const values = await inBatches(keys, PARALLEL, (key) => (
    // A child that is a plain value came back whole in the listing.
    shallow[key] !== true ? shallow[key] : readTree(get, join(path, key), { onSplit, splitFirst })
  ));
  const out = {};
  keys.forEach((key, index) => { if (values[index] !== null && values[index] !== undefined) out[key] = values[index]; });
  return out;
}

/**
 * A `get` over the database's REST interface. `token()` resolves to an access
 * token. With `kept` (a `keptCopy`), a whole read is asked for only if it
 * changed since the last backup: a 304 has no body and the last backup's
 * copy of that place is used, which a 304 proves is what the database holds.
 */
export function restGetter (databaseURL, token, { fetchImpl = fetch, timeoutMs = 180000, kept = null } = {}) {
  return async (path, { shallow }) => {
    const where = path.split('/').filter(Boolean).map(encodeURIComponent).join('/');
    const url = `${databaseURL}/${where}.json${shallow ? '?shallow=true' : ''}`;
    let response;
    try {
      const extra = kept && !shallow ? kept.headersFor(path) : {};
      response = await fetchImpl(url, { headers: { Authorization: `Bearer ${await token()}`, ...extra }, signal: AbortSignal.timeout(timeoutMs) });
    } catch (error) {
      return { ok: false, tooLarge: false, message: error?.message || String(error) };
    }
    if (kept && !shallow && response.status === 304) return { ok: true, value: kept.unchanged(path) };
    if (response.ok && kept && !shallow) {
      const text = await response.text();
      kept.changed(path, response.headers?.get?.('etag') || null, text.length);
      return { ok: true, value: JSON.parse(text) };
    }
    if (response.ok) return { ok: true, value: await response.json() };
    const text = await response.text().catch(() => '');
    return { ok: false, tooLarge: response.status === 413 || /too large/i.test(text), message: `${response.status} ${text.slice(0, 200)}` };
  };
}

/**
 * Writes the database as one JSON object without ever holding it all, or
 * its text, at once: the day it passed one read it also passed the longest
 * string Node can make ("Invalid string length" from JSON.stringify), so the
 * text is written a piece at a time. `put(text)` writes; the top-level
 * places are read one after another (each in pieces if it must be), and a
 * place is written key by key down to `depth` so no single piece of text is
 * a whole account. Resolves to the top-level keys written.
 */
export async function writeTree (get, put, { depth = 2, onSplit = () => {}, onKey = () => {}, splitFirst = () => false } = {}) {
  const listing = await get('', { shallow: true });
  if (!listing.ok) throw new Error(`listing /: ${listing.message}`);
  const top = listing.value && typeof listing.value === 'object' ? listing.value : {};
  const written = [];
  await put('{');
  for (const key of Object.keys(top)) {
    const value = top[key] !== true ? top[key] : await readTree(get, key, { onSplit, splitFirst });
    if (value === null || value === undefined) continue;
    await put(`${written.length ? ',' : ''}${JSON.stringify(key)}:`);
    await putValue(put, value, depth - 1);
    written.push(key);
    onKey(key);
  }
  await put('}');
  return written;
}

async function putValue (put, value, depth) {
  const plain = value === null || typeof value !== 'object';
  if (plain || depth <= 0) {
    let text;
    try {
      text = JSON.stringify(value);
    } catch (error) {
      // Too long for one string even this far down: go a level further.
      if (plain || !(error instanceof RangeError)) throw error;
      text = null;
    }
    if (text !== null) { await put(text); return; }
  }
  if (Array.isArray(value)) {
    await put('[');
    for (let index = 0; index < value.length; index += 1) {
      if (index) await put(',');
      await putValue(put, value[index] === undefined ? null : value[index], depth - 1);
    }
    await put(']');
    return;
  }
  await put('{');
  let first = true;
  for (const [key, child] of Object.entries(value)) {
    if (child === undefined) continue;
    await put(`${first ? '' : ','}${JSON.stringify(key)}:`);
    first = false;
    await putValue(put, child, depth - 1);
  }
  await put('}');
}

/**
 * The last backup, kept so the next one asks only for what changed
 * (2026-12-23). Every backup was a whole download of the database, about
 * 100 MB, two or three times a day before deploys: more than half of what the
 * database sent out. Now each place is asked for with the tag the database
 * gave it last time (`etags`, path -> tag, saved beside the backups); an
 * unchanged place answers 304 with no body and its copy comes from `prior`
 * (the last backup, parsed). A place that was big last time (over
 * `splitAboveBytes`) is asked for child by child, so one new rating costs that
 * film, not the whole log. With no `prior` this is a plain full read.
 */
export function keptCopy ({ prior = null, etags = {}, splitAboveBytes = 2e6, maxDepth = 5 } = {}) {
  const fresh = {};
  const tally = { unchanged: 0, changed: 0, bytes: 0 };
  const priorAt = (path) => path.split('/').filter(Boolean)
    .reduce((node, key) => (node !== null && typeof node === 'object' && Object.prototype.hasOwnProperty.call(node, key) ? node[key] : undefined), prior);
  return {
    headersFor (path) {
      const headers = { 'X-Firebase-ETag': 'true' };
      if (prior && etags[path] && priorAt(path) !== undefined) headers['If-None-Match'] = etags[path];
      return headers;
    },
    unchanged (path) {
      tally.unchanged += 1;
      fresh[path] = etags[path];
      return priorAt(path);
    },
    changed (path, etag, bytes) {
      tally.changed += 1;
      tally.bytes += bytes;
      if (etag) fresh[path] = etag;
    },
    splitFirst (path) {
      if (!prior || path.split('/').filter(Boolean).length >= maxDepth) return false;
      const node = priorAt(path);
      if (node === null || typeof node !== 'object') return false;
      let size = 0;
      try { size = JSON.stringify(node).length; } catch { return true; }
      return size > splitAboveBytes;
    },
    etags: () => fresh,
    tally
  };
}
