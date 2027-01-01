---
paths:
  - "src/components/Home.vue"
  - "src/assets/javascript/searchFiltering.js"
  - "src/assets/javascript/entityCounts.js"
---

# Home, search & filtering rules

Home.vue is the highest-traffic screen and the most performance-sensitive code here.
Full narrative: `docs/history/search-and-home.md`.

## Where the logic lives

Pure matching + sorting is in **`src/assets/javascript/searchFiltering.js`** — it reads
nothing from `this`; sort/rating deps are passed explicitly
(`{ sortValue, sortOrder, getRating }`). Home.vue keeps thin method wrappers of the same
names, so existing call sites and mount-based tests are unchanged. Entity count maps live
in **`entityCounts.js`**, shared with MovieDetail.

Still in Home deliberately (entangled with reactive state): `groupedByAllCategories`,
`unifiedFilteredResults`, quick-link computeds, `detectYearTypes`.

## Performance rules — these are load-bearing, not micro-optimisation

- **Use `sortResultsFast(array)`, never `.sort(sortResults)`.** Decorate-sort-undecorate;
  one `getRating` per item instead of ~3 per comparison. `sortResults` is kept only as the
  test oracle. **It returns a NEW array** — don't expect in-place mutation.
  `src/test/searchFiltering.test.js` asserts byte-identical ordering between the two, so
  **if you change sort logic, change both.**
- **`applyFilter` reads `result._search`**, precomputed once per library change by
  `buildSearchFields`. Don't re-normalize per keystroke.
- **`groupedByAllCategories` inlines its matching** rather than calling `applyFilter` 7×
  per movie (~9,100 dispatched calls per keystroke over 1,300 movies). If you edit either,
  keep them mirrored — every group compares through the same normalization.

## The money sorts (2026-08-25)

`budget`, `boxOffice`, `profit`, `returnPct` — all four in `BOX_OFFICE_SORTS`. The data
is optional: TMDB's `0` means "unknown" and is indistinguishable from a genuinely free
production, so `0` and `undefined` are treated alike (as everywhere else in the app).
About 77% of a mature library has both figures.

**Films with no figures sink in BOTH directions** (`isSortValueUnknown`, checked at the
top of both comparators). Flipping to worst-on-top to find the biggest flops has to show
flops, not three hundred blanks. `profit` and `returnPct` need both numbers; `budget` and
`boxOffice` need only their own. `returnPct` guards against a zero budget — the ratio
would be `Infinity` and would sort above every real film.

**Straight-to-streaming films sink on the BUDGET sort** (`isModernWithNoBoxOffice`): a
real budget, no gross at all, released `STREAMING_ERA_YEAR` (2015) or later. The era gate
is the load-bearing part — before it, a missing gross is almost always unrecorded history
(The Searchers, Breathless, Bringing Up Baby), and those budgets are real and belong in
the list. There is no way to ASK whether something played in cinemas: TMDB's release
types count a three-week awards-eligibility run as theatrical (The Irishman reads type 2,
Red Notice type 3), and `production_companies` names who MADE a film, not who released it
(Netflix appears on none of its own). Tested 2026-08-26 — don't redo that research.

This is the one place a sort key can be "unanswerable" rather than merely low, so if you
add another such key, change **both** comparators together — `searchFiltering.test.js`
runs the byte-identical oracle check over the money keys too.

## Normalization: both sides, always (2026-08-16)

`normalizeSearchText` — NFD accent strip, non-decomposing letters (ß→ss, ł→l), curly
quotes and every dash folded (dashes become **spaces**, so "Jean-Pierre" and
"Jean Pierre" reach one string), lowercase, whitespace collapsed. `looseSearchText` adds
"remove every remaining separator" and is used **only for titles**, where run-together
spellings ("spiderman") come up.

Apply it to stored text AND the query. Normalizing one side is what hid Adam's Rib from
an iPhone's curly apostrophe, and de-accenting only titles meant typing "Amélie"
correctly found nothing.

Two traps if you extend this:

- **The query is normalized once per movie**, so `normalizeSearchText` memoizes its last
  input. Keep that, or a 1,300-movie library pays NFD 1,300 times per keystroke.
