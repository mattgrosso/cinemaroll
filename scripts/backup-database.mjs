// Full-database backup with offsite copy and retention.
//
//   yarn backup-db                # snapshot -> ~/cinemaroll-backups/ + S3
//   yarn backup-db --local-only   # skip the S3 upload
//   yarn backup-db --quiet        # one-line output (used by predeploy)
//   --skip-if-fresh[=hours]       # no-op if a snapshot newer than N hours
//                                 # (default 6) exists. Used by predeploy:
//                                 # every full read of the DB is billed RTDB
//                                 # egress, and deploy-per-stopping-point was
//                                 # producing 36-56 full downloads a day
//                                 # (~$4-7/day) in Aug 2026. Manual
//                                 # `yarn backup-db` never skips.
//   --full                        # read everything, not only what changed
//
// Only what changed (2026-12-23): each backup was still a whole download,
// about 100 MB, two or three times a day, more than half of everything the
// database sent out. Now the last backup and the tag the database gave each
// place (etags.json, beside the backups) let the next one ask "only if
// changed": an unchanged place answers with no body and its copy comes from
// the last backup file (readDatabaseTree.mjs, keptCopy). The file written is
// still a complete backup. A whole read happens when there is no usable last
// backup, on --full, and at least once every seven days.
//
// Why this exists (Matt, 2026-08-15): "when we're messing with this...
// we're always a little bit nervous that we're gonna lose real data."
// So: every backup is a complete gzipped JSON export of the database root,
// timestamped, kept locally with retention (last 14 days + every
// first-of-month snapshot forever) AND uploaded to a private S3 bucket so a
// dead laptop can't take the backups with it. Restore path:
// scripts/restore-database.mjs (yarn restore-db).
//
// Requires FIREBASE_ADMIN_KEY_PATH in .env.local. S3 uses the same
// `personal-deploy` AWS profile the site deploy uses; if the bucket is
// missing or the upload fails, the local snapshot still stands and the
// failure is reported, never thrown.

import { readFileSync, writeFileSync, mkdirSync, readdirSync, unlinkSync, createWriteStream, renameSync, statSync, existsSync } from 'fs';
import { createGzip, gunzipSync } from 'zlib';
import { homedir } from 'os';
import { join } from 'path';
import { execFileSync } from 'child_process';
import { loadEnvLocal } from './loadEnvLocal.mjs';
import { freshSnapshot } from './snapshotFreshness.mjs';
import { cert } from 'firebase-admin/app';
import { writeTree, restGetter, keptCopy } from './readDatabaseTree.mjs';

const quiet = process.argv.includes('--quiet');
const localOnly = process.argv.includes('--local-only');
const forceFull = process.argv.includes('--full');
const log = (...args) => { if (!quiet) console.log(...args); };

const skipIfFreshArg = process.argv.find((a) => a === '--skip-if-fresh' || a.startsWith('--skip-if-fresh='));
const skipIfFreshHours = skipIfFreshArg
  ? Number(skipIfFreshArg.split('=')[1] ?? 6) || 6
  : null;

loadEnvLocal();
const keyPath = process.env.FIREBASE_ADMIN_KEY_PATH;
if (!keyPath) {
  console.error('Missing FIREBASE_ADMIN_KEY_PATH in .env.local.');
  process.exit(1);
}
const databaseURL = 'https://movie-log-8c4d5-default-rtdb.firebaseio.com';
// Read over REST, a piece at a time: the root is past what one read may
// return, and the SDK hangs on that instead of failing (readDatabaseTree.mjs).
const credential = cert(JSON.parse(readFileSync(keyPath, 'utf8')));
// One token for the run (they last an hour): asking Google for a new one
// before each of a few hundred reads would be most of the run.
let tokenAt = 0;
let tokenValue = '';
const accessToken = async () => {
  if (!tokenValue || Date.now() - tokenAt > 30 * 60 * 1000) {
    tokenValue = (await credential.getAccessToken()).access_token;
    tokenAt = Date.now();
  }
  return tokenValue;
};

export const BACKUP_DIR = join(homedir(), 'cinemaroll-backups');
const S3_BUCKET = 'cinemaroll-db-backups';
const AWS_PROFILE = 'personal-deploy';
const ETAGS_PATH = join(BACKUP_DIR, 'etags.json');
const FULL_EVERY_MS = 7 * 24 * 60 * 60 * 1000;

// The last backup and its tags. With no usable tags (first run, --full, a
// week since the last whole read) the newest backup still shapes the read
// (which places to ask for child by child) but nothing is asked "only if
// changed", so everything is downloaded and every tag is fresh.
function loadKept () {
  const read = (file) => JSON.parse(gunzipSync(readFileSync(join(BACKUP_DIR, file))).toString('utf8'));
  try {
    const saved = forceFull ? null : JSON.parse(readFileSync(ETAGS_PATH, 'utf8'));
    if (saved?.file && saved.etags && Date.now() - saved.fullAt < FULL_EVERY_MS && existsSync(join(BACKUP_DIR, saved.file))) {
      return { prior: read(saved.file), etags: saved.etags, fullAt: saved.fullAt, whole: false };
    }
  } catch { /* no tags yet, or damaged: a whole read */ }
  try {
    const newest = readdirSync(BACKUP_DIR).filter((f) => /^db-\d{4}-\d{2}-\d{2}T.*\.json\.gz$/.test(f)).sort().pop();
    if (newest) return { prior: read(newest), etags: {}, fullAt: Date.now(), whole: true };
  } catch { /* nothing readable */ }
  return { prior: null, etags: {}, fullAt: Date.now(), whole: true };
}

