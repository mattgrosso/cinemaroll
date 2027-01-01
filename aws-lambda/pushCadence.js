// WHEN the push Lambda is allowed to send, and what it's allowed to say.
// Pure and dependency-free (plain CommonJS) so it ships inside the Lambda zip
// AND is unit-tested from src/test/pushCadence.test.js — the decision here is
// far too fiddly to leave untested, and it is the difference between a useful
// nudge and an app that nags.
//
// Matt, 2026-08-28: "is this only gonna notify me once a day? It'll be nice
// if it just happened more regularly, you know, as the prompts come in."
//
// THE TRAP, and the reason this file exists: "check more often" naively
// implemented means re-reading the same standing backlog every few hours.
// Thirteen films have been waiting on stickiness for a month; pinging about
// them at 9am, noon, and 3pm is the same notification three times. So the
// rule is NEWS, not STATE — a send needs something that wasn't true last
// time we sent:
//
//   * more films past their stickiness boundary than we've mentioned
//   * a tiebreak where there wasn't one
//   * an award year we haven't named
//
// A BASELINE (stored at {topKey}/push/state/baseline) is what we've already
// told them. It ratchets DOWN freely as chores get done — clearing work must
// never itself look like news, and must re-arm the same chore for next time —
// and jumps UP only when we actually send.
//
// Three more guards, each earning its place:
//   * a waking-hours window, because a film maturing at 3am can wait
//   * spacing across that window, the same "N a day, evenly spaced" shape
//     settings/promptQuota.js already uses for the on-screen prompts
//   * silence while the app is OPEN — the prompts are on screen; a push
//     about what someone is already looking at is pure noise. `digestUpdatedAt`
//     is the signal: the app republishes its digest on every launch.
//
// Plus a staleness backstop: if something is still waiting a full day later,
// say so again. Otherwise ignoring one notification means never hearing
// about that chore again.

const { contentRevision } = require('./feedRevision.js');

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

// The app was open this recently ⇒ they are looking at the prompts already.
const ACTIVE_IN_APP_MS = 30 * 60 * 1000;

// Re-mention a still-unfinished chore after this long, even with no news.
const STALE_REMINDER_MS = ONE_DAY_MS;

// 'daily' keeps the original single-nudge-per-day behaviour.
const DEFAULT_CADENCE = 'asTheyCome';
const DEFAULT_WINDOW_START = 9;
const DEFAULT_WINDOW_END = 21;
const DEFAULT_PER_DAY = 4;
const DAILY_MIN_GAP_MS = 20 * HOUR_MS;

const EMPTY_BASELINE = { stickinessCount: 0, tiebreak: false, awardYears: [] };

// The games reminder (Matt, 2026-09-07: "an optional notification, one that
// defaults to off ... that reminds you to play the games every day, maybe
// even you can choose per game"). A different animal from the chores above:
// not news, a fixed daily hour — but it still only names games NOT YET
// PLAYED that day, and a day with everything played sends nothing.
const DEFAULT_GAMES_HOUR = 20;

/**
 * What's due right now, honouring per-category opt-outs.
 *
 * `dueTimes` is why the digest carries future boundary timestamps: films
 * mature into stickiness candidacy while the app is closed, and counting them
 * here is what makes "as the prompts come in" work at all without the client
 * ever running.
 */
// Years due now: `years` plus any finished year whose new film has passed its
// 24 hours since the digest was published (`upcoming`, the app's
// awardsYearsReopening). Twin of appBadge.js awardYearsDue.
function awardYearsDue (awards, now) {
  const years = (awards?.years || []).map(Number);
  (awards?.upcoming || []).forEach(({ year, at } = {}) => {
    if (Number(at) <= now && !years.includes(Number(year))) years.push(Number(year));
  });
  return years;
}

function dueFromDigest (digest, prefs, now) {
  // A chore that is due in the DATA can still be one the app refuses to put
  // on screen, because Home.vue gates every prompt behind a per-prompt daily
  // quota. `eligibleAt` is when that gate opens (0 = no limit), published by
  // pushDigest.js precisely so this decision can respect it.
  //
  // Bug, 2026-08-28: without this, a push announced two chores that were
  // suppressed until 10:14am and 6pm — so tapping it landed on an empty
  // screen. A notification must only ever name work you can actually do the
  // moment you arrive.
  const open = (section) => {
    const at = Number(section?.eligibleAt);
    return !Number.isFinite(at) || at <= now;
  };

  // A tournament under way pins the screen to the tiebreak prompt; nothing
  // else can appear, so nothing else may be promised.
  const pinned = Boolean(digest?.tiebreak?.pinned) && prefs.tiebreak !== false;

  const stickinessCount = (prefs.stickiness === false || pinned || !open(digest?.stickiness))
    ? 0
    : (digest?.stickiness?.count || 0) +
      (digest?.stickiness?.dueTimes || []).filter((time) => time <= now).length;

  const tiebreak = (prefs.tiebreak === false || !open(digest?.tiebreak))
    ? null
    : (digest?.tiebreak?.due ? digest.tiebreak : null);

  const awardYears = (prefs.awards === false || pinned || !open(digest?.awards))
    ? []
    : awardYearsDue(digest?.awards, now);

  return { stickinessCount, tiebreak, awardYears };
}

function normalizeBaseline (baseline) {
  return {
    stickinessCount: Number(baseline?.stickinessCount) || 0,
    tiebreak: Boolean(baseline?.tiebreak),
    awardYears: Array.isArray(baseline?.awardYears) ? baseline.awardYears.map(Number) : []
  };
}

/** What's true now that we haven't already said. */
function newsIn (due, baseline) {
  const base = normalizeBaseline(baseline);
  const known = new Set(base.awardYears);
  const newAwardYears = due.awardYears.filter((year) => !known.has(Number(year)));
  const newStickiness = due.stickinessCount > base.stickinessCount;
  const newTiebreak = Boolean(due.tiebreak) && !base.tiebreak;

  return {
    newStickiness,
    newTiebreak,
    newAwardYears,
    any: newStickiness || newTiebreak || newAwardYears.length > 0
  };
}

function anythingDue (due) {
  return due.stickinessCount > 0 || Boolean(due.tiebreak) || due.awardYears.length > 0;
}

/**
 * The baseline to store after a sweep.
 *
 * Sent ⇒ everything currently due is now "said". Didn't send ⇒ ratchet DOWN
 * only, so finished chores re-arm (do all your stickiness, and the next film
 * to mature is news again) while a standing backlog stays quiet.
 */
function nextBaseline (due, baseline, sent) {
  if (sent) {
    return {
      stickinessCount: due.stickinessCount,
      tiebreak: Boolean(due.tiebreak),
      awardYears: due.awardYears.map(Number)
    };
  }

  const base = normalizeBaseline(baseline);
  const stillDue = new Set(due.awardYears.map(Number));
  return {
    stickinessCount: Math.min(base.stickinessCount, due.stickinessCount),
    tiebreak: base.tiebreak && Boolean(due.tiebreak),
    awardYears: base.awardYears.filter((year) => stillDue.has(year))
  };
}

function windowFor (prefs) {
  const start = Number.isFinite(Number(prefs?.windowStart)) ? Number(prefs.windowStart) : DEFAULT_WINDOW_START;
  const end = Number.isFinite(Number(prefs?.windowEnd)) ? Number(prefs.windowEnd) : DEFAULT_WINDOW_END;
  // A window that doesn't span at least an hour would silence pushes
  // entirely; fall back rather than going mysteriously quiet.
  if (!(end > start)) return { start: DEFAULT_WINDOW_START, end: DEFAULT_WINDOW_END };
  return { start, end };
}

/**
 * Minimum gap between sends: the waking window divided by the allowance, so
 * "4 a day" across a 12-hour window really is every 3 hours. (Dividing a full
 * 24h by the allowance — the shape promptQuota.js uses for on-screen prompts,
 * where there is no window — would silently deliver about half the stated
 * number.)
 */
function spacingMs (prefs) {
  const { start, end } = windowFor(prefs);
  const perDay = Number(prefs?.pushesPerDay);
  const allowance = Number.isFinite(perDay) && perDay > 0 ? perDay : DEFAULT_PER_DAY;
  return ((end - start) * HOUR_MS) / allowance;
}

/**
 * Should a notification go out right now?
 *
 * `localHour` is the user's own wall-clock hour; `digestUpdatedAt` is when
 * their app last published (i.e. was last open).
 */
function shouldSend ({ due, prefs = {}, baseline, now, localHour, lastSentAt = 0, digestUpdatedAt = 0 }) {
  if (prefs.enabled === false) return { send: false, reason: 'disabled' };
  if (!anythingDue(due)) return { send: false, reason: 'nothing-due' };

  const cadence = prefs.cadence || DEFAULT_CADENCE;

  if (cadence === 'daily') {
    const hour = Number.isFinite(Number(prefs.hour)) ? Number(prefs.hour) : 19;
    if (localHour !== hour) return { send: false, reason: 'wrong-hour' };
    if (now - lastSentAt < DAILY_MIN_GAP_MS) return { send: false, reason: 'too-soon' };
    return { send: true, reason: 'daily' };
  }

  const { start, end } = windowFor(prefs);
  if (localHour < start || localHour >= end) return { send: false, reason: 'outside-window' };

  // They have the app open — the prompts are already on screen.
  if (now - digestUpdatedAt < ACTIVE_IN_APP_MS) return { send: false, reason: 'in-app' };

  if (now - lastSentAt < spacingMs(prefs)) return { send: false, reason: 'too-soon' };

  const news = newsIn(due, baseline);
  if (news.any) return { send: true, reason: 'news', news };
  if (now - lastSentAt >= STALE_REMINDER_MS) return { send: true, reason: 'stale', news };

  return { send: false, reason: 'no-news' };
}

/**
 * The film the stickiness prompt will actually lead with when they arrive.
 *
 * NOT simply `nextTitle`. Bug report (Natalie, 2026-09-01): "all my pushing
 * notification, it said that Picture 06 needed a stickiness, even though it
 * was actually Coraline that needed stickiness." `nextTitle` is the head of
 * the prompt's list at the moment the app PUBLISHED the digest. A film that
 * crosses its boundary afterwards is counted here through `dueTimes`, and
 * because the prompt sorts most-recently-rated first, a film that has just
 * matured usually leads it - so the push named the film that had been
 * waiting, and the app opened on the one that had just arrived.
 *
 * The digest now carries `upcoming` (each boundary with its film's title and
 * rating date). The lead is whichever due film was rated most recently, the
 * prompt's own order. If films have matured that we cannot name (a digest
 * published before `upcoming` existed), say nothing rather than the wrong
 * name.
 */
function stickinessLead (digest, now) {
  const section = digest?.stickiness || {};
  const maturedCount = (section.dueTimes || []).filter((time) => time <= now).length;
  const matured = (section.upcoming || [])
    .filter((item) => item && Number(item.at) <= now && item.title);
  if (maturedCount > matured.length) return null;

  const candidates = matured.slice();
  if (section.nextTitle) {
    candidates.push({ title: section.nextTitle, ratedAt: Number(section.nextRatedAt) || 0 });
  }
  if (!candidates.length) return null;
  return candidates.reduce((best, item) => (
    (Number(item.ratedAt) || 0) > (Number(best.ratedAt) || 0) ? item : best
  )).title;
}

/**
 * The notification text. Leads with what's NEW when this send was triggered
 * by news, since that's the part they haven't heard. The film named is the
 * one the prompt will put in front of them - see stickinessLead.
 */
