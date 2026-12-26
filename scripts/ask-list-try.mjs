// Ask the DEPLOYED list maker a real question, without signing anybody in.
//
//   node scripts/ask-list-try.mjs "every film I saw for the first time in 2026"
//   node scripts/ask-list-try.mjs --source <account-key> "my bottom 10"
//   node scripts/ask-list-try.mjs --show "..."        # print every film
//
// The ask runs as the TESTER account against the live AI Lambda (a real Opus
// job, counted against the tester's daily cap), over rows built here from a
// real library (Matt's by default, read once with the Admin SDK and never
// written). It is the only way to see what Claude does with an ask: report
// 2026-12-26, "We need to do some more thorough testing on that feature".
//
// Scores are the stand-in weighted sum newsletter-e2e uses (GetRating.js can't
// be imported outside the app), so they sit a little off the app's; ranks are
// by that score. Requires FIREBASE_ADMIN_KEY_PATH in .env.local.

import { readFileSync } from 'fs';
import { gzipSync } from 'zlib';
import { loadEnvLocal } from './loadEnvLocal.mjs';
import { initializeApp, cert } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getDatabase } from 'firebase-admin/database';
import { libraryRows, filmAwards, cleanRows } from '../src/assets/javascript/askList.js';
import { collectAwardEntries } from '../src/assets/javascript/awardStats.js';
import { awardCategoryNameMap } from '../src/assets/javascript/personalAwardsCategories.js';
import { findOtherAwardsForMovie } from '../src/assets/javascript/otherAwards.js';

loadEnvLocal();

const TESTER_UID = 'cinemaroll-tester';
const flags = ['--source'];
const args = process.argv.slice(2);
const arg = (name, fallback = null) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const sourceKey = arg('--source', 'mattgrosso-gmail-com');
const show = args.includes('--show');
const prompt = args.filter((a, i) => !a.startsWith('--') && !flags.includes(args[i - 1])).join(' ').trim();
if (!prompt) {
  console.error('Say what to ask: node scripts/ask-list-try.mjs "my bottom 10"');
  process.exit(1);
}