function timestampName () {
  // 2026-08-15T14-30-05 — filesystem-safe, sorts chronologically.
  return new Date().toISOString().replace(/\.\d+Z$/, '').replace(/:/g, '-');
}

// Retention: every snapshot from the last 14 days, plus the FIRST snapshot
// of each month forever (a ~2MB gz makes "forever" cheap). Never deletes
// the file it just wrote.
export function pruneLocal (dir, now = Date.now()) {
  const files = readdirSync(dir).filter((f) => /^db-\d{4}-\d{2}-\d{2}T.*\.json\.gz$/.test(f)).sort();
  // The first (oldest) snapshot of each month is kept forever.
  const seenMonths = new Set();
  const monthlyKept = new Set();
  for (const file of files) {
    const month = file.slice(3, 10); // YYYY-MM
    if (!seenMonths.has(month)) {
      seenMonths.add(month);
      monthlyKept.add(file);
    }
  }
  const cutoff = now - 14 * 24 * 60 * 60 * 1000;
  const removed = [];
  for (const file of files) {
    const date = new Date(file.slice(3, 13));
    if (date.getTime() >= cutoff) continue;
    if (monthlyKept.has(file)) continue;
    unlinkSync(join(dir, file));
    removed.push(file);
  }
  return removed;
}

async function main () {
  if (skipIfFreshHours !== null) {
    let existing = [];
    try { existing = readdirSync(BACKUP_DIR); } catch { /* no backups yet */ }
    const fresh = freshSnapshot(existing, skipIfFreshHours * 60 * 60 * 1000);
    if (fresh) {
      console.log(`db backup: skipped, ${fresh} is under ${skipIfFreshHours}h old`);
      process.exit(0);
    }
  }
  mkdirSync(BACKUP_DIR, { recursive: true });
  const last = loadKept();
  const kept = keptCopy(last);
  log(last.whole ? 'Reading full database…' : 'Reading what changed since the last backup…');
  const name = `db-${timestampName()}.json.gz`;
  const localPath = join(BACKUP_DIR, name);
  // Written under another name until it is whole, so a run that fails part
  // way never leaves something that looks like a backup.
  const partPath = `${localPath}.part`;
  const gzip = createGzip();
  const file = createWriteStream(partPath);
  const done = new Promise((resolve, reject) => { file.on('finish', resolve); file.on('error', reject); gzip.on('error', reject); });
  gzip.pipe(file);
  // How much text each top-level place came to, to say which are the big ones.
  let written = 0;
  let mark = 0;
  const sizes = [];
  const put = (text) => new Promise((resolve, reject) => { written += text.length; gzip.write(text, (error) => (error ? reject(error) : resolve())); });
  const split = [];
  let keys;
  try {
    keys = await writeTree(restGetter(databaseURL, accessToken, { kept }), put, {
      splitFirst: kept.splitFirst,
      onSplit: (path) => split.push(path),
      onKey: (key) => { sizes.push([key, written - mark]); mark = written; }
    });
    gzip.end();
    await done;
  } catch (error) {
    gzip.destroy();
    file.destroy();
    try { unlinkSync(partPath); } catch { /* never made */ }
    throw error;
  }
  renameSync(partPath, localPath);
  // The tags now describe this file; the next backup reads against it.
  try {
    writeFileSync(ETAGS_PATH, JSON.stringify({ file: name, fullAt: last.fullAt, etags: kept.etags() }));
  } catch (error) {
    console.error(`! could not keep the tags (the next backup reads everything): ${error.message}`);
  }
  const downloaded = `${(kept.tally.bytes / 1024 / 1024).toFixed(1)} MB downloaded, ${kept.tally.unchanged} place(s) unchanged`;
  if (split.length) log(`  read in pieces at ${split.length} place(s), the largest under /${split[0]}`);
  // Names of the shared places only: an account's key is its owner's email.
  const SHARED = new Set(['bugReports', 'clubFeed', 'clubFeedSync', 'clubInbox', 'social']);
  const biggest = sizes.sort((a, b) => b[1] - a[1]).slice(0, 5)
    .map(([key, size]) => `${SHARED.has(key) ? key : 'an account'} ${(size / 1024 / 1024).toFixed(0)} MB`);
  log(`  ${(written / 1024 / 1024).toFixed(0)} MB of JSON; largest: ${biggest.join(', ')}`);
  const accounts = keys.filter((k) => k !== 'bugReports').length;
  const mb = (statSync(localPath).size / 1024 / 1024).toFixed(1);
  log(`✔ local: ${localPath} (${mb} MB gz, ${accounts} top-level accounts; ${downloaded})`);

  const removed = pruneLocal(BACKUP_DIR);
  if (removed.length) log(`  pruned ${removed.length} old local snapshot(s) per retention`);

  if (!localOnly) {
    try {
      execFileSync('aws', ['s3', 'cp', localPath, `s3://${S3_BUCKET}/${name}`, '--profile', AWS_PROFILE], { stdio: 'pipe' });
      log(`✔ offsite: s3://${S3_BUCKET}/${name}`);
    } catch (error) {
      const detail = String(error.stderr || error.message).trim().split('\n').pop();
      console.error(`! S3 upload failed (local snapshot still safe): ${detail}`);
      console.error(`  (bucket '${S3_BUCKET}' may need creating: aws s3 mb s3://${S3_BUCKET} --profile ${AWS_PROFILE})`);
    }
  }

  if (quiet) console.log(`db backup: ${name} (${mb} MB; ${downloaded})`);
  process.exit(0);
}

main().catch((error) => {
  console.error('Backup failed:', error.message);
  process.exit(1);
});