// Which chore the headline is about, so the app can open THAT prompt when
// the notification is tapped (bug report, 2026-09-13: "it would be nice if
// when I tapped on a notification, it didn't just take me to the home
// screen, but took me to the home screen with the applicable notification
// already opened"). `kinds` runs parallel to `parts`; the first is the one
// the title names and the one Home's own priority order would show first.
function composeMessage (due, digest, news, now = Date.now()) {
  const leadWithNew = Boolean(news?.any);
  const parts = [];
  const kinds = [];

  if (due.stickinessCount > 0) {
    const title = stickinessLead(digest, now);
    const justOne = leadWithNew
      ? news.newStickiness && due.stickinessCount - 1 <= 0
      : due.stickinessCount === 1;

    if (title && (justOne || (leadWithNew && news.newStickiness))) {
      parts.push(due.stickinessCount > 1
        ? `Stickiness: ${title} +${due.stickinessCount - 1}`
        : `Stickiness: ${title}`);
    } else {
      parts.push(due.stickinessCount === 1
        ? 'Stickiness check ready'
        : `${due.stickinessCount} stickiness checks`);
    }
    kinds.push('stickiness');
  }

  if (due.tiebreak) {
    parts.push(due.tiebreak.count >= 2 ? `${due.tiebreak.count} films are tied` : 'A tiebreak is waiting');
    kinds.push('tiebreak');
  }

  // Always NAME a year, never count them. Bug report (Matt, 2026-08-28):
  // "The notification told me that I had three [award] years to deal with,
  // but really since we only deal with one at a time it should not give me a
  // number. I should just say you have a movie here. Maybe you could tell me
  // the year."
  //
  // He's right that the count was answering the wrong question: the awards
  // prompt hands you exactly one year and there is no screen anywhere that
  // shows you three. `awardYears` arrives sorted ascending
  // (yearsMeetingAwardsThreshold) and the modal works the earliest first, so
  // [0] is genuinely the year you are about to be given - the notification
  // now names that and says nothing about the queue behind it.
  if (due.awardYears.length) {
    parts.push(`Personal awards: ${due.awardYears[0]}`);
    kinds.push('awards');
  }

  if (!parts.length) return null;
  return {
    title: parts[0],
    body: parts.slice(1).join(' · '),
    open: kinds[0]
  };
}

// --- The games reminder -----------------------------------------------------

/** 'YYYY-MM-DD' in the user's own timezone — "today" is theirs, not UTC's. */
function localDateKey (tz, at) {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(at));
  } catch {
    return new Date(at).toISOString().slice(0, 10);
  }
}

/**
 * The games still unplayed today, honouring the per-game picks. Mirrors
 * pushPrefs.js's gameReminderOn: `gamePicks[key] === false` mutes a game,
 * anything else (including no picks at all) leaves it in.
 *
 * `digest.games.list` is published by the app (pushDigest.js gamesDigest)
 * with each game's name and last-played time; a digest from before it
 * existed has no list, and an empty list sends nothing.
 */
function gamesDue (digest, prefs, now, tz) {
  const today = localDateKey(tz, now);
  return (digest?.games?.list || []).filter((game) => {
    if (!game || !game.key || !game.name) return false;
    if (prefs?.gamePicks?.[game.key] === false) return false;
    const playedAt = Number(game.lastPlayedAt);
    if (!Number.isFinite(playedAt) || playedAt <= 0) return true;
    return localDateKey(tz, playedAt) !== today;
  });
}

/**
 * Should the games reminder go out right now? Off unless opted in; at the
 * chosen hour only; once a day; and — like the chores — not while the app
 * is open, where the Games button is already on screen.
 */
function shouldSendGames ({ prefs = {}, now, localHour, lastGamesSentAt = 0, digestUpdatedAt = 0 }) {
  if (prefs.enabled === false) return { send: false, reason: 'disabled' };
  if (prefs.games !== true) return { send: false, reason: 'games-off' };

  const hour = Number.isFinite(Number(prefs.gamesHour)) ? Number(prefs.gamesHour) : DEFAULT_GAMES_HOUR;
  if (localHour !== hour) return { send: false, reason: 'wrong-hour' };
  if (now - lastGamesSentAt < DAILY_MIN_GAP_MS) return { send: false, reason: 'too-soon' };
  if (now - digestUpdatedAt < ACTIVE_IN_APP_MS) return { send: false, reason: 'in-app' };
  return { send: true, reason: 'games' };
}

/**
 * The reminder text. Names the unplayed games — up to four, then a count —
 * and deep-links a lone game straight to itself.
 */
function composeGamesMessage (unplayed, total = unplayed.length) {
  if (!unplayed.length) return null;
  if (unplayed.length === 1) {
    return {
      title: `Time for ${unplayed[0].name}`,
      body: 'Tap to play.',
      navigate: `/games/${unplayed[0].key}`
    };
  }
  const names = unplayed.map((game) => game.name);
  const shown = names.slice(0, 4);
  const rest = names.length - shown.length;
  return {
    title: unplayed.length >= total ? "Today's games are ready" : `${unplayed.length} games left today`,
    body: rest > 0 ? `${shown.join(', ')} and ${rest} more.` : `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}.`,
    navigate: '/games'
  };
}

// --- Wrapped announces itself -----------------------------------------------
//
// Matt, 2027-01-01: "I was expecting my cinema roll wrapped to appear in my app
// this morning, but it did not arrive", then "this needs to announce itself to
// everyone". A year's Wrapped opens at the start of Dec 31, the account's own
// time (src/assets/javascript/wrapped.js); the app shows a card on Home
// (wrappedNotice.js) and the sweep sends ONE push, here. No digest needed: the
// point is to reach people who have not opened the app.
const WRAPPED_ANNOUNCE_DAYS = 31;

/** The year whose Wrapped is being announced on this local day, or null. */
function wrappedYearDue (tz, now) {
  const [year, month, day] = localDateKey(tz, now).split('-').map(Number);
  if (month === 12 && day === 31) return year;
  // Dec 31 plus 30 more days is Jan 1 to Jan 30 of the next year.
  if (month === 1 && day <= WRAPPED_ANNOUNCE_DAYS - 1) return year - 1;
  return null;
}

/**
 * Should the "Wrapped is ready" push go out right now? Once per year per
 * account (`announcedYear`, push/state/wrappedAnnounced), inside the waking
 * window, under the master switch only (it is the app's own news, like a
 * friend request), and never for a year the app says was already opened
 * (`seenYear`, the digest's wrappedSeenYear).
 */
function shouldSendWrapped ({ prefs = {}, now, tz, localHour, announcedYear = 0, seenYear = 0 }) {
  if (prefs.enabled === false) return { send: false, reason: 'disabled' };
  if (prefs.wrapped === false) return { send: false, reason: 'wrapped-off' };
  const year = wrappedYearDue(tz, now);
  if (!year) return { send: false, reason: 'not-the-season' };
  if (Number(announcedYear) >= year) return { send: false, reason: 'announced', year };
  if (Number(seenYear) >= year) return { send: false, reason: 'seen', year };
  const { start, end } = windowFor(prefs);
  if (localHour < start || localHour >= end) return { send: false, reason: 'outside-window', year };
  return { send: true, reason: 'wrapped', year };
}

/**
 * How many log entries were first made in a year, from a shallow read of
 * movieLog: every key starts with the entry's creation time in ms. An account
 * with none that year is told nothing. (A rewatch added to an older entry is
 * not counted here; the app's own card counts real viewings.)
 */
function wrappedLogCount (keys, year, tz) {
  return (keys || []).filter((key) => {
    const at = Number(String(key).split('-')[0]);
    return Number.isFinite(at) && at > 0 && Number(localDateKey(tz, at).slice(0, 4)) === year;
  }).length;
}

/** Title 12, body 44: fits the watch (pushFit.js). Opens that year's cards. */
function composeWrappedMessage (year) {
  return {
    title: `Wrapped ${year}`,
    body: 'Your year in films is ready. Tap to play it.',
    navigate: `/year-in-review?year=${year}`
  };
}

// The body of a friend-log push. `scoreLine` is null when the rater doesn't
// share ratings (their tier, decided client-side); `prefs.friendLogScores`
// is the RECIPIENT's choice to hear about the film without the number
// (2026-09-06: "turn off the score so you see that they watched it, but you
// don't see their score"). Default on, so an account that has never seen the
// toggle keeps the notification it already had.
// `film` (2026-10-26) leads the body when given: the title is just the
// friend's name, so a long film title has the body's room, not the title's.
function friendLogBody (scoreLine, prefs, film) {
  const showScore = Boolean(scoreLine) && !(prefs && prefs.friendLogScores === false);
  if (!film) return showScore ? scoreLine : 'Tap to see it in their library.';
  return showScore ? `${film}. ${scoreLine}` : `${film}. Tap to see it.`;
}

// --- Friend requests --------------------------------------------------------
//
// Matt, 2026-10-01: "I should get a notification so I know that they're in my
// film club now." Two moments, both announced by the client that made them
// and CHECKED here against the friend graph, so a caller can only ever
// trigger a push about something that is really true:
//   'request'  - I sent toKey a request: my edge to them exists, their inbox
//                holds it, and theirs to me doesn't (that would be a friendship).
//   'accepted' - I accepted toKey's request: both edges now exist.
// Returns { title, body, navigate, tag } or null. The tag is per sender, so a
// repeated announcement replaces the notification instead of stacking.
const FRIEND_REQUEST_KINDS = ['request', 'accepted'];

function friendRequestMessage ({ kind, myKey, toKey, edges, request, name }) {
  if (!FRIEND_REQUEST_KINDS.includes(kind) || !myKey || !toKey || myKey === toKey) return null;
  const mine = edges?.[myKey]?.[toKey];
  const theirs = edges?.[toKey]?.[myKey];
  const who = (typeof name === 'string' && name.trim()) || 'Someone';
  if (kind === 'request') {
    if (!mine || theirs || !request) return null;
    return {
      title: 'Friend request',
      body: `From ${who}. Open Film Club to accept it.`,
      navigate: '/film-club',
      tag: `friend-request-${myKey}`
    };
  }
  if (!mine || !theirs) return null;
  return {
    title: 'Friend request accepted',
    body: `${who} is in your Film Club now.`,
    navigate: '/film-club',
    tag: `friend-accepted-${myKey}`
  };
}

// --- End-of-day friends -----------------------------------------------------
//
// Matt, 2026-09-30: some of his Film Club are coworkers, and "I would rather
// not see exactly when I watch a movie, cause sometimes I watch it during the
// day". Each outgoing friend edge `social/friends/<owner>/<friend>` is `true`
// (right away) or 'day' (end of day). The database rules keep a 'day' friend
// out of `social/profiles/<owner>`; they read `social/dayProfiles/<owner>`
// instead — the copy built here, holding nothing watched since the owner's
// last midnight and no time of day on anything. Their friend-log pushes skip
// the instant fan-out and arrive as one push after midnight.

const DAY_FRIEND = 'day';

/** How far `tz`'s wall clock is ahead of UTC at `at`, in ms. */
function tzOffsetMs (tz, at) {
  try {
    const parts = {};
    new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit'
    }).formatToParts(new Date(at)).forEach((part) => { parts[part.type] = part.value; });
    const wall = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day),
      Number(parts.hour) % 24, Number(parts.minute), Number(parts.second));
    return wall - Math.floor(at / 1000) * 1000;
  } catch {
    return 0;
  }
}

/** Epoch ms of the local midnight that starts `at`'s day in `tz`. */
function localDayStart (tz, at) {
  const [y, m, d] = localDateKey(tz, at).split('-').map(Number);
  const wallMidnight = Date.UTC(y, m - 1, d);
  // Twice, so a DST change between midnight and `at` can't skew it.
  return wallMidnight - tzOffsetMs(tz, wallMidnight - tzOffsetMs(tz, at));
}

/** The midnight after `at` — when an end-of-day friend first sees it. */
function nextLocalMidnight (tz, at) {
  return localDayStart(tz, localDayStart(tz, at) + 26 * 60 * 60 * 1000);
}

// A viewing's time with the time of day taken out: noon UTC of the OWNER's
// local date, which is the same calendar date for any reader between UTC-11
// and UTC+11. Readers treat an item marked `d` as a date, never "3h ago".
function dayStamp (tz, at) {
  const [y, m, d] = localDateKey(tz, at).split('-').map(Number);
  return Date.UTC(y, m - 1, d, 12);
}

/**
 * The end-of-day copy of a published profile (social.js buildSocialProfile's
 * shape). `cutoff` is the owner's most recent midnight: anything watched at
 * or after it is withheld — a rewatch falls back to its previous viewing, a
 * first watch disappears (from the feed, the ratings map, the top shelf,
 * the crown and the counts). Every remaining time becomes a date.
 */
