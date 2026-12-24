---
paths:
  - "src/components/PersonalAwardsModal.vue"
  - "src/components/TrophyCase.vue"
  - "src/components/TweakInline.vue"
  - "src/assets/javascript/personalAwards*.js"
  - "src/assets/javascript/awardStats.js"
  - "src/assets/javascript/otherAwards.js"
  - "src/assets/javascript/genderEligibility.js"
  - "src/assets/javascript/tieBreakTournament.js"
---

# Awards & tiebreak rules

Full narrative: `docs/history/awards.md`.

## Personal awards

Stored at `settings/personalAwards/<year>` as
`{ categories: { <key>: { nominees, winner } } }`, nominees/winner in "minimal" form
carrying a `movieId`. `PERSONAL_AWARD_CATEGORIES` lives in
`personalAwardsCategories.js` so consumers don't duplicate and drift from the list.

- **The modal must never auto-close.** Completion date is set only when the user clicks
  "Complete Awards". Eligibility logic must keep showing years with *partial* progress —
  three separate computeds got this wrong at once and made the modal vanish mid-work.
- **`getOptionId` special-cases `bestDirector`** to always return `movie-<movieId>`.
  A freshly-computed Director option is a movie-group with no top-level `id`; one restored
  through `convertNomineeToMinimal`/`expandNomineeFromMinimal` has the id promoted to top
  level. Without the special case they never match and saved directors don't highlight.
- **Acting grids load 3 cast per movie initially**, so `extractAndGroupPeopleByMovie`
  always appends already-nominated cast members regardless of the gender heuristic, with a
  dedupe guard in `loadMoreForMovie`.
- **Use the user's own award name.** `settings.personalAwardName` (default 'Oscar') via
  `awardNameWithThe`/`awardNameWithoutThe`/`awardNameSingular` in `personalAwards.js` —
  never hardcode "Personal" or "Oscar".
- **One year-size gate: `yearsMeetingAwardsThreshold(entries, settings)`.** Whether a year
  is big enough to have awards reads `settings.awardsYearThreshold`, and there were three
  copies of the count — the modal, the /awards strip, and Home's `shouldShowAwardsModal`,
  which still hardcoded `>= 10`. So lowering the setting changed every screen except the
  one that *offers* you the work: "I changed my personal award number so that I only need
  three movies and I haven't gotten a pop-up" (Natalie, 2026-08-22). Never re-derive the
  count; the "which years still need work" predicate is separate (see the next rule).

- **One "does this year still want work?" rule: `awardsYearNeedsInput` (2026-11-27).**
  The icon badge / push digest, Home's `shouldShowAwardsModal` and the modal's
  `yearsEligibleForAwards` all call it. A finished year reopens only for a non-short
  film missing from its saved `availableMovieIds` (date check only for old records
  without that list). The badge used to reopen on any later-dated film, shorts and
  already-listed films too, so the icon showed 1 with no card on Home ("a red dot …
  I can't see anything in the app"). `pushDigest.test.js` guards it.

- **A finished year waits 24 hours per new film (2026-11-28).** Matt: reopening
  "always happens like right away"; then "A year that first reaches ten can happen
  right away. Later additions should wait 24hrs not just all pile up at midnight."
  `awardsYearNeedsInput(year, existing, entries, now)` reopens a completed year only
  once a new film's `awardsReopenAt` (the `movieLog` key's leading timestamp, i.e.
  when it was LOGGED, + `AWARDS_REOPEN_DELAY_MS`) has passed; a key without a
  timestamp counts as long since logged. Never-started and partial years are not
  delayed. The push digest carries `awards.upcoming` = [{ year, at }]
  (`awardsYearsReopening`), and both `appBadge.js` and the Lambda's `dueFromDigest`
  count a year once its `at` passes (`awardYearsDue`, twins), so the badge and the
  push arrive on time with the app closed. A change there redeploys the push Lambda.
  `awardsReopenWait.test.js`.

- **The prompt waits for the awards (2026-10-11).** Since the move out of the
  settings node, the awards arrive AFTER the settings; in that gap every year
  looks untouched. Home flashed "a year is ready" and the modal saved that year
  as today's pick, then both vanished when the awards landed. `shouldShowAwardsModal`
  and the modal's `persistDailyAwardsYear` return early while
  `state.personalAwardsPending` is true (cleared by `setPersonalAwards` or a
  successful `ensurePersonalAwards`, offline copy included). Anything new that
  judges years from `settings.personalAwards` at launch must wait the same way.
  Mocked stores without the field read as loaded. `AwardsPromptWaitsForAwards.test.js`.