- **Don't precompute a normalized copy of every searchable term for Fuse.** It's one
  extra object and string per director, actor, keyword, genre, studio and title, retained
  for a fallback that only fires on zero results; it was measurable in an unrelated
  library sort. Cast especially: `_search` is held for the whole library at once, and
  cast is deliberately untrimmed, so a second copy of every cast name is thousands of
  strings. One form per name.
- Perf harness: `yarn test:run src/test/Performance.bench.test.js`, read the `[bench]`
  lines. Not a correctness gate. Baseline: general 0.6ms, grouped 2.4ms.

## Typed text is a plain search — always (2026-08-29)

Matt: "why do we need a name search separate from a title search? Don't we have all
those sections within our search results for exactly this reason?"

`detectFilterType` used to be a six-step exact-match cascade (director → genre → cast →
company → keyword) that guessed which ONE thing a typed word named and committed that as
a typed chip. **It now returns `general` for everything except a year.** Years stay
because `general` never looks at `release_date`, so a typed "2010" would otherwise find
nothing.

Two failures made this necessary, and the second is the important one:

- It had to choose. "Alice" is Mary Alice's surname (`buildCastMembersCache` indexed bare
  surnames), so it committed a person chip and hid three Alice-titled films.
- **A typed chip switches the sections OFF** — `groupedByAllCategories` renders only for
  `general`. So the guess also removed the one mechanism that shows every reading at once.

The five `detect*Types` methods and the whole cast-name cache are **deleted**; the catalog
supersedes them. Precision is still available, but only deliberately: the typeahead
(passes `expectedType`), the Add Filter menu, quick links, tags, and the links on a movie
detail page. Those links now build their own chips (`MovieDetail.chipForClick`) instead of
handing off free text — they used to rely on the cascade to re-derive a type it already
knew, which is exactly what made a clicked keyword drag in films merely *titled* with the
word.

The "generic terms" blocklist (war, love, black, red, american…) that fell back to a flat
list is **gone too**. Those words are precisely the ones with several readings, so they
are what the sections are for; grouping costs ~2.4ms against the flat list's ~0.6ms.

### Identity survives as interpretations, not as a chip type

`searchInterpretations.js` answers "what could these words refer to?" as a **list**,
from `catalog.js` (which already resolved every library name to its TMDB id). This is what
keeps **More from** precise: a `general` chip carries no id, so without it typing
"Thriller" would offer films *called* Thriller. The text search still leads and the
leading interpretation is asked of `/discover` as well, then the two are **unioned**.

- **Union, never intersection.** "Films called Thriller that are also thrillers" is nearly
  nothing — the same trap as fetching two chips separately and intersecting them.
- Only the LEADING reading is asked. Several ANDed together over-narrow identically.
- Interpretations are computed from the filters the fetch was **started for**
  (`interpretationsFrom(filters)`), never from component state — the fetch is async and
  already has a stale-request guard for exactly this reason.
- Only ever populated for a **lone free-text chip**. A question the user already made
  precise is theirs, and reinterpreting it would be the old cascade arriving late.
- A whole name outranks a surname; matching is loose about punctuation on both sides, so
  "warner bros pictures" still reaches "Warner Bros. Pictures".

## Viewing tags are searchable text (2026-09-16)

Tags live on the RATINGS, not the movie, so `buildSearchFields(movie, ratings)` takes
the whole entry's ratings and precomputes `_search.tags` (unique titles, normalized).
`FILTER_KINDS.general` matches them by SUBSTRING — tags are the user's own words typed
from memory, and there is no typeahead to complete them — and `groupedByAllCategories`
mirrors that clause into a `tag` group ("Tags", after `place` in
`DEFAULT_GROUP_ORDER`). The tag CHIP is unchanged: exact match, read off the ratings.
Report -P1eOh1r2mx2H6QAwzS7: a typed "back focus" found nothing because every text
path only ever looked at the movie. `TagsInGeneralSearch.test.js` guards it.

## Numbers spelled either way (2026-09-15)