function dayProfileFrom (profile, { cutoff, tz }) {
  if (!profile) return null;
  const hidden = (at) => Number(at) >= cutoff;
  const dated = (views) => (Array.isArray(views) ? views : [])
    .filter((view) => view && Number.isFinite(Number(view.at)));

  // The last viewing before midnight, from the ratings map's per-viewing
  // list (only a ratings sharer publishes one).
  const earlierViewing = (id) => {
    const kept = dated(profile.ratings?.[String(id)]?.v).filter((view) => !hidden(view.at));
    return kept.sort((a, b) => b.at - a.at)[0] || null;
  };

  const withheld = new Set();   // ids that exist only because of today
  let withheldViewings = 0;

  let ratings;
  if (profile.ratings) {
    ratings = {};
    Object.entries(profile.ratings).forEach(([id, row]) => {
      if (!row) return;
      const views = dated(row.v);
      const kept = views.filter((view) => !hidden(view.at));
      withheldViewings += views.length - kept.length;
      let at = row.at;
      if (hidden(at)) {
        if (!kept.length) { withheld.add(String(id)); return; }
        at = Math.max(...kept.map((view) => Number(view.at)));
      }
      const next = { ...row, at: Number.isFinite(Number(at)) ? dayStamp(tz, at) : at };
      if (row.v) next.v = kept.map((view) => ({ ...view, at: dayStamp(tz, view.at) }));
      ratings[id] = next;
    });
  }

  const recent = [];
  (profile.recent || []).forEach((item) => {
    if (!item || !Number.isFinite(Number(item.at))) return;
    let at = item.at;
    let medium = item.m;
    if (hidden(at)) {
      const earlier = earlierViewing(item.id);
      if (!earlier) {
        if (!ratings) { withheld.add(String(item.id)); withheldViewings += 1; }
        return;
      }
      at = earlier.at;
      medium = earlier.m;
    }
    const { m, ...rest } = item;
    recent.push({
      ...rest,
      ...(medium ? { m: medium } : {}),
      at: dayStamp(tz, at),
      d: 1,
      // When an end-of-day reader first saw it: the Film Club badge counts
      // from here, since `at` (a date) would read as already seen.
      pub: nextLocalMidnight(tz, at)
    });
  });
  recent.sort((a, b) => b.at - a.at);

  const counts = profile.counts ? {
    titles: ratings ? Object.keys(ratings).length : Math.max(0, (profile.counts.titles || 0) - withheld.size),
    viewings: Math.max(0, (profile.counts.viewings || 0) - withheldViewings)
  } : profile.counts;

  const withheldTitles = new Set();
  (profile.recent || []).forEach((item) => {
    if (withheld.has(String(item?.id))) withheldTitles.add(`${item.t}|${item.p}`);
  });
  const crown = profile.crown && withheldTitles.has(`${profile.crown.t}|${profile.crown.p}`) ? null : (profile.crown || null);

  const copy = {
    ...profile,
    updatedAt: Math.min(Number(profile.updatedAt) || cutoff, cutoff),
    counts,
    topShelf: (profile.topShelf || []).filter((item) => !withheld.has(String(item?.id))),
    recent,
    crown,
    dayOnly: true,
    release: { cutoff, source: profile.updatedAt || null }
  };
  if (ratings) copy.ratings = ratings;
  else delete copy.ratings;
  return copy;
}

/**
 * Every owner with at least one MUTUAL end-of-day friend:
 * { [ownerKey]: [friendKey, ...] }. A one-sided 'day' edge is a pending
 * request, which grants nothing to hide from.
 */
function dayFriendsByOwner (edges) {
  const owners = {};
  Object.entries(edges || {}).forEach(([owner, outgoing]) => {
    const friends = Object.keys(outgoing || {}).filter((friend) =>
      friend !== owner && outgoing[friend] === DAY_FRIEND && edges?.[friend]?.[owner]);
    if (friends.length) owners[owner] = friends;
  });
  return owners;
}

/**
 * Should the sweep rebuild an owner's copy, and may it announce? Rebuilt when
 * the owner's midnight has passed or they republished; never announced on
 * the first copy (switching a friend to end of day is not news).
 */
function dayCopyDue ({ release, cutoff, source }) {
  if (!release) return { rebuild: true, announce: false };
  if (release.cutoff !== cutoff || release.source !== source) return { rebuild: true, announce: true };
  return { rebuild: false, announce: false };
}

/**
 * What an end-of-day friend hasn't been told about: feed items in the new
 * copy that weren't in the old one, oldest first. Keyed by film AND date, so
 * a rewatch released tonight is news even though the film was already there.
 * `since` bounds it, so a long-stale copy can't announce a backlog.
 */
function dayNews (previousRecent, nextRecent, { since = 0 } = {}) {
  const seen = new Set((previousRecent || []).filter(Boolean).map((item) => `${item.id}|${item.at}`));
  return (nextRecent || [])
    .filter((item) => item && !seen.has(`${item.id}|${item.at}`) && Number(item.pub || item.at) >= since)
    // The feed is newest first and a day's films share one date, so reverse
    // before the (stable) sort to keep the order they were watched in.
    .reverse()
    .sort((a, b) => a.at - b.at);
}

/** The one push an end-of-day friend gets, after the owner's midnight. */
function composeDayMessage (name, films) {
  if (!films || !films.length) return null;
  if (films.length === 1) {
    return {
      title: `${name} logged`,
      body: friendLogBody(null, null, films[0].t),
      navigate: films[0].id ? `/movie/${films[0].id}` : '/film-club'
    };
  }
  const titles = films.map((film) => film.t);
  const shown = titles.slice(0, 4);
  const rest = titles.length - shown.length;
  return {
    title: `${films.length} films from ${name}`,
    body: rest > 0 ? `${shown.join(', ')} and ${rest} more.` : `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}.`,
    navigate: '/film-club'
  };
}

// --- End of day for friends on other apps -----------------------------------
//
// Matt, 2026-10-01: he wanted the same Right away / End of day switch for his
// Movie Log friends, "so they all looked the same on my page". They read ONE
// public Interchange feed (clubFeed/<owner>/<secret>), and Movie Log treats a
// new feed link as a new person, so it is one switch for all of them, not one
// per friend. With it on, the app parks its live feed at the private
// social/clubFeedLive/<owner> and the sweep publishes this copy instead:
// nothing watched since the owner's last midnight, and every viewing a date.

/**
 * The end-of-day copy of an Interchange feed (interchange.js toInterchange's
 * shape). Viewings at or after `cutoff` are withheld — a rewatch keeps its
 * earlier viewings, a film first watched today leaves the feed — and the rest
 * become noon UTC of the owner's local date, like dayProfileFrom's. `marker`
 * is supplied by the caller: the feed's own is a publish time, and Movie Log
 * may read it as "something changed".
 */
function dayFeedFrom (feed, { cutoff, tz, marker }) {
  if (!feed || !Array.isArray(feed.movies)) return null;
  const movies = [];
  feed.movies.forEach((movie) => {
    if (!movie) return;
    const viewings = Array.isArray(movie.viewings) ? movie.viewings : [];
    const kept = viewings.filter((viewing) => viewing && Number.isFinite(Number(viewing.watchedAt)) && Number(viewing.watchedAt) < cutoff);
    if (viewings.length && !kept.length) return;
    const next = { ...movie };
    if (viewings.length) next.viewings = kept.map((viewing) => ({ ...viewing, watchedAt: dayStamp(tz, Number(viewing.watchedAt)) }));
    movies.push(next);
  });
  const copy = { ...feed, marker, movieCount: movies.length, movies, dayOnly: true };
  // The copy's body differs from the live feed (viewings filtered to the day
  // boundary), so it carries its own revision — see feedRevision.js.
  copy.revision = contentRevision(copy);
  return copy;
}

/**
 * The marker for a rebuilt copy: the midnight itself on the first build of a
 * day, one more than last time on a same-day rebuild (the owner republished).
 * Either way it moves when the copy might have, and never tells anyone when
 * the app was opened.
 */
function dayFeedMarker (release, cutoff) {
  if (release && release.cutoff === cutoff && Number.isFinite(Number(release.marker))) return Number(release.marker) + 1;
  return cutoff;
}

// --- Friends on other apps --------------------------------------------------
//
// A Cinema Roll friend's log reaches you because THEIR client announces it
// (POST /push/friend-logged). A Movie Log friend has no Cinema Roll client to
// do that - their library arrives as a published feed that our app only reads
// while it is open, which is exactly why Matt got the club entry but never the
// notification (report -P1jvQ2VY03wwbsTEwD-). So for external friends the
// sweep has to notice the new viewing itself.
//
// Everything below is pure: the Lambda fetches, these functions decide.

const EXTERNAL_MAX_AGE_MS = 7 * ONE_DAY_MS;
const EXTERNAL_MAX_PER_FRIEND = 3;

function externalMs (value) {
  const ms = new Date(value == null ? NaN : value).getTime();
  return Number.isFinite(ms) ? ms : null;
}

