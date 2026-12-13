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
export async function readTree (get, path = '', { whole = true, onSplit = () => {} } = {}) {
  if (whole) {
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
    shallow[key] !== true ? shallow[key] : readTree(get, join(path, key), { onSplit })
  ));
  const out = {};
  keys.forEach((key, index) => { if (values[index] !== null && values[index] !== undefined) out[key] = values[index]; });
  return out;
}

/** A `get` over the database's REST interface. `token()` resolves to an access token. */
export function restGetter (databaseURL, token, { fetchImpl = fetch, timeoutMs = 180000 } = {}) {
  return async (path, { shallow }) => {
    const where = path.split('/').filter(Boolean).map(encodeURIComponent).join('/');
    const url = `${databaseURL}/${where}.json${shallow ? '?shallow=true' : ''}`;
    let response;
    try {
      response = await fetchImpl(url, { headers: { Authorization: `Bearer ${await token()}` }, signal: AbortSignal.timeout(timeoutMs) });
    } catch (error) {
      return { ok: false, tooLarge: false, message: error?.message || String(error) };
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
export async function writeTree (get, put, { depth = 2, onSplit = () => {}, onKey = () => {} } = {}) {
  const listing = await get('', { shallow: true });
  if (!listing.ok) throw new Error(`listing /: ${listing.message}`);
  const top = listing.value && typeof listing.value === 'object' ? listing.value : {};
  const written = [];
  await put('{');
  for (const key of Object.keys(top)) {
    const value = top[key] !== true ? top[key] : await readTree(get, key, { onSplit });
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
