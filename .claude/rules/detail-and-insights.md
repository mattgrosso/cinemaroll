---
paths:
  - "src/components/MovieDetail.vue"
  - "src/components/Insights.vue"
  - "src/components/Favorite*.vue"
  - "src/components/DeepStats.vue"
  - "src/assets/javascript/deepStats.js"
  - "src/assets/javascript/decadeChampionship.js"
  - "src/utils/personLookup.js"
  - "src/components/StickinessInline.vue"
  - "src/mixins/favoriteTuning.js"
  - "src/services/**"
  - "src/components/RatingCurvePlayback.vue"
  - "src/assets/javascript/ratingCurvePlayback.js"
  - "src/components/FilmClubScreen.vue"
  - "src/assets/javascript/clubTitleSearch.js"
  - "src/components/RatingFingerprint.vue"
  - "src/assets/javascript/ratingFingerprint.js"
---

# MovieDetail, Insights & Favorites rules

Full narrative: `docs/history/ui-and-layout.md`, `docs/history/search-and-home.md`.

## MovieDetail

- **The fingerprint (2026-11-29, Matt: "each of the categories, kind of like a fingerprint
  for that movie").** `RatingFingerprint.vue` sits under the viewings panel, open by default,
  and takes ONLY the library entry: Matt said the movie page is "for now", so keep it
  self-contained enough to move. The print is the DIFFERENCE from your norm, never the raw
  scores (the July radar of raw scores drew every good film as the same octagon and was
  pulled). `ratingFingerprint.js`: norms = mean/sd per criterion over each film's latest
  rating (Letterboxd imports excluded, shorts per the setting), memoized on the library
  array; ridges Love-outermost, thickness = weight, bulge = z (clamped ±2), bright above
  the norm, slate below; `pull` = weight × diff ÷ 10 (Stickiness's 0–5 scale halves it, as
  in the score). Tap = plain-words rows; rewatches switch by date; "Closest fingerprints"
  = four nearest by weight-scaled z distance. **The shape means something (report
  2026-11-29: "the squiggles seem just totally arbitrary"):** each criterion owns a compass
  point (`criterionAngle`, Love at the top, clockwise) and a colour (`FINGERPRINT_CRITERIA`,
  each ≥3:1 on the panel even faded to 60%); the print leans toward slices rated above the
  norm and dents at those below (`leanAt`), each ridge breaks in its own slice, and a dot
  outside the print marks each slice. The rows carry the same dot as the legend. Never
  bring back a decorative wobble. Tests: `fingerprintMath.test.js`,
  `RatingFingerprintCard.test.js` (named apart: the disk is case-insensitive).

- **Box office from Box Office Archive (2026-10-14).** The Box office tile reads the
  film's domestic run from Matt's own archive (`src/utils/boxOfficeArchiveRequest.js`:
  TMDB id → `lookup/tmdb/<id>.json` → `movies/<id>.json`, device-cached a month, own
  10s timeout, never throws; pure helpers and the summary wording in
  `src/assets/javascript/boxOfficeArchive.js`). TMDB's budget/revenue stay as the
  fallback and the Budget line. (Each viewing line used to get "#1 the weekend of …"
  from `calendar/<year>.json`; removed 2026-11-11, see the end of this file.)
  `HISTORY_ORIGIN` (`boxOfficeHistory.js`) is boxofficehistory.com; change it in one place. **Money words and methods are shared with the archive (same day):**
  `inflation.js` reads the bundled `inflation.json`; a gross goes by average ticket
  price (`adjustGross`), a budget by CPI (`adjustForInflation`), and every screen says
  `WORDING.inBaseYear` / `WORDING.asReported` ("In 2025 dollars" / "As reported"),
  never "today's dollars" or "as released". Captions name the method.

- **The 2026-10-06 pass (Matt, scrolling the page out loud: "I'm not finding that the
  information that I want is readily available at my fingertips first")**: the order is
  now hero → facts strip → **credits band** (`.credits-band`: "Directed by <names>" in
  the facts' size, then the cast as a `NameRow` — as many WHOLE names as fit on two
  lines, "+N more" opens the rest in place, a labelled **Web** button of its own far
  from any chevron) → the three action tiles → the **you** band as one conversation
  (your viewing lines a notch louder, the club as ONE compact wrapping line —
  `FriendsWhoSaw compact` — then Letterboxd | **Critics** as a pair of tiles; the
  Critics tile holds the CinemaScore card) → **The film** tiles (Genres, Awards,
  Keywords, **Tags** — moved down beside Keywords — Box office, Places, Studios) →
  **The crew** rows (Writers, Composer, **Visuals** — was "Cinematography", too long a
  label — Editors, Producers; directors and cast are gone from here) → Best since →
  Artwork. Every crew row's closed summary is a `NameRow` in `DetailSection`'s
  `summary` slot, so each name and its count is tappable without opening the row.
  `NameRow` measures which chips wrapped past the shown line(s) (`offsetTop`) and shows
  the count — never part of a name; jsdom reports 0 for every offset, so tests fake them.
  **Open tiles stay put**: `DetailSection--tile.open` is `display: contents`, its header
  keeps its grid cell (outlined in the tone colour) and its body spans the full width on
  the line below; `.detail-tiles` flows `dense` so the neighbour backfills. The header is
  a `div[role=button]` (a NameRow's buttons may sit inside it), toggled by click, Enter
  or Space. The old Cast body heading showed because its `h4` carried `d-flex`
  (`!important` beat the `:deep` hide) — the body is gone with the row.

**MovieDetail fetches the club itself (2026-11-07).** The Club panel is gated on
`clubFriends.length`, so `FriendsWhoSaw` only mounts once a friend's rating is already
in memory and its own `ensureClubData` can't bring a NEW one in. A friend-log push
opened the film with a profile copy older than the log: no panel, no fetch, score only
after leaving and coming back. The page watches `clubFetchKey` (film id + user key +
roster, immediate) and dispatches `ensureClubData` with `FRIEND_PROFILE_MAX_AGE_MS`.
Never make the page's only club fetch live inside something gated on club data.
`MovieDetailClubFetch.test.js` guards it. Friends on end-of-day sharing still show
only after their evening copy is written.

- **The 2026-09-30 redesign (Matt: "The movie detail page has gotten away from us.
  There's too much info for the current design.")**: hero, then a 2×2 **facts strip**
  (your score with rank — still the three-way `ToggleableRating` — the Letterboxd crowd's
  rating, year, runtime), the action row, then three bands: **you** (Ratings accordion +
  Best since, Letterboxd review, Tags, club friends), **The film** (Genres, Awards,
  Keywords, Box office, Places, Studios) and **The people** (Directors, Writers, Cast,
  Composer, Cinematography, Editors, Producers), then Artwork. Every band row is a
  `DetailSection`: closed, it is its label and a ONE-LINE SUMMARY (`listSummary`,
  `awardsSummary`, `boxOfficeSummary`, `placesSummary`, `letterboxdSummary`); open, the
  original list body. **Nothing is open by default** (Matt, second pass), and **nothing is
  remembered** (2026-10-01): every row starts closed on every film and folds again on
  a route change (MovieDetail is reused film to film). The first version kept each
  choice in `localStorage` (`cinemaRoll.movieDetail.open.<id>`) shared across films,
  so the last row you opened came up open everywhere — "not always the same panel".
  `DetailSection` deletes those old keys on load. Second
  pass, same night: the facts strip is THREE across (year, runtime, your score — the
  Letterboxd crowd tile was "too prominent" and lives as the Letterboxd row's summary
  when there is no review), the three actions are tiles in the same style, the Ratings
  accordion is dark, and **Best since is one sentence, no label**: "The best movie
  released since <film>, 6 weeks prior." (`bestSinceSpan`; third wording, 2026-09-30 —
  a "Best in 6 weeks" label above it was dropped the same day — a middle try, "Nothing released in the 6 weeks before it rates
  higher. Last one that did: <film>.", read backwards). The orphan poster confused people, and a first sentence
  ("The highest you've rated anything released since <film>, N earlier") buried the
  span at the end and was still unclear (report, 2026-09-30). `lastHigherRatedMovie` is
  by RELEASE date and strictly higher, so a tie doesn't end the run (never say
  "beats"). The score tile has no "your score" label (2026-09-30): `ToggleableRating`'s
  `stacked` prop puts the rank / "(normalized rating)" on a second line under the
  number, with an empty line of the same height under the stars (and for an unranked
  film) so nothing jumps while tapping. The details popup doesn't pass `stacked`. Band titles are white sentence-case headings so they can't be mistaken for
  row labels, and `.movie-content` has 120px of bottom padding so the Artwork row clears
  the bug button. `getCrewMember(job, 'strict')` — the flag is the STRING 'strict', not
  `true`; `true` gave the Directors summary 26 assistant directors. Bodies are `v-show`, so
  the old headings and classes stay in the DOM (hidden by `:deep` CSS; Places keeps its
  `h4.sub` sub-labels) — tests still find `.box-office`, `.production-countries h4` and
  friends, and mount with a pass-through `DetailSection` stub. The page went from four
  phone screens to two. Country of Origin / Set In / Filmed In now share the Places row;
  the naming rule below still holds.
- **The film band is TILES (2026-10-04, report: "I find myself wishing that the people
  section was higher up ... maybe the film categories need a different visual
  treatment so that they can be a little tighter").** Genres, Awards, Keywords, Box
  office, Places, Studios sit in a two-across `.detail-tiles` grid (`DetailSection`'s
  `tile` prop: label + chevron on one line, the summary under it); an open tile spans
  the full width (`grid-column: 1 / -1`) with the same body as before. The You and
  The people bands stay rows. Fallback Matt was offered if it feels cramped: genres as
  plain chips, the rest back to rows.
- **The You band is one panel plus tiles (2026-10-04, report: "the section about me
  is a bit messy and needs to be cleaned up and tightened up").** `.you-panel` holds
  a thin line per viewing (how/when left, score + chevron right; tap for the criteria
  table and Edit/Delete — still Bootstrap collapse, buttons start `collapsed`) and Best
  since as its last line with a 20×30 thumb. No RATINGS label — the band title names
  it. Club pills follow under a small "Club" label (`FriendsWhoSaw`'s `label` prop),
  no divider. Letterboxd and Tags are `tile`s in their own `.detail-tiles` grid, so a
  test looking for the film band's grid must pick the one holding `#genres`.
  **Second pass, same night** ("best movie released since needs a whole new home ...
  get rid of the title that literally says the word you ... we're stuck with this like
  pill with name and stars"): the You band has NO title — the panel sits straight under
  the action tiles. The club is lines inside `.you-panel`, after the viewings:
  `FriendsWhoSaw` renders a thin "Club" divider then `.friend-row`s, name left, stars
  right, with a hidden chevron so the stars line up under your score. The panel shows
  when there are viewings OR club ratings (`clubFriends`). Best since is a folded
  `#best-since` tile after Letterboxd and Tags, summary "E.T., 6 years"
  (`bestSinceSummary`), the sentence and a 40×60 poster inside.
  **Third pass, same night** ("I don't like the asymmetry. Let's move the best since
  message lower"): alone on a line under Letterboxd and Tags it looked lopsided, so
  `#best-since` is now a plain (non-tile) row in `.detail-band--last`, just above
  Artwork; the You band's grid is Letterboxd + Tags only. Any `.detail-tiles` grid
  stretches an odd last tile to full width (`:last-child:nth-child(odd)`), so no grid
  ends on a gap. Offered alternative if the foot of the page is too far: a row right
  under the film tiles.
- **Critics row (2026-10-06, report: "contemporary reviews ... Ebert or Pauline Kael ...
  a brief summary and then a link to the full article").** A plain row (`#critics`) under
  the film tiles, looked up only when OPENED (`DetailSection` emits `toggle`), because a
  film's first lookup is a web search. `src/utils/criticReviewsRequest.js` polls the AI
  endpoint's `/reviews` every 5s (the per-person 20/min limit is shared with the other
  routes); wording in `src/assets/javascript/criticReviews.js`; the choosing in
  `aws-lambda/criticReviews.js`. Each review does one of three jobs — When it came out
  (≤2), Looking back (≤1), Against the grain (≤1) — and every link must have been in the
  search results AND on `TRUSTED_OUTLETS`. The NYT, New Yorker, Guardian and LA Times
  block Anthropic's crawler, so they never appear in results: Kael and Crowther rarely
  show up; Ebert (all free on rogerebert.com) nearly always does. An answer for a
  previous film is dropped (MovieDetail is reused film to film).
- **Old section order** (pre-redesign, for reading old history): Genres → Awards → Cast →
  Keywords → Box Office → Country of Origin → Set In → Filmed In → Tags. "Country of Origin" is TMDB's production countries; it was
  headed "Made In" until 2026-09-08, when Matt couldn't tell it from Filmed In. Don't
  rename it back to anything that sounds like a place the cameras went. Set In / Filmed In are plain text from `movie.locations`
  (`places.js`); tapping a place runs a Cinema Roll search via a `place` chip (Matt,
  2026-09-08: "tapping Paris just does a search"), never a map app. No map on the page.
- **It is a pure local lookup — no live TMDB fetch on view.** That's deliberate. Optional
  data (box office, production countries) is `v-if`-guarded so older library entries just
  don't render the section, and a Settings-panel backfill catches them up.
- **Writing credits match `WRITER_JOBS` (`personRoleGroups.js`), never the word
  "Writer".** TMDB has no single writing job: 754 of 1,368 movies carry
  "Screenplay" / "Story" / "Novel" and no plain "Writer" at all, so the old
  substring match hid the Writers section on more than half the library (The
  Pelican Brief, report -P1wcbGwHZCGW4YBOtRV, 2026-09-20). The match is by
  EXACT title — `storedEntry.js` keeps crew by substring, so "Sound Story
  Editor" reaches storage and must not read as writing — and the `writers`
  computed dedupes by name, because a novelist who also adapted their own book
  holds two credits and is one writer.
- TMDB's `0` means "not available" and is indistinguishable from a genuinely free
  production — treat `0` and `undefined` identically as unknown.
- **Every awards list on the page reads in the awards page's order** (report,
  2026-10-16: "best picture is always at the top"). Oscars by `sortByAcademyCategoryOrder`;
  your own by `categoriesForYear` within each year (newest year first) — never
  `Object.keys`, which is Firebase's alphabetical order and put Best Actor first;
  friends' (`friendAwardsForMovie`) and the other ceremonies (`findOtherAwardsForMovie`,
  ceremonies in `OTHER_CEREMONIES` tab order) by `houseCategoryRank`.
- **A personal-award win names the winner only** (report, 2026-10-25: The Great Escape
  credited Attenborough with Garner's Supporting Actor). Other nominees from the same
  film in that category lost; they go under Nominated, matched by name as
  `awardsShare.js` does. `MovieDetailAwards.test.js`.
- Awards content scrolls internally (`.awards-body`, `max-height: 150px`), matching the
  `.long-list` treatment on Cast/Genres/Directors. Don't collapse it behind a toggle.
- `formatTimeDifference`'s months branch runs to 730 days, so `'1 year'` is effectively
  unreachable (400 days returns `'13 months'`). Characterized by test, not a bug to fix
  blind.

- **Choose Alternate Poster offers every poster (2026-11-28, report: the original
  "Raiders" one-word poster for Raiders of the Lost Ark was never offered).** It used to
  show the six most-voted posters (and filtered by COUNTRY code against a language).
  `posterOptions.js` (`orderPosterOptions`, tested) keeps them all: the reader's
  language (`iso_639_1`) and text-free posters first by votes, then the rest by votes.
  The grid shows 6, then 18 more each time a 1px marker under it comes within 800px of
  the screen (IntersectionObserver, re-observed after every page), w185 images with
  `loading="lazy"`. **It grows with the page, no inner scroll box** (report 2026-12-04: the
  old "Show more" inside a 26rem box "awkwardly stacked" them). Each tile's 2:3
  `aspect-ratio` sets its size and the img is absolutely laid over it, so a row has its
  full height before the picture loads. Backdrops still take the top six.

## Letterboxd

**Data in (2026-09-29): the feed and the film page, nothing else.** Matt: "Can we get my
reviews? ... I would like to get user data, but I don't want to get in trouble. But I
don't mind if it just fails at some point." The official API is partner-only (the stub in
`services/LetterboxdService.js` never got keys). What works, all allowed by their
robots.txt and fetched with an identifying User-Agent and a pause between requests:

- **`letterboxd.com/<username>/rss/`** — the member's last ~50 diary entries WITH review
  text, star rating, watched date, rewatch flag and TMDB id. The newsletter Lambda
  (`aws-lambda/letterboxd.js`, pure parsing in `letterboxdSync.js`) reads it every six
  hours (EventBridge `cinemaroll-letterboxd-reviews`) into
  `<topKey>/letterboxd/reviews/<tmdbId>/<reviewId>`, plus `<topKey>/letterboxd/sync`.
- **`letterboxd.com/tmdb/<id>/`** redirects to the film page, whose JSON-LD carries the
  weighted average and rating count, and whose header the fan count. Cached for everyone
  in the global `letterboxdFilms/<tmdbId>` (read: any signed-in user; write: Admin only)
  for 30 days; a failure waits a week. Daily backfill (`cinemaroll-letterboxd-films`,
  cap 180 films/run, reads each connected `movieLog` once), plus `POST /letterboxd/film`
  on demand from MovieDetail. An unknown TMDB id answers **200 at the /tmdb/ URL with no
  redirect** — the final URL, not the status, says whether the film exists.
- **Out of reach:** watch/list/like counts, the ratings histogram, the member's own
  `/films/reviews/` pages — all behind Cloudflare's JS challenge. Don't add a headless
  browser for them.

**Friends' written reviews (2026-11-17, report: "is there any way to get their actual
written reviews").** Friends' `letterboxd/` branches are private, so the sweep
(`syncFriends` in `aws-lambda/letterboxd.js`, pure half in `letterboxdSync.js`) copies
their PUBLIC feeds into the reader's own `<topKey>/letterboxd/friends/<friendKey>`
(`{ username, source, syncedAt, error?, reviews }`, words only — no stars, no publish
time, for the end-of-day sharers) — database rules unchanged. Whose feed: a mutual
Cinema Roll friend's own `settings/letterboxdUsername` (`source: 'account'`; the first
sighting also copies their synced CSV history, once), unless the reader typed one on the
friend's page (`settings/friendLetterboxd/<friendKey>`, `'typed'`) — the only way for a
Movie Log friend. Every account, every six hours; a feed is fetched once per sweep
(`feeds` map, shared with the member's own sync); `POST /letterboxd/friends` runs it now
after a save on `FriendComparison`. The client loads the node once per session
(`ensureFriendLetterboxd`, snapshot `friendLetterboxd`); `clubLinesFor`
(`friendReviews.js`) gives the movie page's club lines a "Review" toggle and adds friends
who only reviewed it. Reach: the feed's last ~50 diary entries, so reviews arrive from
linking on; older ones are behind the bot wall (above).

The sweep stops after three consecutive failures and never retries hot. The history
older than the feed arrives through Letterboxd's own CSV export (Settings → Import &
Export → reviews.csv), parsed and matched by title+year in `letterboxdFormat.js` and
imported from the Settings panel — the CSV has no TMDB id, so a title Cinema Roll spells
differently lands in the "not imported" list rather than on the wrong film. The two
sources can describe one viewing twice; `reviewsFromNode` collapses same-date-same-text
pairs, preferring the feed's copy (it has the URL).

**The whole history as films (2026-11-14, report: "It'll be cool if a new user could import
their letterbox data").** `LetterboxdImport.vue` is one panel shown in three places: the
brand-new-account welcome, Settings → Letterboxd ("Import your Letterboxd history"), and
Home's `letterboxdImport` notice card (after `reconcile` in `NOTICE_ORDER`) while a run
goes or films wait for a match. It takes the export zip as it comes (`utils/zipReader.js`,
the browser's own `DecompressionStream`, no library; a lone diary/ratings/reviews CSV works
too). Pure deciding in `letterboxdImport.js`: diary rows are viewings, ratings.csv adds films
never diaried (one viewing on the rating day) and fills unrated diary entries. **Stars become
the score, Matt's call:** every 0–10 criterion (Love included, stored 0–10) is the stars
doubled and Stickiness the stars, so the score is exactly 2× stars and the ranking matches
Letterboxd; no stars anywhere → the middle (5s), `letterboxdUnrated`. Every imported viewing
carries `importedFrom: 'letterboxd'` (+ `letterboxdStars`); the film page shows "Rate it
properly" for the newest one, and saving an edit in RateMovie drops the marks
(`withoutImportMarks`). Matching: the library's own title index first (no TMDB call), else
TMDB search; **sure only when title (or original title) AND year agree**, else the film goes
to "Find the match" with a suggestion (Yes / Search / Skip), never onto a guessed film. One
details call per film (`append_to_response=credits,keywords`), shaped by AddRating's
`shapeTmdbDataIntoMovie`. The runner (`utils/letterboxdImportRun.js`, state in
`letterboxdImportState.js` so Home doesn't load it) is module-level so leaving a screen
doesn't stop it, writes 20 films a batch through `updateDatabaseEntriesNow` (stamped) and only then
`setMovieLogEntries` (a batch the server refused must not look already-imported to the resume), saves outcomes on the device after each landed batch,
and re-checks the library at write time (`planImportBatch`), so a resumed run never makes a
second entry. Films already in the library only gain viewings on days they don't have. The
reviews.csv in the zip goes through the reviews import above afterwards.

MovieDetail's Letterboxd section (`.letterboxd-section`, after Ratings) is the public
line ("★ 4.32 · 1.3M ratings · 61K fans", linked) and ONE toggle, "Show your review(s)",
whose pane is dates (linking to the entry) and review text, `white-space: pre-line`.
**Never my own stars** (Matt: "my star rating from Letterboxd will always match my Cinema
Roll rating") and never the watched date outside the pane — it sits under Ratings
already. Both load after the page renders and the page never waits on them
(`loadLetterboxdExtras`; `utils/letterboxdData.js` resolves to something renderable on
every failure).

**Everywhere my numbers meet the crowd's (2026-09-29, "anywhere where we're looking at
my numbers, comparing them to the Letterboxd numbers seems like a worthwhile thing to
do").** The store loads the shared film cache and my synced diary once per session on
demand (`ensureLetterboxdData`; `state.letterboxdFilms` / `state.letterboxdReviews`,
null until loaded — every reader `v-if`s on that). All maths in
`letterboxdCompare.js` (pure, tested), and always by RANK within the films both sides
rated: a 0–10 weighted score and a 0.5–5 star average can't be subtracted.

- Activity tab, ratings half: `CrowdSection` (You vs Letterboxd) — rank correlation with a word for
  it (`agreementLabel`), then the widest gaps each way in percentile points.
- Year in Review: You vs the Crowd — the year's films, hottest take / the crowd's pick /
  you both loved (`yearVsCrowd`).
- Film Club: Running with the crowd (per member, from published `ratings` maps; a
  shelf-only sharer has no row) and Club vs the crowd (`clubVsCrowd`).
- Watchlist: "Give these another shot" takes the Letterboxd rating (doubled onto 0–10)
  over TMDB's when the film has one, and the row says which (`anotherShotCandidates`'s
  `crowdFor`).
- Higher or Lower: a second start button plays on the crowd's ratings; own best-streak
  key `higherLowerLetterboxdBestStreak`.
- Home: sort "Letterboxd Rating" (`_crowd` on each decorated entry, unknowns sink both
  ways), chips Crowd Loves / You Disagree / Cult Films, my review text in the plain search
  (three characters up), and Not on Letterboxd + the logged-on icons read the synced
  diary first — the CORS-proxy scraper (`LetterboxdScrapingService`) is only the fallback.
- **The proxy scraper is Home-only (2026-10-09, Sentry "No working proxy found").**
  MovieDetail and the search card's "On Letterboxd" read the synced diary alone (a
  manual override still wins); the scraper ran on every film opened and the free proxies
  were all failing. Where it remains (Home's Not on Letterboxd fallback), a failure is
  remembered for a day (`letterboxd_user_<name>_failedAt`), logged with `console.warn`
  (a `console.error` is a Sentry event), and returns `null` — never the old made-up
  films, which used to be cached for a day as the member's own.
- Newsletter: the crowd rating beside the critics' on every pick and the feature, and the
  reader's own past review of the feature film handed to the model as the one quotation
  it may use.

Not done, on purpose: "most popular on Letterboxd this week" — `/*/popular/this/*` is
disallowed in their robots.txt.

Username-only, no OAuth — setting the username *is* the login. The
`letterboxdUsername`/`letterboxdConnected` computeds need **setters**, or `v-model` writes
are silent no-ops (this dropped new users' typed usernames).

`LetterboxdUrlService.generateUrls` passes `date` and `rating` to the deep link:

- **`date` is the date the movie was actually watched** (`mostRecentRating(result)?.date`),
  not today — a rewatch logs the viewing being logged. Falls back to today only when
  there's no usable date.
- Use `toLocalISODate`, **never `toISOString()`** — that's UTC and reports the previous
  day for an evening viewing in a western timezone.
- `rating` is the normalized 0–10 score halved to 0.5–5 stars; 0/missing omits the param.

**The tile has three states (2026-10-10, report: a rewatch already in the diary could
only open the film page).** `letterboxdTileState` (`letterboxdFormat.js`, tested):
"Log it" when the film isn't in the synced diary; **"Log again"** (orange) when the
newest Cinema Roll viewing's local day is later than the newest diary `watchedDate` —
it opens the same log deep link; otherwise "On Letterboxd" opens the film page. For what dates can't see (manual
overrides, a second viewing the same day) the Letterboxd tile further down holds a
full-width `.letterboxd-relog` "Log another viewing on Letterboxd" button (`canRelog`;
the tile shows for it alone, summary "In your diary"). Until 2026-11-15 it was a small
"Log again" link under the action tiles; Matt: "I don't know what it's for and it looks
bad" — it fell onto a grid row of its own. Never put it back in `.details-actions`. The diary syncs every six hours, so a fresh
log can still read "Log again" until then.

**Letterboxd keeps a film's existing stars on a re-log (2026-10-11 report).** The log
link carries the new stars (`rating=`), and a first log takes them, but on a film that
already has stars Letterboxd's log screen shows the old ones. Both "Log again" paths go
through `relogOnLetterboxd(from)`, and the card shows where the tap was (under the
tiles, or inside the Letterboxd tile for `'section'`): when `relogStarsChange` (`letterboxdFormat.js`) finds the
new stars differ from the newest rated diary entry, a `.letterboxd-stars-card` under the
tiles says "New rating ★★★½ — Letterboxd keeps your old ★★★" with Open Letterboxd /
Cancel; when they match or the diary has no stars, the log screen opens at once.

## Insights

**One question per tab (2026-09-29 regroup, "what distinguishes between regular stats
and deep stats?" — nothing did).** Deep Stats is no longer a page; `/stats` redirects to
`/insights?tab=eras`. Six tabs, **one row of six** on phones (2026-10-27; two rows of
three below 370px). They were two rows of three until the Awards tab made the cost plain:
"way too much content before I even get to the awards". 12px bold Roboto Condensed puts
"Overview" at 44px against ~54px a tab on a 375px iPhone; re-measure before lengthening a label.

- **Overview** — headline numbers and fun facts, no link cards. The six-card directory
  went 2026-10-24: Game Stats lives only on the Games hub, The Web is a link card heading
  the **People** tab, and Year in Review and Library Poster are `SettingsSection` link
  rows under the Newsletter (back falls to Home). Awards tried a rainbow chip (pulled:
  "there's no room for new colors" — never solve a destination with another chip), then
  a card on Overview ("still an extra click"), then got a tab.
- **Awards** (2026-10-25, in Ratings' old slot and blue) — `PersonalAwardsScreen`
  rendered in place, no BackLink of its own. Its year and ceremony ride in the address
  (`/insights?tab=awards&year=1997&ceremony=oscars`); `/awards` is a router redirect
  that keeps them, so every old link (MovieDetail's award rows, Home's "a year is
  ready" card via the modal) lands on the tab. Only the Awards tab writes the address:
  `setTab` replaces it with `?tab=awards` or nothing, so no stale year rides along, and a
  `$route.query.tab` watcher follows a link while Insights is open. Completing a year
  closes the awards component; the screen remounts it (`modalKey`) instead of leaving.
  **No heading on the tab (2026-10-27):** the ceremony and year strips already say
  which awards these are, so the big "The 2006 Groskers / Your own annual awards"
  heading renders only in Home's pop-up (`pageMode` false), and a board shows only the
  Oscars' "67th Academy Awards · films of 1994" caption, nothing for friends or the
  other ceremonies. `AwardsTabHeading.test.js`.
  **Trophy Case is a small muted link at the foot of your own awards** ("I don't go to
  the trophy case very often. It should be less prominent"; it led the ceremony strip
  for a day), and its back falls to `/insights?tab=awards`.
- **Activity** (when you watch, then how you score) — pace, tappable counts, calendar
  coverage, watching years, Marathon Club, Rewatches, full calendar; then a quiet
  "Ratings" divider (`.insights-divider`) and what was the Ratings tab: curve replay,
  Outliers, Crowd, Standouts, Pantheon, Ties, Genres, scatter last. A remembered or
  linked `ratings` tab opens Activity (`RETIRED_TABS`). Offered if it feels too long:
  ratings first, behind the divider.
- **Eras** (which release years are yours, accent `#ff7a6b`) — the films-by-year shelf,
  best release years, box office by year, the Crown, Decade Championship.
- **People** — the eight Favorite sections plus a ninth pill, Box Office
  (`BoxOfficePeople`, fed `resultsWithRatings` via the category's `props`).
- **Places**.

Showtimes lives on the **Watchlist** (a slim bar above its tabs; `showtimesUnread.js` is the
pure "anything new?" check) and the Newsletter is a link row at the top of **Settings**
(`SettingsSection`'s `to` prop). Neither is about your library, which is why they left.
`Insights.test.js` ("one question per tab") pins every section to its tab — adding one
means choosing a tab on purpose. `?tab=<key>` opens a tab; a remembered key for a tab
that no longer exists falls back to Overview.

**Your score on a Showtimes card (2026-11-29).** A board film already in the library gets a
"You 9.12 · seen 3×" pill beside IMAX/new/tickets; it is a button to `/movie/<id>`, so the
tags row sits OUTSIDE the ticket link (pointer-events off, the pill alone on). Matching is
`showtimesLibrary.js`, on the device, no lookups of its own: the poster lookup's TMDB id if
it has one, else `titleKey` plus event words stripped ("70th Anniversary", "Manhunter: The
Final Cut", "w/"), and a known year must agree within one so a remake never borrows the
original's score; no year means only a title the library holds once, and a card whose year
lookup is still out waits. `showtimesLibrary.test.js`. The Showtimes push could use the same
match (not done).

**Every section reads `filteredEntriesWithFlatKeywordsAdded`** (shorts by the setting,
via `shorts.js`), and the stats sections' `library` and FunFactsRow do the same. Only
`coverage` (the calendar-gaps grid) reads shorts on purpose. Before 2026-09-29 the fun
facts, counts, ratings charts and People tab read the unfiltered table, so a night of
shorts became the "Biggest movie day" with shorts off. `shortsEverywhere.test.js` guards it.

`estimatedMoviesThisYear` blends four movies-per-day rates equally — whole-year-to-date,
recent 2 weeks, recent 2 months, plus last year's seasonal shape — projected across the
remaining days.

The seasonal signal has **three independent guards**, any one of which disqualifies it
(returns `null`, meaning "leave this signal out", not zero): `MIN_LAST_YEAR_TOTAL = 12`
(also naturally excludes anyone who wasn't a user last year), `MIN_LAST_YEAR_TO_DATE = 4`,
and a `MIN_FRACTION = 0.15` floor so one lopsided year can nudge the blend without
dominating it.

The equal weighting is a design call, not a bug — favouring recent behaviour more heavily
is defensible but shouldn't be changed unilaterally.

Note two computed-side-effect lint errors here are suppressed with an inline disable +
TODO rather than rewritten — that logic has a documented bug history and no coverage.

## Places tab (2026-09-08)

Sixth tab, accent `#f0ad4e`. Three pure sources in `places.js`, tested directly:
`placeRows` → `favouritePlaces` (ranked by the average shrunk toward the library's own,
`RANK_SHRINK`, three films minimum — "I really like movies set in Paris" is a pattern,
one great film isn't) and `mostVisitedPlaces`; `countryCoverage` rolls set/filmed points
into countries through `countryLookup.js` (ray-cast against `worldCountries.json`, with a
nearest-vertex fallback so coastal cities don't fall in the sea) plus made-in via TMDB's
ISO codes. `CoverageMap.vue` shades countries by quantile — a choropleth, never dots,
because a country centroid can't lie on a shaded country — and **zooms** (pinch, drag
once zoomed, buttons, ctrl+wheel; `touch-action` is `pan-y` at 1x so a finger still
scrolls the page) with country names appearing where they fit. The stage is **square**
(a square window on the grid, world centred, ocean filling the rest) and pointer moves
are read from the **window** once a gesture starts — the world's own 2.5:1 strip was
too short to pinch in, and iOS dropped the gesture the moment a finger left the box. Data is Natural Earth
**50m** on a 4000-wide grid, tiny islands dropped and coastlines Douglas–Peucker'd (62K
gzipped, measured against 110m's 35K and raw 50m's 212K), loaded **lazily** when the tab
opens — `world` is a required prop, never imported by the component. The set/filmed choice
persists in `localStorage` (`cinemaRoll.insights.placeType`) — tests must clear it.
Every tap on a place hands Home a real `place` chip (`searchPlace`), the MovieDetail way.
**`.insights-pane` is a centred, wrapping flex row** — a block in it that isn't
`width: 100%` shrinks to its text and sits beside its neighbour. Most Visited (no summary
sentence to force a break) put its list beside its own title on a phone (2026-09-30).
Every Places block is in one full-width rule; `Insights.test.js` reads the stylesheet to
guard it, since jsdom loads no CSS.

## Films by release year — the shelf (Eras tab, top; 2026-10-24)

`ReleaseYearShelf.vue` (report: "the number of movies I've watched for each year ... a bar
graph, although that seems kind of boring"). Plain SVG, one column per RELEASE year from the
oldest film to this year (empty years stay as gaps), one block per film, best at the bottom,
shaded in five coral steps by the library's own quintiles (`releaseYearShelf.js`, pure,
tested in `releaseYearShelfCounts.test.js` — not `releaseYearShelf.test.js`, which
collides with the component's test on macOS's case-blind disk). Blocks under 4px merge
same-shade runs into one rect. Opens scrolled to the recent end. Every column is a full-
height tap target; the detail line has 40px prev/next buttons (columns are 11px) and a
"See <year>'s films" year search. Years come from the date STRING's first four digits, like
the year search — `new Date('2001-01-01')` is 2000 west of Greenwich. Not Chart.js: a bar
chart on this tab was turned down in 2026-08.

## When They're Set (Eras tab, under Best years; 2026-11-23)

Report: "do for time setting the way what we did for location setting ... an
interesting graph that shows like when movies are set"; then "add this as a field on the
movie details page". Two sources merged per film in `settingTimes.js` (pure):
`movie.periods`, Wikidata's "set in period" P2408 (`moviePeriods.js`: fetch, backfill,
the post-rating lookup next to locations), and TMDB keywords that name a time ("1970s",
"19th century", a short list of eras; bare years are NOT read, "1984" is a novel too).
Measured on the live library: ~520 of 1,523 films say when they're set. Rows
(`settingTimeline`): centuries before 1900, every decade 1900s to this one (empty ones
drawn, untappable), "Before 1500", "The future" (from 2030). A period too wide for its row
(20th century, the Cold War) sits in none. "Looks back / own time / looks ahead" is by
each period's MIDDLE against the release year (10 back, 5 ahead): by end years, Boogie
Nights (1997, 1970s + 1980s) read as its own time. `SettingTimeline.vue` rows emit `pick`;
Insights' `searchSetDuring` hands Home a `setDuring` chip. MovieDetail's **Set During**
row sits in the Places tile under Set In (`periodNames` drops a century that holds a
narrower period the film names; search keeps it), with `countPeriods` (N) marks; a tap is
the same chip. The `setDuring` kind matches `buildSearchFields().periods` = period names +
row labels, so a row's label finds exactly the films it counts
(`settingTimes.test.js` checks that for every row). No catalog/typeahead or grouped
bucket yet; typed text reaches periods through the general matcher.
**`periods: false` means checked-and-none**, not `[]`: Firebase stores an empty array as
nothing, so on the next full download a checked film reads as never asked. (Locations
still write `[]` and have exactly that problem: every locationless film in the live
library is `undefined`, so the locations backfill re-asks them each run. Harmless, cheap.)

## Every box office number is Box Office History's (2026-11-09)

Matt: "Do all of the box office numbers in Cinema Roll now come from
boxofficehistory.com? They really ought to." Library-wide money goes through ONE
function, `movieMoney(movie, boxOfficeIndex, { adjusted })` in
`src/assets/javascript/boxOfficeIndex.js`: box office = the archive's **domestic**
lifetime (restated release by release in base-year dollars, like the tile), profit
and return = the archive's **worldwide** against TMDB's budget (a domestic profit
would shrink every hit), budget = TMDB's. A film the archive doesn't know has no box
office (sinks, shows a dash): no TMDB number mixed in beside the archive's. The index
is the archive's `index/tmdb.json` (one file, ~300 KB gzipped, keyed by TMDB id),
fetched by `fetchArchiveIndex` (`utils/boxOfficeHistoryRequest.js`, kept a month in
the offline IndexedDB store, stale copy beats none) into `state.boxOfficeIndex`
(frozen) by `ensureBoxOfficeIndex`, dispatched on demand: Home's `sortValue` watcher
when a money sort is picked, and BoxOfficeYears / BoxOfficePeople on mount. Until it
loads, `index` is null and everything reads TMDB as before. Callers: Home's sorts
(`searchFiltering.js`, `boxOfficeIndex` option), the poster caption
(`DBGridLayoutSearchResult`), both Insights lists. A new library-wide box office
number must go through `movieMoney` too. The archive builds the file in
`~/code/box-office-history/build/tmdb-index.mjs` (its `deploy:data` runs it).
`isModernWithNoBoxOffice` deliberately still reads TMDB revenue (it asks "sold
tickets anywhere?", and the archive is US-only). The movie page's no-archive
fallback line is labelled "TMDB, worldwide". `boxOfficeIndex.test.js`.

## Years by box office (Eras tab since 2026-09-29; built 2026-09-13)

`BoxOfficeYears.vue` sits directly under `YearlyAverage` and is its deliberate twin —
same card, same rows, the other question: "a rank of years based on total box office
for the movies that I brought in". Release years, summed **domestic** gross from Box
Office History since 2026-11-09 (`movieMoney`, see "Every box office number" below;
0 = unknown, skipped and not counted), math in
`boxOfficeYears.js` (pure, tested). The toggle is the point: **today's dollars** (the
default, through `inflation.js`) or **as released**; a sum across eighty years in raw
dollars quietly favours the recent decades. Choice persists in `localStorage`
(`cinemaRoll.insights.boxOfficeDollars`) — tests must clear it. Tapping a year runs the
same year search the best-years list does.

## People by box office (People tab's Box Office pill since 2026-09-29; built 2026-09-16)

`BoxOfficePeople.vue` sits directly under `BoxOfficeYears` and is its twin one more time
("highest grossing directors and highest grossing performers, and maybe even crew"):
same card, same dollars toggle (and the same `localStorage` key, so both cards open in
the same dollars), plus a sideways row of role pills persisted at
`cinemaRoll.insights.boxOfficeRole`. Math in `boxOfficePeople.js` (pure, tested): crew
matched by JOB the way `deepStats.js` does, performers by `TOP_BILLING` (5) only, one
credit per person per film. Tapping a name runs a plain search for it, so the sections
answer which roles the money came from.

## The library-stats sections (formerly Deep Stats)

One component per section in `src/components/stats/`, spread across the Insights tabs
(see above). They only render; every section is a pure function in `deepStats.js` or
`decadeChampionship.js`, tested directly. Shared look in `scss/_stats-section.scss`
(highlights take the tab's `--accent`); `statsSection.js` memoizes each result on the
library getter's identity plus the Log Score weights as JSON, because a tab switch
remounts them. Log Score for every group, whole-library
average as the Bayesian anchor throughout.

**Panels scroll inside, never grow (2026-11-08):** "some of the panels ... are much too
tall ... scroll within that panel." A section's title, caption and number strip stay put;
anything that repeats (a poster row per genre / tie / standout, a ranked list) goes in a
`.ds-scroll` box (`_stats-section.scss`: 26rem, about two poster rows, `.long-list`'s inset
shadow). Places' `.place-list` uses the same cap; YearlyAverage, BoxOfficeYears and
Outliers already scrolled at 15rem. A new section with a loop puts it in `.ds-scroll`
and joins `insightsPanelHeight.test.js`, which parses each template to check the v-for sits
inside one. No `overscroll-behavior: contain` — at the box's end a finger must carry on
scrolling the page.

**Decade Championship (2026-09-02)** buckets by RELEASE decade, not watch year — it's
about the decade the work belongs to. Nobody qualifies on one film (`minFilms: 2`);
Matt's worry about thin decades is answered by the Log Score's Bayesian pull, not by a
higher floor. The engine returns FULL ranked lists (films to `depth`) and the screen
takes what it needs, because the cast list has to be walked past the top to fill Actor
AND Actress.

**One sideways row of winners, a portrait per person and a poster for the film; tap a
winner to unfold the field beneath.** Four layouts on 2026-09-02, and three are
rejected: full poster cards with three per category plus Producer/Genre/Studio ("too
much content"); one winner per row as a thumbnail ("too small of a portion of the
layout", and he missed the top three); a podium of three posters per row. Then: "people
portraits instead of movie posters for people... just a horizontally scrolling list...
one poster or photograph per winner", with the runners-up on tap. A person NEVER gets a
movie poster — portrait, or the not-available image (`Image_not_available.png`, the
PersonModal fallback).

- **The stored cast carries no gender.** Actor/Actress split takes one TMDB
  `/search/person` lookup per name (`personLookup.js`, cached by name at module scope
  so flipping decades is free), walked in rank order and RESUMABLE (`continueCastWalk`):
  one of each for the row, `depth` of each when Actor/Actress is unfolded, capped at
  `CAST_LOOKUP_CAP` per decade. Crew winners get a portrait via `ensurePortrait`. Someone TMDB can't find is skipped, as the Favorite sections do; a
  found person with no definite reading can win both (`genderEligibility.js`).
  **Offline the two collapse into one "Performer" row** rather than vanishing.
- Pass explicit weights to `personLogScore`: its destructuring default turns an
  `undefined` billingWeight into "no billing", which scored a decade's cast as crew.
  `decadeChampionship.js` normalises through `LOG_SCORE_DEFAULTS` for that reason.
- Tapping a person in the unfolded field opens the shared `PersonModal` with their
  DECADE credits only; a film goes to the movie.

## Favorite sections

Eight sections share `src/mixins/favoriteTuning.js`, which holds **only** type-agnostic
plumbing (TMDB details cache, Firebase load/save of tuner values, `bayesianAverage`,
boot). Every section keeps its own `tuningDefaults`, lever values, gather logic and
scoring quirks. The mixin holds zero tuning values.

**Gather/rescore split = no re-fetch while tuning.** `buildTopTwelveList` gathers once per
data load; `rescore` scores with current levers, lazily fetching only for the eligible
set, guarded by a `rescoreSeq` token that drops superseded async passes. Dragging a slider
must never re-hit TMDB (enforced by test).

**Load more (2026-12-26, report: "show me the next 12, and I can keep going down the
list").** `rescore` no longer cuts at 12: crew sections hand the whole ranking to the
mixin's `showRanked`, cast sections hand their scored candidates and a gender test to
`walkCast`. `topTenList` is always the first N of the ranking (so PersonModal's "#N" is the
true rank), `PEOPLE_PAGE` (12) at a time through `loadMorePeople` and the shared
`FavoriteLoadMore` button, which goes at the end of the list. Portraits are looked up only
for rows on screen; a cast walk resumes from `castCursor` and the button reads "Loading…"
meanwhile. Any rescore (a tuner change) starts over at 12. `FavoriteLoadMore.test.js`.

**One person, one film, one credit.** Every section gathers by walking a film's cast or
crew and pushing an appearance per match, which double-counts anyone holding two
qualifying credits on one film (a writer credited "Screenplay" AND "Novel", an actor in
two roles). That inflates their film count past `minEntries` and feeds the same rating
into `personLogScore` twice, so it moves the RANKING, not just the displayed list. Run
appearances through `dedupeAppearancesByFilm` (`personCredits.js`) before the
deterministic sort — it keeps the best billing, so a lead isn't demoted by a second
credit further down the cast list. Measured before the fix: 264 doubled writer credits,
55 producer, 31 cast.

**`PersonModal.vue` is shared by all eight sections.** They each carried their own
near-identical copy, which is exactly how they drifted (inline styles on the portrait in
some, none in others, credits never sorted). Anything that should be true of "tapping a
favourite person" goes in that one component. It takes `person`, `roleLabel`, `rank` and
`libraryAverage` (from the mixin's `libraryAverageScore`), and emits `close` / `search` /
`select-film`.

**Biographies need `/person/{id}`.** The mixin's `getDetailsForCastMember` uses
`/search/person`, which carries id, name, profile_path and popularity — and NO
biography, birthday or place of birth. PersonModal makes its own lazy lookup when it
opens, one person at a time, cached by name across sections (a writer-director appears
in two lists) with misses cached too so a rate-limited lookup isn't retried on every
open. A failed lookup is silent: the films are the reason the modal exists.

Known-for bonus intentionally differs by section — Directors/Composers blend the role
sub-score; Writers/Cinematographers/Editors/Producers use plain `calculatedTotal`. Cast
sections re-gather each pass and gender-gate via cached lookups.

**Score and Songs (2026-12-14, report: "Quentin Tarantino being good at picking songs is not
quite the same as John Williams being good at writing a score").** The Composers pill is now
two: **Score** (key still `composers`, tuning key still `composer`) and **Songs** (`songs`).
One component, `FavoriteComposers.vue`, with a `kind` prop; `FavoriteSongs.vue` only sets it.
Rules in `musicCredits.js`: Score = Original Music Composer / Composer / Music / Orchestrator;
Songs = Music Supervisor, plus the DIRECTOR of a film with no score credit (Matt approved;
TMDB never credits Tarantino as supervisor, Mary Ramos is), only on films with
`movie.musicCrewChecked`. Both rank by the **Soundtrack criterion** (Log Score over each film's
latest Soundtrack, anchored on the library's Soundtrack average; Letterboxd imports count
nothing), the one exception to "plain composite ratings" in the Favorite sections. Older films
lacked "Music" and "Music Supervisor" in stored crew, so either list opening runs the one-time
`ensureMusicCredits` (`utils/musicCreditsRun.js`: `/movie/<id>/credits` per unchecked film,
batched through `utils/movieFieldBatch.js`, which was Home's `writeMovieFieldBatch`), showing
"Fetching music credits…" and re-ranking when done. The film page has a **Songs** row (music
supervisors) under Composer; the search card's Composers line skips supervisors.
`musicCredits.test.js`, `backfillMusicCredits.test.js`, `FavoriteMusicLists.test.js`.

## Stickiness

Build updated ratings with `.map()`. See `.claude/rules/data-writes.md` — `{ ...array }`
corrupts the shape and silently zeroes the entry's score, which puts the movie back in the
stickiness queue permanently.

After saving, stay on the form and advance to the next movie; only collapse the panel once
the queue is genuinely empty. Build the `dbEntry` *before* dispatching, since the local
commit is synchronous and `firstStickinessResult` already points at the next movie.

**The card (redesigned 2026-12-26, report: "You just choose the stickiness score purely for its
stickiness … It gets locked in and then [it] should say, oh, that increased your score a little bit").**
Nothing about the score shows while choosing: no score, stars or rank (the old live "Rating: x → y ·
Rank" preview is gone, and with it a sort-by-getRating over the whole library). The card is a small
poster beside the title and the question, then ONE row of six round 0–5 buttons (`.stickiness-scale`,
44 points each, the chosen one green `#24d776` with near-black type) and the chosen choice's words
under it in a two-line box so the card never jumps. Never a `<select>` (iOS's picker scrolled the
page, report 2026-12-08) and no pop-up menu (the 2026-12-09 upward menu went with this redesign:
the row fits). "Lock it in" saves, then the card shows the result: "Locked in: N", the words from
`stickinessVerdict.js` (pure: didn't move under 0.005, "nudged … a little" under 0.1, "a bit" under
0.3, then "a real lift" / "down a fair way"; never a number), then Next film / Done. Matt was asked
whether the result should also give the new score and rank; built words-only pending his answer.
On the last film the queue empties with the write, so the card emits `hold` and Home's
`activeModalType` keeps stickiness in the slot (`stickinessHeld`) until Done; the X still wins.
`StickinessInline.test.js`, `stickinessVerdict.test.js`, `StickinessPromptClock.test.js`.

**Stars that move tell Letterboxd (2026-12-24, report: a stickiness score "can push a movie into
another star (or half star)").** Since 2026-12-26 this is told only in the locked-in result: "It's
now ★★★★½; Letterboxd still has ★★★★" with "Update on Letterboxd" (the film page by TMDB id,
`letterboxdFilmUrl`; never the log link, which keeps old stars and adds a viewing), on the last film
too. `stickinessStarsNote` (`letterboxdFormat.js`) decides: a linked username, the film in the synced
diary (`ensureLetterboxdData` runs when the form opens), the stars moved, and the diary's newest stars
aren't already the new ones. Only the scored film is flagged, not others the library's min/max shift
may move. `StickinessLetterboxd.test.js`.

**Imported viewings are never asked about (2026-11-14).** A viewing still marked
`importedFrom: 'letterboxd'` is skipped by `ratingNeedsStickiness`, `nextStickinessDueAt`
and the push digest's own loop (`isImportedViewing` in `stickinessCandidates.js`), so a
whole imported library can't flood the prompt, badge or pushes a week or six months on.
When RateMovie rates one properly, `passesAlreadyPast` marks the passes whose boundary
has gone by as done; a days-old viewing keeps both. `stickinessImported.test.js` guards it.

## The Web (2026-09-09)

`/web` draws the library as one picture: films and the people who appear in more than
one, one thread per credit (`web.js`, pure and tested; `WebScreen.vue` draws it on a
canvas with d3-force). `?movie=<tmdbId>` / `?person=<name>` is the two-hop web around one
node; the card's "web around" button walks. Entry points: the top of the Insights People tab, the
Cast heading on MovieDetail, and "See their web" in `PersonModal`. Matt's brief:
"a visualization that lets me zoom in and pan around to look at the web of my whole
database."

Things learned laying out 3,600 nodes, all measured on Matt's real library:

- **`markRaw` the graph.** Vue proxies on thousands of nodes made every draw ~10x slower
  and the settle unwatchable.
- **The whole layout runs in a Web Worker** (`webLayout.worker.js`) and is remembered in
  `localStorage` keyed by the web's shape plus `LAYOUT_VERSION`; bump the version when
  the dials change.
- **Never give `forceManyBody` a short `distanceMax`.** A cutoff piles nodes into shells
  at exactly that distance from every hub — rings all over the picture. Leave it
  effectively off and use a coarse `theta` for speed instead. Use d3's default link
  strength (degree-aware); a fixed strength pinned every co-star at one radius.
- **Debounce the rebuild on the entries getter** — it changes many times a second while
  the library streams in.
- Label budgets are dials at the top of `WebScreen.vue`; a phone-width focus web names
  only the centre and its first hop until you zoom.

## The ratings-curve replay

`RatingCurvePlayback.vue` + `ratingCurvePlayback.js` (report
-P1mlsyZlwk2RTeYxOit, 2026-09-18). Two invariants, both load-bearing:

- **A film MOVES between buckets; it does not accumulate in them.** The static
  chart counts each film once, at its most recent rating. If a replay dropped
  each rating into a bucket as it happened, the final frame would count a
  re-rated film twice — a different chart wearing the same axes. Each rating
  places its film and removes it from wherever it was, so the last frame is
  the static curve *by construction*, and the tests assert exactly that.
- **The component never recomputes the static curve.** It takes the live
  chart's `chartData` and `options` as props and substitutes only the
  dataset's numbers. A second implementation of the thing the animation lands
  on would drift from the first.

Frames are sliced by count of ratings, not elapsed time — a library is lumpy,
and a time-sliced replay watches a finished chart for most of its run. The y
axis is pinned to the eventual peak so bars grow into a fixed frame.

## "Has anybody seen this?" — the three-way answer

`clubTitleSearch.js`, from the Film Club screen (report
-P1lQnAdARMxUpPScybv, 2026-09-17: "search my film club to see if anybody has
watched a specific movie... show me who's seen it and who hasn't").

**There is no two-way answer to give.** Sharing ratings is its own opt-in tier
(`social.js`): a shelf-only sharer publishes no `ratings` map at all, just a
top ten and a recent forty. `friendsWhoRated` is careful to make no claim
about anyone it omits, for precisely this reason. So the split is **seen /
hasn't seen / no way to tell**, and only someone publishing a whole `ratings`
map can land in the middle bucket. Collapsing the third into the second would
tell Matt a friend hasn't seen a film they rated five stars last week.

A shelf-only friend's `recent`/`topShelf` still counts as proof they HAVE seen
it — absence proves nothing, presence proves something.

The search is over the club's own titles (mine + everything any friend has
published), not TMDB. Every film the club has an answer for is in that set by
construction; a film nobody has logged has one possible answer, and the empty
state says it in a sentence rather than costing a round trip.

Every Activity count is tappable (2026-09-25): This Week → week by week (the
same rolling 7-day window the tile counts), either month tile → month by month,
the pace box or the last-year Total tile → year by year with a "by today's date"
column. The "to Same Date" tile (2026-10-07) opens its own "Jan 1 – <today>, Year by
Year": the same rows with the columns swapped, bars on the to-date count and the full
year beside it. The lists come from `activityBreakdown.js` (pure, tested) fed the same
viewings `datesWithCounts` tallies, so a row always agrees with its tile.

## Film Club tabs (2026-10-07)

Matt: the page was "feeling a bit messy" — eleven look-alike cards on a 4,400px
scroll. It is now five tabs on the Insights control (`.fc-tabs`, URL `?tab=`,
remembered in localStorage), with no page title or blurb above them ("the
actual content starts more than halfway down the page"): **Activity** (just
Recently watched, with bigger cards — since 2026-10-08 the poster height is
`clamp(190px, 100dvh - 504px - safe-area-inset-bottom, 360px)`, so the strip runs down
to just above the fixed bug button — NOT to the footer: the button's top is 60px plus the
home-bar inset up, higher than the footer, and running to the footer put the first card
under it (report, same day). 504 = the 462px rest of the tab at phone width + 42px for the
button; re-measure if anything is added above or below the strip;
`filmClubFeedSize.test.js`), **Friends** (Has anybody seen…, requests,
the friends list with no heading, then the Requests sent / Friends on other
apps / Find people accordions; a badge counts waiting requests), **Awards**
(Club awards with the newest year lit, Awards compared), **Taste** (Club
favorites, Most divisive, Running with the crowd, Club vs the crowd), **Charts**
(`<ClubCharts embedded/>` — the old /club-charts screen, whose address now
redirects to `?tab=charts`). A `$route.query.tab` watcher handles links while
the screen is already mounted.
Tests pass `tab:` to the factory; the remembered tab is cleared between tests.

**Where the Disagreement Lives (Charts, 2026-11-23, Natalie: "I can't tell which bar
relates to which category"):** it was sixteen unlabelled thin bars a friend. Now one
row per criterion, biggest gap first on the criterion's OWN scale (`criterionMax`:
Love and Stickiness out of 5), the name and "You 7.2 · Natalie 6.1" in words, and one
bar from the centre toward whoever rates it higher (`radarBar`, lengths relative to
the friend's widest gap, floor a fifth of a scale). Top three, "Show all eight". Shared
breakdowns mark an unscored criterion -1; `criterionRadar` skips negatives (it used to
average them in). `ClubChartsRadar.test.js`.

## A friend's library (2026-11-13)

A friend's page (`FriendComparison`) has "<name>'s library": every film in their
published `ratings` map, with a search box, Watched in / Decade / Year / Genre /
Director chips and four sorts. Matt: "look through one of my friends … whole
library and … search by year or by genre or by whatever category I want". Rows,
facets and filtering are pure in `friendLibrary.js` (`friendLibraryRows`,
`filterFriendLibrary`, `facetOptions`). The publisher adds `y` (year), `g` (TMDB
genre ids, named by `GENRE_NAMES`), `d` (up to two directors) and `sh` (short) to
each ratings row via `filmFacetsFrom`; a friend who hasn't republished falls back
to MY library's copy of the same film, and otherwise just has no facts. Shorts
follow the reader's own setting. Movie Log raw records bring year/genres/directors
from `tmdb`; interchange feeds bring `year`. Shelf-only friends get no section.
`friendLibrary.test.js`, `FriendComparison.test.js`.
**Scrolls in place (2026-11-13, same evening):** "fit it into the same size vertical
space and internally scroll". Search, chips and sort stay on top; the rows sit in
`.fc-scroll-list` (18rem, like the criteria list), 40 drawn at a time, the next 40
loading within 300px of the box's bottom. No Show more. A new query, chip or sort
resets the page and scrolls the box to the top.
**What it costs (Matt: "double extra confirm"):** browsing downloads nothing, and Movie
Log feeds are fetched exactly as before (revision preflight). The one cost is the
profile itself: measured on Matt's 1,513 films, 593 KB grows ~72 KB (12%; directors
~36 KB of it), re-downloaded by each friend only when its `updatedAt` moves. A budget
test in `friendLibrary.test.js` holds it (≤140 bytes for a heavy film, ≤60 a film on
average). Dropping `d` halves the cost if it ever matters; Matt's call.
**A friend's profile from before the facts (report, 2026-11-13):** Seth saw "only
movies … I have also seen" on Matt's page. Matt's live profile (1,513 films) had been
published ten minutes before the facts shipped, so only films in Seth's own library got
a year/genre/director (the fallback), and every chip kept just those. Three fixes:
`SOCIAL_PROFILE_FORMAT` (`social.js`) — `publishDue` republishes at once when the
device last published an older format (Home stores `cinemaRoll.social.lastPublishFormat`);
**bump it whenever friends' screens start reading a new profile field.**
`filmsWithUnknownFacts` counts films a chip dropped only for a missing fact, and the
page says "N more films might fit, but <name>'s app hasn't sent their genre yet"
(`.fc-library-unknown`). Each row I've rated reads "You: 7.85" (`.fc-library-mine`).
**Taps open my page only for films I have (report, 2026-11-14):** MovieDetail is a lookup in MY library and bounces any other id to `/film-club`, so tapping one of a friend's films I hadn't rated "just took me back to the friends list". Every friend-film tap on this page (library rows, recently watched, loves-these, top shelf) goes through `openFilm`: in my library (`allMediaAsArray` ids) → `/movie/<id>`, otherwise the `MoviePreview` sheet, as the Film Club feed does. Never point a friend's film straight at `/movie/<id>`.
**The Film Club screen too (report, 2026-11-17: "Tapping the option flickers instead of
bringing you to the page of the film"):** its Awards and Taste rows (club awards, awards
compared, club favorites, most divisive, club vs the crowd) pushed `/movie/<id>` for any
film, so a film you hadn't rated flickered back to `/film-club`. They go through `goToTitle`
→ `openFeedItem` now (awards maps key films by STRING id, so it takes `Number()` first).
Club Charts' and the Venn's posters open their own `MoviePreview` for unrated films; they
used to do nothing. `FilmClubScreen.test.js`, `ClubVennScreen.test.js`, `ClubChartsPicker.test.js`.

## Friend requests outside Film Club (2026-10-09)

`friendRequests.js` is the one rule for "waiting for an answer" (not already
mutual, not the QA tester). Three places count it: Home's card, which answers
in place (Accept, or Not now = hide on this device for 3 days, never a
decline), the rainbow bar's Film Club badge, and the home-screen icon badge
(`appBadgeCount`'s fifth argument, always counted). On a brand-new account the
welcome text renders BELOW `.home-notices` so a request is the first thing seen.
Report: friends who'd just joined never answered Matt's requests.
`FriendRequestBanner.test.js`, `friendRequests.test.js`.

## Watchlist tabs (2026-10-08)

Same principles as Film Club's tabs, asked for once those landed ("have similar
principles and do the watch list page as well"). No title or blurb; the Showtimes card
is a slim one-line bar above the tabs (keeps its "N waiting" / "new" tag); then five
tabs on the Film Club control (`.wl-tabs`, URL `?tab=`, remembered in localStorage
under `cinemaRoll.watchlist.tab`): **For You** (default — the ranked people/similar/gems
rows, still ordered by `rankSections`), **Club** (Your Film Club loves these, on
`WatchlistRow large` — 156px posters like Activity), **Revisit** (Worth a rewatch, Give
these another shot), **Years** (Get a year to N), **Search** (Ask for something,
Someone's filmography). Each tab has an empty line when it has nothing.

**Went straight to streaming (2026-10-25)** is a For You row (learning-loop key
`streaming`): discover's past-year popular films on a US subscription service, minus
any with a US wide theatrical release (type 3). Limited runs (type 2) stay — that's
how Netflix-style originals qualify for awards. Each film's check (one details call
with release_dates + watch/providers) is kept a week in `streamingChecks`
(`watchlistLookups.js`). A section with a `caption` replaces "Based on …" and skips
the min-names rule; a movie with `service` gets "On <service>" over its match %.
`straightToStreaming.test.js`.

Panels are **`v-show`, not `v-if`**, unlike Film Club: every row still loads on
arrival as it did on the long page, and flipping tabs keeps typed text, a row's
scroll and a filmography in progress. The panels are plain divs (no `d-*`), so
`v-show` really hides them. Tests assert `style.display` per `.wl-panel-<key>`
("the Watchlist tabs" in `WatchlistScreen.test.js`); every older test still finds its
section because all panels are mounted.

## No box office line under the viewings (removed 2026-11-11)

Each theater viewing used to carry "#1 the weekend of <dates>: <film> ($X)" from
Box Office History's weekend calendars (2026-10-14, theater-only and never older
than the weekend just gone since 2026-10-21). Matt read it as the film's OWN
opening-weekend rank, sitting oddly under his score with the Box office tile below:
"I don't think we really need that. Let's just move this information down into the
box office section." The tile already holds the opening rank ("Opening weekend …
#N", closed summary "opened #N") for films the archive knows, so the line, its
helpers and the calendar fetch (`fetchArchiveCalendar`) all went; nothing on the
page asks for `calendar/<year>.json` now. `MovieDetailBoxOffice.test.js` keeps a
calendar in its mock so the line would show if anything fetched it again. A film
too new for the archive shows only TMDB's worldwide number, without an opening rank.

## Wrapped (Year in Review, 2026-12-02)

Report: "we have a lot of really fun data … be creative", then "revamp [Year in Review]
and turn it into a better wrapped". `/year-in-review` (Settings row "Wrapped") opens on
`WrappedDeck.vue`: full-screen cards, one finding each, tap the left third to go back,
anywhere else to go on; the last card's "See the full page" closes it onto the old page,
which keeps a "Play <year> Wrapped" button. It autoplays ONCE per mount, when the year's
cards first exist (the library lands after mount). `?year=` picks the year. Every fact is
pure in `wrapped.js` and null when there isn't enough to say something true (that card
then doesn't show): the year's fingerprint against `libraryNorms` (imports left out),
the highest Stickiness actually GIVEN (unset is not 1), where stories were set (narrative
locations only) and when (`movieBuckets`), theater trips (`rating.medium`), box office
via `movieMoney` (waits for the archive index, never TMDB beside it), hidden gem
(top quarter of the year, fewest Letterboxd ratings, under 20K), Film Club twin (closest
mean gap over ≥5 shared films from published `ratings`), your awards' Best Picture for
films of that year, and a rule-based personality (same year, same words). Viewings now
carry their raw `rating` (`allViewings`). The deck is z-index 1050 (over the bug button)
and pads with `--safe-top`. Tests: `wrappedCards.test.js`, `YearInReview.test.js`.
**Held until Dec 31** (report 2026-12-05, Natalie on Dec 5: "I shouldn't have been able to
see" it): `wrappedIsOpen(year)` in `wrapped.js` is the one rule (start of Dec 31, local).
A year still under way never autoplays and has no Play button (a "<year> Wrapped opens
Dec 31" line instead, and the pill says so); the screen opens on the newest OPEN year.
Its full page of numbers stays reachable from the pill. Tests pin the clock to Dec 5.
Offered later: a share image of a card.

**It announces itself** (Matt, 2027-01-01: "I was expecting my cinema roll wrapped to appear in my
app this morning, but it did not arrive", then "this needs to announce itself to everyone"). Until
then an open year sat under Settings and said nothing. `wrappedNotice.js` (pure, tested in
`wrappedNotice.test.js`) is the rule for both halves: from the day a year opens, for 31 days. On Home
it is notice `wrapped` in the one slot (`homeNotices.js`, after Showtimes, before the newsletter),
for anyone with a viewing that year (`viewingsIn`, a light pass, no rating maths) who hasn't opened
it on this device; a tap goes to `/year-in-review?year=<Y>`. "Seen" is the cards playing for an open
year (YearInReview's `showDeck` watcher) or the card's X, which for this notice means put away for
the year, not for today; it is kept in localStorage `cinemaroll.wrappedSeen` and sent in the push
digest as `wrappedSeenYear`. The other half is one push from the sweep: see "Wrapped announces
itself" in `.claude/rules/auth-and-db-rules.md`.

## Talk it over, before seeing it (2026-12-15)

`MoviePreview` (the sheet for a film not in my library) has its own "Ask Claude" button. It
opens the same claude.ai link as the film page's tile, with `buildPreviewPrompt`
(claudeChat.js): no spoilers past the setup, then CONTEXT to appreciate it (how and when it
was made, who made it and what they were after, its place in film history, how it was
received then and now) and a few things to watch for. **Never a verdict** (report
2026-12-29: "I don't need to like guess at what my rating's gonna be … context for the movie
to help me appreciate what I'm about to watch"). It first sent my scores for the director's
and leads' other films and asked "is this for me"; that taste list (`tasteFor`) was removed.
`claudeChatPreview.test.js` fails if the prompt asks whether it's for me or carries scores.