- **Today's picked year counts only while it wants work (Sentry, 2026-12-24).** Home's
  `shouldShowAwardsModal` let a `dailyAwardsYear` picked today skip the daily limit with
  no other check, so a year finished earlier that day still made awards the chore while
  the card (`pickEligibleAwardsYear`, which does check) had no year: an empty notice pane
  on the phone. The shortcut now also requires the year to meet the threshold and pass
  `awardsYearNeedsInput`. `AwardsPromptWaitsForAwards.test.js`.

- **The awards page waits for them too, and saves every pick (2026-10-12).**
  Natalie reopened a half-done 1999 and saw it blank: "none of my progress was
  saved". It was saved; the page read the year when the SETTINGS landed and never
  again when the awards did (the device copy and the settings snapshot race out of
  IndexedDB). Now the modal shows "Loading your saved awards…" while
  `personalAwardsPending` (a retry if `ensurePersonalAwards` answers false),
  `saveCurrentState` refuses to run while pending (Back on the blank page would
  have written the empty year over the real one), and a watcher on
  `state.personalAwards` re-reads the year each time a copy lands unless
  `awardsDataDirty`. Picks inside a category used to save only on Back; every
  nominee/winner/no-nominees tap now saves after `AWARDS_SAVE_DELAY_MS` (1s), and a
  waiting save goes at once on `visibilitychange → hidden`, `pagehide`, close,
  year switch and unmount. Saves are chained in order, each carrying the picks as
  they were when made — a second save during the first used to be dropped.
  Anything that marks the year edited must set `awardsDataDirty`, or a late copy
  re-reads over it. `AwardsSavedPicksLoad.test.js`.

- **The 2026-12-10 makeover** (Matt, on the category pane: "The awards screen needs love … a
  full makeover to make it read better"). One line says where you are: the single Categories
  link, then the category's name large BESIDE it on the left (this replaces the 2026-08-21
  "title on the right edge" layout; on a phone the right-hand title sat under the bug button
  once the bar stuck). The nominees label reads "Nominees N" plus a plain sentence that changes
  (`nomineesHint`: "None yet", "Tap one to pick the winner.", "Winner: X. Tap another to change
  it."); tapping it still reveals Matt's trash. The grid below is "Add nominees" with
  `optionsTapHint` and the sort sentence. The DOM shape the tests hold
  (`.category-header-row > .panel-back + .category-header-titles`, `.nominees-instruction-row`)
  is unchanged; `.category-header-titles` is `display: contents` so the row is a grid.
  **The pop-up's fixed height was cutting the page**: `@media (min-width: 768px)` gave
  `.category-detail` a fixed height meant for the modal, so on the Awards page (open Duo,
  iPad, desktop) the films to choose from were a sliver. **"Watched since you last nominated" is banners** (same day: the small posters were "a tiny little poster … the banners would fit nicer there … with the title printed on it in a nice script"): each film's backdrop (`newMovieBanner`: its custom backdrop, else TMDB's, w780) with its title in the logo's Lobster over a bottom shade; one film fills up to 400 points, several scroll side by side; no backdrop gets a plain dark banner. It applies only to
  `.awards-form:not(.awards-form-page)` now. On the page the films grid is
  `auto-fill, minmax(104px, 1fr)` (three on a phone, six or seven wide), the category list is
  two across from 700 wide, the page column is 980 not 640, and the "watched since you last
  nominated" card is a label and a row of small posters. The nominee X is drawn 22 points with
  a 40-point tap.

