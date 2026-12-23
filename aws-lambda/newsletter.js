// The Friday newsletter (Matt, 2026-09-20, after Brian's system: "once a
// week, the system would automatically go figure out what new release movies
// have been added to like streaming services and rental... gives a list of
// the best of those", plus "some movie from the past that was having an
// interesting anniversary... write up a nice article about that movie").
//
// Two entry modes, the same shape push-notify.js uses:
//
//   1. Scheduled (EventBridge, Fridays): build this week's issue for every
//      opted-in account, write it, and push once.
//   2. HTTP (API Gateway), Firebase-ID-token-gated:
//        POST /newsletter/rebuild  - rebuild this week's issue NOW for the
//                                    caller. The testing switch Matt asked
//                                    for; the app puts it behind devMode.
//   3. Async self-invoke ({ rebuildFor: <topKey> }): the work the HTTP route
//                                    asks for, done off the request.
//
// WHY THE REBUILD IS ASYNCHRONOUS. An HTTP API integration times out at 30
// seconds, hard, and a build is ~30 TMDB/OMDb round trips plus a frontier
// model call — the first real attempt came back 503 after exactly 30s with
// the Lambda still working. So the HTTP route verifies the caller, fires an
// Event-type invoke of this same function, and answers 202 immediately; the
// app polls until the issue lands. The scheduled Friday sweep has no such
// limit and does its work inline.
//
// THE DIVISION OF LABOUR, which everything here is arranged around:
//
//   TMDB   says what became available and where it can be watched.
//   OMDb   says what critics scored it.
//   The app says what Matt's taste is (newsletterProfile.js — the client
//          computes, because calculatedTotal is never persisted).
//   The model RANKS and WRITES, and is told the facts rather than asked to
//          remember them.
//
// That last line is the point. A film released this week is past any model's
// training cutoff, so asking it what critics thought is asking it to invent
// precisely what we most want to be true. Every number in a release blurb
// comes from the brief; the model's job is judgement and prose.
//
// Env vars (set on the Lambda, never committed):
//   FIREBASE_SA        - service-account JSON; admin RTDB via OAuth below
//   TMDB_API_KEY       - the same key the client uses
//   OMDB_API_KEY       - omdbapi.com, free tier (1,000/day; we use ~30/week)
//   ANTHROPIC_API_KEY  - read implicitly by the SDK
//   VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY / VAPID_SUBJECT

const crypto = require('crypto');
const { LambdaClient, InvokeCommand } = require('@aws-sdk/client-lambda');
const webpush = require('web-push');
const { isShellRow, sendToShell } = require('./apnsSend.js');
const Anthropic = require('@anthropic-ai/sdk');
const {
  shortlistReleases,
  anniversariesThisWeek,
  featureCandidates,
  pushHeadline,
  issueBrief,
  weekKey,
  issueDue,
  previouslyIssued,
  ISSUE_TOOL,
  issueFromReply,
  RELEASE_WINDOW_DAYS,
  showtimePosts
} = require('./newsletterCompose.js');
const letterboxd = require('./letterboxd.js');
const { buildClubFeed, storedClubBody, writeAwardsStory } = require('./clubPaper.js');
const { fitNotification } = require('./pushFit.js');
const {
  discoverReleases, enrichCandidate, anniversaryPool, trendingThisWeek, filmCard,
  personWithSignatureFilm, olderNamesake,
  filmImages, personByName, personCredits, personTaggedImages, tmdbByTitle, boxOffice
} = require('./newsletterSources.js');
const {
  storyPictures, verifiedPullQuote, previouslySpotlighted, chooseSpotlight, spotlightBrief,
  spotlightPicture, latestWeekend, boxOfficeBrief, logColumnBrief, logColumnFilm
} = require('./newsletterMagazine.js');

const FIREBASE_PROJECT_ID = 'movie-log-8c4d5';
const DATABASE_URL = 'https://movie-log-8c4d5-default-rtdb.firebaseio.com';
const FIREBASE_CERT_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
const APP_URL = 'https://www.cinemaroll.org';

const ALLOWED_ORIGINS = [
  'https://www.cinemaroll.org',
  'https://cinemaroll.org',
  'http://localhost:8080'
];

// MIRRORS push-notify.js — keep the two lists identical. The sweep discovers
// accounts by shallow-listing the root, so every shared node has to be named
// here or it gets treated as a person. The first draft of this file guessed
// the list from memory and got it wrong in both directions: it carried Movie
// Hat's roots (`requests`, `siteUsers`, which do not exist in this database)
// and omitted the club nodes and `testing-database` — the last of which IS a
// real readable account, devMode's, and would have been sent a newsletter.
const NON_ACCOUNT_ROOTS = new Set([
  'bugReports', 'social', 'clubDirectory', 'clubInbox', 'clubFeed',
  'mirrorFeed', 'letterboxdFilms', 'testing-database'
]);
const QA_ACCOUNT_KEYS = new Set(['cinemaroll-tester-example-com']);

// One call a week, so this is the one route in the whole app where the model
// choice is not a cost decision (Matt: "This is only going to happen once a
// week. It's like one call. I think we should use the most advanced model").
const MODEL = 'claude-opus-5';

const client = new Anthropic();
const lambda = new LambdaClient({});

webpush.setVapidDetails(
  process.env.VAPID_SUBJECT || 'mailto:mattgrosso@gmail.com',
  process.env.VAPID_PUBLIC_KEY,
  process.env.VAPID_PRIVATE_KEY
);

// --- HTTP plumbing -----------------------------------------------------------

let activeOrigin = ALLOWED_ORIGINS[0];
const corsHeaders = (origin) => ({
  'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json'
});
const response = (statusCode, body) => ({
  statusCode,
  headers: corsHeaders(activeOrigin),
  body: JSON.stringify(body)
});

// --- Firebase ID token verification (copied from push-notify.js) -------------

let certCache = { keys: null, expiresAt: 0 };

const fetchCerts = async () => {
  if (certCache.keys && Date.now() < certCache.expiresAt) return certCache.keys;
  const res = await fetch(FIREBASE_CERT_URL);
  if (!res.ok) throw new Error(`Could not fetch Firebase certs: ${res.status}`);
  const keys = await res.json();
  const maxAge = Number((/max-age=(\d+)/.exec(res.headers.get('cache-control') || '') || [])[1] || 3600);
  certCache = { keys, expiresAt: Date.now() + maxAge * 1000 };
  return keys;
};

const fromBase64Url = (value) =>
  Buffer.from(value.replace(/-/g, '+').replace(/_/g, '/'), 'base64');

const verifyIdToken = async (authorization) => {
  const token = (authorization || '').replace(/^Bearer\s+/i, '').trim();
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  let header;
  let payload;
  try {
    header = JSON.parse(fromBase64Url(parts[0]).toString('utf8'));
    payload = JSON.parse(fromBase64Url(parts[1]).toString('utf8'));
  } catch {
    return null;
  }
  if (header.alg !== 'RS256' || !header.kid) return null;

  const certs = await fetchCerts();
  const cert = certs[header.kid];
  if (!cert) return null;

  const signatureValid = crypto.verify(
    'RSA-SHA256',
    Buffer.from(`${parts[0]}.${parts[1]}`),
    crypto.createPublicKey(cert),
    fromBase64Url(parts[2])
  );
  if (!signatureValid) return null;

  // Audience and issuer are load-bearing — without them a valid token from
  // ANY Firebase project is accepted.
  const now = Math.floor(Date.now() / 1000);
  if (!payload.exp || payload.exp <= now) return null;
  if (payload.aud !== FIREBASE_PROJECT_ID) return null;
  if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) return null;
  if (!payload.sub) return null;
  return payload;
};

// --- Admin RTDB access via service-account OAuth (copied from push-notify) ---

let dbTokenCache = { token: null, expiresAt: 0 };

const toBase64Url = (buf) =>
  buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

const getDbToken = async () => {
  if (dbTokenCache.token && Date.now() < dbTokenCache.expiresAt - 60000) return dbTokenCache.token;
  const sa = JSON.parse(process.env.FIREBASE_SA);
  const now = Math.floor(Date.now() / 1000);
  const header = toBase64Url(Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
  const claims = toBase64Url(Buffer.from(JSON.stringify({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/firebase.database',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600
  })));
  const signature = toBase64Url(crypto.sign('RSA-SHA256', Buffer.from(`${header}.${claims}`), sa.private_key));

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=${encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer')}&assertion=${header}.${claims}.${signature}`
  });
  if (!res.ok) throw new Error(`OAuth token exchange failed: ${res.status} ${await res.text()}`);
  const data = await res.json();
  dbTokenCache = { token: data.access_token, expiresAt: Date.now() + (data.expires_in || 3600) * 1000 };
  return dbTokenCache.token;
};