const env = Object.fromEntries(
  readFileSync(new URL('../.env', import.meta.url), 'utf8').split('\n')
    .filter((l) => l.includes('='))
    .map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim().replace(/^["']|["']$/g, '')])
);
const ENDPOINT = env.VUE_APP_AI_API_URL;

initializeApp({
  credential: cert(JSON.parse(readFileSync(process.env.FIREBASE_ADMIN_KEY_PATH, 'utf8'))),
  databaseURL: 'https://movie-log-8c4d5-default-rtdb.firebaseio.com'
});
const db = getDatabase();

const WEIGHTS = { love: 2.8, overall: 2, story: 1.25, direction: 1.1, imagery: 0.9, stickiness: 1.9, performance: 0.7, soundtrack: 0.3 };
const list = (value) => (Array.isArray(value) ? value : value && typeof value === 'object' ? Object.values(value) : []).filter(Boolean);
const scoreOf = (entry) => ratingScore([...list(entry.ratings)].sort((a, b) => new Date(b?.date ?? 0) - new Date(a?.date ?? 0))[0]);
const ratingScore = (latest) => {
  if (!latest) return null;
  let stickiness = latest.stickiness;
  if ((!stickiness || stickiness > 5) && stickiness !== 0) stickiness = parseFloat(latest.impression) || 1;
  const total = ['direction', 'imagery', 'story', 'performance', 'soundtrack', 'love'].reduce((sum, name) => sum + WEIGHTS[name] * parseFloat(latest[name]), 0) +
    WEIGHTS.overall * (parseFloat(latest.overall) + parseFloat(latest.tweakValue || 0)) + WEIGHTS.stickiness * parseFloat(stickiness);
  return Number.isFinite(total) ? parseFloat((total / 10).toFixed(4)) : null;
};

const entries = Object.entries((await db.ref(`${sourceKey}/movieLog`).get()).val() || {}).map(([dbKey, value]) => ({ dbKey, ...value }));
const ranked = [...entries].sort((a, b) => (scoreOf(b) ?? -1) - (scoreOf(a) ?? -1));
const ranks = new Map(ranked.map((entry, i) => [entry.dbKey, i + 1]));
const [personalAwards, awardsName] = await Promise.all([db.ref(`${sourceKey}/personalAwards`).get(), db.ref(`${sourceKey}/settings/personalAwardName`).get()]).then((snaps) => snaps.map((snap) => snap.val()));
const academy = JSON.parse(readFileSync(new URL('../public/data/academy-awards.json', import.meta.url), 'utf8'));
const awards = filmAwards(entries, { academy, mine: collectAwardEntries(personalAwards || {}, entries), categoryNames: awardCategoryNameMap(personalAwards || {}), awardsName: awardsName || '', otherOf: findOtherAwardsForMovie });
const rows = cleanRows(libraryRows(entries, {
  scoreOf,
  rankOf: (entry) => ranks.get(entry.dbKey),
  viewingScoresOf: (entry) => (Array.isArray(entry.ratings) ? entry.ratings : Object.values(entry.ratings || {})).map(ratingScore),
  awardsOf: (entry) => awards.get(Number(entry.movie.id)) || []
}));
if (args.includes('--rows')) {
  const json = JSON.stringify(rows);
  console.log(`rows: ${(json.length / 1e6).toFixed(2)} MB, ${(gzipSync(Buffer.from(json)).length / 1e6).toFixed(2)} MB gzipped; films with awards ${rows.filter((r) => r.awards.length).length}, places ${rows.filter((r) => r.setIn.length || r.filmedIn.length).length}`);
  process.exit(0);
}
console.log(`${rows.length} films from the library.`);

const exchanged = await (await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${env.VUE_APP_GOOGLE_API_KEY}`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ token: await getAuth().createCustomToken(TESTER_UID), returnSecureToken: true })
})).json();
if (!exchanged.idToken) {
  console.error('Could not sign in as the tester:', exchanged.error?.message || exchanged);
  process.exit(1);
}
const post = async (path, body) => {
  const answer = await fetch(`${ENDPOINT}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${exchanged.idToken}` }, body: JSON.stringify(body) });
  return { status: answer.status, body: await answer.json().catch(() => ({})) };
};

const started = Date.now();
const start = await post('/list-start', { prompt, rowsGz: gzipSync(Buffer.from(JSON.stringify(rows))).toString('base64') });
if (start.status !== 200 || !start.body.id) {
  console.error('The ask was refused:', start.status, start.body.error || start.body);
  process.exit(1);
}
console.log(`Asked: "${prompt}" (job ${start.body.id})`);
let job = start.body;
while (job.status === 'queued' || job.status === 'working') {
  await new Promise((resolve) => setTimeout(resolve, 4000));
  job = (await post('/list-job', { id: start.body.id })).body;
}
const seconds = Math.round((Date.now() - started) / 1000);
for (const step of job.trace || []) {
  if (step.details) console.log(`  details: ${step.details.join(', ')}`);
  else if (step.titles != null) console.log(`  titles: ${JSON.stringify(step.asked)} → ${step.titles} read`);
  else if (step.count) console.log(`  ${step.count}: ${JSON.stringify(step.asked)} → ${step.total} films${step.groups != null ? `, ${step.groups} groups (${step.top.join('; ')})` : ''}`);
  else console.log(`  ${step.search}: ${JSON.stringify(step.asked)} → ${step.total} (${step.shown} shown)`);
}
if (job.status !== 'done') {
  console.log(`FAILED after ${seconds}s and ${job.searches} searches: ${job.error}`);
  process.exit(2);
}
const made = job.list;
console.log(`Done in ${seconds}s, ${job.searches} searches.`);
console.log(`Title:  ${made.title}`);
console.log(`Intro:  ${made.intro}`);
if (made.judged) console.log('Judged: from Claude\'s own knowledge of the films');
if (made.answer) console.log(`Answer: ${made.answer}`);
if (made.caveat) console.log(`Caveat: ${made.caveat}`);
if (made.table) {
  console.log(`Table:  ${made.table.heading}, ${made.table.rows.length} rows${made.table.matched ? ` of ${made.table.matched}` : ''}`);
  made.table.rows.slice(0, show ? 100 : 8).forEach((r, i) => console.log(`  ${String(i + 1).padStart(3)}. ${r.name}: ${r.viewings != null ? `${r.viewings} viewings, ` : ''}${r.films} films, avg ${r.averageScore}, ${r.hours} h, best ${r.best}`));
}
if (made.matched) console.log(`Cut:    ${made.films.length} of ${made.matched}`);
console.log(`Films:  ${made.films.length} (${made.films.filter((film) => !film.poster).length} without a poster, ${made.films.filter((film) => film.note).length} with a note)`);
const line = (film, i) => `  ${String(i + 1).padStart(3)}. ${film.title} (${film.year}) ${film.score ?? ''}${film.note ? `: ${film.note}` : ''}`;
const lines = made.films.map(line);
console.log((show || lines.length <= 14 ? lines : [...lines.slice(0, 8), '  ...', ...lines.slice(-4)]).join('\n'));
process.exit(0);