- **Back from a category puts that category at the top (report 2026-12-17).** Opening one
  scrolls to the top; Back used to leave the list as deep as the nominees grid had been.
  `restoreListScroll` (after `backToCategories`' render) scrolls the row you came from
  (`data-category-key`) to just under the installed app's `.top-strip`, by hand via
  `scrollWindowTo` (never `scrollIntoView`: it shoves the slider sideways); a row that's
  gone (removed custom award) returns to the list's old scroll. Math in
  `awardsReturnScroll.js`; `AwardsReturnScroll.test.js`.

## Prompt quotas

`promptQuota.js` answers "may this prompt appear yet" for all three home-screen chores.
Spacing, not counters: N a day means "no sooner than `ONE_DAY_MS / N` after the last one",
which is the shape the tiebreak setting already had and what Matt asked the others to
match (2026-08-22).

- `settings.awardsPromptsPerDay` (default 1), `settings.stickinessPromptsPerDay`
  (default **no limit** — stickiness never had one, and a blank box must not quietly
  become a cap), `settings.tieBreakTweak` (unchanged, still its own code path).
- `null` from `promptsPerDay` means no limit and is a real answer; `0` means never.
- Awards stamp `settings/lastAwardsPromptAt` on "Complete Awards"; stickiness stamps
  `settings/lastStickinessPromptAt` when the inline panel closes, so one sitting through
  the whole queue is one prompt.
- **`lastAwardCompletionDate` is still the only stamp on existing accounts.**
  `lastAwardsPromptAt(settings)` falls back to reading that date string as the start of
  that day, which reproduces the old `=== today` gate exactly at one a day. Don't migrate
  it away.
- The quota check lives OUTSIDE `shouldShowAwardsModal`'s settings-loaded branch. Nested
  inside it, someone who had never completed a year could not turn the prompt off.

## The chore prompts are judged against a REACTIVE clock, never `Date.now()`

`Home.promptNow` is that clock, refreshed by `refreshPromptClock()` — on a 5-minute
interval, on `visibilitychange` back to the foreground, and on a chore-notification tap
(`readChoreOpenRequest`). `stickinessCandidates.js` takes `now` as an ARGUMENT for the
same reason, and Home hands the same value down to `StickinessInline` as its `now` prop
so the card and the gate that renders it can never disagree.

**Never write `new Date()` inside a computed that decides whether a prompt appears.**
Vue caches a computed until a reactive dependency changes, and the wall clock is not
one. `resultsThatNeedStickiness` did exactly that, with only the entries array as a
dependency: on an installed PWA sitting in memory since before a film matured, the queue
stayed frozen at the empty value it had when the library last changed. Reports
-P1Xo9Blv0-axmB4zrWL and -P1_e7pw0t5rtO7vlFj4 (2026-09-15) are that bug — the push
Lambda fires at the INSTANT a film matures, so the tap always arrives into the stalest
possible state, and nothing short of a cold launch could dislodge it.

The foreground handler is the one that matters on a phone: iOS suspends a backgrounded
PWA's timers, so the interval is a fallback for a session left open on screen, not the
mechanism. `StickinessPromptClock.test.js` moves time while holding the library still —
if a test also changes the entries, it passes against the bug.

Note the older `forceModalReevaluation` counter is still what the tiebreak/awards/quota
gates hang off (they read `Date.now()` directly). `refreshPromptClock()` bumps both, and
must keep doing so, or the prompts disagree about what time it is.

## Custom (honorary) awards

Stored **per year**, beside that year's categories:

```
settings/personalAwards/<year>/customCategories/<key> = { name, createdAt }
```

with nominees/winner in `categories/<key>` exactly like a standard award's. That is the
whole design: everything downstream keys off the category key and already defaults
sensibly for one it doesn't recognise (`isCategoryDisabled` → false, `getCategorySortKey`
→ 'rating', `isActingCategory` → false), so custom awards ride the existing machinery
rather than needing a parallel path.

- **A map, never an array** — Firebase returns a sparse array as an object map, and a map
  makes deleting one a leaf write.
- **The key is slug-derived, not timestamped** (`customAwardKey`). Reusing a name next
  year yields the SAME key, so "3× Best Needle Drop" aggregates across years in the
  Trophy Case the way a standard category does. The cost is that a duplicate *within* one
  year would silently overwrite the first, so the modal refuses one.
- **A custom award goes to a film or to a person** (`type`, via `customAwardType`).
  Records written before person-type landed carry no `type`; they default to `'movie'`
  rather than being backfilled.
- **A person-type custom award is NOT an acting category.** `isActingCategory` returns
  false for any custom key — explicitly, not by relying on slugs being lowercase — because
  gender gating and the lead/supporting sibling conflict both hang off it and neither
  belongs to an award someone invented. Its pool is the full cast (shown ten per film, see below) plus all stored crew, so the
  composer and the cinematographer are reachable; each option carries a `role` that is a
  character for cast and a job for crew. It returns a FLAT list, not the movie-grouped
  shape — that grouping exists for the acting grid's per-movie "load more cast".
