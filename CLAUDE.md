# Cinema Roll

A personal movie rating and tracking app (Vue 3, Options API). Users rate movies across
weighted criteria, track viewing history, and get insights into their patterns.

**Live**: [cinemaroll.org](https://www.cinemaroll.org/) — S3 + CloudFront, via `yarn deploy`.
(Old hosts surge.sh and Vercel are dead — the stray Vercel project from a
June 2024 experiment was deleted in Aug 2026. Don't resurrect either host.)

## How this documentation is organised

This file holds only what's true in **every** session. Deeper guidance lives in
path-scoped rules that load automatically when you touch the relevant code, and the full
development narrative is archived and read on demand.

| Working on | Loads automatically |
|---|---|
| any `.vue` / SCSS | `.claude/rules/vue-ui.md` |
| `src/components/games/**`, `games/*.js` | `.claude/rules/games.md` |
| `Home.vue`, `searchFiltering.js`, `entityCounts.js` | `.claude/rules/home-search.md` |
| `store/**`, `utils/**`, `AddRating.js`, backfills | `.claude/rules/data-writes.md` |
| awards modules, `PersonalAwardsModal`, `TweakInline` | `.claude/rules/awards.md` |
| `MovieDetail`, `Insights`, `Favorite*`, services | `.claude/rules/detail-and-insights.md` |
| `src/test/**` | `.claude/rules/testing.md` |
| login, `databaseKey.js`, db rules, `aws-lambda/**` | `.claude/rules/auth-and-db-rules.md` |

Archived narrative — post-mortems, why decisions were made, what was tried and rejected.
**Read these with the Read tool when you need the detail**; they are deliberately not
imported, so they cost nothing until then:

- `docs/history/search-and-home.md` — chips, grouping, perf work, fuzzy search, onboarding
- `docs/history/games.md` — all ten games, round by round
- `docs/history/data-and-offline.md` — offline rating, PWA, cost control, delta sync
- `docs/history/awards.md` — personal awards, Trophy Case, tiebreak tournaments
- `docs/history/ui-and-layout.md` — layout bugs, image perf, MovieDetail, Insights
- `docs/history/tooling-and-auth.md` — lint/CI, sign-in, bug reporting, versioning
- `docs/history/mixed-bug-rounds.md` — assorted bug-report rounds
- `docs/ios-shell.md` — the iOS shell Matt runs on his iPhone Duo (a frame around the live site; sign-in hand-off, the rainbow in the phone's column, how to build)
- `docs/history/geography-removed.md` — maps feature, built and removed; read before any
  second attempt

> Reference other files by plain backticked path. **Never with `@`** — that's an import,
> and imported files load into context at launch, which defeats the whole structure.

## Rules that always apply

### Never interfere with the dev server

The user keeps `yarn serve` running in another pane and relies on it continuously.
**Do not run `yarn serve`, `pkill`, or anything that touches existing processes.** Use
`yarn test:run` for verification, and ask the user to check features in their own server.

### Mobile-first: `:active`, never `:hover`

This is an iOS-installed PWA. A tapped element keeps its hover state with no mouse to
leave it. This has shipped as a user-visible bug more than once.

### Always check contrast

Dark themes throughout. Verify text is legible against its actual background before
shipping any UI change. Bootstrap's `.text-muted` fails against this app's dark panels.

### Keep tests current, and prove they guard something

Write tests first where practical. When a feature lands, update existing tests, add new
ones, remove stale ones. The convention here is to **temporarily revert a fix and confirm
the test fails with the bug's real signature** — several tests in this repo were found
passing against broken code.

### Keep this documentation updated

When you learn something durable, put it in the right place:

- a rule that applies to one area → the matching `.claude/rules/*.md`
- a fact true in every session → this file
- the story of what was tried and why → the matching `docs/history/*.md`

Keep this file **under ~200 lines**. It grew to 275KB once — ~74k tokens on every single
request — which is what prompted this structure.

## Hard constraints

**Node is pinned to 22** (`.tool-versions` 22.22, and CI), raised from 18.18 to 20.20 on
2026-08-16 and to 22 later. Node 20 lifted the three constraints it used to force: ESLint is now **10**,
`firebase-admin` is **^13**, and `--env-file` is available (scripts still use
`scripts/loadEnvLocal.mjs`, which works fine — swapping it is optional cleanup, not a
requirement).

ESLint 10 needed `eslint-plugin-vue` **10** and an explicit `vue-eslint-parser`
dependency: 10 removed `context.getSourceCode()`, which older plugin versions call.

**Tooling moved on 2026-10-06 (Dependabot sweep, 113 alerts to zero):** Vite **7**,
vitest **4**, firebase **12**, axios 1.20. `package.json` `resolutions` pin what dependents'
own ranges would otherwise hold back (`vite` so vitest doesn't pull its own vite 8,
`source-map-js`, `@grpc/grpc-js`, `uuid`, editorconfig's exact `minimatch`). To clear a new
alert on a transitive package: delete its blocks from `yarn.lock` and `yarn install`
re-resolves to the newest version the dependents allow; only when their range excludes the
fix does it need a resolution or a direct upgrade. Never run `yarn` inside `aws-lambda/` —
that folder is npm's (`package-lock.json`), and a stray `yarn.lock` there breaks the zip.

**`.yarnrc` sets `--ignore-engines`.** It was there for `@achrinza/node-ipc`, a
transitive dependency of `@vue/cli-service`'s dev server, which capped `engines` at
Node 19. The Vue CLI dev server went away with the Vite move (2026-09-14), so that
particular excuse is gone — the flag is now unexamined rather than justified. Try
removing it, and don't let it quietly excuse a real incompatibility.

## Rating system

Weighted criteria, combined into `calculatedTotal`:

| Criterion | Weight |
|---|---|
| Love | 2.8 |
| Overall | 2.0 |
| Stickiness | 1.9 (÷2) |
| Story | 1.25 |
| Direction | 1.1 |
| Imagery | 0.9 |
| Performance | 0.7 |
| Soundtrack | 0.3 |

`GetRating.js` is uncached per call — never call it inside a sort comparator (see
`.claude/rules/home-search.md`); sort on `rawScore()` (the raw total, no normalization).
The library-wide min/max the normalization needs is memoized on the ratings array's
identity (2026-09-23) — it used to be two spreads over the whole library per call, which
made Insights take ~3s to open on a phone.

**Precision (2026-08-21): scores are computed to FOUR decimals, displayed at TWO.**
"The score is the rank" — Matt rejected keeping a separate ranking order, so
sorting precision comes from decimals the screens never show (`formatScore.js` is
the only display path; a template rendering `calculatedTotal` raw is a bug, and
`scorePrecision.test.js` guards the known ones). Tiebreak tournament verdicts
land on the fourth decimal (`tweakDeltaForRank`, −0.0001 score per rank) so a
verdict re-orders its group without moving any displayed number. Old tournaments
wrote ±0.01-scale tweaks; they're deliberately not migrated — they encode real
verdicts, and rescaling would change displayed scores. `calculatedTotal` is never
persisted, so the precision change applied to the whole library retroactively
with no data migration.

## Data

Firebase Realtime Database, keyed by the user's sanitized email:

```
/{user-email-key}/
  ├── movieLog/            # rated movies
  ├── settings/            # preferences, tags, personal awards, game wins
  ├── newsletter/          # prefs, the client-published taste profile, issues
  └── academyAwardWinners/ # cached awards data
/bugReports/               # write-only by clients; triage via Admin SDK
```

External data: TMDB (movie metadata), Box Office History (Matt's own, 2026-10-14:
the Box office tile and "#1 that weekend" on viewings, fetched live with CORS; since
2026-11-09 EVERY library-wide box office number too, via `movieMoney` in
`boxOfficeIndex.js` — see `.claude/rules/detail-and-insights.md`; and
`src/assets/data/inflation.json`, the ONE money table both apps adjust dollars with —
grosses by average ticket price, budgets by CPI, base year 2025 — bundled for offline
use and refreshed with `yarn fetch-inflation`), OMDb (Rotten Tomatoes + Metacritic,
newsletter only, server-side key), `public/data/academy-awards.json` (Academy Awards; see below),
`src/assets/data/otherAwardsWinners.json` (Golden Globes / BAFTA / Cannes / Venice,
scraped from Wikipedia wikitext), `src/assets/data/janusFilms.json` (Janus Films' own
catalogue, `yarn fetch-janus-films` — who RELEASED a film, which TMDB never says; see
`.claude/rules/home-search.md`), Letterboxd (scraping + deep links).

## Layout

- `src/components/` — Vue components (~40)
- `src/components/games/` — the ten games
- `src/assets/javascript/` — pure, store-free logic (search, rating, awards, games)
- `src/mixins/` — `gameData.js`, `favoriteTuning.js`
- `src/store/index.js` — Vuex + Firebase
- `src/utils/` — IndexedDB queues, bug reports, small helpers
- `src/test/` — ~79 Vitest files
- `aws-lambda/` — the AI endpoint, push sender and weekly newsletter (separate
  deployables, not linted). See `.claude/rules/auth-and-db-rules.md`.
- `scripts/` — db-rules generator, bug-report triage

**Performance rules (2026-09-23 speed sweep, `docs/history/ui-and-layout.md`):** anything
derived from the whole library (counts, search fields, scores, joins) goes through
`src/utils/memoByIdentity.js`, keyed on the cached Vuex getter's identity, never
rebuilt per mount; never sort a getter's array in place; never key an identity memo on an
object that is mutated in place (settings sub-objects, personalAwards — key those by JSON);
big static data (the world map, catalogs) is `markRaw`. `scripts/perf-tour.mjs` is the ruler.
TMDB answers a screen re-asks on every open (names, filmographies, recommendations,
runtimes) are kept on the device via `src/utils/deviceCache.js` — Sentry reports the
per-open fan-out as an "N+1 API Call" (Watchlist, 2026-10-08).

**Shorts (2026-09-29): one rule, one filter.** "Include short films" off means off on
every screen that summarises the library — `src/assets/javascript/shorts.js` is the rule
(runtime ≤ 40; the "Short" genre tag does NOT count, matching Home) and `withoutShorts`
the cached filter. Deliberate exceptions: Insights' calendar-gaps grid (a short still
means you watched something that day), and per-film tools (rating, Stickiness, Film Club,
award lookups). New library-wide stats go through `withoutShorts`. Tiebreaks follow
the setting too (2026-10-01). So does every overall rank (2026-12-05): the store's `rankedLibrary`
/ `overallRankByDbKey` drop shorts by the setting, so the worst film's rank equals the film count.

**Usage counts (2026-10-14).** `src/utils/usage.js` is the house module (one anonymous
ping per open, shared across Matt's apps; don't fork it). What Cinema Roll counts beyond
that lives in `src/assets/javascript/usageEvents.js`: a `screen-*` count on every route
change (the open ping's path is always `/` under hash routing) plus named actions at
their call sites. Anything that can happen offline goes through `trackWhenOnline`, or
sendBeacon silently drops it. `usageEvents.test.js` lists the hooks.

**Preference: extract pure logic into `src/assets/javascript/` and unit-test it directly**
rather than only through component mounts. That's why `searchFiltering.js`,
`entityCounts.js`, `tieBreakTournament.js`, `awardStats.js`, `storedEntry.js`,
`syncStamp.js` and the games modules exist as separate files.

## Commands

| | |
|---|---|
| `yarn serve` | dev server — **the user runs this, not you** |
| `yarn test:run` | run tests (use this to verify) |
| `yarn test:coverage` | coverage |
| `yarn lint` / `yarn lint:fix` | `eslint .` (flat config, not vue-cli-service) |
| `yarn build` / `yarn deploy` | build (Vite) / deploy to AWS S3 + CloudFront |
| `yarn preview` | serve the built `dist/` locally — how a production build gets eyeballed |
| `yarn generate-db-rules` | regenerate `database.rules.json` — never hand-edit it |
| `yarn deploy:push` / `yarn deploy:ai` | ship the push / AI Lambda, checked (`--dry` via `node scripts/deploy-lambda.mjs <name> --dry`) |
| `yarn newsletter-dry-run` | build this week's newsletter BRIEF from live data — no keys, no writes, no model call |
| `yarn newsletter-e2e` | build a REAL issue end to end (model included) against the tester account |
| `yarn fetch-bug-reports` | unresolved in-app bug reports, newest first |
| `yarn resolve-bug-report <id…>` | mark reports resolved |

### Versioning — apply real judgment

Only `yarn deploy` bumps the version (since 2026-08-15; `yarn build` builds the
current version, so check-builds are free, and a failed build rolls the bump
back — no more gap numbers). Non-interactively the bump **defaults to PATCH**.
Set it explicitly:

```
VERSION_BUMP=minor yarn deploy
```

PATCH for fixes and tweaks; MINOR for a genuine new user-facing capability (a new game, a
new section, offline support); MAJOR only for a breaking change. When in doubt, patch.

**After deploying, always tell the user the resulting version.**

**Deploying from a worktree (2026-09-29).** Bug Desk sessions run in the background and
are fenced into `.claude/worktrees/`. `yarn deploy` works from there: it links the main
checkout's `.env` / `.env.local` / `node_modules` in (`scripts/worktreeSetup.mjs` —
symlinks, so there is ONE version counter), then requires a clean, committed branch that
already contains `main`, fast-forwards the main checkout onto it, pushes main, and
builds + uploads from the worktree with the working aws binary (`scripts/deploy.mjs`).
The fence stays up while work happens; only shipping crosses it. Never copy `.env` into
a worktree — a copy forks the version number.

The version reaches the screen as the **house build stamp** (2026-08-22, a blanket
policy across all of Matt's apps): one muted line reading
`v1.96.4 · built Aug 22, 1:32 AM`, rendered in the footer — on screen everywhere — with
the version half alone in the header's corner badge. `vite.config.mjs` sets
`VUE_APP_BUILD_TIME` when the build starts (via `define`; `vue.config.js` did it before
2026-09-14), so the time is the BUILD's, never the page load's: a tab left open for a week keeps showing the build it's still running.
`src/assets/javascript/buildStamp.js` is the only formatter.

## Environment

- `VUE_APP_GOOGLE_API_KEY` — Firebase/Google
- `VUE_APP_TMDB_API_KEY` — The Movie Database
- `VUE_APP_ENABLE_APPLE_SIGNIN` — leave unset until Apple sign-in is configured
- `VUE_APP_BUILD_TIME` — not in `.env`; set by `vite.config.mjs` per build (see above)
- `FIREBASE_ADMIN_KEY_PATH` in `.env.local` (gitignored) — for the triage scripts
- `VUE_APP_PUSH_API_URL` / `VUE_APP_VAPID_PUBLIC_KEY` — push notifications
  (`aws-lambda/push-notify.js`; details in `.claude/rules/auth-and-db-rules.md`)

## Open work

- **Tightened Firebase database rules deployed 2026-08-14** (supervised). Unauthenticated
  reads are denied everywhere; the `updatedAt` index is live. The unauthenticated
  `testing-database` sandbox trick no longer works — see `.claude/rules/auth-and-db-rules.md`.
- **Delta sync is fully live (phases 2/3, 2026-08-17).** Launches normally download
  only changes since `lastSync`; full download + shadow comparison every 3 days per
  device. Watch `yarn delta-shadow-report` and the in-app error log for `[delta-shadow]`
  divergences. Details in `.claude/rules/data-writes.md` and
  `docs/history/data-and-offline.md`.
- **Places (second attempt, 2026-09-08) is live**: Wikidata filming/story locations as
  search chips, "Set In / Filmed In" on the movie page, and an Insights **Places** tab
  (favourite places, most visited, a country coverage map). No dot maps this time —
  `docs/history/geography-removed.md` explains why the first attempt was pulled and
  what this one kept. Street-level "near me" is round two, and the data is city-level.
- **The Web (2026-09-09) is live**: `/web`, the library as a zoomable, walkable
  picture of films and shared people. Rules and the layout lessons in
  `.claude/rules/detail-and-insights.md`.
- Known issues: rating a perfect 10, database sharding as the library grows.

## Testing against real data

Use the Firebase `testing-database` path (via the in-app dev-mode toggle) for anything
that mutates data. **Never use the real account for that.**


## Academy Awards data

`public/data/academy-awards.json` is the full Oscars dataset (every category, wins and
nominations), served as a static file from S3/CloudFront and cached in IndexedDB by
`initializeDB`. It replaced the `film-awards-api` service on Railway (Sep 2026); the
Best Picture list is filtered from the same file. To add a new year after the ceremony
(since 2026-10-07): `node scripts/build-oscars-year.mjs <N> --dry` to check the parse of
Wikipedia's "<N>th Academy Awards" article, then without `--dry` to resolve films and
people on TMDB and append the records to this file AND to
`~/code/film-awards-api/AcademyAwards.json` (that repo is ARCHIVED on GitHub since 2026-12-17, so the copy there is local only; unarchive it to push);
bump `ACADEMY_AWARDS_LATEST_YEAR` in `src/store/index.js` — it is part of the IndexedDB
snapshot key, which is what makes devices that cached last year's file fetch the new
one — then deploy. The `year` field is the films' year (the 98th ceremony, March 2026,
is `2025`).

## The Film Club page for Newsprinted
`aws-lambda/clubPaper.js` (tests beside it) builds one JSON Feed of what the
reader's friends did: Cinema Roll friends' new log entries (found by the
timestamp prefix of `movieLog` keys from a shallow read, so a friend's whole
library is never downloaded; a rewatch added to an old entry is missed),
their Letterboxd reviews with words, awards boards touched lately, and Movie
Log friends' logs (revision child first, body only when it moved, remembered
under `<account>/paper/club/external`). Served by the newsletter Lambda at
`/club/<FEED_TOKEN>` for `FEED_ACCOUNT` only (Matt, 2026-10-27: "Letterboxd
reviews … and awards … a lot of stuff in Cinema Roll we could bring over").
**Built ahead** (2026-12-06: built live it took 5–20 s, past Newsprinted's 12 s wait, so the feed failed for
three weeks and then landed all at once): EventBridge `cinemaroll-club-paper` (every 15 minutes,
`{"clubPaper":true}`) builds it and stores the JSON as a string at `<account>/paper/club/feed` {builtAt, body};
`/club/` serves that copy (`storedClubBody`), building live only when it is missing or over two hours old.
Awards stories (Matt, 2026-11-11, on Natalie's 1999 board): titled with the
friend's own name for their awards (`settings/personalAwardName`, "The Roses" →
"Natalie's 1999 Roses"; placeholders read "awards"), every category in the app's
order (`CATEGORIES`, a copy of `PERSONAL_AWARD_CATEGORIES`, then the year's custom
awards by `createdAt`; the test holds the copies together), the winner and an
"Also nominated" line; at most 40 title lookups a story. Movie Log friends' awards
come too: `clubReadExternal` keeps each movie's `awards` and the feed's
`awardsName`, `externalBoards` folds them per ceremony + year, and the cache
keeps `awardYears` (a summary hash per board, `y<year>-<hash>` keys); a board
whose hash moved is told, dated when noticed. First sighting (no `awardsRead` on
the cache) tells only the newest year.
**Posters and the March hold** (Matt, 2026-11-11, on Knox's 2026 Ollie's): an awards story opens on a
`posterGrid` (a `<div>` of captioned `<figure>`s, which Newsprinted sets three across): every category's winner
in the board's order (Matt, same day, on Natalie's 2003 Roses: "posters for the winners in every category … the
nominees can just be the names in the text"; it was only picture, director and acting, ≤ 6), one poster a film
with its wins listed, nominees only in the text, and Best Picture's poster is the item
`image`; `clubTitleOf` answers `{title, poster}` (TMDB w342). Movie Log boards keep `picks` (tmdbIds) beside
the hashed categories, so the posters didn't re-tell old boards. A year is held until 1 March of the next
year, midnight Eastern (`awardsReleaseAt`): a Cinema Roll board is told then, as of then (or its later touch);
a Movie Log board is cached `held` and `releaseAwardYears` tells it once on the first check after (and holds
any told before the rule).
**Told as an article** (Matt, 2026-12-06, on Natalie's 1998 Roses: "really ugly … make it into an interesting
article"): `awardsArticle` (both Cinema Roll and Movie Log boards) opens on a paragraph built from the board (who took
the top prize over whom, which film won most, how many films won), then the top prize's poster alone and large (TMDB
w500) with its nominees, then three headings (`awardGroup`: Directing and acting, Writing and craft, And the rest),
each with a poster row of its own winners (only with two or more posters: Feeds draws a lone one page-wide) and its
categories. The item carries a `summary` for the card. No model.
**One year a week** (Matt, 2026-12-13: Knox filling in old years landed a pile of awards stories in one day; "no reason
for me to get more than one year a week … all of my friends awards one year every week in a single story"): boards no
longer become stories as they are touched. Each build lists every released board (Cinema Roll: `lastUpdated` as its
sig; Movie Log: the categories hash, every board now kept whole in `awardYears`, cache flag `awardsKept`) and
`awardsQueue` puts the year of any board unlike what was told into `<account>/paper/club/awards` `waiting`
{y<year>: first seen}. The first build after Sunday 7 AM Eastern (`awardsWeek`; the slot is used even when the pool is
empty, so nothing comes midweek) takes the longest-waiting year (then most boards, `pickAwardYear`) and
`clubAwardsStory` tells every friend's board for it: "1987: the club's awards", who's in it and who's new, each
Best Picture (posters side by side), then each board under its own heading (the article's headings become h4). A
year with one board reads as before ("Knox's 1988 Ollie's: …"). Told stories are kept in the state's `stories`
(21 days). The pool's first look counted everything out there as told. A told year returns only when a board in it
changes. The March hold still applies before a board can join.
**Written by Opus** (Matt, 2026-12-20, on "2006: the club's awards": "write them as real articles … look back at their
previous awards … like when they watch stuff"): on the Sunday turn `gatherAwardsFacts` puts the year on one fact sheet
(`awardsSheet`: each board's picks, each friend's other years with their Best Pictures, people they honor again and how often
their Best Picture matches the Academy's, the Academy's year from `www.cinemaroll.org/data/academy-awards.json`, and when each
friend logged each winner, from their whole `movieLog` or Movie Log feed, read only then), `writeAwardsStory` (Opus, strict tool,
facts only, posters named from `posterChoices`) writes it, and `writtenAwardsItem` sets it with the full boards under "The full
boards". Only the scheduled build writes (`turnWeek`; a reader's live build never turns the week). Any failure tells the year the old
way (`clubAwardsStory`). `state.recent` keeps the last headlines and angles. By hand: `{"clubPaper":true,"awardsYear":2006}` writes a
year again under a new id, the pool untouched. About 10 cents a week.

## Stories from the log for Newsprinted (2026-10-28)
`aws-lambda/logPaper.js` (tests beside it) turns Matt's own log into short
written pieces, one JSON Feed at `/log/<FEED_TOKEN>` (`FEED_ACCOUNT` only; Matt:
"tons of data in there that should be fun to look at … stories get generated …
look for an angle"). Seven kinds of fact sheet, all pure and built here: `sits`
(the morning after a film is logged), `on-this-day`, `month` (the 1st),
`milestone` (round numbers of films, viewings, theater trips, hours, the year),
`unfinished` (Sundays: directors one or two features from done; filmography
entries carry only id/popularity/date/title, so popularity and a title filter
stand in for "a real feature"), `anniversary` (Mondays: a 8.5+ film turning a
round age), `numbers` (the 15th: one pattern, rotating). `writeStory` hands ONE
sheet to Opus (`claude-opus-5-5`, `tool_choice` auto + `strict` — forced choice
is a 400 on this family) with the last ten headlines and angles so it varies;
the sheet is its whole world, and every item also carries a deterministic fact
line. State at `<account>/paper/log/{state,items}`; `runLogPaper` runs from
EventBridge `cinemaroll-log-paper` (10:45 UTC, `{"logPaper":true}`), or by hand
with `{"logPaper":true,"force":true}` (every kind at once). The first morning
marks every round number already passed as history. The whole `movieLog`
(~11 MB) is read once a day for it.
**The music** (Matt, 2026-11-06): an eighth kind, `music`, for any film logged since the last run whose
soundtrack score on that viewing is 7+, once per film ever (`state.music`, keyed by film id). `enrichMusic`
adds the album from Twelve Months' `POST /soundtrack` (its Spotify key; newsletter env `SOUNDTRACK_URL` +
`SOUNDTRACK_KEY`, the key also in `~/.config/twelve-months/soundtrack-key.json`): tracks, which are already in
his Liked Songs, Deezer's rank (Spotify stopped sending popularity) and Wikipedia's lead on the soundtrack
article when one exists (`soundtrackWiki`; the only source the writer may use about how the music was made).
The writer picks two or three not-yet-liked tracks (`MUSIC_TOOL.picks`, held to the list by `musicPicks`), and
the item ends with "Try these" track links and "Open <album> on Spotify" (a Spotify search if not found).
When the album isn't on Spotify at all (Kill Bill: Vol. 1, 2026-11-07: licensing; Deezer lacks it too), the lookup
loosens in rounds (main title before the colon, Vol./Volume alike, the composer's albums, any album naming the film
and saying soundtrack) and last answers with the most-followed listener's playlist rebuilding the soundtrack
(`sound.playlist`); the sheet says `aListenersPlaylist` and the item links "Open <playlist> on Spotify". Its tracks
come only if Spotify lets Matt's token read the playlist (the app token can't), so picks may be empty.
**Never "not on Spotify"** (Matt, 2026-11-15: the stories said they couldn't find it and the link went right to
it): the matcher had missed Lost Highway (an album named just the film, by Various Artists) and Club Kid ("Music From
& Inspired by the Film"), both now taken in Twelve Months' `albumScore`. A miss or a failed lookup is only
`noAlbumMatched`; the writer never says the soundtrack is missing, a playlist is "a listener's playlist" plus a
Spotify search link, and no playlist means a plain "Find the soundtrack on Spotify" search.
**Shorts** (Matt, 2026-11-08: "brings your log to 1,600 viewings" counted his short films): the morning run reads
`settings/includeShorts` and, unless it is explicitly on, drops shorts from the log before anything counts (`logAsSet`,
the app's rule: 40 minutes or under, unknown runtime kept; the archive top-up gets the same log). `forgetUnreached`
drops milestones the count no longer reaches, so a round number runs again when it is truly crossed.
A milestone story's id names the viewing that crossed the line (`log-milestone-<key>-<film>-<day>`), so a rerun
isn't swallowed by Newsprinted's never-twice ids (2026-11-09: the pre-fix 1,500 films / 1,600 viewings / 400 this
year stories, written that morning before the fix, had been held by Newsprinted's pacing and let out after it).
The newsletter profile and the people list (`buildNewsletterProfile` / `buildPeopleList`) take `includeShorts`
too, so the library count and the three-films rule leave shorts out unless the setting is on.
**Actor counts** (Matt, 2026-11-16: a story had Edward Norton at 12 while the app showed 13): a `sits` sheet counts an actor's films over the whole cast (not the top 12 billed), by TMDB person id when both have one, and a rewatch counts its film once (`filmsWith`).
By hand: `{"logPaper":true,"musicFor":<tmdb id>}` writes just that film's music story now, under a fresh id so Newsprinted shows it again. Adding to Liked Songs from the story would need `user-library-modify` in Twelve Months and a reconnect.

## From the archive for Newsprinted (2026-10-28)
`aws-lambda/archivePaper.js` (tests beside it): critics' reviews of films Matt rated 8.5+
that are five years old or more, one story per review, served at `/archive/<FEED_TOKEN>`
("From the archive"; Matt: "contemporaneous reviews … pop up as sort of archive entries",
"a large pool of possibilities … like a newspaper would be publishing them"). The pool sits
at `<account>/paper/archive/items` (150 newest) and is topped up by the same morning run as
the log stories (one read of `movieLog`; `{"logPaper":true,"archiveOnly":true}` runs only
the archive). The reviews themselves are the movie page's (`criticReviews.js`, table
`cinemaroll-film-reviews`, owned by the AI Lambda), so the newsletter Lambda invokes
`cinemaroll-ai` with `{archiveReviews: {tmdbIds, lookups}}` (its role may invoke it).
`ARCHIVE_LOOKUPS` on the newsletter Lambda (default 0, at most 10) is how many films
without reviews it looks up each morning, anniversaries this week first: ~20 cents each,
so it is Matt's call. Newsprinted holds the pool and lets out a few a day (its "Pace").

## Ask Claude for a list (2026-12-21; made on the server since 2026-12-22)
A quiet "Ask Claude for a list" link under Home's search box, only while search is open (Matt: "pretty
subtle … but when I want it, that's where I'll want it"), takes the typed words to `/ask-list`
(`AskList.vue`). **The list is made on the server** (Matt, 2026-12-22: "I want to be able to close my
phone … and then have it still make my list"): `POST /list-start` takes the ask plus ONE gzipped copy
of the library's rows (`libraryRows` → `cleanRows`, ~1.5 MB for 1,578 films), the AI Lambda keeps it
beside the job and runs every Opus turn itself (`makeList`, `aws-lambda/askList.js`), answering
`search_my_films` with `src/assets/javascript/askListSearch.js` — the SAME search code, its CommonJS twin
generated by `scripts/sync-lambda-twins.mjs`. When done it Event-invokes the push Lambda
(`{ listReady }`, wording `listReadyNotice` in pushCadence.js); a tap opens `#/ask-list?job=<id>`. The
screen polls `POST /list-job` while open, says you can leave, and keeps the last five lists in
localStorage (`utils/askListJobs.js`). **Change this list** (2026-12-22): a box under a finished
list sends the change to `/list-start` with `from` (the job it builds on); the new job's FIRST message
carries the earlier asks and the list (`firstAsk`, `changePlan` in askList.js), and reuses that job's
library copy when the phone's `rowsSig` matches and it is under 23 hours old (else 409 `needRows` and
the phone uploads). The old list stays in the recent lists. `/list-ask` (one turn, phone runs the searches) stays only for
apps still open on the old version. Infra details in `.claude/rules/auth-and-db-rules.md`.
"Get a link to share" is a separate tap: `POST /list-share` saves only what the page shows under a
random id in DynamoDB (`list#<id>` in the reviews table). The link is a PLAIN address,
`www.cinemaroll.org/list/<id>` (2026-12-22, so Messages and Slack can preview it — the part after `#`
never reaches a preview fetcher): CloudFront's `/list/*` behavior sends it to the AI API's
`GET /list/{id}`, which answers `previewPage` (og tags: title, first five films, top poster) and
`location.replace`s a person to `#/list/<id>` (`SharedList.vue`, public, no sign-in, no database read,
reads `GET /shared-list/<id>`). Preview fetchers (`isPreviewBot`; iMessage calls itself
facebookexternalhit/Twitterbot) get no redirect. Old `#/list/<id>` links work as before.
**Long lists, honesty, and how to test it (2026-12-26;** Matt's "all the movies I watched in 2026 that I had never
watched before" failed, then came back as a title over no films; "I didn't know what limitations there were").
`finish_list` (jobs only, `JOB_FINISH_TOOL`) has `allFrom` + `allCount`: the list is the top N, or all (0), of a
named search ("s1", "s2"…, `answerNamed`), filled in by the server (`resolveAll`, 500 films at most; Claude names 100
by hand at most). `caveat` is Claude telling him what was beyond it; the page shows it, and "the first 500 of N"
(`list.matched`). **The search tool is NOT strict**: a strict tool's fields must be written in schema order, so a
search that began with `tag` could not add the watched dates before it, and nine searches went on the tag alone
(`cleanSearch` checks the words instead). Searches page (`offset`, 100 rows), `firstWatch` holds dates to the first
viewing, and "never seen before" means his "New to me" tag. Every job keeps `trace` (each search and its count).
**`npx vite-node scripts/ask-list-try.mjs "<ask>"`** puts a real ask to the deployed Lambda as the tester over
Matt's real library and prints the trace and the list: use it for any change here (`--rows` prints the upload's size).
**Ask it anything (same day, 1.174.0;** Matt: "I really want to be able to just ask it anything about my entire
database"). Rows also carry each viewing's own score and category scores (`cat`), budget, `setIn` / `filmedIn`,
story years and `awards` (`filmAwards` in askList.js: Oscars from the academy file, his own from
`collectAwardEntries`, Globes/BAFTA/Cannes/Venice from otherAwards; ~1.7 MB gzipped for 1,585 films). A job's Claude
has `search_my_films` with those filters (`scoreOn`, `award*`, `setIn`, `rescored`…), `count_my_films` (groups of
films or viewings, measured: `allGroups` / `countFilms`), `film_details`, and a finish that can be a plain `answer`,
a `table` filled in from a named count (`tableFrom` "c2", `tableFrom()` in askList.js), films, or all three; the
page and the shared page draw each. `libraryOverview.has` says what a copy carries, so an app still open on an
older version gets an honest "I can't see awards". A new kind of data: add it in `libraryRows`, `cleanRows`,
a filter in `filterRows` + `cleanSearch`'s field lists, the tool's schema, and say it in `has`.
**Its own film knowledge (1.175.0, same day;** Matt on "movies with a twist ending": "go ahead and build that. This
seems fun"). `all_my_titles` gives every film that fits the filters as a line "id|title|year|score" (`titleLines`,
~20k tokens for the whole library); Claude picks the ones it is confident about, finish's `order` has the server sort
them by his score (`sortPicked`), and `fromKnowledge` marks the list `judged`: the page and the shared page say
"Claude chose these from what it knows about the films". Records first, knowledge when no field can answer; it never
adds a film he hasn't rated (ids not in the rows are dropped, as ever).
The old `/share/<account>/<key>` page (ShareDBResults, `sharedDBSearches`) was removed 2026-12-21: Matt
"never really liked" it, and its links carried the email-derived account key. Old `sharedDBSearches`
data still sits in some friends' accounts, left alone. Voice (Matt's Apps) is later.

## Links in from other sites (2026-12-17)
`public/developers.html` (www.cinemaroll.org/developers.html) is the public promise: `#/log/<tmdbId>`,
`#/log/imdb/<tt…>`, `#/film/<tmdbId>`, `#/film/imdb/<tt…>` (`LinkIn.vue`, `utils/linkIn.js`), plus the
screens and `?tab=` values it lists. Renaming any of those routes or tab keys breaks other people's
links: keep a redirect. A link never saves anything (it opens the Rate screen). A signed-out visitor's
destination is kept in sessionStorage for 30 minutes and `completeLogin` goes there (`takeReturn`).