function externalNum (value) {
  const parsed = typeof value === 'string' ? parseFloat(value) : value;
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Newest-first viewings from either feed format, reduced to just what a push
 * needs. Mirrors `detectFormat` in src/assets/javascript/interchange.js - the
 * Lambda cannot import that ES module, and a full port would be the "prompt
 * logic in the Lambda" this file exists to prevent, so only the two shapes are
 * read here and the client stays the source of truth for rendering.
 */
function externalWatches (payload) {
  if (!payload || typeof payload !== 'object') return [];

  const out = [];
  const add = (tmdbId, title, watchedAt, score) => {
    if (!title || typeof title !== 'string' || watchedAt === null) return;
    out.push({
      tmdbId: Number.isFinite(tmdbId) ? tmdbId : null,
      title,
      watchedAt,
      score: score === undefined ? null : score
    });
  };

  if (typeof payload.format === 'string' && payload.format.startsWith('film-club/')) {
    (payload.movies || []).forEach((movie) => {
      const viewings = (movie && movie.viewings) || [];
      // toInterchange already sorts viewings newest-first.
      const watchedAt = viewings.length ? externalMs(viewings[0].watchedAt) : null;
      add(Number(movie && movie.tmdbId), movie && movie.title, watchedAt, externalNum(movie && movie.rating));
    });
  } else {
    const records = Array.isArray(payload)
      ? payload
      : Object.values(payload).filter((value) => value && typeof value === 'object');
    records.forEach((record) => {
      const inner = (record && record.movie) || record;
      if (!inner || !Array.isArray(inner.viewings)) return;
      const viewings = inner.viewings
        .map((viewing) => ({ at: externalMs(viewing && viewing.date), raw: viewing }))
        .filter((viewing) => viewing.at !== null)
        .sort((a, b) => b.at - a.at);
      if (!viewings.length) return;
      const rawId = (record && record.movieId) != null ? record.movieId : inner.tmdb && inner.tmdb.id;
      add(Number(rawId), inner.title, viewings[0].at, externalNum(viewings[0].raw && viewings[0].raw.rating));
    });
  }

  return out.sort((a, b) => b.watchedAt - a.watchedAt);
}

/**
 * What to announce for ONE external friend, and the marker to store next.
 *
 * News, not state, the same as every other stream here:
 *  - the FIRST sight of a friend announces nothing and just records where
 *    their feed had got to. Subscribing to someone with a decade of viewings
 *    must not fire a decade of notifications.
 *  - only viewings newer than the stored marker count, so re-reading an
 *    unchanged feed every 15 minutes is silent.
 *  - a viewing older than maxAgeMs is never announced: a friend backfilling
 *    their history is not news. It DOES move the marker, so the backfill
 *    stays silent on later sweeps too.
 *  - at most EXTERNAL_MAX_PER_FRIEND per sweep, newest first - a friend who
 *    logs eight films at once gets three notifications, not eight.
 */
function externalLogsDue ({ watches, seenAt = 0, now = Date.now(), maxAgeMs = EXTERNAL_MAX_AGE_MS }) {
  const all = (watches || []).filter((watch) => watch && Number.isFinite(watch.watchedAt));
  const newest = all.reduce((max, watch) => Math.max(max, watch.watchedAt), 0);
  const marker = Number(seenAt) || 0;

  // Never seen this friend before: seed the marker, say nothing.
  if (!marker) return { announce: [], nextSeenAt: newest, seeded: true };

  const announce = all
    .filter((watch) => watch.watchedAt > marker && now - watch.watchedAt <= maxAgeMs)
    .slice(0, EXTERNAL_MAX_PER_FRIEND);

  return { announce, nextSeenAt: Math.max(marker, newest), seeded: false };
}

/**
 * How the sweep reads ONE external friend's legacy body (Film Club spec
 * §3.2, proposal 0004): never an unchanged body.
 *  - the `revision` child first: unchanged → skip; moved → the body.
 *  - no usable child (a v1-only feed may omit it): revalidate with the
 *    stored ETag, a 304 meaning unchanged; with no ETag yet, the whole body
 *    at most once an hour.
 *  - the child couldn't be reached at all (a network blip, a 5xx): skip.
 *    The next sweep is 15 minutes away; a 2 MB GET is not the retry.
 */
function externalFeedRead ({ revision = null, reachable = true, storedRevision = null, etag = null, bodyAt = 0, now = Date.now() } = {}) {
  if (!reachable) return { action: 'skip', reason: 'unreachable' };
  if (revision) return revision === storedRevision ? { action: 'skip', reason: 'unchanged' } : { action: 'body', conditional: false };
  if (etag) return { action: 'body', conditional: true };
  if (now - (Number(bodyAt) || 0) < HOUR_MS) return { action: 'skip', reason: 'hourly' };
  return { action: 'body', conditional: false };
}

/**
 * Change notices (Film Club spec 1.3.0 §6.3): may the sweep check this
 * friend's feed at all this time? Anyone who doesn't send notices: every
 * sweep, as before. A negotiated friend: when a notice newer than our last
 * check names a revision we haven't announced, and otherwise hourly — the
 * backstop. A notice is a hint: it only brings the check forward.
 */
function externalCheckDue ({ negotiated = false, hint = null, storedRevision = null, checkedAt = 0, now = Date.now() } = {}) {
  if (!negotiated) return true;
  const last = Number(checkedAt) || 0;
  if (hint && hint.revision !== storedRevision && Number(hint.at) > last) return true;
  return now - last >= HOUR_MS;
}

// --- New sign-ups (Matt, 2026-09-28) -----------------------------------------
//
// "It would be cool if I knew when someone signed up for this app." The sweep
// already shallow-lists every account, so a sign-up is simply an account key
// that wasn't there last time. Only the owner is told.

const SIGNUP_MAX_PER_SWEEP = 3;

/**
 * Which accounts are new since the stored list, and the list to store next.
 *
 * The FIRST run (no stored list) announces nobody - it records everyone
 * already here, so turning this on doesn't announce the whole user base.
 * The stored list only ever grows: an account whose node briefly vanishes
 * and comes back is not a new person. More than SIGNUP_MAX_PER_SWEEP at once
 * collapses into one summary rather than a burst of pushes.
 */
function signupsDue ({ known, current, now = Date.now() }) {
  const keys = (current || []).filter((key) => typeof key === 'string' && key);
  if (!known || typeof known !== 'object') {
    const seededKnown = {};
    keys.forEach((key) => { seededKnown[key] = now; });
    return { fresh: [], nextKnown: seededKnown, seeded: true };
  }
  const fresh = keys.filter((key) => !(key in known)).sort();
  const nextKnown = { ...known };
  fresh.forEach((key) => { nextKnown[key] = now; });
  return { fresh, nextKnown, seeded: false };
}

// The sign-in list, not only the database (2026-11-14, Matt: "I have not
// received any notifications in the last month or two of a new user signing
// up"). An account only gets a database node once it saves something, so
// someone who signs up and looks around was never announced (one did, the
// night of 2026-11-13). Firebase Auth knows them the moment they sign in.
// Only sign-ins from the last week count: older accounts that never saved
// anything were here before this check and aren't news.
const SIGNUP_AUTH_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * users: Identity Toolkit accounts ({ email, displayName, createdAt } with
 * createdAt in ms, as a string). toKey: email -> database key. Returns
 * [{ key, email, name }] for accounts created within the window.
 */
function recentAuthSignups (users, { now = Date.now(), toKey, skip = new Set() } = {}) {
  const seen = new Set();
  const out = [];
  for (const user of users || []) {
    const created = Number(user?.createdAt);
    if (!user?.email || !Number.isFinite(created) || now - created > SIGNUP_AUTH_WINDOW_MS) continue;
    const key = toKey(user.email);
    if (!key || skip.has(key) || seen.has(key)) continue;
    seen.add(key);
    out.push({ key, email: user.email, name: typeof user.displayName === 'string' ? user.displayName.trim() : '' });
  }
  return out;
}

// Account keys are the email with every unsafe character turned into '-', so
// the address can't be recovered in general. For the common providers the
// domain is certain, which is enough to make the key readable.
const KNOWN_EMAIL_DOMAINS = [
  'gmail.com', 'googlemail.com', 'icloud.com', 'me.com', 'mac.com', 'yahoo.com',
  'hotmail.com', 'outlook.com', 'live.com', 'aol.com', 'privaterelay.appleid.com'
];

function emailGuessFromKey (key) {
  if (typeof key !== 'string' || !key) return '';
  for (const domain of KNOWN_EMAIL_DOMAINS) {
    const suffix = `-${domain.replace(/\./g, '-')}`;
    if (key.endsWith(suffix) && key.length > suffix.length) {
      return `${key.slice(0, -suffix.length)}@${domain}`;
    }
  }
  return key;
}

/** fresh: [{ key, name }] - the notifications to send, owner-only. */
function composeSignupMessages (fresh) {
  const list = (fresh || []).filter((entry) => entry && entry.key);
  if (!list.length) return [];
  const label = ({ key, name, email: known }) => {
    const email = known || emailGuessFromKey(key);
    return name ? `${name} (${email})` : email;
  };
  if (list.length > SIGNUP_MAX_PER_SWEEP) {
    return [{
      title: `${list.length} new sign-ups`,
      body: list.map(label).join(', '),
      tag: 'signup-batch'
    }];
  }
  return list.map((entry) => ({
    title: 'New Cinema Roll sign-up',
    body: label(entry),
    tag: `signup-${entry.key}`
  }));
}

// --- New theater listings (Matt, 2026-09-28) --------------------------------
//
// "I find myself often going there and refreshing their showtimes listing so
// that I can get tickets for movies that are upcoming." The sweep reads each
// theater's public feed and tells the owner about presentations it hasn't
// seen before. Same shape as sign-ups - silent first run, remembered list -
// with one difference: a listing that leaves the schedule is forgotten after
// LISTINGS_FORGET_MS, so next October's Halloween (1978) is news again, while
// one feed hiccup (a presentation missing for a sweep) is not.

// A push body shows this many titles, then "and N more".
const LISTINGS_TITLES_SHOWN = 6;
const LISTINGS_FORGET_MS = 14 * ONE_DAY_MS;

/**
 * Alamo's market feed -> the presentations with at least one session at ONE
 * cinema, each with the earliest and latest local show times. A presentation is one
 * bookable thing (Dune: Part Three, and separately its Big Show advance
 * screening), which is exactly the unit tickets go on sale in.
 */
function alamoListings (feed, cinemaId) {
  const data = (feed && feed.data) || feed || {};
  const sessions = (data.sessions || []).filter((s) => s && s.cinemaId === cinemaId && s.presentationSlug);
  const first = {};
  const last = {};
  sessions.forEach((s) => {
    const when = typeof s.showTimeClt === 'string' ? s.showTimeClt : '';
    if (!(s.presentationSlug in first) || (when && when < first[s.presentationSlug])) first[s.presentationSlug] = when;
    if (when && (!last[s.presentationSlug] || when > last[s.presentationSlug])) last[s.presentationSlug] = when;
  });
  const presentations = new Map((data.presentations || []).filter((p) => p && p.slug).map((p) => [p.slug, p]));
  // A film's page lives under the market's full slug: drafthouse.com/dc/show/…
  // (the short form the first version guessed) lands on Alamo's "not found"
  // page (report 2026-09-29). The feed names its own market, so read it.
  const market = (Array.isArray(data.market) && data.market[0] && typeof data.market[0].slug === 'string' && data.market[0].slug) || 'dc-metro-area';
  return Object.keys(first).sort().map((slug) => {
    const p = presentations.get(slug);
    const show = (p && p.show) || {};
    const eventLabel = p && p.eventType && typeof p.eventType.title === 'string' ? p.eventType.title.trim() : '';
    const title = typeof show.title === 'string' && show.title.trim() ? show.title.trim() : slug;
    // The feed's poster is 1080x1620; the grid shows it at ~120px wide, and
    // its imgix-style params take a smaller size (19KB instead of 100KB).
    const rawPoster = Array.isArray(show.posterImages) && show.posterImages[0] && typeof show.posterImages[0].uri === 'string' ? show.posterImages[0].uri : null;
    const poster = rawPoster ? rawPoster.replace(/([?&])h=\d+/, '$1h=513').replace(/([?&])w=\d+/, '$1w=342').replace(/([?&])q=\d+/, '$1q=70') : null;
    return {
      slug,
      title: eventLabel && slug !== show.slug ? `${title} (${eventLabel})` : title,
      firstShowTime: first[slug] || null,
      lastShowTime: last[slug] || null,
      url: `https://drafthouse.com/${market}/show/${slug}?cinemaId=${cinemaId}`,
      poster
    };
  });
}

/**
 * Which listings are new since the stored map, and the map to store next.
 *
 * known: { [slug]: { f: firstSeenAt, l: lastSeenAt } } (a bare number is an
 * older row and counts as both). The first run (nothing stored) announces
 * nothing and records everything on the board. Every listing on the board
 * is re-stamped; one that has been off the board for LISTINGS_FORGET_MS is
 * dropped, so it can be news when it returns.
 */
const seenStamp = (value) => {
  if (value && typeof value === 'object') {
    const stamp = { f: Number(value.f) || 0, l: Number(value.l) || 0 };
    if (typeof value.s === 'string' && value.s) stamp.s = value.s;
    if (value.z) stamp.z = 1;
    return stamp;
  }
  return { f: Number(value) || 0, l: Number(value) || 0 };
};

function listingsDue ({ known, current, now = Date.now() }) {
  const list = (current || []).filter((entry) => entry && typeof entry.slug === 'string' && entry.slug);
  if (!known || typeof known !== 'object') {
    const seededKnown = {};
    // z: on the board before anyone was watching - the baseline, not news,
    // so the app never badges a new follower's whole first board as "new".
    list.forEach(({ slug }) => { seededKnown[slug] = { f: now, l: now, z: 1 }; });
    return { fresh: [], nextKnown: seededKnown, seeded: true };
  }
  const fresh = list.filter(({ slug }) => !(slug in known));
  const nextKnown = {};
  Object.entries(known).forEach(([slug, value]) => {
    const stamp = seenStamp(value);
    if (stamp.l > now - LISTINGS_FORGET_MS) nextKnown[slug] = stamp;
  });
  list.forEach(({ slug, firstShowTime }) => {
    const prior = nextKnown[slug];
    nextKnown[slug] = { f: prior ? prior.f : now, l: now };
    if (prior && prior.z) nextKnown[slug].z = 1;
    // A showtime learned once (from a detail page) or carried by the feed is
    // kept, so the app's board has it without asking again.
    const showtime = (typeof firstShowTime === 'string' && firstShowTime) || (prior && prior.s);
    if (showtime) nextKnown[slug].s = showtime;
  });
  return { fresh, nextKnown, seeded: false };
}

/**
 * Which unreadable boards are worth an error (2026-10-09). One empty or failed
 * read is a blip - a 1 AM CinemaClock page with nothing on it opened a Sentry
 * issue for a Brooklyn Alamo - and the sweep already copes by skipping that
 * theater. A board still unreadable a day on means the page moved or broke.
 * `known` is { theaterKey: { since, reportedAt? } }; `results` is this
 * sweep's [{ key, error }] (error null on a good read). A good read clears the
 * note, a theater no one follows any more drops out, and a long failure is
 * reported once, then again each further day it lasts.
 */
const BOARD_FAILURE_REPORT_MS = ONE_DAY_MS;
function boardFailuresDue ({ known, results, now = Date.now(), reportAfterMs = BOARD_FAILURE_REPORT_MS }) {
  const previous = known && typeof known === 'object' ? known : {};
  const next = {};
  const report = [];
  for (const { key, error } of results || []) {
    if (!error) continue;
    const prior = previous[key] || {};
    const since = Number.isFinite(prior.since) ? prior.since : now;
    const row = { since };
    if (Number.isFinite(prior.reportedAt)) row.reportedAt = prior.reportedAt;
    const lastSaid = Number.isFinite(prior.reportedAt) ? prior.reportedAt : since;
    if (now - lastSaid >= reportAfterMs) {
      row.reportedAt = now;
      report.push({ key, error, since });
    }
    next[key] = row;
  }
  return { next, report };
}

// "2026-12-15T18:00:00" (the cinema's own clock) -> "Tue Dec 15, 6:00 PM".
// String arithmetic on purpose: the feed already speaks local time, and
// Date would re-interpret it in the Lambda's zone.
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function showTimeLabel (clt) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(clt || '');
  if (!m) return '';
  const [y, mo, d] = m.slice(1, 4).map(Number);
  const weekday = WEEKDAYS[new Date(Date.UTC(y, mo - 1, d)).getUTCDay()];
  const day = `${weekday} ${MONTHS[mo - 1]} ${d}`;
  if (m[4] === undefined) return day;
  const [h, min] = [Number(m[4]), Number(m[5])];
  const hour12 = h % 12 || 12;
  return `${day}, ${hour12}:${String(min).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

// The other theaters have no JSON feed; their public pages are parsed here
// with regexes (no DOM in the Lambda). Each parser is pure: page text in,
// [{ slug, title, firstShowTime, url }] out, same shape as alamoListings.

const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '\u2013', mdash: '\u2014', hellip: '\u2026',
  rsquo: '\u2019', lsquo: '\u2018', rdquo: '\u201d', ldquo: '\u201c',
  eacute: 'é', egrave: 'è', euml: 'ë', ecirc: 'ê', aacute: 'á', agrave: 'à', auml: 'ä', acirc: 'â', iacute: 'í', iuml: 'ï',
  oacute: 'ó', ouml: 'ö', ocirc: 'ô', uacute: 'ú', uuml: 'ü', ntilde: 'ñ', ccedil: 'ç'
};
function decodeEntities (text) {
  return String(text || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&([a-z]+);/gi, (m, name) => (name.toLowerCase() in NAMED_ENTITIES ? NAMED_ENTITIES[name.toLowerCase()] : m));
}
const stripTags = (html) => decodeEntities(String(html || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

const MONTH_INDEX = Object.fromEntries(['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'].map((name, i) => [name, i + 1]));
const pad2 = (n) => String(n).padStart(2, '0');

/**
 * "Friday 2, October" + "7:00 PM" (Veezi's date labels carry no year) ->
 * "YYYY-MM-DDT19:00:00". The year is the one that puts the date within a
 * week before `now` or any time after; a January listing seen in December
 * is next year, a "yesterday" is this year.
 */
function veeziDateTime (dateLabel, timeLabel, now = Date.now()) {
  const dm = /(\d{1,2}),?\s+([A-Za-z]+)/.exec(dateLabel || '');
  if (!dm) return null;
  const day = Number(dm[1]);
  const month = MONTH_INDEX[dm[2].toLowerCase()];
  if (!month) return null;
  const tm = /(\d{1,2}):(\d{2})\s*([AP]M)/i.exec(timeLabel || '');
  let hour = 0; let minute = 0;
  if (tm) {
    hour = Number(tm[1]) % 12 + (tm[3].toUpperCase() === 'PM' ? 12 : 0);
    minute = Number(tm[2]);
  }
  const nowDate = new Date(now);
  let year = nowDate.getUTCFullYear();
  if (Date.UTC(year, month - 1, day) < now - 7 * ONE_DAY_MS) year += 1;
  return `${year}-${pad2(month)}-${pad2(day)}T${pad2(hour)}:${pad2(minute)}:00`;
}

/**
 * A Veezi "Show Times" page (the Miracle Theatre's ticketing). Films are
 * keyed by Veezi's film code (from the poster URL), which survives a title
 * edit. The page lists every film under every date and again by film, so
 * the same code appears several times: keep the earliest and latest showings
 * and the first ticket link seen for it.
 */
function veeziListings (html, { now = Date.now(), fallbackUrl = null } = {}) {
  const films = new Map();
  const blocks = String(html || '').split(/<div\s+class="film[\s"]/).slice(1);
  for (const block of blocks) {
    const code = (/\bcode=(\d+)/.exec(block) || [])[1];
    const title = stripTags((/<h3 class="title">([\s\S]*?)<\/h3>/.exec(block) || [])[1]);
    if (!code || !title) continue;
    const purchase = (/href="(https?:\/\/[^"]*\/purchase\/[^"]+)"/.exec(block) || [])[1];
    const posterPath = (/src="(\/Media\/Poster\?[^"]+)"/.exec(block) || [])[1];
    const entry = films.get(code) || {
      slug: code,
      title,
      firstShowTime: null,
      lastShowTime: null,
      url: purchase ? decodeEntities(purchase) : fallbackUrl,
      poster: posterPath ? `https://ticketing.useast.veezi.com${decodeEntities(posterPath)}` : null
    };
    const re = /<h4 class="date">([^<]+)<\/h4>[\s\S]*?<time>([^<]+)<\/time>/g;
    let m;
    while ((m = re.exec(block))) {
      const when = veeziDateTime(m[1], m[2], now);
      if (when && (!entry.firstShowTime || when < entry.firstShowTime)) entry.firstShowTime = when;
      if (when && (!entry.lastShowTime || when > entry.lastShowTime)) entry.lastShowTime = when;
    }
    films.set(code, entry);
  }
  return [...films.values()].sort((a, b) => a.slug.localeCompare(b.slug));
}