`numberWords.js` folds number WORDS to digits on both sides and compares the result as
TOKENS — `buildSearchFields` precomputes `titleNumerals` (title only, one small array per
movie), and `titleMatchesValue(s, value)` is the one title test every path calls:
`FILTER_KINDS.general`, `FILTER_KINDS.title`, `groupedByAllCategories`'s title bucket,
`termMatchesAnyTitle` and `titleNamedByFilters`. **Add a title match anywhere else
through that helper**, not through a bare `titleLoose.includes`.

Report -P1_JRO10YcGNAXX0zzk: "9 to 5" found nothing, because the library holds the film
under the title TMDB had the day it was added — "Nine to Five". "9to5" and "ninetofive"
share no characters, so normalization and the fuzzy fallback were both helpless. A
library picks up whichever spelling TMDB held per entry, so this is general, not one
film's problem.

**Tokens, not substrings — this is the load-bearing part.** Fold "seven" to a bare "7"
and ask whether the loose title contains it, and searching "seven" returns 1917. The
price is that a numeral search names whole words ("fiv" won't reach "Five" this way),
which costs nothing: ordinary substring matching already covers every case where both
sides spell the number the same. This path only ever ADDS matches.

## Releasers count as studios (2026-11-03)

TMDB's `production_companies` names who MADE a film, never who released it, so a
company that only releases — Janus Films — was unsearchable (report: "a lot of movies
that I see starting with Janus don't show up when I search for Janus"; TMDB credits
Toho for Seven Samurai). `distributors.js` adds Janus from Janus's own catalogue
(`src/assets/data/janusFilms.json`, refreshed by `yarn fetch-janus-films`), matched by
loose title (or original title), leading article dropped, then year within one OR a
shared director surname. Computed, never stored — no backfill. `studioNamesFor(movie)`
is makers + releasers and feeds `buildSearchFields().companies` and `countStudios`, so
plain search, the studio chip, grouping's Company section, the typeahead and the (N)
badges all agree. Insights' studio stats stay on makers. MovieDetail's Studios tile and
the search card show a "Released By" line. Wikidata's P750 "distributed by" was
measured first and ties only 12 films in all of Wikidata to Janus — don't redo that.
Measured against Matt's library: 0 Janus films before, 47 after.
`distributors.test.js`, roster block in `UnfindableMovieReports.test.js`.

## Grouping and chips

**Group order is also matching priority** — via `usedMovieIds`, a movie matching several
categories lands in whichever group comes first. Order is data-driven
(`DEFAULT_GROUP_ORDER` + a `groupOrder` computed), reorderable by tapping any group
header, and persisted daily at `settings/groupOrderOverride` (reverts next day).

Multiple chips use **AND** logic. The result count badge uses `displayedResults` (what's
actually rendered), not `unifiedFilteredResults.length`.

**Grouping RE-SEARCHES, which is why typed chips can't use it — except people.** The
free-text grouped view takes the chip's bare VALUE (type discarded) and searches it
across Title / Director / Cast / Producer / Company / Keywords. Title is always one of
those, so every typed chip leaked movies its own filter excluded — a `tag:DARK` chip
showed everything with "dark" in the title (d4580ec). Grouping is therefore off for all
typed chips. Since 2026-08-29 this costs far less than it used to: typed text is a plain
search, so the sections are what a TYPED search gets, and a typed chip is now always a
deliberate act (a tapped row, a menu, a link) whose type is the whole point.

The one exception is `person`, and it works by a different mechanism: it does not
re-search at all. `personRoleGroups.js` **partitions `unifiedFilteredResults`** by the
role that person held on each film, so a leak is structurally impossible rather than
merely guarded against. It reuses `FILTER_KINDS.person`'s exact/surname matcher — it must,
or the sections would partition a different set than the count claims. If you add
grouping for another chip type, partition; never re-search.

## Places are a chip kind and a grouped section (2026-09-08)

`movie.locations` (Wikidata, `movieLocations.js` fetch + `places.js` shaping) reaches
search through `buildSearchFields().places` — both types, normalized, one list. The
`place` kind is an EXACT match (`York` must not reach `New York City`), local-only (TMDB
knows nothing about where a film was shot), and the general matcher also checks it, so
typing "Paris" finds the films through the flat pipeline. The grouped view has a
`place` bucket ("Set or Filmed There", after Keywords & Genres in `DEFAULT_GROUP_ORDER`)
whose inline condition mirrors `FILTER_KINDS.place` exactly, like every other bucket.
`countPlaces` feeds the catalog/typeahead, the Add Filter picker and MovieDetail's (N)
badges. Tests: `PlaceSearch.test.js`, `filterKinds.test.js`, `catalog.test.js`.

## Set During is a chip kind (2026-11-23)

`setDuring`: when the story is set (`settingTimes.js`). Value is a period name from the
movie page ("World War II") or an Insights timeline row ("1940s", "19th century", "The
future"); exact against `buildSearchFields().periods`, local-only, chip display
`Set during: …`. Not in `filterTypes`, no grouped bucket, not in the catalog — like
`medium`. Guarded in `filterKinds`, `MovieDetailSearchLinks`, `settingTimes` tests.

## Mediums are a chip kind (2026-10-17)

How a film was watched (Theater, Streaming, Physical Media…) lives on the VIEWING,
like a tag, so `FILTER_KINDS.medium` matches if ANY viewing has it — a theater rewatch
makes it a theater film. Exact, case-insensitive, local-only. Two ways in: the
"Mediums" quick link (`allMediums` counts FILMS, shorts by the setting, so the number
is what a tap shows; a row goes through `pickQuickLinkValue`, the only quick-link list
that builds a typed chip) and the medium pill on each MovieDetail viewing line
(`searchForMedium`). Typed "Theater" stays a plain search. Report: "pull up all the
movies I've seen in theaters". Guarded in `filterKinds`, `QuickLinksFiltering` and
`MovieDetailSearchLinks` tests.

## Year chips get a scroller, not a chip

Any active `type === 'year'` chip (not `yearRange`/decades) swaps the chip row for
`.year-scroller` — every distinct year, ascending left-to-right, full-width via
`flex: 1 1 100%; min-width: 0`. Other active chips still render as badges below it.
`selectYear` replaces only year chips, leaving everything else alone.

**Centring the chosen year scrolls the ROW only** (`yearPillScrollLeft` in
`utils/holdAtTop.js`), never `scrollIntoView`, which moves every box around the pill,
the page included. And a search handed over from a film's page (intent `search`) holds
Home at the top while the results draw (`holdAtTop`: a few instant scrolls to 0 over
~1s, let go at the first touch, wheel or key). Report 2026-12-14: a year tapped on a
film landed Home part-way down. Guarded in `YearScroller.test.js` / `holdAtTop.test.js`.

Note `availableYears` (newest-first, for the Add Filter `<select>`) and
`availableYearsAscending` (for the scroller) are two display orders over one source —
don't conflate them.

## Fuzzy "Did you mean?"

Scoped to the user's own library, suggests but never auto-corrects. **Build the Fuse
index once** (`fuzzyIndex` computed) — inlining `new Fuse(...)` into the suggestions
computed cost ~40ms per keystroke. Gated to the zero-results state and to
`this.searchValue` only (never a committed chip's value).

The blur guard in `convertSearchToChip()` applies **only** when
`detectFilterType(searchTerm).type === 'general'` — structured filters (year, genre,
director, …) must always commit, or a valid filter is silently thrown away.

## Diagnostics

`liveDebugState` publishes a live summary for bug reports. The persisted `homePage*`
navigation fields are **cleared by `mounted()`**, so they never reflect current state —
read `homeLive` in a report, not those.

## Entity counts

Count directors with `.filter()`, not `.find()` — `.find` credits only the first-listed
of a co-directed film. Count crew by **job**, not array position: TMDB orders crew by
department, so a composer routinely sits past index 10. All counts respect
`settings.includeShorts` through `isShort` in `shorts.js` — never an inline `runtime <= 40`.

## Watch numbers: "#812", "812th", "watch 812" (2026-10-11)

`watchNumbers.js` numbers every DATED viewing in the library, rewatches included,
oldest first (stable sort, so same-instant ties keep logged order); undated viewings
get no number. **Shorts count regardless of the setting**, like the Insights calendar,
so a viewing's number never changes when a toggle flips. Built once per library change
(`watchNumbersFor`, memoized on `allMediaAsArray`) and shared with the result card's
and MovieDetail's ratings lists, which label each row "812th watch" (row index =
`ratings` index, since `getAllRatings` keeps stored order).

`detectFilterType` checks it BEFORE years, so "#1999" is a watch and a bare "1999"
stays a year; a bare number is never a watch. The `watchNumber` chip is resolved to its
film's `dbKey` in `allActiveFilters` — the kind's matcher can't see the library — and a
film found by number is exempt from the shorts filter, the way a title-named short is.
Grouped sections and "Did you mean?" stand aside for it. Guarded in
`watchNumbers.test.js` and the roster (`UnfindableMovieReports.test.js`).

## "Watched in 2026": the year of the viewing (2027-01-01)

Matt: "how can I filter to just movies I watched in a specific year?" A `year` chip is the
RELEASE year; nothing asked about the viewing's. `watchedYear.js` (pure: `viewingYear`,
`watchedInYear`, `parseWatchedYearQuery`, `watchedYearCounts`, `watchedYearChip`) and the
`watchedYear` kind in `filterKinds.js` (local, like `medium`): a film matches if ANY viewing
fell in that LOCAL calendar year, so a 2019 film rewatched in 2026 is in both, and an undated
viewing is in none. Three ways in: Add Filter's "Watched in" select (years newest first with
film counts; picking one REPLACES an earlier watched-in chip, since two would AND down to
rewatches), typing "watched 2026" / "seen in 2026" / "viewed 2026" (filters while typed, via
`allActiveFilters`, and commits as a chip via `detectFilterType`), and nothing else yet.
"watch 2026" stays your 2,026th watch. Add Filter's old "Year" label now reads "Release
year" so the two can't be confused. Guarded in `watchedYear.test.js`.