- **The person pool is the WHOLE cast; the screen shows ten per film** (2026-10-31,
  Natalie: voice roles like Nemo's Crush are billed past tenth and were unreachable).
  `customAwardPeople.js` (pure, tested): `customAwardPool` keeps every billed actor with
  `castIndex`, `visibleCustomAwardGroups` groups by film and cuts to
  `CUSTOM_AWARD_CAST_DEPTH` per film, "More cast" adds `CUSTOM_AWARD_CAST_STEP`, a name
  search (name or role, case/accent-blind) looks through everything, and a nominee always
  shows however deep. The modal's `customPersonGroups` is what renders.
- **Person winners get their photo from the Trophy Case's own lookup.** Custom person
  options deliberately don't pre-fetch `details.profile_path` — that would be a
  `/search/person` call per cast+crew member of the year. The Trophy Case already falls
  back to a name lookup, and a saved winner carrying a `name` is what tells it this is a
  person and not a film.
- **Read `customCategories` OUTSIDE the `categories` branch** when loading a year — an
  award can exist with nothing assigned to it yet, and that record has no `categories`
  key at all.
- **Removing one must delete `categories/<key>` too.** Orphaned nominees under a key
  nothing lists any more keep the award alive in the Trophy Case and in every winner's
  award history.
- **Every-year awards (2026-12-16, Matt: a Best Standup Performance "to all of my years",
  but "not sure it should be a default for everyone's awards").** The add form's
  "Every year" switch (off by default) still makes an ordinary per-year custom award,
  just in many years at once: `addAwardToYears` writes the leaf
  `personalAwards/<year>/customCategories/<key>` into every year with a record
  (`yearsToReceiveAward`: a year already holding the key keeps its own), so nothing else
  in a year moves and finished years stay finished. It also lists the award at
  `settings/everyYearAwards/<key>`; only a year with NO record opens with that list
  (`customCategoriesOnOpen`), so removing it from one year keeps it removed there. Inside
  such an award the bar reads "Remove from this year" plus "Stop adding to new years"
  (deletes the list entry only). With the switch on, a name this year already has is
  spread, not refused. `everyYearAwards.test.js`.
- **Editing one (2026-12-17, Matt: "I need a way to edit a category after I add it").**
  "Edit award" in the custom award's bar opens the add form (`CustomAwardForm.vue`, its
  state still the modal's `customAward*` fields) filled in, with Save. The KEY never
  changes (a rename keeps its picks and Trophy Case history; the slug of the new name is
  only checked for validity), and the same-name check skips the award itself. Switching
  film/person clears this year's picks; the form says so first and Save reads "Save and
  clear picks" (no `confirm()`: the iOS shell's web view may not show it). An every-year
  award is renamed in every year that has it and on the list (`customAwardEditsForYears`;
  a new type only goes to years with nothing picked); turning Every year on spreads it,
  off only stops new years. `customAwardEdit.test.js`.
- Resolve names anywhere outside the modal with **`awardCategoryNameMap(personalAwards)`**
  — whole-map, not per-year, because the Trophy Case aggregates across years and a movie's
  award history walks every year at once. `PERSONAL_AWARD_CATEGORY_NAMES` alone renders a
  custom award as its raw storage key.

## A person's saved `id` is not stable — compare with `samePersonNominee`

`extractAndGroupPeopleByMovie` builds a cast option as `id: person.id || person.name`,
so what gets SAVED is whatever the film's cached TMDB cast happened to carry that day.
Matt's 1993 record holds all three shapes at once: `'Liam Neeson-424'` (the cast entry's
own synthetic id), `1524` (a real TMDB person id), `'Julia Roberts'` (the name fallback).
Re-fetching a film's cast changes the shape a FRESH grid option gets while the saved
nominee keeps the old one, so `nom.id === option.id` silently stops matching.

**Never compare people by `id`.** `samePersonNominee` / `personNomineeKey` /
`samePersonRole` in `personalAwards.js` are the only answer — name first (the one field
every shape carries), id as the fallback. `actingSiblingConflict` always did this; the
rest of the modal didn't, which is report -P1oV4wiVPs-5rAyJ9AN (2026-09-18): saved
nominees had no lit tile, no crown, and their × did nothing.

**Removal must never depend on the grid.** `toggleActorNomination` used to decide "is
this person nominated?" by re-finding their roles in `eligibleOptionsByMovie`. An empty
scan — their film dropped out of the year, or the grid hadn't loaded — skipped the remove
branch and then pushed the empty list, so the × was a permanent no-op with no way around
it. The nominee LIST answers that question; the grid scan only supplies the extra roles
when ADDING, and falls back to the tapped option itself.

## Acting-category gender eligibility