/**
 * Veezi's own word that nothing is on sale (2026-11-08: the Miracle's page
 * read "No shows currently scheduled" for a day and Sentry called the board
 * unreadable). Only that notice, with no film blocks beside it, makes an
 * empty board real; anything else empty is still a broken read.
 */
function veeziSaysEmpty (html) {
  const text = String(html || '');
  return !/<div\s+class="film[\s"]/.test(text) &&
    /<p class="empty">\s*No shows currently scheduled\s*<\/p>/i.test(text);
}

/**
 * What an empty page actually was, for the error (2026-11-08): its <title>
 * and size tell a moved page, a block page and a quiet theater apart without
 * anyone having to go and fetch it.
 */
function pageSummary (html) {
  const text = String(html || '');
  const title = stripTags((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(text) || [])[1]);
  const kb = (new TextEncoder().encode(text).length / 1024).toFixed(1);
  return `${title ? `page "${title}"` : 'page with no title'}, ${kb} KB`;
}
const emptyBoardError = (html) => new Error(`returned no listings (${pageSummary(html)})`);

/**
 * AFI Silver's "Now Playing" page: one `movie_item` per film, linking to
 * movies/detail/<Vista film id>. The page carries no dates, so
 * firstShowTime is null and the push simply names the film.
 */
function afiListings (html) {
  const out = new Map();
  const re = /<div class="movie_item[^"]*">([\s\S]*?)<h3 class="item-title">\s*<a href="https?:\/\/silver\.afi\.com\/movies\/detail\/(\d+)"[^>]*>([\s\S]*?)<\/a>/g;
  let m;
  while ((m = re.exec(String(html || '')))) {
    const [, , id, rawTitle] = m;
    const title = stripTags(rawTitle);
    if (!title || out.has(id)) continue;
    out.set(id, {
      slug: id,
      title,
      firstShowTime: null,
      url: `https://silver.afi.com/movies/detail/${id}`,
      poster: `https://vista.afi.com/CDN/media/entity/get/FilmPosterGraphic/f-${id}?referenceScheme=HeadOffice&allowPlaceHolder=true`
    });
  }
  return [...out.values()].sort((a, b) => a.slug.localeCompare(b.slug));
}

/**
 * A Webedia/Boxoffice cinema site (Cinema Arts Theatre): the live
 * `scheduledMovies` call says which movie ids have showtimes and on which
 * days; the site's static movie list supplies titles and paths. A scheduled
 * id missing from the static list is left out until it appears there - the
 * site rebuilds later than its schedule updates, and a bare ten-digit id is
 * no use as a title (2026-09-29 report). Left out means not recorded as
 * seen, so the film is announced by name once the list catches up.
 */
function boxofficeListings (scheduled, movies, siteUrl) {
  const days = (scheduled && scheduled.scheduledDays) || {};
  const byId = new Map(((movies && movies.nodes) || movies || []).filter((m) => m && m.id).map((m) => [String(m.id), m]));
  const base = String(siteUrl || '').replace(/\/$/, '');
  return Object.keys(days).sort().flatMap((id) => {
    const movie = byId.get(id);
    const title = movie && typeof movie.title === 'string' ? movie.title.trim() : '';
    if (!title) return [];
    const dates = (days[id] || []).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
    return {
      slug: id,
      title,
      firstShowTime: dates[0] || null,
      lastShowTime: dates[dates.length - 1] || null,
      url: movie && movie.path ? `${base}${movie.path}` : base,
      poster: movie && typeof movie.poster === 'string' && movie.poster ? movie.poster : null
    };
  });
}

/**
 * AFI Silver's film detail page carries the showtimes the grid doesn't:
 * "<p>Monday, September 28, 2026</p> ... <span>9:00 p.m.<span>". Earliest
 * one, as the cinema's local clock. Only fetched for a listing that is
 * about to be announced - 97 detail pages a sweep would be silly.
 */
function afiFirstShowtime (html) {
  let earliest = null;
  const re = /<div class="show_wrap">\s*<p>([^<]+)<\/p>([\s\S]*?)<\/div>/g;
  let m;
  while ((m = re.exec(String(html || '')))) {
    const dm = /([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})/.exec(m[1]);
    if (!dm) continue;
    const month = MONTH_INDEX[dm[1].toLowerCase()];
    if (!month) continue;
    const times = [...m[2].matchAll(/(\d{1,2}):(\d{2})\s*([ap])\.?m\.?/gi)];
    for (const t of times) {
      const hour = Number(t[1]) % 12 + (t[3].toLowerCase() === 'p' ? 12 : 0);
      const when = `${dm[3]}-${pad2(month)}-${pad2(Number(dm[2]))}T${pad2(hour)}:${pad2(Number(t[2]))}:00`;
      if (!earliest || when < earliest) earliest = when;
    }
  }
  return earliest;
}

/**
 * A CinemaClock theater page (cinemaclock.com/movie-theaters/<slug>) - the
 * one readable source for the chains: Regal, AMC and imax.com all answer
 * 403 to a plain fetch, and www.si.edu is bot-walled. Each film block has a
 * showtimes button carrying its id (`btntim aw<id>`); below it, one
 * section per format (`<div data-earliest-date="YYYYMMDD" class="... fie<id>">`)
 * with `filimax` marking the IMAX screen and the day's times as
 * `data-time="HHMM"`. With imaxOnly, only IMAX sections count - Matt wants
 * "what's playing at the IMAX". Without it every screen counts and `imax`
 * says whether the film has an IMAX showing (2026-09-28, later: "I'd be
 * interested in the non-IMAX screens at these other theaters as well"). A section
 * with no times at all is a film on the books but not scheduled (the
 * Smithsonian pages list their documentaries this way) and is skipped.
 */
