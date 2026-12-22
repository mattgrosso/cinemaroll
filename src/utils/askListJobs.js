// "Ask Claude for a list" made on the server (2026-12-22, Matt: "I want to be
// able to close my phone ... and then have it still make my list"). The
// phone's part: pack the library's rows once, and remember the last few lists
// on this device so they can be opened again, a finished one without asking
// the server.

const RECENT_KEY = 'cinemaroll.askLists';
export const RECENT_MAX = 5;

/** Base64 of a string, gzipped where the browser can (iOS 16.4 and later). */
export async function gzipBase64 (text) {
  if (typeof CompressionStream !== 'function' || typeof Response !== 'function') return null;
  try {
    const stream = new Response(text).body.pipeThrough(new CompressionStream('gzip'));
    const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
    let binary = '';
    for (let at = 0; at < bytes.length; at += 0x8000) binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
    return btoa(binary);
  } catch {
    return null;
  }
}

/**
 * The recent lists with `job` (a /list-job answer) put first, newest first,
 * at most RECENT_MAX. A job already there is replaced, keeping its place at
 * the top.
 */
export function withRecent (recent, job) {
  if (!job?.id) return recent || [];
  const entry = {
    id: job.id,
    prompt: job.prompt || '',
    status: job.status,
    createdAt: job.createdAt || Date.now(),
    asks: Array.isArray(job.asks) ? job.asks : [],
    from: job.from || null,
    list: job.status === 'done' ? job.list || null : null,
    error: job.error || null
  };
  return [entry, ...(recent || []).filter((item) => item?.id && item.id !== job.id)]
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
    .slice(0, RECENT_MAX);
}

export function loadRecentLists () {
  try {
    const parsed = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    return Array.isArray(parsed) ? parsed.filter((item) => item?.id).slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}

export function saveRecentLists (recent) {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(recent.slice(0, RECENT_MAX)));
  } catch {
    // Storage full or refused: the lists are still on the server for 30 days.
  }
}

/** Still being made: worth asking the server again. */
export const unfinished = (job) => job?.status === 'queued' || job?.status === 'working';

/**
 * A short fingerprint of the rows' JSON (FNV-1a, with the length). A change
 * to a list sends it instead of the rows; the server reuses the earlier
 * job's copy only when the fingerprints match, so a film rated since is
 * never left out.
 */
export function rowsSignature (json) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < json.length; i++) {
    hash ^= json.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `${json.length.toString(36)}-${hash.toString(36)}`;
}

/** The ask a list began with: what "Ask again" should ask. */
export const firstAskOf = (job) => (Array.isArray(job?.asks) && job.asks[0]) || job?.prompt || '';