// Reads are asked for "only if changed" (2026-12-23). The database gives each
// answer a tag; a repeat read that carries the tag back gets 304 and no body
// when the node hasn't moved. The quarter-hour sweeps read the same nodes
// every run (each friend's movie log, the kept copies of outside friends'
// feeds: half a megabyte a run with nobody awake), so while this copy of the
// function stays warm the last answers are kept as text and a 304 is answered
// from them. Each caller gets its own parsed copy. Plain reads only (a query
// is never kept), at most 80 nodes of up to 2 MB each.
const keptReads = new Map(); // path → { etag, text }
const KEPT_MAX = 80;
const KEPT_MAX_BYTES = 2e6;

const dbGet = async (path, params = '') => {
  const token = await getDbToken();
  const plain = !params;
  const kept = plain ? keptReads.get(path) : null;
  const headers = { Authorization: `Bearer ${token}` };
  if (plain) headers['X-Firebase-ETag'] = 'true';
  if (kept) headers['If-None-Match'] = kept.etag;
  const res = await fetch(`${DATABASE_URL}/${path}.json?${params}`, { headers });
  if (res.status === 304 && kept) return JSON.parse(kept.text);
  if (!res.ok) throw new Error(`RTDB GET ${path} failed: ${res.status}`);
  if (!plain) return res.json();
  const text = await res.text();
  const etag = res.headers && typeof res.headers.get === 'function' ? res.headers.get('etag') : null;
  keptReads.delete(path);
  if (etag && text.length <= KEPT_MAX_BYTES) {
    if (keptReads.size >= KEPT_MAX) keptReads.delete(keptReads.keys().next().value);
    keptReads.set(path, { etag, text });
  }
  return JSON.parse(text);
};

// Multi-location update: keys may contain '/' and land relative to `path`.
const dbPatch = async (path, value) => {
  const token = await getDbToken();
  const res = await fetch(`${DATABASE_URL}/${path}.json`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(value)
  });
  if (!res.ok) throw new Error(`RTDB PATCH ${path} failed: ${res.status}`);
};

const dbSet = async (path, value) => {
  const token = await getDbToken();
  const res = await fetch(`${DATABASE_URL}/${path}.json`, {
    method: value === null ? 'DELETE' : 'PUT',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: value === null ? undefined : JSON.stringify(value)
  });
  if (!res.ok) throw new Error(`RTDB PUT ${path} failed: ${res.status}`);
};

// --- Push (copied from push-notify.js) ---------------------------------------

// Cut to fit the watch (pushFit.js: title 24, body 60).
const buildPayload = ({ title, body, navigate = '/', tag }) =>
  // Plain web push, not the declarative `web_push: 8030` envelope: a declarative push never wakes the service worker, and a reader who keeps only Badges on (no banners) gets no count from it at all; the worker draws the notice and sets the badge itself (found by experiment in Newsprinted, 2026-10-27).
  JSON.stringify({ notification: { ...fitNotification({ title, body }), navigate: `${APP_URL}/#${navigate}`, tag } });

const sendToAccount = async (topKey, subscriptions, payload) => {
  let delivered = 0;
  await Promise.all(Object.entries(subscriptions || {}).map(async ([id, sub]) => {
    // The iOS shell's row: the same payload, through Apple (apnsSend.js).
    if (isShellRow(sub)) {
      const result = await sendToShell(sub, payload);
      if (result.delivered) delivered += 1;
      else if (result.dead) await dbSet(`${topKey}/push/subscriptions/${id}`, null).catch(() => {});
      else if (result.reason !== 'no key') console.error(`Newsletter push to ${topKey}/${id} (shell) failed:`, result.status, result.reason);
      return;
    }
    if (!sub || !sub.endpoint || !sub.keys) return;
    try {
      await webpush.sendNotification({ endpoint: sub.endpoint, keys: sub.keys }, payload,
        { TTL: 24 * 3600, urgency: 'normal' });
      delivered += 1;
    } catch (error) {
      if (error.statusCode === 404 || error.statusCode === 410) {
        await dbSet(`${topKey}/push/subscriptions/${id}`, null).catch(() => {});
      } else {
        console.error(`Newsletter push to ${topKey}/${id} failed:`, error.statusCode || error.message);
      }
    }
  }));
  return delivered;
};

// --- The writing -------------------------------------------------------------

// The rules the model works under. Written as flat prohibitions because the
// failure mode is confident invention, and a model that is told "be accurate"
// will cheerfully invent accurately-shaped things.
const GROUND_RULES = `
ACCURACY RULES — these override every other instruction:
- cinemaScore, when present, is the CinemaScore: the letter grade opening-night
  audiences gave on the way out (A+ to F). Those crowds chose to be there, so
  the scale runs generous — an A means they loved it, a B is lukewarm, and
  anything at C+ or below is a flop with the people who most wanted to see it.
  Mention it only when it says something the critics' numbers don't.
- Every number about a NEW RELEASE (scores, availability, year) must come from
  the brief below. If a field is null, say nothing about it — "no critic score
  yet" is an acceptable and honest line. Never estimate or infer one.
- Never invent a quotation. Not from a critic, not from a director, not from
  an actor. If you cannot recall an exact quote, describe the reception in
  your own words instead.
- Never state a specific box-office figure, budget, or award win that is not
  in the brief.
- For the older film you may draw on well-established, widely-documented film
  history. Stay on what is uncontroversial and general; if you are unsure
  whether something is true, leave it out. A shorter true piece beats a longer
  one with a fabricated detail in it.
- Do not claim the reader has or has not seen anything.`.trim();

const personaFor = (profile) => {
  if (!profile) return 'The reader is a serious film watcher; nothing more is known.';
  const list = (rows, label) => rows?.length
    ? `${label}: ${rows.slice(0, 8).map((r) => `${r.name} (${r.films} films, ${r.average})`).join(', ')}`
    : null;
  return [
    `They have rated ${profile.libraryCount} films, averaging ${profile.libraryAverage}.`,
    list(profile.directors, 'Directors they rate highest'),
    list(profile.writers, 'Writers they rate highest'),
    profile.genres?.loved?.length
      ? `Genres they rate highest: ${profile.genres.loved.map((g) => g.name).join(', ')}`
      : null,
    profile.genres?.coolOn?.length
      ? `Genres they rate lowest: ${profile.genres.coolOn.map((g) => g.name).join(', ')}`
      : null,
    profile.recentHighs?.length
      ? `Recently loved: ${profile.recentHighs.map((r) => `${r.title} (${r.score})`).join(', ')}`
      : null
  ].filter(Boolean).join('\n');
};

/**
 * One model call produces the whole issue — both sections, as one tool call.
 *
 * One call rather than two because the sections should read as one voice, and
 * because at weekly cadence the saving is irrelevant next to the coherence.
 */