function cinemaclockListings (html, { imaxOnly = false, url = null } = {}) {
  const text = String(html || '');
  const titles = new Map();
  const blockRe = /<h3 class=['"]movietitle[^'"]*['"][^>]*>([\s\S]*?)<\/h3>([\s\S]*?)(?=<h3 class=['"]movietitle|$)/g;
  let m;
  const years = new Map();
  while ((m = blockRe.exec(text))) {
    const id = (/btntim aw(\d+)/.exec(m[2]) || [])[1];
    const title = stripTags(m[1]);
    if (id && title && !titles.has(id)) titles.set(id, title);
    const genre = (/<p class=['"]moviegenre['"]>([\s\S]*?)<\/p>/.exec(m[2]) || [])[1];
    const year = (/\b((?:19|20)\d{2})\b/.exec(stripTags(genre)) || [])[1];
    if (id && year && !years.has(id)) years.set(id, Number(year));
  }
  const films = new Map();
  const sectionRe = /<div data-earliest-date="(\d{4})(\d{2})(\d{2})" class="([^"]*)">([\s\S]*?)(?=<div data-earliest-date=|<!--MoBl-->|<h3 class=['"]movietitle|$)/g;
  while ((m = sectionRe.exec(text))) {
    const [, y, mo, d, cls, body] = m;
    if (imaxOnly && !/\bfilimax\b/.test(cls)) continue;
    const id = (/\bfie(\d+)/.exec(cls) || [])[1];
    const time = (/data-time="(\d{2})(\d{2})"/.exec(body) || []);
    if (!id || !time[1]) continue;
    const when = `${y}-${mo}-${d}T${time[1]}:${time[2]}:00`;
    const entry = films.get(id) || { slug: id, title: titles.get(id) || `Film ${id}`, firstShowTime: when, url, imax: false, year: years.get(id) || null };
    if (when < entry.firstShowTime) entry.firstShowTime = when;
    if (/\bfilimax\b/.test(cls)) entry.imax = true;
    films.set(id, entry);
  }
  return [...films.values()].sort((a, b) => a.slug.localeCompare(b.slug));
}

// --- Anyone's theaters (2026-09-30) -------------------------------------------
//
// "We really built it just with me in mind … we should figure out how to get
// this configured so that other people could set it up for their own local
// theaters … give a zip code or something, and then it would have to present
// them with a bunch of theaters, and then they would have to rank them." A zip
// becomes a town (zippopotam.us), the town becomes CinemaClock's city page,
// which lists every theater around it nearest first; a follower's pick is a
// CinemaClock slug, read by cinemaclockListings like the IMAXs.

const MAX_FOLLOWED_THEATERS = 12;
const NEARBY_THEATERS_SHOWN = 40;

/** "Takoma Park", "MD" -> "takoma-park-md", the city page's path. */
function cinemaclockCitySlug (place, state) {
  const slug = (value) => String(value || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const a = slug(place); const b = slug(state);
  return a && /^[a-z]{2}$/.test(b) ? `${a}-${b}` : null;
}

/**
 * CinemaClock's /<city>/movie-theaters page -> [{ key, name, address,
 * distance, chain, films }] nearest first. Closed theaters go; one with no
 * films on CinemaClock stays but says so (films: 0) - it may be a theater
 * CinemaClock doesn't carry showtimes for, which the picker should admit.
 */
function cinemaclockCityTheaters (html) {
  const text = String(html || '');
  const seen = new Set();
  const theaters = [];
  const blockRe = /<div class="cinemablock(?: [^"]*)?"([^>]*)>([\s\S]*?)(?=<div class="cinemablock[ "]|$)/g;
  let m;
  while ((m = blockRe.exec(text))) {
    const [, attrs, body] = m;
    const key = (/href="\/movie-theaters\/([a-z0-9-]+)" class="cinemaname"/.exec(body) || [])[1];
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const head = (/<h3>([\s\S]*?)<\/h3>/.exec(body) || [])[1] || '';
    if (/class="warning">\s*CLOSED/i.test(head)) continue;
    const chain = stripTags((/<s class="chain">([\s\S]*?)<\/s>/.exec(head) || [])[1]);
    const name = stripTags(head.replace(/<s class="chain">[\s\S]*?<\/s>/, '').replace(/<svg[\s\S]*?<\/svg>/g, ''));
    const address = stripTags((/<em class="address">([\s\S]*?)<\/em>/.exec(body) || [])[1]);
    const distance = Number((/data-distance="([\d.]+)"/.exec(attrs) || [])[1]);
    const mids = (/data-mids="\[([^\]]*)\]"/.exec(attrs) || [])[1];
    const films = mids === undefined ? null : mids.split(',').filter((id) => /\d/.test(id)).length;
    if (!name) continue;
    theaters.push({ key, name, address: address || null, distance: Number.isFinite(distance) ? Math.round(distance * 10) / 10 : null, chain: chain || null, films });
  }
  // The page is only roughly in order; a stable sort keeps its ties.
  const far = (t) => (t.distance === null ? Infinity : t.distance);
  return theaters.sort((a, b) => far(a) - far(b)).slice(0, NEARBY_THEATERS_SHOWN);
}

/**
 * The follower's ranked list as stored ({ theaters: [{ key, name }] }) ->
 * the clean ordered list the sweep walks: valid keys only, no repeats, the
 * best theater first, at most MAX_FOLLOWED_THEATERS.
 */
function followedTheaters (follow) {
  const raw = follow && Array.isArray(follow.theaters) ? follow.theaters
    : follow && follow.theaters && typeof follow.theaters === 'object' ? Object.values(follow.theaters) : [];
  const seen = new Set();
  const out = [];
  raw.forEach((t) => {
    const key = t && typeof t.key === 'string' ? t.key : null;
    if (!key || !/^[a-z0-9-]{1,80}$/.test(key) || seen.has(key)) return;
    seen.add(key);
    out.push({ key, name: typeof t.name === 'string' && t.name.trim() ? t.name.trim().slice(0, 80) : key });
  });
  return out.slice(0, MAX_FOLLOWED_THEATERS);
}

// --- The pecking order (Matt, 2026-09-28) ------------------------------------
//
// "If a movie is showing at more than one theater, there's sort of a hierarchy
// of theaters that I care about … I don't really need to know if a movie is
// showing at the Cinema Arts Theater if it's also showing at the Alamo … if
// a movie is showing at one of the IMAXs but is also showing at Alamo, I'm
// still going to go to the Alamo." So a new listing is only news at the best
// theater that has it: THEATERS is ordered, and a fresh listing is dropped
// when any earlier theater's CURRENT board carries the same title.

/**
 * The same film as different theaters spell it. Case, punctuation, a year
 * in brackets, format notes ("in 35mm", "- New Restoration") and Alamo's
 * event suffix all go; "HALLOWEEN (1978) in 35mm" and "Halloween (1978)"
 * meet in the middle. False negatives cost one extra push, so this errs
 * towards matching.
 */