**One source: `genderEligibility.js`'s `isEligibleForActingCategory`.** Two copies had
drifted, and one silently excluded every TMDB `gender: 0` ("not specified") person from
*both* acting categories, making them unnominatable with no error.

Rule: anything that isn't a definite female/male reading — missing, `0`, or `3`
(non-binary) — is eligible for **every** acting category. Being wrongly offered a
nomination is harmless; being silently unnominatable is not. Guard with
`Number.isFinite`, not `typeof x === 'number'` (`typeof NaN` is `'number'`).

## Award statistics

`awardStats.js` — two deliberate modelling decisions, don't "fix" them:

- **A winner is also a nominee.** The modal only lets you pick a winner from selected
  nominees, so nomination counts include wins. That's what people expect.
- **A person's award counts for their film.** "Titanic won 11" includes its acting and
  directing wins.

Ties break alphabetically; `minCount` defaults to 2.

## Trophy Case images

**A person never gets a movie poster.** Branch on winner type (`expanded.name` present =
person): stored `details.profile_path` → TMDB `/search/person` lookup → their initial. A
wrong picture is worse than a letter. Movies get their poster. Note `expanded.details` is
real — populated two hops away in `PersonalAwardsModal.convertNomineeToMinimal`; grepping
one file is not enough to conclude that branch is dead.

## Round-robin tiebreak

`tieBreakTournament.js` is pure and store-free. `findTiedGroup` expands to the full
contiguous run of equal scores; `createRoundRobinTournament(ids, rng)` builds every pair
(pass `Math.random` to shuffle match order).

- **`tweakDeltaForRank` is not a score delta.** `tweakValue` feeds `overall`, weighted 2
  and divided by 10, then rounded to 2dp — so the visible score moves by a *fifth* of the
  tweak. `-0.05` is the smallest step that moves the displayed score at all. Anything
  smaller vanishes in rounding and makes the same tournament recur forever.
- **Shorts sit out while "include short films" is off** (report 2026-10-01). The tie scan
  in all three places that decide a tiebreak is due — `TweakInline`, Home's
  `shouldShowTieBreakModal`, and `pushDigest`'s `tiebreakDigest` — goes through
  `withoutShorts`, and a stored tournament goes through `liveTournament`, which treats one
  holding a short as absent; `TweakInline` then clears it and a fresh scan takes over.
  Turning shorts off mid-tournament therefore throws that tournament away, by design.
- **Membership is frozen at creation.** `findTiedGroup` only runs when no tournament
  record exists, so a movie rated mid-tournament can't be pulled in.
- **Scores are applied in one batch** at the results screen, never per match.
- Trigger on a `needsNewTournament` computed, not on `showTweakModal` *changing* — the
  "force tiebreak" testing toggle pins it true so it never changes again.
- A 2-contestant tie skips the tournament ceremony entirely and always closes + stamps
  `lastTweak`, never chaining into a different tied group.
- **Stamping `lastTweak` is not enough to enforce the delay.** Home pins the prompt open
  for as long as a tournament RECORD exists (so nothing steals the screen mid-tournament)
  and consults the daily quota only when there is none. So *creating* the next tournament
  right after "Done" walks straight past the delay that was just set — reported as "I just
  finished a tie break tournament and it is immediately offering me another one". Only the
  `forced` prompt state chains into the next tied group; otherwise `justAcknowledged`
  blocks `needsNewTournament` until the prompt has actually closed once, so the answer
  doesn't depend on Vue's flush ordering between the parent's prop update and the child's
  watcher.

## Ceremony tabs on the Awards screen (2026-10-07)

Since 2026-10-25 the screen is the Awards tab of Insights (`/insights?tab=awards`;
`/awards` redirects there keeping its query). See `.claude/rules/detail-and-insights.md`.

Matt: "a series of tabs at the top that would let us flip between the
Groskers, the Golden Globes, all of my friends' awards, but also the Oscars…
Cannes and whatever else… the history of any award that we have access to."

- `PersonalAwardsScreen.vue` owns a ceremony strip above the year strip. Tab
  ids ride in the URL (`?ceremony=friend:<clubKey>` / `oscars` /
  `golden-globes` / `bafta` / `cannes` / `venice`); no param = your own awards,
  so every old `/awards?year=` link still works. Switching ceremony KEEPS
  the year (2026-10-08, Matt: "I want to maintain the year"; it used to drop
  it). A board without that year shows its newest, but the URL keeps the
  picked year so the next tab that has it lands on it. Back on your own tab,
  a year that isn't one of your award years becomes your newest.