const writeIssue = async ({ brief, profile }) => {
  const prompt = `You are writing this week's issue of a private film newsletter for one reader.

${GROUND_RULES}

WHO YOU ARE WRITING FOR
${personaFor(profile)}

NEW RELEASES AVAILABLE THIS WEEK (facts; pick from these and nothing else)
${JSON.stringify(brief.releases, null, 1)}

FILMS WITH A CLAIM ON THIS WEEK (pick exactly one to write about)
Each carries a "reason":
  "anniversary" — a round birthday falls somewhere in the coming seven days;
                  "turning" is the number of years.
  "trending"    — an older film is back in this week's most-watched list,
                  which usually means something happened: a re-release, a
                  death, an awards run, a new film that references it.
  "person"      — somebody central to the film has a round birth or death
                  anniversary this week; "person" names them and says which.
  "original"    — a new release this week is a remake of, or shares its title
                  with, this older film. "relatedTo" names the new one. TREAT
                  THIS AS UNVERIFIED: the match was made on title and year
                  alone. If the two films are not actually related, do not
                  write about it — pick something else.
"alsoTrendingNow" means an anniversary film is ALSO back in circulation.

THE WEEK IS THE UNIT. Do not favour a film because its anniversary lands on
any particular day — you are not told which day, and it does not matter. A
75th is a bigger occasion than a 40th; write about whichever gives you the
better piece, and say plainly in the hook why THIS film THIS week.
Prefer variety across issues: a straight birthday is the least interesting of
these reasons, not the default.
${JSON.stringify(brief.features, null, 1)}

LETTERBOXD. "letterboxdRating" is the Letterboxd crowd's weighted average
(0.5–5 stars) from "letterboxdRatings" members — the audience's verdict, as
distinct from the critics'. You may cite it (as stars, e.g. "3.9 on
Letterboxd"); null means the crowd hasn't spoken and you say nothing.

THE READER'S OWN REVIEW. When a feature candidate carries "yourReview", that
is the reader's own review of the film, written on "yourReviewDate". This is
the ONE quotation you are permitted: quote a line of it verbatim, in
quotation marks, attributed to the reader ("you wrote at the time..."), and
let the article answer or build on it. Never paraphrase it as a critic's view.

${brief.spotlight ? `THE PERFORMER SPOTLIGHT (write "spotlight")
An actor the reader rates highly, and the occasion. "reason" is one of:
"new-release" (they are in one of this week's new releases, named in
"inThisWeeksRelease"), "birthday" ("years" is the age they turn this week),
"death" ("years" since they died, this week), or "favourite" (no occasion:
simply someone whose work this reader keeps rating well; say so plainly, do not
invent an occasion). "readerRatesThem" is how many of their films the reader
has rated and the average score (out of 10); "readerHasSeen" marks the films
already in the reader's library. Write a short profile: the shape of the
career, what they bring to a film, and a way in for the films the reader
hasn't seen yet. "biography" is background from a community-written source:
use it for facts, never quote it.
${JSON.stringify(brief.spotlight, null, 1)}

` : ''}${brief.boxOffice ? `THE BOX OFFICE (write "boxOffice")
Last weekend's domestic chart from Box Office History, plus the same weekend in
past years. Every dollar figure and percentage you mention must be one of these
(round it the way a trade paper would: "$19.0 million"). What's the story of
the weekend: what opened, what held, what fell, and how it compares with the
same weekend in history. "readerHasSeen" marks films the reader has logged.
${JSON.stringify(brief.boxOffice, null, 1)}

` : ''}${brief.yourWeek ? `THE READER'S OWN WEEK (write "fromYourLog")
What the reader logged in the last seven days. "score" is their score out of
10 (their library averages "libraryAverage"); "where" is how they watched it.
A short, warm, observant column addressed to them: what the week added up to,
a connection between the films if there is a real one, the high point. Use
only these facts about their viewing.
${JSON.stringify(brief.yourWeek, null, 1)}

` : ''}Answer by calling ${ISSUE_TOOL.name} — never with prose.

- "intro": one or two sentences opening the issue. Warm, dry, not breathless.
- "picks": 4-6, best first, each { "id": the film's id from the brief, "why": 2-3 sentences on why THIS reader specifically might want it. Name the concrete reason — a director they rate, a genre they reach for, a resemblance to something they recently loved. If the honest answer is that it is simply very well reviewed, say that instead of inventing a personal connection. }
  If fewer than four releases are worth recommending, return fewer — a short honest issue beats a padded one.
- "feature": { "id": the chosen film's id, "headline": a title for the piece, "hook": one sentence on why this film, this week — name the actual occasion (the anniversary, or that it is back in circulation), "article": 500-700 words. Its making, how it landed at the time, what it influenced, why it still matters. Paragraphs separated by blank lines. "pullQuote": one sentence copied word for word from the article. }
- "spotlight", "boxOffice", "fromYourLog": only for the sections whose facts appear above; leave the others out entirely.
- Every article's "pullQuote" (where asked for) is set in large type beside the piece, so it must be copied exactly from that article, never written fresh.`;

  // A forced tool call, not JSON in prose — see ISSUE_TOOL in
  // newsletterCompose.js for the Friday it cost. 700 words of article plus
  // six blurbs is ~2,500 tokens of answer, so 4,000 left little margin;
  // a reply that still runs out of room gets one retry with twice the room
  // rather than publishing half an issue.
  // Four stories now, not one (2026-11-20): ~4,000 words of answer at most,
  // so 12,000 with one retry at 20,000. Kept under ~21,000, past which the
  // SDK refuses a non-streaming call outright.
  for (const maxTokens of [12000, 20000]) {
    const message = await client.messages.create({
      model: MODEL,
      max_tokens: maxTokens,
      tools: [ISSUE_TOOL],
      tool_choice: { type: 'tool', name: ISSUE_TOOL.name },
      messages: [{ role: 'user', content: prompt }]
    });
    const result = issueFromReply(message);
    if (result.issue) return result.issue;
    if (result.problem !== 'truncated') {
      throw new Error(`Model did not return an issue (stop_reason ${message.stop_reason})`);
    }
    console.warn(`Newsletter reply ran out of room at max_tokens ${maxTokens}`);
  }
  throw new Error('Model ran out of room writing the issue, twice');
};

// --- Building one account's issue --------------------------------------------

// Letterboxd stats for a handful of films: the shared cache first, a polite
// fetch for the rest (which also fills the cache). Never throws — a film
// without a rating is simply absent from the map.
const letterboxdStatsFor = async (ids) => {
  const stats = {};
  const unique = [...new Set(ids.map(Number).filter((id) => Number.isInteger(id) && id > 0))];
  const cached = (await dbGet('letterboxdFilms').catch(() => null)) || {};
  const missing = [];
  for (const id of unique) {
    const film = cached[id];
    if (film?.fetchedAt && !film.missing && Date.now() - film.fetchedAt < 30 * 86400000) stats[id] = film;
    else if (!film?.failedAt || Date.now() - film.failedAt > 86400000) missing.push(id);
  }
  const fetched = await letterboxd.refreshFilms({ tmdbIds: missing, existing: cached, db: letterboxdDb, now: Date.now(), cap: 30, log: console.log }).catch(() => null);
  if (fetched && missing.length) {
    const fresh = (await dbGet('letterboxdFilms').catch(() => null)) || {};
    for (const id of missing) if (fresh[id]?.rating != null) stats[id] = fresh[id];
  }
  return stats;
};

// The reader's own review of each film, if they wrote one — the most recent
// entry with text. Quoted by the model as the ONE quotation it is allowed.
const myReviewsFor = async (topKey, ids) => {
  const result = {};
  const node = (await dbGet(`${topKey}/letterboxd/reviews`).catch(() => null)) || {};
  for (const id of new Set(ids)) {
    const entries = Object.values(node[id] || {}).filter((entry) => entry?.review);
    if (!entries.length) continue;
    entries.sort((a, b) => String(b.watchedDate || '').localeCompare(String(a.watchedDate || '')));
    result[id] = { review: String(entries[0].review).slice(0, 1200), watchedDate: entries[0].watchedDate || null };
  }
  return result;
};

// The performer spotlight's facts and pictures (newsletterMagazine.js
// chooses). The reader's actors come from newsletter/people, the longer list
// the app publishes for Newsprinted; TMDB records are fetched only when no
// actor they rate is in this week's releases.
const spotlightFor = async ({ topKey, tmdbKey, shortlist, enriched, pastIssues, seenIds, now }) => {
  const actors = ((await dbGet(`${topKey}/newsletter/people`).catch(() => null))?.actors || []).slice(0, 40);
  if (!actors.length) return null;
  const recent = previouslySpotlighted(pastIssues, weekKey(now), now);
  const releaseCasts = shortlist.slice(0, 10).map((r) => ({ id: r.id, title: r.title, year: r.year, cast: enriched.get(r.id)?.cast || [] }));
  let choice = chooseSpotlight({ actors, releaseCasts, recent, now });
  if (!choice) {
    const people = (await Promise.all(actors.slice(0, 15).map((a) => personByName(tmdbKey, a.name)))).filter(Boolean);
    choice = chooseSpotlight({ actors, people, recent, now });
  }
  if (!choice) return null;
  const details = (await personByName(tmdbKey, choice.name)) || {};
  if (details.id && details.id !== choice.personId) return null;   // a namesake; skip rather than profile the wrong person
  const [credits, tagged] = await Promise.all([
    personCredits(tmdbKey, choice.personId),
    personTaggedImages(tmdbKey, choice.personId)
  ]);
  // A film's own backdrop may not show them, so only a picture tagged with
  // them gets their name in the caption (heroShowsPerson).
  const picked = spotlightPicture(credits, seenIds, tagged);
  const film = picked.film;
  const pictures = film ? storyPictures(picked.hero, await filmImages(tmdbKey, film.id), { stills: 1 }) : { hero: null, stills: [] };
  return {
    brief: spotlightBrief(choice, { details, credits, seenIds }),
    story: {
      personId: choice.personId,
      name: choice.name,
      reason: choice.reason,
      years: choice.years ?? null,
      inRelease: choice.inRelease || null,
      readerFilms: choice.reader?.films ?? null,
      readerAverage: choice.reader?.average ?? null,
      headshot: details.profile_path || null,
      hero: pictures.hero,
      heroTitle: film ? film.title : null,
      heroId: film ? film.id : null,
      heroShowsPerson: Boolean(film && picked.showsPerson && pictures.hero === picked.hero),
      stills: pictures.stills
    }
  };
};