## A typed number is a year AND a title word (2026-12-22)

Report: "27" found nothing while "dresses" found 27 Dresses. `typedYear.js`
(`detectYearTypes`, pure; Home's method delegates) puts `titleNumber` (the digits as
typed) on a year chip made from typing, and `FILTER_KINDS.year` then also takes a film
whose `titleNumerals` hold that number as a whole TOKEN (so "27" never reaches 1927 or
"Apollo 127"). A year tapped anywhere (the year row, a film page, Add Filter) carries no
`titleNumber` and stays a year only. Two digits and decades never mean the future: "27"
is 1927, "30s" the 1930s. The year row still shows for a typed number. Any code that
rebuilds a chip field by field must carry `titleNumber` (replaceAllFiltersWithSearch
does). `TypedNumberSearch.test.js`.

## A film found on TMDB opens its sheet first (2026-12-28)

Report: "I often want to talk about a movie before I've watched it." `PickMedia` (Home's
"Not in your library" picks, Show more results, the suggestions, the games' starter picks)
opens `MoviePreview` on a tap: summary, streaming, friends' scores, and "Ask Claude" (the
no-spoilers, context-not-verdict `buildPreviewPrompt`). "I've seen it — rate it" is the sheet's
main button and makes the old setMovieToRate + `/rate-movie` handoff. TV shows still go
straight to rating. `MediaResultGrid.test.js` (PickMedia block).

**It fits one screen on open (2026-12-28,** "I shouldn't have to scroll it"). `MoviePreview`:
title and facts beside an 80×120 poster, three cast names (`PREVIEW_CAST`), the summary
line-clamped to four lines until tapped ("Read more" only when it's really cut), streaming
only (free, subscription, with ads in one row of 28px logos; rent and buy dropped, Matt's
call), and the two buttons side by side ("Ask Claude"). Checked at 466×678 with a long
summary and six friends' scores: ~520px tall, under the 92dvh cap. Don't add a section back
without checking that height. `MoviePreview.test.js` ("fits one screen on open").