- No heading above either view on the tab (2026-10-27): the strips name the ceremony
  and year; see `.claude/rules/detail-and-insights.md`.
- Your own tab is the existing nominate-and-pick page. Every other tab is
  `AwardsBoard.vue` (read-only: categories in order, winners as poster cards,
  nominees as chips; a pick with a TMDB id opens the film).
- Boards come from `src/assets/javascript/ceremonies.js` (pure, tested):
  friends from their published rating rows (`a` lists), Oscars from
  `state.allAcademyAwards`, the rest from `assets/data/otherAwardsWinners.json`
  (titles only — `titleIndex` borrows ids and posters from any library in the
  club). Friends appear only once they publish awards.
- A friend's ceremony name: `awardsName` (legacy body top level, or the v2
  header's `meta.profile.awardsName` since 2026-10-08) wins. Without one,
  `friendCeremony`/`stripCeremony` (awardsShare.js) take a "Name: " label
  prefix that MORE THAN HALF the labels share (Movie Log sends "Goegan Globes:
  Best Picture"); else "<friend>'s awards". Knox's labels carry no prefix at
  all, which is why the Ollies needed the header field. Movie Log (2026-10-09)
  puts the name only in the legacy body, so the v2 reader also fetches the
  legacy `awardsName` child on every head read and caches it
  (`legacyAwardsName`; a change alone makes the refresh "updated"). A
  placeholder name ("Personal awards", Movie Log's default) counts as none. `categoryMatchKey` lines differently worded categories up
  across members for the Film Club "Club awards" section — conservatively
  (Original vs Adapted Screenplay stay apart).
- A friend's award on a movie page links to their board for that year.
- Boards use the Groskers row (category, gold winner line, nominee count,
  winner art behind the scrim); tap unfolds the nominees. A film category
  shows the film only (Movie Log lists every producer on Best Picture, three
  editors on Best Editing — "way too much data on the screen"); a person
  category shows the people with the film underneath. `categoryKind` decides
  from the house list, then the label.
- `otherAwardsWinners.json` rows carry `tmdb` + `poster` from
  `scripts/enrich-other-awards.mjs` (TMDB title search near the award year);
  rerun it after editing the dataset. The scrape had junk — BAFTA nominee
  rows that were director names, Globes titles with wiki markup — pruned and
  cleaned 2026-10-07.
- Oscars: `year` is the films' year; the board caption carries the ceremony
  ("98th Academy Awards · films of 2025"). New ceremonies come in through
  `scripts/build-oscars-year.mjs` (see CLAUDE.md, "Academy Awards data").
- Film Club "Awards, compared" (2026-10-07, Matt: "something cool"):
  `awardsCompare.js` — agreement rate over contested categories (+ most
  agreeable year), each ceremony's Best Picture vs the Oscars' (with the last
  split), most decorated films and most honoured people across everyone's
  ceremonies. Shown only when two or more members have awards.
- **Best International Feature** (2026-10-07): fourteenth standard category.
  Matt had resisted a "foreign film" award ("seems like that's the same as the
  film category... not sure foreign film is what I want") and settled on
  wanting to see more films not produced in the US; the Academy's own name was
  chosen. Eligibility lives in `awardEligibility.js` (`isInternationalFilm`:
  production countries present, none `US`), which also now holds the animated
  and documentary genre gates the modal used to inline four times. The modal
  backfills missing production countries for a year when it opens
  (`backfillCountriesForYear`). Completed past years simply show the new
  category undecided; nothing reopens them.
- **Most Important Movie** (2026-10-09): fifteenth standard category, last
  in the list. Matt asked for "a category for most important movie" in every
  year. Ungated (any film rated that year), sorted by overall score through the
  `'rating'` fallback in the modal's sort maps. Like International Feature,
  completed years show it undecided without reopening.
- **Best Casting** (2026-11-14): sixteenth standard category, right after the
  acting awards. Matt: "Matching the Oscars, I want to add ... a best casting
  award" (the Academy's first, for films of 2025; our name matches its board).
  A film category like Editing and Cinematography; nominees sort by
  Performance (`bestCasting: 'performance'` in BOTH modal sort maps).
  Completed years show it undecided without reopening; he fills past years by
  hand. `aws-lambda/clubPaper.js` keeps its copy of the list in order
  (`clubPaper.test.js`), so the newsletter Lambda redeploys with it.