// Last weekend's box office, from Box Office History (Matt's own archive).
const boxOfficeFor = async ({ tmdbKey, seenIds, now }) => {
  const year = new Date(now).getUTCFullYear();
  let weekend = latestWeekend(await boxOffice(`calendar/${year}.json`), now);
  if (!weekend) weekend = latestWeekend(await boxOffice(`calendar/${year - 1}.json`), now);
  if (!weekend) return null;
  // A chart more than ten days old is not "last weekend" (the archive lags).
  if (now - Date.parse(`${weekend.e}T23:59:59Z`) > 10 * 86400000) return null;
  const chart = await boxOffice(`weekends/${weekend.k}.json`);
  if (!chart?.rows?.length) return null;
  const pastCalendars = {};
  for (const ago of [1, 10, 25]) {
    const cal = await boxOffice(`calendar/${chart.year - ago}.json`);
    if (cal) pastCalendars[ago] = cal;
  }
  const rows = chart.rows.filter((r) => r?.title).sort((a, b) => a.rank - b.rank).slice(0, 10);
  const matched = await Promise.all(rows.map((r) => tmdbByTitle(tmdbKey, r.title, chart.year)));
  const seenRows = new Set(rows.filter((r, i) => matched[i] && seenIds.has(matched[i].id)).map((r) => r.id));
  const brief = boxOfficeBrief({ chart, pastCalendars, seenRows });
  if (!brief) return null;
  const leader = matched[0];
  return {
    brief,
    story: {
      weekend: brief.weekend,
      hero: leader?.backdrop_path || null,
      heroTitle: leader ? rows[0].title : null,
      heroId: leader ? leader.id : null,
      chart: rows.slice(0, 5).map((r, i) => ({
        rank: r.rank,
        title: r.title,
        gross: r.gross,
        change: Number.isFinite(r.change) ? r.change : null,
        isNew: r.lastRank === 'new',
        tmdbId: matched[i]?.id || null
      })),
      url: `https://boxofficehistory.com/weekend/${encodeURIComponent(chart.key)}`
    }
  };
};

const buildIssue = async ({ topKey, profile, pastIssues = null, now, alwaysOn }) => {
  const tmdbKey = process.env.TMDB_API_KEY;
  const omdbKey = process.env.OMDB_API_KEY;
  const iso = (ms) => new Date(ms).toISOString().slice(0, 10);

  // A fortnight, not a week: a Friday-to-Friday window misses anything whose
  // providers landed a few days after its logged digital date, and the
  // already-seen and already-issued filters stop it repeating itself.
  const { pickIds, featureIds } = previouslyIssued(pastIssues, weekKey(now), now);
  const candidates = await discoverReleases(tmdbKey, iso(now - RELEASE_WINDOW_DAYS * 86400000), iso(now));

  // Enrich only what could plausibly survive the floor — the network is the
  // expensive part, and enriching sixty titles to shortlist eleven is forty
  // nine wasted round trips.
  const worth = candidates.filter((m) => (m.vote_count || 0) >= 150).slice(0, 30);
  const enriched = new Map();
  for (const movie of worth) {
    enriched.set(movie.id, await enrichCandidate(tmdbKey, omdbKey, movie));
  }

  const library = new Set(profile?.seenIds || []);
  const shortlist = shortlistReleases({ candidates, enriched, library, issued: pickIds, now });

  // Two claims on the feature slot: a round birthday this week, or an old
  // film back in TMDB's weekly trending list. Both are fetched; ranking them
  // against each other is featureCandidates' job.
  const anniversaries = anniversariesThisWeek(await anniversaryPool(tmdbKey, now), now);
  const trending = await trendingThisWeek(tmdbKey).catch(() => []);

  // People from the reader's OWN profile, so this can only ever surface
  // somebody whose work they already rate. Deduped, and bounded at twenty
  // lookups a week — the odds of a round anniversary landing in any given
  // week are low enough that a small pool is a dead branch.
  const names = [...new Set([
    ...(profile?.directors || []).slice(0, 12).map((d) => d.name),
    ...(profile?.writers || []).slice(0, 8).map((w) => w.name)
  ])];
  const people = (await Promise.all(names.map((n) => personWithSignatureFilm(tmdbKey, n))))
    .filter(Boolean);

  // An older film sharing a title with one of this week's releases — usually
  // the thing being remade, and a piece that ties the issue together. Across
  // the whole shortlist, not the top few: MOANA sat eighth on a real week and
  // a five-deep check missed the clearest remake on the list.
  const originals = (await Promise.all(
    shortlist.slice(0, 10).map(async (row) => {
      const original = row.year ? await olderNamesake(tmdbKey, row.title, row.year) : null;
      return original ? { original, newTitle: `${row.title} (${row.year})` } : null;
    })
  )).filter(Boolean);

  // Ranked WITHOUT a limit so the tally below describes what was actually
  // available this week, not what survived the cut — the point of having
  // four kinds of claim is variety, and a tally of the top twelve would
  // report "all anniversaries" forever.
  const allFeatures = featureCandidates({ anniversaries, trending, people, originals, now, limit: 200 })
    .filter((f) => !featureIds.has(f.id));
  const features = allFeatures.slice(0, 12);

  if (!shortlist.length && !features.length) {
    return { empty: true, reason: 'nothing available and nothing worth featuring' };
  }

  // The Letterboxd crowd's rating for every film the model will see, from
  // the shared cache or fetched now (a new release is on Letterboxd within
  // days), and the reader's own past review of any feature candidate.
  const letterboxdStats = await letterboxdStatsFor([...shortlist.map((r) => r.id), ...features.map((f) => f.id)]);
  const myReviews = await myReviewsFor(topKey, features.map((f) => f.id));

  const brief = issueBrief({ shortlist, features, profile, weekOf: weekKey(now), letterboxd: letterboxdStats, myReviews });

  // The magazine's other stories (2026-11-20). Each is facts-or-nothing and
  // none can cost the issue: a failure leaves its section out.
  const seenIds = new Set(profile?.seenIds || []);
  const spotlightFacts = await spotlightFor({ topKey, tmdbKey, shortlist, enriched, pastIssues, seenIds, now })
    .catch((error) => { console.error('Spotlight failed:', error.message); return null; });
  const boxOfficeFacts = await boxOfficeFor({ tmdbKey, seenIds, now })
    .catch((error) => { console.error('Box office failed:', error.message); return null; });
  const yourWeek = logColumnBrief(profile, now);
  if (spotlightFacts) brief.spotlight = spotlightFacts.brief;
  if (boxOfficeFacts) brief.boxOffice = boxOfficeFacts.brief;
  if (yourWeek) brief.yourWeek = yourWeek;

  const written = await writeIssue({ brief, profile });

  // Re-attach the facts to the model's judgement by id. The model returns an
  // id and a reason; the poster, scores and availability come from the brief,
  // never from the response — so a hallucinated field cannot reach the screen
  // even if one is emitted.
  const byId = new Map(shortlist.map((r) => [r.id, r]));
  const picks = (written.picks || [])
    .map((pick) => {
      const facts = byId.get(pick.id);
      if (!facts) return null;
      const extra = enriched.get(pick.id) || {};
      return {
        id: facts.id,
        title: facts.title,
        year: facts.year,
        director: facts.director,
        genres: facts.genres,
        posterPath: extra.posterPath || null,
        availability: facts.where.summary,
        streamingOn: facts.where.stream,
        rentOn: facts.where.rent,
        rottenTomatoes: facts.scores.rottenTomatoes,
        metacritic: facts.scores.metacritic,
        cinemaScore: facts.scores.cinemaScore ?? null,
        letterboxdRating: letterboxdStats[facts.id]?.rating ?? null,
        letterboxdCount: letterboxdStats[facts.id]?.ratingCount ?? null,
        why: String(pick.why || '').trim(),
        // TMDB's own field names, because SendToHat hands this straight to
        // movieHat.js's toHatMovie, which reads `poster_path` and
        // `release_date` — a camelCase copy would send a hat a film with no
        // poster and no year. Stored rather than re-fetched so the hat button
        // works offline, the way everything else on a stored issue does.
        tmdb: {
          id: facts.id,
          title: facts.title,
          poster_path: extra.posterPath || null,
          backdrop_path: extra.backdropPath || null,
          release_date: extra.releaseDate || (facts.year ? `${facts.year}-01-01` : ''),
          overview: facts.overview || '',
          vote_average: facts.tmdbScore
        }
      };
    })
    .filter(Boolean);

  const chosen = features.find((f) => f.id === written.feature?.id) || features[0] || null;
  // The feature gets a hat button too (Matt, 2026-09-20: "it would be nice if
  // there was a button at the bottom of the article to add that movie to a
  // hat like we do for the other new releases"), so it needs the same
  // TMDB-shaped fields the picks carry.
  const featureCard = chosen ? await filmCard(tmdbKey, chosen.id).catch(() => null) : null;
  const feature = chosen && written.feature
    ? {
        id: chosen.id,
        title: chosen.title,
        year: chosen.year,
        // Why it was chosen, kept as DATA rather than left to the prose —
        // "how did you pick that movie?" should be answerable on the page.
        reason: chosen.reason,
        turning: chosen.turning ?? null,
        daysAway: chosen.daysAway ?? null,
        releaseDate: chosen.releaseDate,
        alsoTrending: Boolean(chosen.alsoTrending),
        person: chosen.person || null,
        relatedTo: chosen.relatedTo || null,
        headline: String(written.feature.headline || '').trim(),
        hook: String(written.feature.hook || '').trim(),
        article: String(written.feature.article || '').trim(),
        letterboxdRating: letterboxdStats[chosen.id]?.rating ?? null,
        letterboxdCount: letterboxdStats[chosen.id]?.ratingCount ?? null,
        yourReview: myReviews[chosen.id]?.review || null,
        yourReviewDate: myReviews[chosen.id]?.watchedDate || null,
        pullQuote: verifiedPullQuote(written.feature.article, written.feature.pullQuote),
        // The pictures: the film's own backdrop at the top and its best
        // textless stills between paragraphs, chosen here, never by the model.
        ...storyPictures(featureCard?.backdrop_path || null, await filmImages(tmdbKey, chosen.id), { stills: 3 }),
        tmdb: featureCard
      }
    : null;

  const spotlight = spotlightFacts && written.spotlight?.article
    ? {
        ...spotlightFacts.story,
        headline: String(written.spotlight.headline || '').trim(),
        hook: String(written.spotlight.hook || '').trim(),
        article: String(written.spotlight.article || '').trim(),
        pullQuote: verifiedPullQuote(written.spotlight.article, written.spotlight.pullQuote)
      }
    : null;

  const boxOfficeStory = boxOfficeFacts && written.boxOffice?.article
    ? {
        ...boxOfficeFacts.story,
        headline: String(written.boxOffice.headline || '').trim(),
        article: String(written.boxOffice.article || '').trim()
      }
    : null;

  let fromYourLog = null;
  if (yourWeek && written.fromYourLog?.article) {
    const top = logColumnFilm(profile, now);
    const card = top?.id ? await filmCard(tmdbKey, top.id).catch(() => null) : null;
    fromYourLog = {
      headline: String(written.fromYourLog.headline || '').trim(),
      article: String(written.fromYourLog.article || '').trim(),
      hero: card?.backdrop_path || null,
      heroTitle: card ? card.title : null,
      heroId: card ? card.id : null,
      viewings: yourWeek.viewings.map((v) => ({ title: v.title, year: v.year, score: v.score }))
    };
  }

  return {
    weekKey: weekKey(now),
    builtAt: now,
    testing: Boolean(alwaysOn),
    intro: String(written.intro || '').trim(),
    picks,
    feature,
    spotlight,
    boxOffice: boxOfficeStory,
    fromYourLog,
    counts: {
      considered: candidates.length,
      shortlisted: shortlist.length,
      picked: picks.length,
      // Which kinds of claim were even available this week. Worth storing:
      // the whole point of having four is variety across issues, and without
      // this there is no way to see whether three of them ever fire.
      featureClaims: allFeatures.reduce((tally, f) => {
        tally[f.reason] = (tally[f.reason] || 0) + 1;
        return tally;
      }, {})
    }
  };
};

