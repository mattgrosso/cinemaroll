// One notice at a time on Home (report 2026-10-25): "I don't like having like
// three banners all stacked on top of each other." Every card the app can show
// in `.home-notices` is ranked here; Home renders only the first one that is
// due and not dismissed, and dismissing it lets the next one take its place.
//
// Each notice reports a SIGNATURE while it is due (null when it isn't): what
// it is currently about — the friend requests waiting, the fixes to read, the
// week's issue. The X hides a notice on this device until tomorrow, or until
// its signature changes, which is what "something new arrived" means. A
// numeric signature is a count, and only a BIGGER count is news: clearing one
// Showtimes film must not bring back a card you just put away.
//
// Pure: Home passes the clock (`promptNow`) and the dismissals in.

// Matt approved this order, 2026-10-25: a person waiting first, then a rating
// that can't be saved properly yet, then the app talking about itself, then
// news, and the movie homework last.
export const NOTICE_ORDER = [
  'friendRequest',
  'reconcile',
  // A rating left part way (rateDraft.js, 2026-11-22): beside the offline
  // matches, the other rating that isn't saved properly yet.
  'rateDraft',
  // A Letterboxd import running, stopped part way, or with films waiting
  // for a match (2026-11-14): beside the offline matches it resembles.
  'letterboxdImport',
  'update',
  'bugFix',
  'showtimes',
  // A year's Wrapped has opened (wrappedNotice.js, 2027-01-01): news, once a
  // year, for a month or until it is opened.
  'wrapped',
  'newsletter',
  // Getting set up (2026-11-14): a new account's setup list, after the news
  // and before the chores.
  'setup',
  // Rate properly (2026-11-14): films a Letterboxd import scored at their
  // stars, served one at a time (importedQueue.js). Homework, but not a
  // chore: never on the icon badge or in a push, and "Stop asking" ends it.
  'importedRatings',
  // The chores. Home's activeModalType names at most one of them at a time.
  'stickiness',
  'tieBreak',
  'awards'
];

export const CHORE_NOTICES = ['stickiness', 'tieBreak', 'awards'];

export const NOTICE_DISMISSALS_KEY = 'cinemaroll.dismissedNotices';

// The local calendar day, so "until tomorrow" means the user's midnight.
export function noticeDay (now) {
  const date = new Date(now);
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

const isDue = (signature) => signature !== null && signature !== undefined && signature !== false && signature !== '';

export function isNoticeDismissed (dismissals, id, signature, now) {
  const record = dismissals?.[id];
  if (!record || record.day !== noticeDay(now)) return false;
  if (typeof signature === 'number' && typeof record.signature === 'number') {
    return signature <= record.signature;
  }
  return record.signature === signature;
}

// The notice Home should show, or null.
export function pickNotice (signatures, dismissals, now) {
  return NOTICE_ORDER.find((id) => isDue(signatures?.[id]) && !isNoticeDismissed(dismissals, id, signatures[id], now)) ?? null;
}

// Settle, then hold (report 2026-10-27: "the content in the activity banner
// often shows one thing and then switches to another"). The sources answer
// at different moments after launch — the chores from the library, the bug
// fixes and the newsletter from their own reads, friend requests from the
// Film Club inbox — and re-ranking on every answer swapped the card under
// the user. So: nothing is revealed until every source has answered (or
// NOTICE_SETTLE_MS after the library lands, whichever is sooner), while a
// blank card holds the space so nothing shifts when it fills (Matt: "it
// needs to reserve the space but not show what it is until it has
// everything"). Once a card is up it stays until it is put away, acted on,
// or stops being due; anything arriving later waits its turn.
export const NOTICE_SETTLE_MS = 2000;

export function noticeSourcesSettled (sources) {
  return Object.values(sources || {}).every(Boolean);
}

// The notice to show given the one already on screen: the held one while it
// is still due and not put away, otherwise the next in line.
export function holdNotice (held, signatures, dismissals, now) {
  if (held && isDue(signatures?.[held]) && !isNoticeDismissed(dismissals, held, signatures[held], now)) return held;
  return pickNotice(signatures, dismissals, now);
}

// Per page load, not per mount: Home remounts on every return to it, and
// waiting again — or re-ranking a card already shown — would bring the swap
// back on every navigation.
const launch = { settled: false, held: null };

export function noticesSettledThisLaunch () {
  return launch.settled;
}

export function markNoticesSettled () {
  launch.settled = true;
}

export function heldNoticeThisLaunch () {
  return launch.held;
}

export function rememberHeldNotice (id) {
  launch.held = id ?? null;
}

// Tests only: a fresh page load.
export function resetNoticeLaunch () {
  launch.settled = false;
  launch.held = null;
}

// A new dismissals object (never mutated in place — Home keeps it reactive).
// Records from earlier days are dropped on the way, so the store never grows.
export function dismissNotice (dismissals, id, signature, now) {
  const today = noticeDay(now);
  const kept = Object.fromEntries(Object.entries(dismissals || {}).filter(([, record]) => record?.day === today));
  return { ...kept, [id]: { signature, day: today } };
}

// A chore notification tapped on the lock screen is an explicit "show me" —
// it overrides having put the chores away for the day.
export function clearChoreDismissals (dismissals) {
  return Object.fromEntries(Object.entries(dismissals || {}).filter(([id]) => !CHORE_NOTICES.includes(id)));
}

// Per-device, like the newsletter's "read" mark and friend-request snoozes.
// Wrapped: localStorage throws in a locked-down private window, and a notice
// must never be what takes Home down.
export function readNoticeDismissals () {
  try {
    const parsed = JSON.parse(localStorage.getItem(NOTICE_DISMISSALS_KEY) || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function writeNoticeDismissals (dismissals) {
  try {
    localStorage.setItem(NOTICE_DISMISSALS_KEY, JSON.stringify(dismissals));
  } catch {
    // A device that can't remember it shows the card again. Harmless.
  }
}
