// A rating in progress, kept on the device (2026-11-22, Workbench's idea,
// Matt: "Go for it"). The Rate screen held its picks only in memory and the
// film only in the store, so anything that reloads the page part way through
// lost the lot: iOS dropping the Home Screen app while you look something up
// in another app, an app update, the reload after a deploy. The route guard
// then found no film and sent you Home, and the eight picks, the date, the
// format and the tags had to be done again.
//
// So the screen writes a small draft here whenever the form moves away from
// where it opened, and clears it when the rating is saved or the screen is
// left on purpose (any in-app navigation away; a reload never navigates).
// A reload onto /rate-movie restores it; landing on Home instead (iOS
// relaunches an app it killed at its start page) shows a "Finish rating"
// card in the notices queue. Never on the badge, never in a push.
//
// One slot per device: a new rating's draft replaces an older one.

export const RATE_DRAFT_KEY = 'cinemaroll.rateDraft';
export const RATE_DRAFT_MAX_AGE_MS = 24 * 60 * 60 * 1000;

// What the person chose. Keywords are kept so a restore doesn't spend another
// lookup, but they arrive on their own after the screen opens, so they never
// count as a change.
export const DRAFT_PICKS = ['direction', 'imagery', 'story', 'performance', 'soundtrack', 'stickiness', 'love', 'overall'];
const CHOSEN = [...DRAFT_PICKS, 'date', 'medium', 'tags', 'title', 'year'];

const normalise = (value) => (value === undefined || value === '' ? null : value);

const chosenOf = (form) => {
  const out = {};
  for (const key of CHOSEN) {
    const value = form?.[key];
    out[key] = key === 'tags'
      ? (Array.isArray(value) ? value.map((tag) => tag?.title ?? tag) : [])
      : normalise(value === null || value === undefined ? null : (DRAFT_PICKS.includes(key) ? String(value) : value));
  }
  return out;
};

// Whether the form says anything the screen didn't open with.
export function formChanged (form, baseline) {
  return JSON.stringify(chosenOf(form)) !== JSON.stringify(chosenOf(baseline));
}

// The draft to keep, or null when there is nothing worth keeping.
export function buildDraft ({ account, movie, editing, form, baseline, now }) {
  if (!account || !movie || typeof movie.title !== 'string' || !movie.title.trim()) return null;
  if (!formChanged(form, baseline)) return null;
  return {
    v: 1,
    account,
    savedAt: now,
    movie,
    editing: editing ? { dbKey: editing.dbKey, index: editing.index, ...(editing.fromQueue ? { fromQueue: true } : {}) } : null,
    form: { ...form, tags: Array.isArray(form.tags) ? [...form.tags] : [] },
    baseline: { ...baseline, tags: Array.isArray(baseline?.tags) ? [...baseline.tags] : [] }
  };
}

// Whether a stored draft is this screen's: the same film, and the same
// viewing when it's an edit (a new rating and an edit of the same film are
// different drafts).
export function draftIsFor (draft, movie, editing) {
  if (!draft || !movie || draft.movie?.id !== movie.id) return false;
  const a = draft.editing;
  const b = editing || null;
  if (!a || !b) return !a && !b;
  return a.dbKey === b.dbKey && a.index === b.index;
}

const defaultStorage = () => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
};

// The draft for this account, or null. A stale or unreadable one is removed;
// another account's is left alone (devMode and the tester share a device).
export function readDraft (account, now, storage = defaultStorage()) {
  if (!storage || !account) return null;
  let draft;
  try {
    draft = JSON.parse(storage.getItem(RATE_DRAFT_KEY) || 'null');
  } catch {
    clearDraft(storage);
    return null;
  }
  if (!draft || typeof draft !== 'object' || draft.v !== 1 || !draft.movie || !draft.form) {
    if (draft) clearDraft(storage);
    return null;
  }
  if (draft.account !== account) return null;
  if (!(now - draft.savedAt < RATE_DRAFT_MAX_AGE_MS)) {
    clearDraft(storage);
    return null;
  }
  return draft;
}

// Wrapped: localStorage throws when full or in a locked-down private window,
// and a draft must never be what stops a rating.
export function writeDraft (draft, storage = defaultStorage()) {
  if (!storage) return;
  try {
    if (draft) storage.setItem(RATE_DRAFT_KEY, JSON.stringify(draft));
    else storage.removeItem(RATE_DRAFT_KEY);
  } catch {
    // Nothing kept; the screen works as it always did.
  }
}

export function clearDraft (storage = defaultStorage()) {
  writeDraft(null, storage);
}

// Puts a draft back where the Rate screen looks: the film, the viewing being
// edited, and the picks for the screen to apply as it opens.
export function restoreDraft (store, draft) {
  store.commit('setMovieToRate', draft.movie);
  if (draft.editing) store.commit('setRatingToEdit', { ...draft.editing });
  store.commit('setRateDraftToApply', draft);
}

// Home's card: what it says, and its signature in the notices queue.
export function draftNoticeSignature (draft) {
  return draft ? `${draft.movie?.id}:${draft.savedAt}` : null;
}

export function draftNoticeText (draft) {
  if (!draft) return '';
  const title = draft.movie?.title || 'a film';
  return draft.editing
    ? `You were partway through changing your rating of ${title}.`
    : `You were partway through rating ${title}.`;
}