function titleKey (title) {
  return String(title || '')
    .toLowerCase()
    .replace(/\((?:[^()]*)\)/g, ' ')
    .replace(/\b(?:in|on)\s+(?:35|70|16)\s*mm\b/g, ' ')
    .replace(/\b(?:new\s+)?(?:4k\s+)?restoration\b/g, ' ')
    .replace(/\b(?:dubbed|subtitled|encore|advance screening|the big show|insider screening)\b/g, ' ')
    .replace(/[‘’'"`]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * fresh: this theater's new listings; betterBoards: the current listings of
 * every theater ranked above it. Returns what is still worth saying, and
 * what was covered (kept for the log).
 */
function uncovered (fresh, betterBoards) {
  const covered = new Set();
  (betterBoards || []).forEach((board) => (board || []).forEach((l) => { const k = titleKey(l && l.title); if (k) covered.add(k); }));
  const keep = []; const dropped = [];
  (fresh || []).forEach((l) => (covered.has(titleKey(l && l.title)) ? dropped : keep).push(l));
  return { keep, dropped };
}

/**
 * What the app shows (2026-09-28: "it would also be great if I could see this
 * somewhere on Cinemaroll, besides just the push notification"). One
 * document, theaters in pecking order, every listing with when it was first
 * seen and which better theater (if any) also has the film. boards:
 * [{ theater: { key, name, url }, listings|null }]; knownByKey: the stored
 * seen-maps AFTER this sweep. Firebase rejects undefined, so nulls.
 */
function boardForApp (boards, knownByKey, now = Date.now()) {
  const better = [];
  const theaters = (boards || []).map(({ theater, listings }) => {
    const known = (knownByKey && knownByKey[theater.key]) || {};
    const rows = (listings || []).map((l) => {
      const key = titleKey(l.title);
      const cover = better.find((b) => b.keys.has(key));
      const stamp = known[l.slug];
      return {
        slug: l.slug,
        title: l.title,
        // A theater whose grid has no dates (AFI) gets them backfilled into
        // the seen-state a few films a sweep; the board shows what's known.
        firstShowTime: l.firstShowTime || (stamp && typeof stamp === 'object' && typeof stamp.s === 'string' ? stamp.s : null),
        // The last showing, where the source lists the whole run (Alamo,
        // Veezi, Cinema Arts); CinemaClock shows one day and AFI none, so
        // theirs is null. It aims a "last chance" reminder (2026-10-23).
        lastShowTime: typeof l.lastShowTime === 'string' && l.lastShowTime ? l.lastShowTime : null,
        url: l.url || theater.url || null,
        imax: Boolean(l.imax),
        poster: typeof l.poster === 'string' && l.poster ? l.poster : null,
        year: Number.isInteger(l.year) ? l.year : null,
        // 0 = part of the first board recorded, never shown as new.
        firstSeenAt: seenStamp(known[l.slug]).z ? 0 : (seenStamp(known[l.slug]).f || now),
        coveredBy: cover ? cover.key : null
      };
    });
    if (listings) better.push({ key: theater.key, keys: new Set(rows.map((r) => titleKey(r.title)).filter(Boolean)) });
    return { key: theater.key, name: theater.name, url: theater.url || null, ok: Boolean(listings), listings: rows };
  });
  return { updatedAt: now, theaters };
}

// --- Reminders (Matt, 2026-09-28) --------------------------------------------
//
// "Swipe left can be remind me again one week before the showtime. And if
// it's already within one week, remind me again the day before." The app
// writes `theaters/reminders/<theaterKey>/<slug>` = { remindAt, title,
// theaterName, url, firstShowTime, setAt } (plus lastChance + lastShowTime for
// a last-chance one); the sweep sends each one whose
// time has come and stamps sentAt, so the card can return to the screen.

/** reminders: { [theaterKey]: { [slug]: reminder } } -> the ones to send now. */
function remindersDue (reminders, now = Date.now()) {
  const due = [];
  Object.entries(reminders || {}).forEach(([theaterKey, slugs]) => {
    Object.entries(slugs || {}).forEach(([slug, r]) => {
      if (!r || typeof r !== 'object') return;
      const remindAt = Number(r.remindAt);
      if (!remindAt || remindAt > now || r.sentAt) return;
      due.push({ theaterKey, slug, ...r });
    });
  });
  return due.sort((a, b) => a.remindAt - b.remindAt);
}

// --- A dismissal covers that theater and worse ones (2026-10-06) ------------
//
// Morning: "At the Udvar-Hazy IMAX, I keep getting notifications for the same
// movie over and over again" - he'd dismissed To Fly!, Hubble and the rest at
// the Air and Space IMAX, and the Udvar-Hazy copies were separate listings.
// Afternoon, after a dismissal had briefly covered every theater: "I would may
// dismiss a movie from a lesser theater but would still want to see it at like
// my home Alamo". So a dismissal covers the film (its titleKey) at that
// theater and every theater ranked below it, never above. Mirrored in
// src/assets/javascript/showtimesUnread.js.

/**
 * theaters: [{ key, listings: [{ slug, title }] }] in pecking order ->
 * Map of dismissed titleKey -> index of the best theater it was dismissed at.
 */
function dismissedFilms (theaters, dismissed) {
  const gone = new Map();
  if (!dismissed || typeof dismissed !== 'object') return gone;
  (theaters || []).forEach((t, rank) => (Array.isArray(t && t.listings) ? t.listings : []).forEach((l) => {
    if (!l || !dismissed[t.key] || !dismissed[t.key][l.slug]) return;
    const key = titleKey(l.title);
    if (key && !gone.has(key)) gone.set(key, rank);
  }));
  return gone;
}

/** Whether a film is hidden at the theater ranked `rank` (0 = best). */
function dismissedAtRank (gone, title, rank) {
  const key = titleKey(title);
  return Boolean(key) && gone.has(key) && gone.get(key) <= rank;
}

// --- Forgetting dismissals and reminders (2026-10-10) -------------------------
//
// "The showtimes at Udvar Hazy just constantly give me the same movies over
// and over again." The app used to delete every dismissal whose film wasn't
// on the board it had just loaded - and one empty Smithsonian read (accepted
// as real, they publish in batches) or one failed read put nothing on the
// board, so every Udvar-Hazy dismissal went and the films came back. Now only
// the sweep forgets, and only what its seen-state has forgotten: a film off
// the board for LISTINGS_FORGET_MS, the same window that makes it news again.

/**
 * node: { [theaterKey]: { [slug]: value } } (dismissed or reminders);
 * knownByKey: the seen-maps recorded THIS sweep - a theater not in it wasn't
 * read or recorded, so nothing of its is touched; boards: [{ theater: { key },
 * listings|null }], the account's whole list. Returns the removals as
 * { '<theaterKey>/<slug>': null }: slugs neither remembered nor on the board
 * at a recorded theater, and everything at a theater no longer followed.
 */
function staleTheaterEntries (node, knownByKey, boards) {
  const removals = {};
  const followed = new Set((boards || []).map((b) => b && b.theater && b.theater.key).filter(Boolean));
  const listed = new Map((boards || []).filter((b) => b && b.theater).map((b) => [b.theater.key, new Set((b.listings || []).map((l) => l && l.slug))]));
  Object.entries(node && typeof node === 'object' ? node : {}).forEach(([theaterKey, slugs]) => {
    const known = knownByKey && knownByKey[theaterKey];
    if (followed.has(theaterKey) && !(known && typeof known === 'object')) return;
    Object.keys(slugs && typeof slugs === 'object' ? slugs : {}).forEach((slug) => {
      const kept = followed.has(theaterKey) && (slug in known || listed.get(theaterKey).has(slug));
      if (!kept) removals[`${theaterKey}/${slug}`] = null;
    });
  });
  return removals;
}

// --- Showtimes on the icon badge (Matt, 2026-10-05) --------------------------
//
// "Movies in the Showtime screen that I have not yet either dismissed or
// snoozed should contribute to my badge count ... it should be off by
// default." One per film still waiting on the board: not dismissed, not
// snoozed (a reminder set and not yet sent - a sent one is back on screen),
// and not a film a better theater on the list also has. Counted only with
// prefs.showtimes === true. Mirrored in src/assets/javascript/
// showtimesUnread.js; src/test/showtimesBadge.test.js pins the two together.
//
// `seenAt` (the digest's showtimesSeenAt: when the phone last opened the
// Showtimes screen) narrows it to films found since then (report
// 2026-11-04, a push set the icon to 53). Absent or 0 (never opened) =
// every waiting film, as before. Mirrors showtimesUnread.js foundSince.
function foundSince (listing, seenAt) {
  const since = Number(seenAt) || 0;
  if (!since) return true;
  return Number(listing && listing.firstSeenAt) > since;
}

// Which "last opened Showtimes" the push badge uses: the later of the
// digest's (the device that last published) and the account's own copy at
// theaters/seenAt, which every device writes (report 2026-11-06, "a 52 on my
// dot again": a device that had never opened Showtimes published 0, and 0
// counts the whole board). Mirrors showtimesUnread.js resolveShowtimesSeenAt.
function badgeSeenAt (digestSeenAt, accountSeenAt) {
  return Math.max(Number(digestSeenAt) || 0, Number(accountSeenAt) || 0);
}

function showtimesWaiting (board, dismissed, reminders, seenAt) {
  const theaters = board && Array.isArray(board.theaters) ? board.theaters : [];
  const gone = dismissedFilms(theaters, dismissed);
  let count = 0;
  theaters.forEach((t, rank) => (Array.isArray(t.listings) ? t.listings : []).forEach((l) => {
    if (l.coveredBy) return;
    if (dismissed && dismissed[t.key] && dismissed[t.key][l.slug]) return;
    if (dismissedAtRank(gone, l.title, rank)) return;
    if (!foundSince(l, seenAt)) return;
    const r = reminders && reminders[t.key] && reminders[t.key][l.slug];
    if (r && !r.sentAt) return;
    count += 1;
  }));
  return count;
}

// A Showtimes card the app put away (the X on Home) leaves the badge until
// the device's midnight, or until more films are waiting than when it was
// put away (report 2026-11-02: a push set the icon to 52, the app's recount
// on open dropped it). `hidden` is the digest's `badgeHidden.showtimes`,
// written by src/assets/javascript/appBadge.js badgeHiddenForDigest;
// appBadge.test.js pins the two to the same answer.
function showtimesBadgeFilms (films, hidden, now) {
  const count = Number(films) || 0;
  const upTo = Number(hidden && hidden.upTo);
  const until = Number(hidden && hidden.until);
  if (!count || !Number.isFinite(upTo) || !Number.isFinite(until)) return count;
  return now < until && count <= upTo ? 0 : count;
}

/**
 * The icon badge for an account, with its parts, so a number on the icon
 * can always be explained (2026-11-06: three days of 52s nobody could trace).
 * `extra` is the push carrying it (a friend's log, a request). The Showtimes
 * part needs the board, the dismissals, the reminders and the account's
 * "last opened" (`accountSeenAt`); `unavailable` says the reads failed and
 * films are left out. The app's appBadge.js mirrors the chores arithmetic.
 */
function badgeBreakdown ({ digest = {}, prefs = {}, now = Date.now(), extra = 0, board, dismissed, reminders, accountSeenAt, unavailable } = {}) {
  const due = dueFromDigest(digest, prefs, now);
  const parts = { stickiness: due.stickinessCount, tiebreak: due.tiebreak ? 1 : 0, awards: due.awardYears.length, extra: Number(extra) || 0, films: 0 };
  if (prefs.showtimes === true) {
    if (unavailable) parts.filmsSkipped = `reads failed: ${unavailable}`;
    else if (!board) parts.filmsSkipped = 'no board';
    else {
      const seenAt = badgeSeenAt(digest.showtimesSeenAt, accountSeenAt);
      const waiting = showtimesWaiting(board, dismissed, reminders, seenAt);
      parts.films = showtimesBadgeFilms(waiting, digest.badgeHidden && digest.badgeHidden.showtimes, now);
      parts.filmsWaiting = waiting;
      parts.seenAt = seenAt;
      parts.seenFrom = Number(digest.showtimesSeenAt) >= Number(accountSeenAt) ? 'digest' : 'account';
      parts.dismissed = dismissed ? Object.values(dismissed).reduce((n, t) => n + Object.keys(t || {}).length, 0) : 0;
      parts.boardListings = (board.theaters || []).reduce((n, t) => n + (t.listings || []).length, 0);
      parts.boardAt = Number(board.updatedAt) || 0;
      if (digest.badgeHidden && digest.badgeHidden.showtimes) parts.hidden = digest.badgeHidden.showtimes;
      // A board with films but no dismissals at all is how a whole board
      // lands on the icon: say so, loudly, in the log.
      if (!parts.dismissed && parts.boardListings) parts.dismissalsMissing = true;
    }
  }
  const count = parts.stickiness + parts.tiebreak + parts.awards + parts.extra + parts.films;
  return { count, parts };
}

const BADGE_LOG_KEEP = 40;
/** The badge log with an entry appended, oldest dropped (same shape as the app's badgeLog.js). */
function appendBadgeLog (log, entry, keep = BADGE_LOG_KEEP) {
  const list = Array.isArray(log) ? log.slice() : Object.values(log || {});
  list.push(entry);
  list.sort((a, b) => (Number(a && a.at) || 0) - (Number(b && b.at) || 0));
  return list.slice(-keep);
}

/**
 * What every push carries: plain web push, drawn by the service worker
 * (public/push-sw.js). NOT the declarative `web_push: 8030` envelope: a
 * notification iOS draws itself never shows up in getNotifications(), so
 * the app could not close it on open and they piled up in Notification
 * Center for the three weeks the envelope was on (2026-11-06 to -25; in
 * that time push/swLog showed the worker handling only the newsletter).
 */
function pushPayload (notification) {
  return { notification };
}

function composeReminderMessage (reminder) {
  const where = reminder.theaterName ? ` at ${reminder.theaterName}` : '';
  // Swiped on the day of its first showing with more days to come: the
  // reminder aims at the end of the run instead (2026-10-23).
  const last = reminder.lastChance ? showTimeLabel(reminder.lastShowTime) : null;
  if (last) {
    return {
      title: `Last chance: ${reminder.title || 'a film you flagged'}`,
      body: `Final showing ${last}${where}`,
      tag: `remind-${reminder.theaterKey}-${reminder.slug}-${Number(reminder.remindAt) || 0}`,
      navigate: `/showtimes?focus=${reminder.theaterKey}/${reminder.slug}`
    };
  }
  const when = showTimeLabel(reminder.firstShowTime);
  return {
    title: `Reminder: ${reminder.title || 'a film you flagged'}`,
    body: when ? `${/,/.test(when) ? 'First showing' : 'From'} ${when}${where}` : `On the board${where}`,
    tag: `remind-${reminder.theaterKey}-${reminder.slug}-${Number(reminder.remindAt) || 0}`,
    navigate: `/showtimes?focus=${reminder.theaterKey}/${reminder.slug}`
  };
}

/**
 * fresh: every listing announced this sweep, from every theater, each with
 * the `theater` name it was news at. ONE push ("When a bunch of movies get
 * found at theaters there are too many notifications", 2026-09-29), headed
 * by where: "New at Alamo Crystal City", "New at A and B", "New at 3
 * theaters" (Matt, 2026-12-22: "told me what theater it was for"; this
 * undoes September's "doesn't need to mention the theater"). With two or
 * more theaters the body groups titles under each ("Alamo: Faust, Ran ·
 * AFI Silver: Glory"). A film named twice is named once (its first theater),
 * and past LISTINGS_TITLES_SHOWN titles it ends "and N more". The tap lands
 * on the Showtimes screen - never on a theater's site ("that's useless to
 * me. It's with ads", 2026-09-28).
 */
function composeListingMessages (fresh) {
  const list = (fresh || []).filter((entry) => entry && entry.slug);
  if (!list.length) return [];
  const seen = new Set();
  const groups = new Map();
  for (const entry of list) {
    const title = entry.title || entry.slug;
    if (seen.has(title)) continue;
    seen.add(title);
    const where = typeof entry.theater === 'string' ? entry.theater.trim() : '';
    if (!groups.has(where)) groups.set(where, []);
    groups.get(where).push(title);
  }
  const named = [...groups.keys()].filter(Boolean);
  const heading = !named.length
    ? 'New showtimes'
    : named.length === 1 && groups.size === 1
      ? `New at ${named[0]}`
      : named.length === 2 && groups.size === 2
        ? `New at ${named[0]} and ${named[1]}`
        : `New at ${groups.size} theaters`;
  let budget = LISTINGS_TITLES_SHOWN;
  const parts = [];
  for (const [where, titles] of groups) {
    if (budget <= 0) break;
    const shown = titles.slice(0, budget);
    budget -= shown.length;
    const label = where ? where.charAt(0).toUpperCase() + where.slice(1) : '';
    parts.push(groups.size > 1 && label ? `${label}: ${shown.join(', ')}` : shown.join(', '));
  }
  const rest = seen.size - LISTINGS_TITLES_SHOWN;
  const body = parts.join(' · ') + (rest > 0 ? ` and ${rest} more` : '');
  return [{
    title: heading,
    body,
    // The count rides in the tag, the one thing the iOS shell shows the page
    // of a delivered notification: Home's Watchlist button reads it the moment
    // the app comes forward (src/assets/javascript/showtimesPushHint.js).
    tag: `listings${seen.size}-${list[0].slug}`,
    navigate: '/showtimes'
  }];
}

// --- People you follow (Matt, 2026-12-17) ------------------------------------
//
// "I want a feature where I can choose a person, so it could be a director or a
// performer or a cinematographer, anything at all, and I want Cinema Roll to
// notify me when they have new work that comes out or that is released."
//
// The app writes `{topKey}/push/follows/<tmdbPersonId>` = { name, addedAt }.
// Once a day (or sooner when someone new was followed) the sweep reads each
// person's TMDB movie credits and compares them with what it has already seen,
// kept at `{topKey}/followState/<personId>` = { m<movieId>: 'a' | 'r' } - 'a'
// once the film has been heard about, 'r' once it is out (or was out when first
// seen). Outside `push/` on purpose: the sweep reads the whole push node every
// fifteen minutes, and a hundred credits a person would ride along each time.
//
// Two kinds of news: a film newly on their list and not out yet ("announced"),
// and a film the sweep already knew reaching its US release date ("released").
// The first look at a person is silent: everything already listed is old news.

const FOLLOW_CHECK_GAP_MS = 20 * HOUR_MS;
// A film first seen already out is news only if it came out this recently;
// older ones are back-catalogue credits TMDB just added.
const FOLLOW_RECENT_DAYS = 14;
const FOLLOW_MAX_PEOPLE = 100;
// US release-date lookups per person per check (one TMDB call each).
const FOLLOW_US_LOOKUPS = 12;
// More than this many at once becomes one summary push.
const FOLLOW_SEPARATE_PUSHES = 3;

const SELF_ROLE = /^(self|himself|herself|themselves|themself)\b/i;
const SKIPPED_JOBS = new Set(['Thanks', 'Archival Footage', 'In Memory Of']);

/** The people followed, oldest first, capped. */
function followList (follows) {
  return Object.entries(follows || {})
    .filter(([id, row]) => /^\d+$/.test(id) && row && typeof row === 'object')
    .map(([id, row]) => ({ id: Number(id), name: String(row.name || '').trim() || 'Someone you follow', addedAt: Number(row.addedAt) || 0 }))
    .sort((a, b) => a.addedAt - b.addedAt || a.id - b.id)
    .slice(0, FOLLOW_MAX_PEOPLE);
}

/**
 * Whether to look today. Inside the waking window, at most every 20 hours -
 * unless someone was followed since the last look, so their first (silent)
 * look happens soon and nothing announced meanwhile is lost.
 */
function followCheckDue ({ prefs = {}, follows, lastCheckedAt = 0, now, localHour }) {
  if (prefs.enabled === false || prefs.follows === false) return false;
  const people = followList(follows);
  if (!people.length) return false;
  const start = Number.isFinite(prefs.windowStart) ? prefs.windowStart : DEFAULT_WINDOW_START;
  const end = Number.isFinite(prefs.windowEnd) ? prefs.windowEnd : DEFAULT_WINDOW_END;
  if (localHour < start || localHour >= end) return false;
  if (now - (Number(lastCheckedAt) || 0) >= FOLLOW_CHECK_GAP_MS) return true;
  return people.some((p) => p.addedAt > (Number(lastCheckedAt) || 0));
}

/** TMDB /person/<id>/movie_credits -> one row per film: { id, title, date }. */
function followCredits (credits) {
  const byId = new Map();
  const add = (row) => {
    if (!row || !Number.isFinite(Number(row.id))) return;
    const id = Number(row.id);
    if (byId.has(id)) return;
    const date = /^\d{4}-\d{2}-\d{2}/.test(row.release_date || '') ? row.release_date.slice(0, 10) : null;
    byId.set(id, { id, title: String(row.title || row.original_title || '').trim(), date });
  };
  (credits?.crew || []).forEach((row) => { if (!SKIPPED_JOBS.has(row?.job)) add(row); });
  (credits?.cast || []).forEach((row) => { if (!SELF_ROLE.test(String(row?.character || '').trim())) add(row); });
  return [...byId.values()].filter((row) => row.title);
}

/**
 * TMDB /movie/<id>/release_dates -> the earliest US theatrical, digital or TV
 * date ("YYYY-MM-DD"), or null when the US has none. Festival premieres (type
 * 1) and discs (5) are not the day it comes out.
 */
function usReleaseDate (releaseDates) {
  const us = (releaseDates?.results || []).find((r) => r && r.iso_3166_1 === 'US');
  const dates = (us?.release_dates || [])
    .filter((d) => [2, 3, 4, 6].includes(Number(d?.type)) && /^\d{4}-\d{2}-\d{2}/.test(d?.release_date || ''))
    .map((d) => d.release_date.slice(0, 10))
    .sort();
  return dates[0] || null;
}

/**
 * Films whose US date is worth asking for: known (not a first look), not yet
 * out as far as we know, and out somewhere already by TMDB's primary date (the
 * US date is never earlier than the primary one). Soonest first, capped.
 */
function followUsDateWanted (credits, known, today) {
  if (!known) return [];
  return credits
    .filter((film) => known[`m${film.id}`] !== 'r' && film.date && film.date <= today)
    .sort((a, b) => (b.date < a.date ? -1 : b.date > a.date ? 1 : 0))
    .slice(0, FOLLOW_US_LOOKUPS)
    .map((film) => film.id);
}

function daysBetween (from, to) {
  return Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / ONE_DAY_MS);
}

/**
 * One person's news since the last look, and what to remember now.
 * `usDates[id]`: a US date, null (looked up, no US date: use the primary date)
 * or absent (not looked up: use the primary date). Entries for films no longer
 * listed are kept, so a credit TMDB drops and restores isn't news twice.
 * Keys carry an `m` so Firebase never mistakes the map for an array.
 */
function followNews ({ credits, known, today, usDates = {} }) {
  const next = { ...(known || {}) };
  const news = [];
  const releaseOf = (film) => (usDates[film.id] ? usDates[film.id] : film.date);
  for (const film of credits || []) {
    const date = releaseOf(film);
    const out = Boolean(date && date <= today);
    const key = `m${film.id}`;
    if (!known) {
      next[key] = film.date && film.date <= today ? 'r' : 'a';
      continue;
    }
    const prev = known[key];
    if (prev === 'r') continue;
    if (out) {
      next[key] = 'r';
      if (daysBetween(date, today) <= FOLLOW_RECENT_DAYS) news.push({ ...film, date, kind: 'released' });
    } else if (prev !== 'a') {
      next[key] = 'a';
      news.push({ ...film, date, kind: 'announced' });
    }
  }
  return { news, next, seeded: !known };
}

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function shortDate (date) {
  const [y, m, d] = String(date).split('-').map(Number);
  return `${MONTHS_SHORT[m - 1]} ${d}, ${y}`;
}

function joinNames (names) {
  if (names.length <= 1) return names[0] || '';
  if (names.length === 2) return `${names[0]} & ${names[1]}`;
  return `${names[0]} & ${names.length - 1} more`;
}

/**
 * Pushes for the day's news, Watch-sized (title 24, body 60), most important
 * word first. `items` = [{ person: { name }, film: { id, title, date, kind } }].
 * A film two followed people share is one push naming both.
 */
function composeFollowMessages (items, today) {
  const byFilm = new Map();
  for (const { person, film } of items || []) {
    const row = byFilm.get(film.id) || { film, names: [] };
    if (!row.names.includes(person.name)) row.names.push(person.name);
    if (film.kind === 'released') row.film = film;
    byFilm.set(film.id, row);
  }
  const rows = [...byFilm.values()];
  if (!rows.length) return [];
  if (rows.length > FOLLOW_SEPARATE_PUSHES) {
    const shown = rows.slice(0, 3).map((r) => r.film.title);
    const more = rows.length - shown.length;
    return [{
      title: 'People you follow',
      body: `${shown.join(', ')}${more ? ` and ${more} more` : ''}`,
      navigate: `/movie/${rows[0].film.id}`,
      tag: 'follows'
    }];
  }
  return rows.map(({ film, names }) => {
    const who = joinNames(names);
    if (film.kind === 'released') {
      return {
        title: film.title,
        body: `${film.date === today ? 'Out today' : 'Out now'}, new from ${who}`,
        navigate: `/movie/${film.id}`,
        tag: `follow-${film.id}`
      };
    }
    return {
      title: who,
      body: `New film: ${film.title}${film.date ? `, ${shortDate(film.date)}` : ''}`,
      navigate: `/movie/${film.id}`,
      tag: `follow-${film.id}`
    };
  });
}

/**
 * The notification for a finished "Ask Claude for a list" job (2026-12-22,
 * Matt: "close my phone ... and then have it still make my list"). The AI
 * Lambda asks for it with an Event invoke ({ listReady }); a tap opens the
 * list on the Ask screen. Fits the watch: title <= 24, the list's own title
 * leads the body.
 */
function listReadyNotice ({ id, ok, title } = {}) {
  const job = String(id || '');
  return {
    title: ok ? 'Your list is ready' : "Your list didn't finish",
    body: ok ? (String(title || '').trim() || 'Tap to see it') : 'Tap to try again',
    navigate: `/ask-list?job=${encodeURIComponent(job)}`,
    tag: `list-${job}`
  };
}

module.exports = {
  listReadyNotice,
  WRAPPED_ANNOUNCE_DAYS,
  wrappedYearDue,
  shouldSendWrapped,
  wrappedLogCount,
  composeWrappedMessage,
  FOLLOW_CHECK_GAP_MS,
  FOLLOW_RECENT_DAYS,
  followList,
  followCheckDue,
  followCredits,
  usReleaseDate,
  followUsDateWanted,
  followNews,
  composeFollowMessages,
  MAX_FOLLOWED_THEATERS,
  NEARBY_THEATERS_SHOWN,
  cinemaclockCitySlug,
  cinemaclockCityTheaters,
  followedTheaters,
  LISTINGS_TITLES_SHOWN,
  LISTINGS_FORGET_MS,
  alamoListings,
  listingsDue,
  BOARD_FAILURE_REPORT_MS,
  boardFailuresDue,
  showTimeLabel,
  decodeEntities,
  veeziDateTime,
  veeziListings,
  veeziSaysEmpty,
  pageSummary,
  emptyBoardError,
  afiListings,
  boxofficeListings,
  afiFirstShowtime,
  cinemaclockListings,
  titleKey,
  uncovered,
  dismissedFilms,
  dismissedAtRank,
  staleTheaterEntries,
  boardForApp,
  remindersDue,
  showtimesWaiting,
  showtimesBadgeFilms,
  badgeSeenAt,
  badgeBreakdown,
  appendBadgeLog,
  pushPayload,
  composeReminderMessage,
  composeListingMessages,
  SIGNUP_MAX_PER_SWEEP,
  signupsDue,
  recentAuthSignups,
  SIGNUP_AUTH_WINDOW_MS,
  emailGuessFromKey,
  composeSignupMessages,
  friendLogBody,
  friendRequestMessage,
  DAY_FRIEND,
  localDayStart,
  nextLocalMidnight,
  dayStamp,
  dayProfileFrom,
  dayFeedFrom,
  dayFeedMarker,
  dayFriendsByOwner,
  dayCopyDue,
  dayNews,
  composeDayMessage,
  EXTERNAL_MAX_AGE_MS,
  EXTERNAL_MAX_PER_FRIEND,
  externalWatches,
  externalLogsDue,
  externalFeedRead,
  externalCheckDue,
  ONE_DAY_MS,
  ACTIVE_IN_APP_MS,
  STALE_REMINDER_MS,
  DEFAULT_CADENCE,
  DEFAULT_WINDOW_START,
  DEFAULT_WINDOW_END,
  DEFAULT_PER_DAY,
  EMPTY_BASELINE,
  dueFromDigest,
  awardYearsDue,
  newsIn,
  anythingDue,
  nextBaseline,
  spacingMs,
  shouldSend,
  composeMessage,
  stickinessLead,
  DEFAULT_GAMES_HOUR,
  localDateKey,
  gamesDue,
  shouldSendGames,
  composeGamesMessage
};