const publishIssue = async ({ topKey, issue, push }) => {
  await dbSet(`${topKey}/newsletter/issues/${issue.weekKey}`, issue);
  await dbSet(`${topKey}/newsletter/current`, issue.weekKey);
  await dbSet(`${topKey}/newsletter/lastIssue`, issue.weekKey);

  if (!push?.subscriptions) return 0;
  const headline = pushHeadline(issue);
  return sendToAccount(topKey, push.subscriptions, buildPayload({
    title: 'This week in film',
    body: headline,
    navigate: '/newsletter',
    tag: 'newsletter'
  }));
};

// --- The paper's feed -------------------------------------------------------

const escapeHtml = (t) => String(t || '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

const paperFeed = async (topKey) => {
  const items = [];
  const node = (await dbGet(`${topKey}/newsletter`).catch(() => null)) || {};
  const issues = Object.values(node.issues || {}).filter((i) => i && !i.testing).sort((a, b) => (b.builtAt || 0) - (a.builtAt || 0)).slice(0, 4);
  for (const issue of issues) {
    const picks = (issue.picks || []).map((p) => `<h3>${escapeHtml(p.headline || p.title)}</h3>${p.hook ? `<p><i>${escapeHtml(p.hook)}</i></p>` : ''}${String(p.article || '').split(/\n\s*\n/).filter(Boolean).map((para) => `<p>${escapeHtml(para)}</p>`).join('')}`).join('');
    // The magazine's stories, pictures included (2026-11-20).
    const img = (path, size = 'w1280') => (path ? `<p><img src="https://image.tmdb.org/t/p/${size}${escapeHtml(path)}" alt=""></p>` : '');
    const paras = (text) => String(text || '').split(/\n\s*\n/).filter(Boolean).map((para) => `<p>${escapeHtml(para)}</p>`).join('');
    const story = (s, kicker) => (s && s.article ? `<h2>${escapeHtml(kicker)}</h2>${img(s.hero)}<h3>${escapeHtml(s.headline || s.title || '')}</h3>${s.hook ? `<p><i>${escapeHtml(s.hook)}</i></p>` : ''}${paras(s.article)}${(s.stills || []).map((p) => img(p)).join('')}` : '');
    const feature = issue.feature ? story({ ...issue.feature, body: undefined, article: issue.feature.article || issue.feature.body }, 'The feature') : '';
    const extras = story(issue.spotlight, 'Spotlight') + story(issue.boxOffice, 'The box office') + story(issue.fromYourLog, 'From your log');
    items.push({
      id: `issue-${issue.weekKey}`,
      url: 'https://www.cinemaroll.org/newsletter',
      title: `This week in film: ${(issue.picks || []).map((p) => p.title).filter(Boolean).slice(0, 3).join(', ')}`,
      content_html: `${issue.intro ? `<p>${escapeHtml(issue.intro)}</p>` : ''}${picks}${feature}${extras}`,
      image: issue.feature?.hero ? `https://image.tmdb.org/t/p/w1280${issue.feature.hero}` : undefined,
      date_published: new Date(issue.builtAt || Date.now()).toISOString()
    });
  }
  // New showtimes at the theaters the paper reports on (FEED_THEATERS, by
  // key; Matt, 2026-10-27: "the only theater I want full reports on is the
  // Bryant Street Alamo"), first seen in the last two weeks, one post a day.
  const board = (await dbGet(`${topKey}/theaters/board`).catch(() => null)) || {};
  const since = Date.now() - 14 * 24 * 60 * 60 * 1000;
  const wanted = new Set((process.env.FEED_THEATERS || 'alamo-bryant-street').split(',').map((k) => k.trim()).filter(Boolean));
  for (const theater of board.theaters || []) {
    if (wanted.has(theater.key)) items.push(...showtimePosts(theater, { since }));
  }
  items.sort((a, b) => String(b.date_published).localeCompare(String(a.date_published)));
  return {
    statusCode: 200,
    headers: { 'content-type': 'application/feed+json', 'cache-control': 'public, max-age=600' },
    body: JSON.stringify({ version: 'https://jsonfeed.org/version/1.1', title: 'Cinema Roll', home_page_url: 'https://www.cinemaroll.org', items })
  };
};

// The Film Club page for Newsprinted (clubPaper.js): /club/<FEED_TOKEN>. The
// Movie Log friends' feeds are read the frugal way the push sweep reads them
// (revision child first, body only when it moved) and remembered under
// <account>/paper/club, so a reader's fetch never bills the friend.
const clubReadExternal = async (feedUrl, cached) => {
  const head = await fetch(feedUrl.replace(/\.json(\?[^#]*)?$/, '/revision.json$1'), { cache: 'no-store', signal: AbortSignal.timeout(8000) }).catch(() => null);
  const revision = head && head.ok ? await head.json().catch(() => null) : null;
  const known = typeof revision === 'string' && /^[0-9a-f]{32}$/.test(revision) ? revision : null;
  if (known && cached && cached.revision === known) return null;
  const res = await fetch(feedUrl, { cache: 'no-store', signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`feed responded ${res.status}`);
  const text = await res.text();
  if (text.length > 8 * 1024 * 1024) throw new Error('feed too large');
  const doc = JSON.parse(text);
  const watches = (doc && typeof doc.format === 'string' && doc.format.startsWith('film-club/') ? doc.movies || [] : [])
    .map((m) => ({ tmdbId: Number(m && m.tmdbId) || null, title: m && m.title, watchedAt: Number(m && m.viewings && m.viewings[0] && m.viewings[0].watchedAt) || null, score: Number.isFinite(Number(m && m.rating)) ? Number(m.rating) : null }))
    .filter((w) => w.title && w.watchedAt)
    .sort((a, b) => b.watchedAt - a.watchedAt);
  // Their awards too (clubPaper's externalBoards folds them into years).
  const awards = (doc && Array.isArray(doc.movies) ? doc.movies : [])
    .filter((m) => m && m.title && Array.isArray(m.awards) && m.awards.length)
    .map((m) => ({ tmdbId: Number(m.tmdbId) || null, title: String(m.title), awards: m.awards.filter((a) => a && typeof a === 'object').slice(0, 60) }));
  const awardsName = doc && typeof doc.awardsName === 'string' ? doc.awardsName : null;
  return { revision: known, watches, awards, awardsName };
};
const clubTitleOf = async (tmdbId) => {
  if (!process.env.TMDB_API_KEY) return null;
  const res = await fetch(`https://api.themoviedb.org/3/movie/${tmdbId}?api_key=${process.env.TMDB_API_KEY}`, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) return null;
  const movie = await res.json();
  // The title for the story's text and the poster for its grid (clubPaper.js posterGrid).
  return movie && movie.title ? { title: `${movie.title}${movie.release_date ? ` (${movie.release_date.slice(0, 4)})` : ''}`, poster: movie.poster_path ? `https://image.tmdb.org/t/p/w342${movie.poster_path}` : null } : null;
};
// The week's awards column (clubPaper.js writeAwardsStory): a Movie Log friend's whole feed for when
// they logged their winners, and the app's own Academy Awards file. Both read only on the Sunday turn.
const clubReadExternalMovies = async (feedUrl) => {
  const res = await fetch(feedUrl, { cache: 'no-store', signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`feed responded ${res.status}`);
  const doc = await res.json();
  return (doc && Array.isArray(doc.movies) ? doc.movies : []).map((m) => ({ tmdbId: Number(m && m.tmdbId) || null, rating: m && m.rating, viewings: (m && Array.isArray(m.viewings) ? m.viewings : []).map((v) => ({ watchedAt: v && v.watchedAt })) }));
};
const clubAcademyRecords = async () => {
  const res = await fetch('https://www.cinemaroll.org/data/academy-awards.json', { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`academy awards responded ${res.status}`);
  return res.json();
};
// --- Stories from the log (logPaper.js): /log/<FEED_TOKEN>, built each morning --------

const { dueSheets, writeStory, storyItem, milestoneSheets, flatten, enrichMusic, soundtrackWiki, musicSheets, logAsSet, forgetUnreached } = require('./logPaper.js');

// The music story's album: Twelve Months' /soundtrack (its Spotify key; SOUNDTRACK_URL +
// SOUNDTRACK_KEY, the key in ~/.config/twelve-months/soundtrack-key.json). Null if unset or down.
const soundtrackFor = async (sheet) => {
  if (!process.env.SOUNDTRACK_URL || !process.env.SOUNDTRACK_KEY) return null;
  try {
    const res = await fetch(process.env.SOUNDTRACK_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.SOUNDTRACK_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: sheet.title, year: sheet.year, composer: sheet.composers[0] || null }),
      signal: AbortSignal.timeout(25000)
    });
    if (!res.ok) throw new Error(`${res.status}`);
    return await res.json();
  } catch (error) {
    console.error(`Soundtrack lookup for ${sheet.title} failed:`, error.message);
    return null;
  }
};
const wikiJson = async (url) => {
  const res = await fetch(url, { headers: { 'User-Agent': 'CinemaRoll/1.0 (https://www.cinemaroll.org)' }, signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`${res.status} from Wikipedia`);
  return res.json();
};

/** Writes the morning's stories for one account; `force` writes every kind, for a first look. */
const runLogPaper = async (topKey, { force = false, now = Date.now(), log: given = null, musicFor = null } = {}) => {
  const log = given || (await dbGet(`${topKey}/movieLog`)) || {};
  const state = (await dbGet(`${topKey}/paper/log/state`).catch(() => null)) || {};
  // The first morning: every round number already passed is history, not news.
  if (!state.milestones) {
    state.milestones = Object.fromEntries(milestoneSheets(flatten(log), {}, now).map((s) => [s.key, true]));
  }
  // A round number the log (as the shorts setting sees it) hasn't reached runs again when it does.
  state.milestones = forgetUnreached(state.milestones, flatten(log), now);
  // By hand, { logPaper: true, musicFor: <tmdb id> }: just that film's music story, now (its first 7+ viewing; rewritten if it ran, under a new id so the paper shows it again); nothing else moves.
  const { sheets, lastRatingAt } = musicFor
    ? { sheets: musicSheets(flatten(log), 0, now, {}).filter((x) => String(x.film) === String(musicFor)).slice(-1), lastRatingAt: state.lastRatingAt || now }
    : dueSheets(log, state, now, { force });
  const items = (await dbGet(`${topKey}/paper/log/items`).catch(() => null)) || [];
  const recent = [...(state.recent || [])];
  const written = [];
  for (let sheet of sheets.slice(0, 6)) {
    try {
      if (sheet.kind === 'music') {
        const [sound, wiki] = await Promise.all([soundtrackFor(sheet), soundtrackWiki(wikiJson, sheet).catch(() => null)]);
        sheet = enrichMusic(sheet, sound, wiki);
      }
      const story = await writeStory(client, sheet, recent.slice(-10));
      const item = storyItem(sheet, story, now);
      const base = item.id;
      // A by-hand rewrite gets an id of its own: Newsprinted never takes a story id it has seen again.
      if (musicFor) item.id = `${base}-${now.toString(36)}`;
      for (let i = items.length - 1; i >= 0; i--) if (items[i].id === base || items[i].id.startsWith(`${base}-`)) items.splice(i, 1);
      items.unshift(item);
      recent.push({ headline: story.headline, angle: story.angle });
      written.push(`${sheet.kind}-${sheet.key}`);
      console.log(`Log story (${sheet.kind}): ${story.headline} [${story.angle}]`);
    } catch (error) {
      console.error(`Log story ${sheet.kind} ${sheet.key} failed:`, error.message);
    }
  }
  const milestones = { ...(state.milestones || {}) };
  for (const s of sheets) if (s.kind === 'milestone' && written.includes(`${s.kind}-${s.key}`)) milestones[s.key] = true;
  await dbSet(`${topKey}/paper/log/items`, items.slice(0, 40));
  const music = { ...(state.music || {}) };
  for (const s of sheets) if (s.kind === 'music' && written.includes(`${s.kind}-${s.key}`)) music[s.key] = now;
  await dbSet(`${topKey}/paper/log/state`, { lastRatingAt, milestones, music, recent: recent.slice(-20), written: [...(state.written || []), ...written].slice(-300), ranAt: now });
  return { topKey, due: sheets.map((s) => s.kind), written: written.length };
};

// --- From the archive (archivePaper.js): /archive/<FEED_TOKEN>, topped up each morning -----

const { favorites, lookupOrder, addToPool } = require('./archivePaper.js');

/**
 * Adds the stored reviews of his favourite films to the pool. The reviews
 * live with the AI Lambda (cinemaroll-film-reviews), so it is asked directly;
 * ARCHIVE_LOOKUPS (default 0) is how many films without reviews it may look
 * up each morning, about 20 cents each.
 */
const runArchivePaper = async (topKey, log, now = Date.now()) => {
  const films = favorites(flatten(log), now);
  const pool = (await dbGet(`${topKey}/paper/archive/items`).catch(() => null)) || [];
  const ask = async (tmdbIds, lookups) => {
    const r = await lambda.send(new InvokeCommand({ FunctionName: process.env.AI_FUNCTION || 'cinemaroll-ai', Payload: Buffer.from(JSON.stringify({ archiveReviews: { tmdbIds, lookups } })) }));
    const out = JSON.parse(Buffer.from(r.Payload || []).toString() || '{}');
    if (r.FunctionError) throw new Error(out.errorMessage || r.FunctionError);
    return out;
  };
  const { stored = {} } = await ask(films.map((f) => f.tmdbId), 0);
  const lookups = Math.max(0, Number(process.env.ARCHIVE_LOOKUPS) || 0);
  let started = 0;
  if (lookups) started = (await ask(lookupOrder(films, new Set(Object.keys(stored)), now).map((f) => f.tmdbId), lookups)).started || 0;
  const next = addToPool(pool, films, stored, now);
  if (next.added) await dbSet(`${topKey}/paper/archive/items`, next.items);
  return { favorites: films.length, withReviews: Object.keys(stored).length, added: next.added, pool: next.items.length, lookupsStarted: started };
};

const archiveFeed = async (topKey) => {
  const items = (await dbGet(`${topKey}/paper/archive/items`).catch(() => null)) || [];
  return {
    statusCode: 200,
    headers: { 'content-type': 'application/feed+json', 'cache-control': 'public, max-age=600' },
    body: JSON.stringify({ version: 'https://jsonfeed.org/version/1.1', title: 'From the archive', home_page_url: 'https://www.cinemaroll.org', items })
  };
};

const logFeed = async (topKey) => {
  const items = ((await dbGet(`${topKey}/paper/log/items`).catch(() => null)) || []).map(({ _kind, _angle, ...item }) => item);
  return {
    statusCode: 200,
    headers: { 'content-type': 'application/feed+json', 'cache-control': 'public, max-age=600' },
    body: JSON.stringify({ version: 'https://jsonfeed.org/version/1.1', title: 'Your film log', home_page_url: 'https://www.cinemaroll.org', items })
  };
};

// Built on a schedule and kept as a string (RTDB would drop empty arrays and refuse some keys).
const CLUB_STORE = (topKey) => `${topKey}/paper/club/feed`;
// `scheduled`: the 15-minute build, the only one that turns the week and writes the awards column
// (a live build for a reader waiting 12 s must not wait on the writer). `awardsYear`: that year written again.
const buildAndStoreClubFeed = async (topKey, { scheduled = false, awardsYear = null } = {}) => {
  const started = Date.now();
  const feed = await buildClubFeed({
    topKey,
    db: { get: dbGet, set: dbSet },
    readExternal: clubReadExternal,
    titleOf: clubTitleOf,
    log: console.log,
    turnWeek: scheduled,
    ...(scheduled ? { writeAwards: (facts, recent) => writeAwardsStory(client, facts, recent), readExternalMovies: clubReadExternalMovies, academyRecords: clubAcademyRecords } : {}),
    ...(scheduled && awardsYear != null ? { rewriteYear: Number(awardsYear) } : {})
  });
  const body = JSON.stringify(feed);
  await dbSet(CLUB_STORE(topKey), { builtAt: Date.now(), body }).catch((error) => console.log(`club paper: store failed: ${error.message}`));
  console.log(`club paper: built ${feed.items.length} items in ${Date.now() - started} ms`);
  return body;
};
const clubFeed = async (topKey) => {
  const stored = await dbGet(CLUB_STORE(topKey)).catch(() => null);
  const body = storedClubBody(stored) || await buildAndStoreClubFeed(topKey);
  return {
    statusCode: 200,
    headers: { 'content-type': 'application/feed+json', 'cache-control': 'public, max-age=300' },
    body
  };
};

// --- Entry points -------------------------------------------------------------

const runForAccount = async (topKey, { now, alwaysOn }) => {
  const node = await dbGet(`${topKey}/newsletter`);
  const prefs = node?.prefs || {};
  const decision = issueDue({ prefs, lastIssue: node?.lastIssue || null, now, alwaysOn });
  if (!decision.due) return { topKey, skipped: decision.reason };

  const issue = await buildIssue({ topKey, profile: node?.profile || null, pastIssues: node?.issues || null, now, alwaysOn });
  if (issue.empty) return { topKey, skipped: issue.reason };

  const push = await dbGet(`${topKey}/push`).catch(() => null);
  const delivered = await publishIssue({ topKey, issue, push });
  return { topKey, weekKey: issue.weekKey, picks: issue.picks.length, delivered };
};

const runSweep = async (now = Date.now()) => {
  const roots = await dbGet('', 'shallow=true');
  const accounts = Object.keys(roots || {})
    .filter((key) => !NON_ACCOUNT_ROOTS.has(key) && !QA_ACCOUNT_KEYS.has(key));

  const results = [];
  for (const topKey of accounts) {
    try {
      results.push(await runForAccount(topKey, { now, alwaysOn: false }));
    } catch (error) {
      // One account's bad week must not cost everyone else theirs.
      console.error(`Newsletter for ${topKey} failed:`, error.message);
      results.push({ topKey, error: error.message });
    }
  }
  return results;
};

// How often one account may rebuild. A rebuild is a frontier-model call, and
// the button is visible to anyone opted in, so this is where the spend is
// bounded — not by hiding the control behind a flag.
const REBUILD_COOLDOWN_MS = 45 * 1000;
const REBUILD_DAILY_CAP = 20;

/**
 * Whether this account may start a rebuild right now.
 *
 * Read-then-write rather than a transaction: the cost of losing a race here
 * is one extra model call, and the failure mode of a transaction against RTDB
 * REST would be a refused rebuild, which is worse for the thing the button
 * exists to do.
 */
const rebuildGuard = async (topKey) => {
  const now = Date.now();
  const day = new Date(now).toISOString().slice(0, 10);
  const state = (await dbGet(`${topKey}/newsletter/rebuildState`).catch(() => null)) || {};

  const since = now - (Number(state.lastAt) || 0);
  if (since < REBUILD_COOLDOWN_MS) {
    return { allowed: false, reason: `another rebuild started ${Math.round(since / 1000)}s ago — give it a moment` };
  }
  const usedToday = state.day === day ? Number(state.count) || 0 : 0;
  if (usedToday >= REBUILD_DAILY_CAP) {
    return { allowed: false, reason: `${REBUILD_DAILY_CAP} rebuilds already today` };
  }

  await dbSet(`${topKey}/newsletter/rebuildState`, { lastAt: now, day, count: usedToday + 1 });
  return { allowed: true };
};

// Mirrors databaseKey.js — the account key is the email with unsafe
// characters replaced. FROZEN list; see databaseKeyCharacters.json.
const UNSAFE_KEY_CHARACTERS = ['-', '!', '$', '%', '@', '^', '&', '*', '(', ')', '_', '+', '|', '~', '=', '`', '{', '}', '[', ']', ':', '"', ';', "'", '<', '>', '?', ',', '.', '/'];
const UNSAFE_KEY_PATTERN = new RegExp(`[${UNSAFE_KEY_CHARACTERS.map((c) => `\\${c}`).join('')}]`, 'g');
const emailToDatabaseKey = (email) =>
  (typeof email === 'string' && email ? email.replace(UNSAFE_KEY_PATTERN, '-') : null);

// The Letterboxd sync (letterboxd.js) rides in this Lambda. Its db handle is
// the three helpers above; its account list is the same sweep filter the
// newsletter uses, minus QA accounts (the tester library is a copy of Matt's
// and would fetch every film page twice).
const letterboxdDb = { get: dbGet, set: dbSet, patch: dbPatch };
const listAccounts = async () => {
  const roots = await dbGet('', 'shallow=true');
  return Object.keys(roots || {})
    .filter((key) => !NON_ACCOUNT_ROOTS.has(key) && !QA_ACCOUNT_KEYS.has(key));
};

exports.handler = async (event, context) => {
  // EventBridge, with an Input of { "letterboxdSweep": "reviews" | "films" }.
  if (event?.letterboxdSweep) {
    const deadline = Date.now() + (context?.getRemainingTimeInMillis?.() ?? 240000);
    const result = await letterboxd.sweep({
      mode: event.letterboxdSweep,
      accounts: await listAccounts(),
      db: letterboxdDb,
      deadline
    });
    console.log('Letterboxd sweep:', JSON.stringify(result));
    return { ok: true, result };
  }

  // The async half of a rebuild: one named account, ignoring the schedule.
  if (event?.rebuildFor) {
    try {
      const result = await runForAccount(event.rebuildFor, { now: Date.now(), alwaysOn: true });
      console.log('Rebuild:', JSON.stringify(result));
      return result;
    } catch (error) {
      console.error(`Rebuild for ${event.rebuildFor} failed:`, error);
      throw error;
    }
  }

  // The morning's stories from the log (EventBridge `cinemaroll-log-paper`, or by hand with { logPaper: true, force: true }).
  if (event?.logPaper) {
    const topKey = process.env.FEED_ACCOUNT || 'mattgrosso-gmail-com';
    // The log as his "Include short films" setting sees it (off unless explicitly on), so no count
    // in the paper takes in shorts he keeps out of the app (Matt, 2026-11-08).
    const includeShorts = (await dbGet(`${topKey}/settings/includeShorts`).catch(() => null)) === true;
    const log = logAsSet((await dbGet(`${topKey}/movieLog`)) || {}, includeShorts);
    const result = event.archiveOnly ? null : await runLogPaper(topKey, { force: event.force === true, log, musicFor: event.musicFor || null });
    if (event.musicFor) return { ok: true, result };
    console.log('Log paper:', JSON.stringify(result));
    // The archive's morning top-up rides on the same read of the log.
    const archive = await runArchivePaper(topKey, log).catch((error) => ({ error: error.message }));
    console.log('Archive paper:', JSON.stringify(archive));
    return { ok: true, result, archive };
  }
  // The Film Club feed, built ahead (EventBridge `cinemaroll-club-paper`, { clubPaper: true }).
  if (event?.clubPaper) {
    const body = await buildAndStoreClubFeed(process.env.FEED_ACCOUNT || 'mattgrosso-gmail-com', { scheduled: true, awardsYear: Number.isInteger(event.awardsYear) ? event.awardsYear : null });
    return { ok: true, bytes: body.length };
  }
  // EventBridge sends no requestContext; API Gateway always does.
  if (!event?.requestContext) {
    const results = await runSweep();
    console.log('Newsletter sweep:', JSON.stringify(results));
    return { ok: true, results };
  }

  activeOrigin = event.headers?.origin || event.headers?.Origin || ALLOWED_ORIGINS[0];
  if (event.requestContext.http?.method === 'OPTIONS') return response(204, {});

  // The paper's feed (Newsprinted): this week's issue and what's newly
  // listed at the followed theaters, for the owner's account. A secret in
  // the path, no sign-in; nothing here that isn't already pushed to his phone.
  if (process.env.FEED_TOKEN && event.requestContext.http?.method === 'GET' && (event.rawPath || '') === `/club/${process.env.FEED_TOKEN}`) {
    return clubFeed(process.env.FEED_ACCOUNT || 'mattgrosso-gmail-com');
  }
  if (process.env.FEED_TOKEN && event.requestContext.http?.method === 'GET' && (event.rawPath || '') === `/feed/${process.env.FEED_TOKEN}`) {
    return paperFeed(process.env.FEED_ACCOUNT || 'mattgrosso-gmail-com');
  }
  if (process.env.FEED_TOKEN && event.requestContext.http?.method === 'GET' && (event.rawPath || '') === `/log/${process.env.FEED_TOKEN}`) {
    return logFeed(process.env.FEED_ACCOUNT || 'mattgrosso-gmail-com');
  }
  if (process.env.FEED_TOKEN && event.requestContext.http?.method === 'GET' && (event.rawPath || '') === `/archive/${process.env.FEED_TOKEN}`) {
    return archiveFeed(process.env.FEED_ACCOUNT || 'mattgrosso-gmail-com');
  }
  // His people (newsletterProfile.js buildPeopleList), for Newsprinted to
  // match casting news against. Names only, published by the app.
  if (process.env.FEED_TOKEN && event.requestContext.http?.method === 'GET' && (event.rawPath || '') === `/people/${process.env.FEED_TOKEN}`) {
    const people = await dbGet(`${process.env.FEED_ACCOUNT || 'mattgrosso-gmail-com'}/newsletter/people`).catch(() => null);
    return { statusCode: 200, headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=3600' }, body: JSON.stringify(people || {}) };
  }

  const claims = await verifyIdToken(event.headers?.authorization || event.headers?.Authorization);
  if (!claims?.email) return response(401, { error: 'Sign in required' });

  const topKey = emailToDatabaseKey(claims.email);
  if (!topKey) return response(400, { error: 'No account key for that email' });

  // The Letterboxd routes: synchronous, seconds each, no model call.
  const path = event.rawPath || event.requestContext.http?.path || '';
  if (path.startsWith('/letterboxd/')) {
    try {
      const now = Date.now();
      if (path === '/letterboxd/sync') {
        const username = await dbGet(`${topKey}/settings/letterboxdUsername`);
        if (!username) return response(400, { error: 'Set your Letterboxd username first' });
        const synced = await letterboxd.syncAccount({ topKey, username, db: letterboxdDb, now, log: console.log });
        if (synced.error) return response(200, { error: synced.error });
        // The film page's quiet check (freshenMyLetterboxd, 2026-12-13): my
        // diary only. Skips the film stats, whose read is the whole shared
        // letterboxdFilms table — too much download to pay on every page.
        let syncBody = {};
        try { syncBody = JSON.parse(event.body || '{}'); } catch { syncBody = {}; }
        if (syncBody.reviewsOnly) return response(200, { count: synced.count, tmdbIds: synced.tmdbIds });
        const existing = (await dbGet('letterboxdFilms').catch(() => null)) || {};
        const films = await letterboxd.refreshFilms({
          tmdbIds: synced.tmdbIds, existing, db: letterboxdDb, now, cap: 6, deadline: now + 22000, margin: 3000, log: console.log
        });
        return response(200, { count: synced.count, films });
      }
      // Friends' written reviews, now, after a username is typed on a
      // friend's page (the sweep does the same every six hours).
      if (path === '/letterboxd/friends') {
        const friends = await letterboxd.syncFriends({ topKey, db: letterboxdDb, now, deadline: now + 22000, margin: 3000, log: console.log });
        return response(200, friends);
      }
      if (path === '/letterboxd/film') {
        let body = {};
        try { body = JSON.parse(event.body || '{}'); } catch { body = {}; }
        return response(200, await letterboxd.filmOnDemand({ tmdbId: body.tmdbId, db: letterboxdDb, now, log: console.log }));
      }
      return response(404, { error: 'No such route' });
    } catch (error) {
      console.error(`Letterboxd route ${path} for ${topKey} failed:`, error);
      return response(500, { error: error.message });
    }
  }

  try {
    // Every rebuild spends a frontier-model call, and the button is on screen
    // for anyone opted in — so the spend is bounded HERE rather than by
    // hiding the control. Two limits, doing different jobs: a short cooldown
    // stops a double-tap or a stuck retry costing twice, and a daily cap
    // bounds the worst case. Both are deliberately generous enough to iterate
    // against, which is what the button is for.
    const guard = await rebuildGuard(topKey);
    if (!guard.allowed) return response(429, { skipped: guard.reason });

    // Hand the work to a second invocation of this same function and answer
    // now — see "WHY THE REBUILD IS ASYNCHRONOUS" at the top. The caller is
    // already verified, so the async payload carries only the account key.
    await lambda.send(new InvokeCommand({
      FunctionName: process.env.AWS_LAMBDA_FUNCTION_NAME,
      InvocationType: 'Event',
      Payload: Buffer.from(JSON.stringify({ rebuildFor: topKey }))
    }));
    return response(202, { building: true, topKey });
  } catch (error) {
    console.error(`Could not start a rebuild for ${topKey}:`, error);
    return response(500, { error: error.message });
  }
};

// Exported for tests and for the deployed rebuild path. The dry-run script
// uses newsletterSources.js directly — it must not import this file, which
// needs VAPID keys at module load.
exports.buildIssue = buildIssue;
exports.writeIssue = writeIssue;

// Errors to Sentry (2026-10-08, house module sentryLambda.js): a thrown error
// is reported and rethrown, console.error calls are reported once per shape,
// and a timeout gets a warning just before it lands. Same project as the
// app, tagged runtime=lambda, so Bug Desk files it under this repo.
const { createReporter } = require('./sentryLambda.js');
exports.handler = createReporter({
  dsn: 'https://25a3dc0387f04fd5923f226394a41e7d@o4504483013525504.ingest.sentry.io/4504642713944064',
  functionName: 'cinemaroll-newsletter'
}).wrapHandler(exports.handler);
