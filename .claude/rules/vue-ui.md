---
paths:
  - "src/**/*.vue"
  - "src/assets/scss/**"
---

# UI rules (Vue components)

Cinema Roll is a **mobile-first PWA installed on iOS home screens**. Nearly every UI
bug in this project's history came from forgetting that. Full narrative:
`docs/history/ui-and-layout.md`.

## Never use `:hover` for feedback — use `:active`

A tapped element keeps its hover state on iOS, because there is no mouse to leave it.
This has shipped as a user-visible bug **more than once** (tiebreak posters "stuck
grown" after selection; game tiles). Add `:active` press states; add `:hover` only as a
redundant extra for mouse users, never as the only feedback.

## Always check contrast

Dark themes throughout. Before shipping any UI change, verify text is legible against
its actual background. Bootstrap's `.text-muted` (~#6c757d) **fails** against this app's
`#4a4a4a` panels (~2.3:1) — use `#ccc` (~6:1), as `.result-wins` does.

## Every programmatic document scroll needs an explicit `behavior`

`<html>` has `scroll-behavior: smooth`, which makes these **silent no-ops**:

```js
window.scrollTo({ top: 0 })              // does nothing
document.documentElement.scrollTop = 900 // does nothing
```

Use `src/utils/scrollWindowTo.js`, or pass `behavior: 'instant'` explicitly. This broke
Home's scroll restoration for a 1,300-movie library without anyone noticing, and made a
first attempt at the games scroll-to-top do nothing at all.

## Style calls Matt has made

- **All notifications go in Home's `.home-notices` section** (2026-08-21: "make that
  notification space a unified concept and use it for all notifications going
  forward"). Anything the app wants to tell the user renders as a `.prompt-card`
  inside that one section — never a stray banner, never nested inside the results
  area, never mounted globally in App.vue (Offline/LibraryAccess are app STATES and
  stay global). Two accent families, documented in `_prompt-card.scss`: the chores
  keep their app-vocabulary colours; anything where the app talks about itself
  (updates, bug resolutions, future housekeeping) uses the neutral `-app` accent.
  `homeNotices.test.js` enforces the placement at the source level.
  **One card at a time (2026-10-25):** "I don't like having like three banners all
  stacked on top of each other." `src/assets/javascript/homeNotices.js` ranks every
  notice (`NOTICE_ORDER`: friend request, offline match, update, bug fix, Showtimes,
  newsletter, then the chores) and Home renders only `currentNotice`. Each notice
  reports a signature while due; the X hides it per device until tomorrow or until the
  signature changes (a numeric one, a count, only when it grows). A dismissed chore is
  skipped by `activeModalType` so the next chore can show; a tapped chore notification
  clears chore dismissals.
  **A chore's X also pauses it on the account (2026-10-30):** the card was gone but the icon
  badge kept counting it ("I still have a red dot on my icon"). The X writes
  `settings/choresPausedUntil/<chore>` = next local midnight (`chorePause.js`); the push
  digest folds it into that section's `eligibleAt`, so the badge and the push Lambda drop
  it until tomorrow, and `activeModalType` honours it on every device. A tapped chore
  notification clears the pauses too. `chorePause.test.js`.
  **The rest of the badge follows the cards too (2026-10-30, same evening):** "a red
  notification … stuck … I don't know how to get rid of it." Showtimes films and friend
  requests whose Home card was put away with the X (or a request snoozed with "Not now")
  drop off the icon on this device under the cards' own rule (`badgeExtrasShown`,
  `appBadge.js`): back tomorrow, or when the count grows / a new request arrives. Any X
  re-runs `refreshAppBadge`. **Pushes follow it too (2026-11-02, "a 52 number on the red
  dot"):** the push digest carries `badgeHidden.showtimes` = { upTo, until } from this
  device's dismissal (`badgeHiddenForDigest`), the X on Showtimes republishes the digest, and
  the Lambda's `accountBadge` applies `showtimesBadgeFilms` (pushCadence.js); pinned to the
  app's rule in `appBadge.test.js`. Last device to publish decides.
  **Only NEW films count (2026-11-04, "I just got a 53 … I thought we had cleared this
  up"):** the hide above lasts till midnight or one more film, so a ~50-film board always
  came back. `showtimesWaiting` now takes `seenAt` (this device's last Showtimes visit,
  `state.showtimesSeenAt`, stamped via `setShowtimesSeenAt` on opening the screen, which
  also republishes the digest) and counts only listings with `firstSeenAt` after it; the
  digest carries `showtimesSeenAt` and the Lambda's copy applies it. 0 / absent = count the
  whole board. Parity pinned in `showtimesBadge.test.js`.
  **…and the visit is the ACCOUNT's (2026-11-06, "a 52 on my dot again"):** per device, a
  device that had never opened Showtimes held 0 and its digest told the Lambda to count
  everything. `theaters/seenAt` holds the latest visit on any device: `markShowtimesSeen`
  writes it (durably) on opening the screen, `loadTheaterBoard` takes the later of it and
  the local value (`resolveShowtimesSeenAt`), and never-opened-anywhere counts as NOW,
  never as 0. The Lambda uses `badgeSeenAt(digest, account)`, the later of the two.
  **Coming to the front re-reads the board (2026-12-18, "no indication on the home screen"
  after a new-showtimes push):** the iOS shell's `cinemaroll-foreground` and the page's
  visibilitychange both run App.vue's `cameToFront`, which calls
  `refreshAppBadge({ cameForward: true })`: the board is re-read unless read in the last 10s,
  not only after 15 minutes. Anything else a return should do goes in `cameToFront`.
  **…and the push itself carries the number (2026-12-18, same evening: the re-read took ~6.5s
  after 42 minutes away, and the Watchlist button sat empty till then).** The "New showtimes"
  tag is `listings<n>-<first slug>`, n = films named (the iOS shell shows the page only each
  delivered notification's tag). `takeDeliveredNotifications` (push.js) reads the tags BEFORE
  clearing them; `noteShowtimesPushes` puts the count in `showtimesPushHint`, which the
  `showtimesBadgeCount` getter adds until a board read after the return (`at`) replaces it.
  The two return signals share one board read (`theaterBoardInFlight`), and the badge record
  carries `cameForward`, `boardMs` and `pushHint`. `showtimesPushHint.test.js`. The Lambda never counts
  friend requests, so they need nothing there. A new notice needs a place in `NOTICE_ORDER`, a
  `.notice-slot` wrapper with the X, and (if it owns its state) an `@notice` emit.
  `homeNoticeQueue.test.js` guards it.
  **Settle, then hold (2026-10-27):** "the content in the activity banner often shows one
  thing and then switches to another." Sources answer at different moments after launch,
  so Home reveals nothing until every source has answered (library + awards, bug fixes,
  newsletter, friend-request listener) or `NOTICE_SETTLE_MS` (2s) after the library lands.
  Meanwhile a blank `.notice-placeholder` holds the space if anything is due (Matt: "reserve
  the space but not show what it is until it has everything"); nothing due, no space. It is
  not blank, though ("just an empty box. It looks kind of broken"): it shimmers like
  `SkeletonBlock` (still under reduced motion) and reads "Checking what's new…" as a
  `role="status"`. Keep the line generic and the box the card's height. Once
  a card is up, `holdNotice` keeps it until it's put away or stops being due; later
  arrivals wait. Settled/held state is per page load (module-level), not per mount. A card
  that owns its state and loads async must also emit `settled` — AFTER a `$nextTick`, so
  its `notice` signature reaches Home first (otherwise Home commits to a lower card).
  Tests that mount Home for a card's content call `resetNoticeLaunch()` +
  `markNoticesSettled()` in `beforeEach`.

  **Rate properly (2026-11-14)** is a notice, NOT a chore: imported Letterboxd films
  (`importedQueue.js`), one at a time, best-loved first. Matt: "definitely don't make it
  a badge icon" — keep it out of `CHORE_NOTICES`, `appBadge.js` and the push digest
  (`importedQueue.test.js` checks). "Stop asking" writes `settings/importedReminders` =
  false; Settings → Letterboxd's switch deletes it. A save from the queue
  (`ratingToEdit.fromQueue`) shows "Next imported film / Done for now" on the Rate page;
  Next reloads it in place by bumping `rateSession`, which App.vue keys `/rate-movie` on.

  **Unfinished rating (2026-11-22)** is a notice too, right after `reconcile`. The Rate
  screen keeps a draft on the device (`rateDraft.js`, one slot, a day, per account) once the
  form moves from where it opened; saving or any in-app navigation away clears it, a reload
  never does. `enterRateMovie` (rateMovieGuard.js) restores it on a reload onto
  `/rate-movie`; Home's card resumes it after iOS relaunches at the start page. A restored
  screen holds Submit until `dbLoaded`, or an edit would save without the film's other
  viewings. Counted as `rate-draft-restored` / `rate-draft-resumed`. Never a chore, never on
  the badge. `rateDraft.test.js`.

  **A finished rating opens the film's page (2026-11-28):** "After finishing a rating, we
  should go to the movie detail page for that movie, not to the homepage." A successful
  save calls `openRatedMovie`, which `$router.replace`s to `/movie/<id>` (replace, so Back
  doesn't reopen an empty form). Still Home: an offline placeholder (no TMDB id), the Back
  arrow, the queue's "Done for now". Router mocks in Rate tests need `replace`.

- **One count style: `CountPill.vue` (2026-12-17).** "Let's just standardize where the number
  goes. I like what you did with the Showtime's number." Every "N new in here" is the small
  white pill with a black number at the top-right corner of its button or tab (`count: true`
  draws a dot). Home's Watchlist button carries `showtimesBadgeCount` (a push about new films
  left Home with nothing pointing at them once the card was put away), the Club button new
  friend ratings + requests, the Watchlist's Showtimes tab and Film Club's Friends tab their
  counts, and the column's bands use it too. The parent supplies `position: relative`
  (Home's `.chip-icon-box`). A new count uses the pill, never a dot or a number in an icon.
  `ShowtimesHomeCard.test.js`, `CountPill.test.js`.

- **Don't build a feature on a permission the OS can revoke behind your back.**
  Banner tilt parallax was built 2026-08-21 and **removed 2026-08-24**. Read this before
  proposing anything that needs `requestPermission()`.

  It needed iOS motion permission, and iOS only delivers orientation events after
  `requestPermission()` resolves **in that page session** — so a remembered "yes" cannot
  short-circuit the call. When iOS still holds the grant the call is silent; when iOS has
  forgotten it (Safari expires it for origins you haven't visited in a while) the call
  rejects, and the only way to recover is to ask again from inside a user gesture, which
  puts a system dialog in front of an unrelated tap.

  Two rounds of fixes could only reduce the frequency, never reach zero. Round one moved
  the answer to module scope + `localStorage`, because three components each built their
  own parallax and per-instance state meant every movie you opened armed another listener
  and another dialog ("It's annoying how often cinema roll is now asking me for permission
  to detect motion... if we can't reduce the number of times that it asks then we should
  just get rid of that feature", 2026-08-22). That cut it from once-per-movie to
  once-per-launch. Natalie then reported it again against the fixed build — "it should
  only ask once and then remember that" — because once-per-launch is still the floor of
  that approach. Matt's call, 2026-08-24: "if we can't reduce the number of prompts for
  the parallax feature, let's just go ahead and lose it."

  The lesson is about the trade, not the plumbing: a decorative effect cannot justify a
  recurring system prompt. If a future feature needs a revocable permission, ask only from
  an explicit user action that wants it, degrade silently when it's gone, and never re-ask
  spontaneously.

- **Poster/photo rows: images edge-aligned, text flows.** In any horizontal
  row of posters or photos, every image's top AND bottom edge must line up:
  fixed image height + `align-items: flex-start` on the row. Text below an
  image may grow to any number of lines — never clamp, ellipse, or
  fixed-height it; the cards just get taller (2026-08-15).

- **No emojis in the UI.** Blanket rule (2026-08-15, after the category-row
  crown): never use emoji glyphs in designs — status marks, winner badges,
  decorations, anything. Use Bootstrap Icons (`bi-*`) with explicit colors
  (gold `#ffd700` for winner marks) or plain styled text instead. Existing
  emojis elsewhere in the app are sweep candidates when touching that code.

- **No left-edge accent bars** (the Bootstrap-ish colored strip on a panel's left
  edge as the only stroke of color) — he's said he's "not that into it" (2026-08-15,
  Trophy Case films panel). Prefer neutral surfaces (#161616/#2e2e2e border) and show
  selection/focus by dimming siblings + subtle scale, not colored outlines. Several
  older screens still carry left-accent banners (Reel Wordle/Connections/Clue Budget
  result banners, target-clues) — sweep candidates, don't add new ones.

## The Rate page and movie detail page run a size dial

`src/assets/scss/_detail-scale.scss` (2026-10-04, Matt: "the text and just generally
the scale of the content on both the rating page and the movie detail page to be a
little bit bigger"). `$detail-scale` (1.12) is the one number; both page roots
`@include detail-scale-root`, and every font size there — and in DetailSection,
RatingSelect, ToggleableRating, FriendsWhoSaw — is `ds(...)`, which falls back to 1
anywhere the dial isn't on. The Cover Flow strip resets it to 1. Write new sizes on
those screens as `ds(0.8rem)`, never a raw rem/px; `detailScale.test.js` fails on a
raw one. Chosen over CSS `zoom`, which skews measured rects and scroll offsets on iOS.

## The Web is the one screen that hides the shared header

`WebScreen.vue` commits `setShowHeader(false)` in `created` and `true` in
`beforeUnmount` (2026-09-13: "it's hard to get it to use the whole screen... maybe just a
redesign so that it uses more of the real estate"), and lays itself out as a
`100dvh` flex column with the canvas taking everything between a compact head and a
one-line foot. That `100dvh` on a routed root is deliberate and is NOT the phantom-scroll
trap below — that trap is a full viewport stacked *under* the header. Games keep the
header (with their own banner, see Six Degrees); don't hide it anywhere else without
the same restore-on-unmount, or the next screen inherits a headerless app.

## One gap under the header: `$screen-top-gap`

Every non-game screen starts the same distance below the header (2026-10-09: "make sure
that we have that same consistent gap across all of the various pages"). `_screen-top.scss`
holds the one value (0.5rem); a screen root's `padding-top` is `$screen-top-gap` and its
first child (tab row, title) has **no top margin**, so the two never stack. BackLink needs
no reserved room — it floats over the header banner; the old 2.5rem "safety margin" was
dead air. Insights has no root padding, so the gap sits on `.insights-tabs`. A new screen
joins `screenTopGap.test.js`. Games keep their own padding (their banner differs).

## Layout traps that have bitten here

- **Don't put `min-height: 100vh` on a routed component's root.** `.cinema-roll` and
  `.app-main` already handle full-height layout; adding it produces a phantom
  header's-worth of empty scroll on every such page. This was true of 13 components at
  once.
- **Adjacent margins collapse to the larger.** Halving one side of a gap changes nothing
  if the other side dominates — reduce both, and check which rule is actually winning
  before assuming your edit did anything.
- **A percentage height on a flex-sized parent silently does nothing.** Cap by height and
  let `aspect-ratio` derive the width; cross-axis `stretch` sets height but lets flex
  pick the width.
- **A form control's UA-imposed minimum width beats `width: 100%`.** `datetime-local` in
  a narrow Bootstrap column overflowed horizontally and latched the iOS layout viewport
  wider than the screen. `min-width: 0` on `.form-control`/`.form-select` is the fix.
- **Bootstrap's data-api handlers run in the CAPTURE phase**, so `@click.stop` inside a
  widget cannot stop them. `EventHandler.on(document, evt, selector, fn)` passes its
  `delegation` flag straight into `addEventListener`'s third argument. Consequence: a
  `.dropdown-menu` nested INSIDE its own `[data-bs-toggle="dropdown"]` button is shut by
  every click in it, because the document-level toggle handler fires before anything in
  the menu sees the event. Two rounds of `@click.stop` failed against this before it was
  reproduced in an isolated page (2026-08-26). Keep the menu a SIBLING of the toggle —
  Bootstrap's own btn-group structure. Note also that this only survives because Vue
  builds the DOM programmatically; the same markup written as plain HTML has the `<ul>`
  hoisted out of the `<button>` by the parser, so a static-HTML test of it is testing a
  different tree.
- **`.home .results ul { width: 100% }` catches the sort dropdown too.** It was invisible
  for as long as the menu lived inside the 157px toggle chip — 100% of a chip looks
  exactly like a compact dropdown — and became 800px the moment the menu was re-parented
  to the full-width `.btn-group`. The menu opts out with `ul.dropdown-menu { width:
  max-content }`; the **type selector is load-bearing** (0,4,1 against that rule's 0,2,1),
  not decoration. General lesson: a broad element rule under a page class can be masked
  for years by the containing block it happens to land in, and surfaces the moment
  anything re-parents.
- **Don't wrap a chip in `.results-actions`.** Those buttons take their width from
  `flex: 1 1 0` on the button itself, so any wrapper resizes the row. Colours are pinned
  per chip by a `chip-*` class (2026-10-24; they used to be `:nth-child(N)`, so an
  inserted chip shifted every colour after it). The sort chip must stay LAST (its menu is
  a sibling). **The bar is closed at seven chips** (Matt, 2026-10-24, pulling an Awards
  chip the day it shipped: "there's no room for new colors. I don't want anymore on
  there"). Find a new destination a home somewhere else.
- **An invisible full-height overlay for a gesture will eat real taps.** `BackLink`'s
  20px edge-swipe strip silently ate the leftmost button on every game screen. Listen on
  `window` and filter by touch origin instead.
- **`v-show` does not hide a Bootstrap display utility.** `v-show` writes an inline
  `display: none`; `.d-flex`/`.d-block`/`.d-grid` are `display: … !important`, and
  `!important` in a stylesheet beats a plain inline style. `v-show` on such an element is
  a **silent no-op** — the tiebreak poster row stayed fully laid out under its own loading
  spinner and visibly dropped 180px. Toggle a class you own (`visibility: hidden` keeps the
  space reserved and refuses taps), or put `v-show` on a wrapper that carries no `d-*`
  class. **jsdom will not catch this**: no Bootstrap CSS is loaded there, so a test
  asserting `element.style.display === 'none'` passes against the broken page. Assert the
  class instead.
- **A loading state that replaces content must overlay it, not precede it.** Two siblings
  in normal flow means the content moves the moment the indicator leaves. One
  `position: relative` stage + an `inset: 0` indicator over a hidden-but-present row
  costs zero layout shift.
- **A long press on an image or link is iOS's too.** `-webkit-touch-callout: none` stops
  the menu and link preview but NOT the drag-and-drop lift, which zooms the picture under
  the finger around half a second in. Any hold gesture on a poster needs `draggable="false"`
  on the `<a>` and `<img>`, `-webkit-user-drag: none`, and should act on the hold itself,
  not the release (Showtimes' Got tickets, 2026-11-03: "it kinda like zooms in the photo").
- **A full-screen overlay must hold the page behind it.** `position: fixed; inset: 0`
  does not stop iOS scrolling the document underneath. Use the
  `backgroundScrollLock` mixin (lock on open/mount; it releases on unmount) and give
  inner scrollers `overscroll-behavior: contain`. Wrapped shipped without it and the
  Settings page scrolled behind the cards (report, 2026-12-06; `wrappedScrollLock.test.js`).
- **Wrapped cards share as pictures (2026-12-07).** The Share button beside the deck's X
  draws the card on screen to a 1080 x 1920 PNG: `wrappedShare.js` (pure layout, tones
  copied from the deck's `.wrapped-tone-N` and held together by `wrappedShare.test.js`),
  `utils/drawWrappedShare.js` (canvas; TMDB images with crossOrigin + `?canvas=1`, as
  LibraryPoster). The picture is built half a second after a card settles, so the tap can
  call `navigator.share` inside the gesture iOS requires; a late build or a refusal shows
  the picture to press and hold. Counted as `wrapped-share-<card>`. A new card field the
  deck shows needs a place in the layout too.
- **Touch targets: 40px minimum.** Anything smaller gets reported as "the button doesn't
  work."
- **`transform` only during drag** — combining it with `filter`/shadow left visual trails
  on real devices.

- **No `content-visibility: auto` on anything holding a lazy-loaded image.** In WebKit
  (every iPhone) the skipped contents are invisible to IntersectionObserver, so
  vue3-lazyload's 1200px head start never fires and posters load only once on screen.
  Measured in Playwright WebKit 2026-10-28; Chromium doesn't show it. Removed from the
  Home grid card for that reason.
- **Never tie a fixed bottom control to `env(safe-area-inset-bottom)`.** iOS Safari
  changes the inset while its toolbar collapses mid-scroll, so the control jumps (the
  bug button, 2026-10-28). Use a fixed distance that already clears the home indicator.
- **The bug button lives in the TOP-RIGHT corner** (Matt, 2026-11-15, after it rode
  up off the bottom yet again: "find another place to put the bug button"). It sits
  under the status bar (`--safe-top`), in the 75px the scroll-to-top strip leaves free,
  and BELOW every pop-up (z-index 990, under PersonModal's 1000) so it can never cover
  a dialog's close button; its own report box stays at 1200. Bottom-pinned buttons are
  what iOS's phantom keyboard moves, and screenPin can't always tell (it judged the
  button "already at the bottom" 293 times while it floated mid-screen). History: it
  was bottom-right, bottom-left (2026-10-29), briefly a right-edge tab; don't move it
  back to the bottom without asking. A new screen with something in its top-right
  corner must leave room (the Web screen's head pads 60px on the right).
  `BugReportButton.test.js` pins the corner and the stacking.
  **The top can scroll away too (2026-12-09):** iOS sometimes carries fixed things along
  with the page (drift 121 at scrollY 121), which took the top-right button off the screen
  as Matt scrolled. `screenPin.js` now has a top probe (`top: 0`) beside its bottom one;
  when it reads off by 8px or more (`topDriftFor`), top-pinned things slide back by that
  much. `screenPinTop.test.js`. The other apps' copies don't have this yet: Matt's call.
  Every pop-up must sit ABOVE 990 — the Wikipedia pop-up (`InsetBrowserModal`) was still at
  z-index 5 and its X hid under the button (report, 2026-11-27); now 1000, teleported to
  body. A new overlay with a top-right close needs the same; `InsetBrowserModal.test.js`.
- **Anything fixed or sticky to the bottom of the SCREEN carries `data-pin-bottom`.**
  iOS's phantom keyboard (visible view ~511 of 812, no keyboard up) hangs such things
  from the shrunken view, so they drift up mid-screen. `src/utils/screenPin.js` (house
  module, unchanged per app) slides back only `.bug-trigger` and `[data-pin-bottom]`.
  The Rate screen's neighbours strip lacked it and drifted on a re-rating (2026-12-02).
  A thing that can be unpinned (that strip's pin button) carries the marker ONLY while
  pinned; bind it as `:data-pin-bottom="pinned ? '' : null"`. Things pinned inside a
  scrolling panel (`position: absolute` sheets) don't need it. Short-lived toasts were
  left without it.
  The Rate screen's neighbours strip pads its foot a fixed 10px, not the home-bar inset (report
  2026-12-17: ~34 points of empty band "moved it up off the bottom"), and on a screen under 720
  points tall (the folded Duo) its posters cap at 56 wide (`coverFlowMaxPoster`, by
  `screen.height` so the phantom keyboard can't resize it). `rankNeighbors.test.js`.

## Mid-drag state and animation

A helper that mutates reactive state as its last act, followed by more mutations in the
caller, **paints an intermediate frame** — `await` yields to Vue's scheduler in between.
Keep such mutations in one synchronous block. And `v-for` keys must be identity-based,
never array indices, or insertion makes Vue reuse the wrong DOM nodes.

## Measure at phone width

`.random-banner` is `display: none` above 600px. A desktop-width measurement is of a
layout no phone ever sees — this produced a confident "it fits" that was wrong by 240px.
Force the mobile header and a ~390px container when checking fit.

## Launch splash (2026-10-20)

`index.html` paints `#212529` inline and shows a `.launch-splash` (icon + name) inside
`#app`, which Vue's mount replaces — nothing hides it by script. iOS launch images live
in `public/img/launch/` (not precached), drawn by `scripts/generate-launch-images.mjs`
to the same layout; re-run it (it prints the `<link>` tags) if the icon, name or
background ever changes. `launchSplash.test.js` guards it.

## The status bar band: `--safe-top` (2026-11-12)

`viewport-fit=cover` draws the installed app under the clock and Dynamic Island,
and iOS now blurs that band. Anything pinned to the very top of a screen (back
buttons on the headerless movie and Rate pages, BackLink over the header banner,
the Web screen's head) adds `var(--safe-top, 0px)` (defined in App.vue; 0 in
Safari). Backdrops may still fill in behind the island. `safeTop.test.js` lists them.
In the installed app the 8px top line (`--top-strip`, App.vue) also lies over the
page top: BackLink and the bug button get the line's height + 5px in App.vue's
standalone block (2026-12-03). A new top-pinned thing measured from the page top does too.

## The Duo's layout is every screen's layout (2026-12-12)

It began as the iPhone Duo's own (the section below, 2026-12-09). After four days Matt asked
for it everywhere: the poster wall and the notice tile on "the regular iPhones", and "a lot of
the lessons we've learned from the duo could be applied certainly to the iPad for portrait and
landscape … [and] to larger screens … put some love onto those other screen sizes". So:

- `duo.is` is true on EVERY device and `html.duo` is always set. The page's width picks the
  shape: under 600 points is `duo-folded` (a phone: ordinary header and rainbow bar, the wall
  four cells across, the notice a tile in the wall); 600 and over is `duo-open` (an iPad, a
  desktop window, a phone on its side: the one-line header, the rainbow down the right edge,
  the wall, the two-page film and Rate pages), plus `duo-tall` when that page is upright.
- `duo.phone` / `html.duo-phone` is the real Duo (known by its screen's shape). Use it for
  anything about that phone's BODY: the status column's colour, no top strip, a film page with
  no right margin. `html.duo-native` is still only the shell.
- A wide wall gets more cells, not bigger posters: `wallCols(mode, width)` in `duoMosaic.js`
  (about 150 points a cell: 6 on an upright iPad, 8 sideways, 9 at 1440, 12 at 1920). Home
  hands the count to the grid as `--wall-cols`. Any new "open" layout must be looked at from
  600 points to 1920, not only at the Duo's 867.
- Matt does NOT want the rainbow bar changed on phones, nor the shell's search band brought to
  them. He does not like a year stepper: a year is always the row of years (tap the one that
  is on to take it off).
- Brought over the same day (1.162.0): **Settings is its own screen everywhere** (the rest of
  Home steps aside, its rainbow button becomes a house; two columns when open; outside the
  shell the open header's room is kept by leaving the search box's block in place, hidden);
  **Watchlist Years is a wall** on every screen (two across on a phone, `auto-fill` at 170
  points when wide); Film Club Activity posters grow to 720 on a tall wide page.
- The wide pass (834x1178, 1210x624, 1440x900, 1920x1080, by screenshot): Insights People is
  an `auto-fill` grid, Overview's facts run up to four a row, Your theaters is a 760-point
  column, Showtimes fits what the width holds. Left alone on purpose: the Awards tab's
  980-point column, the newsletter, the Trophy Case, the games hub.
- "Check everything" (1.162.1): every route photographed at 390x760, 834x1178, 1210x624 and
  1440x900, and twenty of them compared on a phone against the build from before the layout
  went everywhere (identical but for the intended wall, notice tile and larger rows). Fixed:
  a game on a wide page wears its art as a nameplate and plays in an 820-point column; on a
  phone the version moves off the game's lettered name; the Places map and the Club Venn are
  capped to the screen's height; a poster GROWN to fill a short list never spans more rows
  than the screen holds (an earned 9+ tile still may); the Web's title cleared the back link
  (it was covered on every screen, phones included).

## The iPhone Duo has its own layout (2026-12-09)

**Inside the iOS shell the rainbow lives in the phone's column (2026-12-10).** Matt runs Cinema
Roll in a native frame on his Duo (`docs/ios-shell.md`); there the page covers the strip under
the status column, `html.duo-native` is set, and Home's rainbow bar stands in that strip, folded
and open. There it runs UPSIDE DOWN (2026-12-12, "I keep reaching for the sort at the top"):
Sort (violet) under the head, Settings (red) at the foot, by `column-reverse` on the bar's
`.btn-group` (the sort chip stays last in the markup); its menu hangs down from under the head
and the home-bar strip at the foot is red. Other screens' bands still run red-first with violet
Back at the foot; Matt may want those flipped too. Everything below still describes the website and Home Screen app on the Duo, which
nobody else's phone sees either. A new screen-spanning `position: fixed` layer must be added to
the `duo-native` list at the end of `duo.scss`.

Matt's phone is a folding iPhone Duo. `src/utils/duo.js` knows it by shape (an iPhone
whose screen is squarer than 1.6 to 1; Safari can't see the fold) and puts `duo` plus
`duo-folded` or `duo-open` on `<html>`; a fold or unfold is only a resize. **Everything
Duo-only lives in `src/assets/scss/duo.scss` behind `html.duo`** ("we need to maintain
the layout for non-Duo phones … leave it the way it was"); `duo.test.js` fails on any
rule there that isn't scoped. Don't put Duo rules in component styles.

- **The phone's own column** (clock, Wi-Fi) runs down the right edge, 84 points, outside
  the page. A web page can't draw in it. iOS paints it the BODY's background colour and
  follows changes live (measured in the iOS 27.2 Duo simulator: red body over a blue
  html gave a red column). `duo.js` therefore sets the body to the routed screen's own
  background after every navigation (`columnColourFor`; `!important`, because the app's
  body colour is), so a black film page gets a black column with no per-screen rule.
  FOLDED, on a screen with the banner header and no colour of its own, the column takes
  the banner photo's main colour instead (`bannerColour.js`: heaviest of twelve hue
  families, held dark-to-middle; a black-and-white photo gives grey). The folded page
  beside a plain grey column was "just so bland … pick a color from the banner image".
  `.cinema-roll` paints its own `#212529` on the Duo so the tint stays in the column.
- **The header shows the banner photo WHOLE or not at all.** Folded, the Duo keeps
  every phone's header ("it looks good on the folded phone"). Open, there is NO photo:
  one short black line (`--duo-band`): the bug button small at the LEFT edge ("too
  prominent" in the corner; back links shift right of it), the name plain at the right
  (no corner box; that belongs to the photo) with the version tucked under it. No rule
  under it (a rainbow one "competes with the rainbow bar on the side"). On Home the header floats
  and the search box shares the line; its block has a `min-height` of the line, never a
  negative margin (that let the top row of posters slide over the rule on the phone).
  Tried and thrown out, in order: no banner with a small name top-left ("kind of just
  vanishes"); the banner cropped into a wide thin strip ("partial pieces of images …
  not a viable strategy"); the banner whole as a frame in the corner ("looks bad").
- **No `.top-strip` on the Duo** (`--top-strip: 0`): its status bar is down the side, so
  the 8px line guards nothing and showed as a grey bar ("it looks bad").
- **Home, OPEN, is the "rainbow spine"** (picked from four mockups): posters edge to
  edge and the SAME rainbow bar (same buttons, icons, order) stood on end down the
  FULL height of the right edge beside the phone's column: narrow strip, large icons,
  the count's "(avg)" word under its number, the sort arrow under its icon, the sort
  menu pinned to the screen beside it. A compact block of square buttons centred on
  the edge was tried: "that's awful, and I hate it. It has to go full height, or else
  what's the point?" Folded, the bar is every phone's horizontal one ("leave it like it
  used to be"). Folded Home keeps the phone's 1rem inset on BOTH sides. Running to the
  right edge was tried and undone: with the column tinted from the banner, "we do
  actually need some padding between the content and the side bar". (The folded film
  page still runs to the edge: its column is its own black.)
  Open-spine details he has ruled on: icons 1.35rem (1.6 was "10% too large"), the sort
  chip's icon AND arrow both drawn smaller so the pair takes one icon's width on one line
  (arrow under it, or beside it at full size, "doesn't look right"), the sort menu growing up from
  the bottom of the screen beside the sort button.
- **A fold must never be missed.** `duo.js` re-reads the shape on resize,
  orientationchange, pageshow, focus, visibilitychange, visualViewport resize and a
  ResizeObserver on `<html>`, each time again at 150/500/1500ms, takes the larger of
  `innerWidth` and the root's `clientWidth`, and remembers the phone is a Duo
  (`localStorage cinemaroll.isDuo`). With `resize` alone, an unfold once left the
  wide-screen poster chain showing ("we need to make sure that we don't miss that check").
- **The bug button**: top-right when folded and on the open film page; at the left end
  of the header line on open screens that have the header. It was parked mid-screen on
  the open film page once: "pinned awkwardly in like the middle of the screen".
- **The poster wall** (`assets/javascript/duoMosaic.js`): a film's SCORE picks its
  poster's size ("we should have that size difference mean something … rated higher get
  larger posters"): 9+ the biggest (half width open, full width folded), 7.5+ a 2x2,
  the rest one cell, packed in order onto six cells across (four folded). **Order comes
  first** (report 2026-12-26: "Making the order discernible should be a higher priority"):
  each film's corner comes after the film before it, left to right then down. **And no
  poster is ever shrunk** (the same day, on the cure that shrank high scores at a row's
  end: "we lose a lot of our cool multi-size layout … maybe we just need empty spots"):
  a film that doesn't fit where it comes up moves on to where it fits at full size, and
  the cells it passed are HOLES no later film fills (`wall.holes`, non-enumerable, runs
  of cells with the film's index). The hole just before its film is that film's
  CAPTION. A hole then slides in among the posters just before it on its row (those its
  height or taller, `spread` in duoMosaic.js; the row picks the spot, so it never moves
  between visits; never the wall's first cell, never before a film with its own hole),
  because otherwise holes always sat at the right edge (2026-12-27). `WallHole.vue` is
  the page's black, saying the order's landmark (`wallMarks.js`: month + year watched,
  release year, first letter; other orders none) for the film after it, and the hole
  prefers a spot where the landmark changes. Turned down: words (score, title, year,
  "It looks dumb"), then the film's backdrop ("looks like some movies are listed
  twice"). The one exception to "never shrunk": a poster bigger than 2x2 that would
  leave `SHRINK_AT` (3) or more cells empty is a 2x2 when that leaves fewer. Growing a short list may never add a hole. `duo.test.js` "the wall
  reads in order", `WallHole.test.js`. A 4px line of the page
  separates tiles (without it the wall was "pretty overwhelming"); row height comes
  from the wall's width in container units. Placement reaches the
  `<li>` as an inline style through DBGridLayoutSearchResult's `tileStyle` prop (the
  component has three roots, so a style on its tag is dropped); big tiles load a
  sharper poster. One-to-four-film lists keep the old count classes. The first try
  sized by position in the list and was replaced the same night.
- **Home's notice is a strip on the Duo, not a card** (2026-12-10: the card "doesn't
  look great on the Duo … rethink how that messaging is presented"). Every
  `.home-notices .prompt-card` becomes a flat full-width strip: badge, words, the action
  as a 40-point pill at the right end, the X. Open, label and words share one line and
  the strip sits directly under the header line. It is CSS only, hung on the shared
  shape (`.notice-slot > .prompt-card > .prompt-body > label/text/action`), so a new
  notice gets it free if it keeps that shape; the odd ones have their own rules
  (`.friend-request-row`, `.imported-ratings-actions`, `.setup-prompt`,
  `.letterboxd-import-prompt`). An opened chore's form (`.tweak-container`,
  `.stickiness-container`) is not a `.prompt-card` and is untouched.
- **Home's notice is a pane IN the wall, open AND folded** (2026-12-10; folded asked for the same
  evening: "the notification banner is still just at the top and it doesn't look good";
  `PANES.folded` starts 2x2 since a folded cell is about 85 points wide). First, open: on the strip: "The alert banner
  looks bad … a pane that fits into the grid in the top right … the posters flow around
  it … different size boxes based on what the alert needs"). `duoMosaic.js` `PANES` are
  whole cells at the wall's top right (2x1, 3x1, 3x2, 4x2, 6x2); `mosaicLayout`'s `reserve`
  packs the posters round them; Home stands the ONE `.home-notices` section over the hole
  (`.as-pane` + an inline box from `paneBox`; the section stays where it is in the
  template). `measureDuoPane` starts each notice at the smallest pane and steps up while
  its card runs past the box. Only when the main wall is showing and the notice is a
  `.prompt-card`, the placeholder, or (since 2026-12-11) the FORM a chore opens into: a
  grouped search, an empty list and Settings open keep the strip.
  **The pane is sized to what is in it NOW** (Matt, 2026-12-11, the tiebreak cut off inside the
  small card's pane: "you may have set the sizes for these alert boxes based on their smallest
  content, not on their largest"). A chore opens into its form inside its own component, so
  Home is not re-rendered and `updated()` never ran the measure: `watchDuoPane` now watches the
  notices section (MutationObserver) and the showing slot (ResizeObserver). The size key is
  shape + notice + kind (card / form / placeholder); a form starts at `PANE_FORM_START` and
  steps up while the slot runs past the pane; the ladders end 4x3 and 6x3 open, 4x4 folded.
  A new notice or form needs nothing, but LOOK at it opened, not only as its card.
  **The pane's look (2026-12-11: "they're all pretty mid. I'd like them to look a lot nicer"):** a
  notice is a TILE of flat colour among the posters, in its kind's own colour (gold awards and
  Showtimes, blue tiebreak, green stickiness, violet friends; read off `.prompt-badge-*` with
  `:has()`), dark type on it, a large plain glyph with no badge circle, the words at 1.12rem
  bold, the action a solid dark button across the pane's foot. App notices (`-app`) stay a dark
  tile with a light button, since their contents (the set-up list, the Letterboxd import) are
  drawn for dark. An opened form is a dark pane, centred. Colours come through `--pane-ink`,
  `--pane-soft`, `--pane-button`. **Growing:** `fitDuoPane` finds the smallest size that holds
  the content in ONE go (it tries each width on the section with transitions off), the pane's
  box transitions, and `flipWall` (watcher on `duoPaneShape`, before the redraw) glides the
  on-screen posters from where they were to where they are. The column's search button with
  a search on is the magnifier STRUCK THROUGH (`::after`), not an X in the lens ("looks bad").
  **The box grows too (same day: "the box just sort of grows in one snap").** Two causes: the
  size check tried widths on the live box while it was mid-transition, which stops a transition
  dead (`duoPaneBusyUntil`: no fitting for `PANE_GROW_MS` after a size change, then look again);
  and a chore swapping card for form leaves the slot empty for a moment, which must not drop
  pane mode (it waits 900 ms before believing an empty slot). `PANE_GROW_MS` (460) is the pane's
  CSS transition and the posters' glide; change them together. Every `.as-pane` rule starts `html.duo`,
  `html.duo-open` or `html.duo-folded` (duo.test.js). Home has SEVERAL roots, so `this.$el` is not the
  page in the built app: measure from `this.$refs.homeRoot` (until this was found,
  `measureDuoScreen` never ran in production, so "a short list fills the screen" only
  worked in tests).
- **Settings, open, in the shell: two columns that never re-deal** (2026-12-11: opening Prompts
  moved it "from the top of the second column back to the bottom of the first", and the tops were
  "misaligned"). The body is CSS columns, but the second column starts at a FIXED group
  (`break-before: column` on the first group of the second half, picked by a pair of
  `:nth-child():nth-last-child()` selectors per count of groups, 4 to 21), so an opened group only
  lengthens its own column. No group has a top margin. A new settings group needs nothing.
- **In the shell the column is never left bare, and never orange** (2026-12-10, a search with no
  library results, folded: the bands gone, an orange block down the column, the logo under the
  Wi-Fi ring). Home's bar renders whenever `spineAlwaysOn` (shell + library loaded), results or
  not; `paintColumn` never uses the banner tint when `duo.native` (the shell has no banner);
  `nativeStatusHeight` refuses a measured height under `NATIVE_STATUS_FLOOR` (150 folded, 90
  open) and uses the fixed one. Why the shell reported 124 folded was NOT found; if the head
  sits wrong again, log `window.__cinemarollStatus` from the phone.
- **In the shell, search is ONE band across the top of Home** (2026-12-10, the fourth place tried
  that day; Matt: "Once there's a search there's no obvious way to clear it … Years interfere
  and the chips don't really fit. Let's make something clever and perfect"). Rejected before it,
  in order: the box sliding out of the column level with its button (it lay over the posters), the
  chips as a tag over the posters ("awkward and broken looking"), the chips small in the column
  (they pushed the bands down and didn't fit; a year chip brought every year with it). Now
  `.search-bar` and `.active-filters-section` are sticky rows at the top of the page, the head's
  dark, from the left edge to the column: the box while typing or while words are in it
  (`home-search-open`, `home-has-text`), under it the chips at a readable size, a year as a
  STEPPER (`.year-stepper`: back, the year, on, X; the scroller is hidden there), and one
  **Clear** at the right end (`.band-clear`). Nothing searched, nothing shown. The column's search
  button is ringed blue while `spine.queryActive`. Put away, the box has no height but is NOT
  `display: none`: NativeSpine focuses it in the tap, or iOS won't raise the keyboard.
  Suggestions open down from the band; the quick filters are a sheet under it. The band's extra
  parts (`.search-clear`, `.year-stepper`, `.band-clear`) are in the template for everyone and
  hidden outside the shell. The column never holds chips again.
  **Second round (2026-12-11):** the band GROWS into place and folds away (keyframes
  `duo-search-band-grow` / `duo-search-chips-grow` in Home.vue, since duo.scss may only hold
  `html.duo` rules; closing is a max-height transition); it has 14 points of air above it ("too
  tight to the top edge"); put away it takes NO space and pulls nothing up, so the posters keep
  the page's top padding (a negative margin on the zero-height box had "smashed" the grid to
  the top: it now applies only while `home-search-open` or `home-has-query`). **The column's
  search button clears**: while anything is searched it is the magnifier with an X in its lens
  (`.spine-search-x`), ringed blue, and a tap calls `clearSearch()` (spine.js; Home registers
  `clearAllFilters` with `setSearchClearer`). Otherwise it opens search, and a plain X puts an
  empty search away. The band's own Clear stays. Home re-measures the notice pane and the
  screen's rows whenever either band row changes height (`measureSpineFilters`'s observer).
  **The tap-to-top strip is 14 points tall in the shell** (report 2026-12-14: the years "I would
  expect to be able to slide back-and-forth … but I can't"). At App.vue's 40 it lay over the middle
  of the band's row of years, so a swipe there hit the strip, not the row. 14 is the band's
  padding-top; anything new at the screen's top edge in the shell starts below it.
  `nativeSpine.test.js` holds the two together.
  **Opened far down the list (report 2026-12-29):** the box sat off the top of the screen. Focusing it
  raises the keyboard and iOS pans the VISIBLE page down (visualViewport.offsetTop), while sticky
  `top: 0` is the layout top. While search is open Home runs `holdSearchBand` (`utils/searchBandHold.js`),
  which puts the pan on `--search-band-shift` and duo.scss adds it to the band's and chips' `top`; and
  scrolled down, NativeSpine puts the band in its open place with no slide (`search-band-instant`)
  before focusing, so there is nothing above the screen for iOS to reach. `searchBandHold.test.js`.
  **Third round, same day:** the first animation clipped the box while the band grew, and on
  the phone "the input itself kind of snaps into place … then the gray around it expands and it
  looks janky". Now the band SLIDES down from above the top edge (`transform`) while its room
  opens at the same pace (`max-height` to the exact 62 points, 96 with a suggestions line), all
  transitions, both ways; never rely on `overflow` inside keyframes. The box is `line-height:
  40px; margin: 0 !important` there: the page's own rule lifts a focused box 6 points, which
  left its words high in the pill.
- **A chip left on narrows the next search, so Home says so.** When a typed search finds nothing
  while chips are on, `.filtered-miss` reads 'Nothing matches "simple plan" within 1998. That is
  all that was searched.' with **Search my whole library** (`searchWholeLibrary`: drops the
  chips, keeps what was typed). The year strip in the column only ever shows while a year chip
  is on; Matt met it with a 1998 chip he had forgotten ("some things it didn't find that are
  definitely in there").
- **Films to add are dark tiles in a grid** (`MediaResultGrid`, everywhere it is used): whole
  titles, `auto-fill, minmax(96px, 1fr)`, six quick picks not three. The white Bootstrap cards
  with titles cut at thirteen letters are gone.
- **The wall is for EVERY list on Home**, each group of a person search included, however
  short (it used to skip lists under five and flatten short ones; "make sure that
  you're applying that across the board"). Only walls over eight rows get the
  level-bottom pass.
  **A short list fills the screen** (report 2026-12-11, two films filtered: "both small
  … it should try to use most of the screen real estate"). Home measures the wall's
  width and the screen below where it starts (`measureDuoScreen`, `screenRows`); when
  the wall at earned sizes is shorter, every tile grows by the same step while the wall
  still fits (under half a row may run past) and no tile is shrunk, so the score order
  holds. Each group of a grouped search gets half the screen, so one section never runs
  a screen tall. Lists still loading, and walls already a screen tall, are untouched.
- **A film's page is the "open book", only when OPEN**: the poster replaces the backdrop
  (`duoPosterPath`) as the left page, with no title over it, and the whole existing page
  is the right page, nothing removed ("I don't want to lose any information"). The right
  page is its OWN scroller and the screen is locked to 100dvh, so the poster can't move
  (sticky was the first try and drifted on his phone). A finger on the poster scrolls
  the right page too, with no rubber-band (`duoPosterScroll.js` takes the touches over;
  "no matter where I scroll"); it leaves a touch alone until it has moved 8 points, or
  the back link on the poster never gets its click. Anything on that page that
  scrolls the window needs an open-Duo branch (`scrollArtworkIntoView`). The film page
  has NO right padding on the Duo, folded or open: the phone's column is the margin. Folded it is every
  phone's page (the full-screen poster was tried: "closed … we should still use the
  banner image").
- **The Rate page is the same open book, only when OPEN** (report 2026-12-12: the wide
  backdrop banner "doesn't fit the shape"). RateMovie's `duoPosterPath` (your custom
  poster first) replaces the backdrop as the left page, with Rate / Edit rating and the
  editable title and year still over its foot; the form is the right page, its own
  scroller at full half width (no 650-point column), and a finger on the poster scrolls
  it (`onPosterTouch`, sparing the back link and the title editors). The neighbours
  strip is sticky inside that scroller, so it still pins to the right page's bottom. The
  after-save scroll to top scrolls the form there, not the window. In the shell the Home
  link stays hidden and violet is Back as everywhere. `RateMovieDuoBook.test.js`.
  **The form's page scrolls up and down only** (report 2026-12-13, in the shell: "sliding
  side to side"): a scroller with `overflow-y: auto` also scrolls sideways once anything
  in it is too wide, so it has `overflow-x: hidden`. The neighbours strip's negative
  margins must equal the page's padding; the shell's right padding is 0.75rem, so the
  strip's right margin is -0.75rem there. Change one, change the other.
- **Open and upright is a third shape: `duo-tall`** (report 2026-12-12: the film page's
  two-page spread "doesn't really fit this shape" when the open phone is turned to portrait).
  About 669x951 (Safari's page ~585 wide; the phone's column stays on the RIGHT). `duo.js`
  keeps `duo-open` on and adds `duo-tall` (`duo.tall`), so every open layout that fits the
  width stays: Home's wall and spine, the notice pane, Settings' two columns, Showtimes three
  across, Watchlist Years four across, Insights, Film Club, games, the Web, Wrapped (all
  looked at upright in the shell and Safari the same day). Only the two-page BOOKS stand
  down: the film page and the Rate page are the folded page there (banner on top, the page
  scrolls). In JS that is `duoBook()` (open AND not tall), never `duo.open`; in duo.scss
  every book rule is `html.duo-open:not(.duo-tall)` (`duo.test.js` checks). Upright in
  Safari the header's search box stops short of the name. A new screen is looked at in
  all three shapes: `node scripts/preview/screen-tour.mjs <dist> <out>` (SHAPES=
  shell-portrait,safari-portrait,shell-open,shell-folded) photographs every main screen.
- **Other screens** were looked at one by one at both sizes (2026-12-09). Open, Insights
  drops its 600-point column and Showtimes goes three across; the rest already fill
  the width. A new screen should be looked at with `duo` sizes before it ships.
- To look at it without the phone: Playwright WebKit with an iPhone user agent,
  `screen` 466x678 + viewport 382x678 (folded) or `screen` 669x951 + viewport 867x669
  (open). The open sizes are Apple's published ones, not yet measured on the phone.

**In the shell the phone's column is the navigation (2026-12-10).** "Use that right-hand bar
as navigation on whatever content we're looking at … the colors are always there … common
buttons should stay in the same spots", and "lose that top bar entirely". From the top of the
column (`NativeSpine.vue`, drawn only for `duo.native`; styles at the end of `duo.scss`):
- **The head**: the name in Lobster (tap = Home; this is the branding now), then search and the
  bug button side by side. Search slides Home's own search box out from behind the column and
  back in on blur; from another screen it goes to `/?spine=search` first.
- **Seven bands, always the rainbow's colours.** On Home they are Home's own bar. Anywhere else
  a screen publishes up to six buttons through `utils/spine.js` (`spineMixin` + a
  `spineButtons` computed: `{ id, label, icon, current, badge, disabled, action }`, `null`
  holds a band empty) and violet is always Back (it presses the screen's own hidden back link).
  Film Club, Watchlist and Insights publish their tabs (the current one keeps its colour, the
  rest dim) and their tab rows are hidden; a film's page publishes Add rating / Log it /
  Wikipedia / Web; every game gets New round (red, live only once a round is over), How to
  (orange), its helper (yellow: Hint, Next clue, Undo, Deselect) and Stats (blue) from
  `GAME_BANDS` in `GameHowTo.vue`. Giving up is never a band: the column sits under the thumb.
- **No header at all, folded or unfolded** ("I don't think we really need the banner image
  anymore … that's where the logo was, but that's gone now"). Games wear their art as a small
  nameplate; the head is a fixed dark, not a banner colour. Unfolded, the screen is set at 112.5%.
- **Search's companions hang off the column too.** The lightning bolt's quick filters open as a
  sheet under the search box, over the page ("an awkward panel that's sort of on the page").
  The active-filter chips sit IN the column, small, between the head and the bands; Home
  measures them and the bands start below (`--spine-filters`). A tag hanging over the posters
  was tried first: "overlapping the posters in an awkward and broken looking place". A touch
  anywhere on a chip removes it; a touch anywhere off search puts search and the sheet away.
- **The shell updates itself without a service worker.** The update check used to return
  early when the page had no worker, and the reload waited on one; in the shell the bundle
  check always runs and the reload goes straight to the hard one (App.vue).
- While Settings is open the rest of Home is hidden (`.home-settings-open`): "it shouldn't
  have the grid content below it". Film Club and Watchlist posters are larger on any Duo.
- **Film Club Activity has its own shell sizes** (report 2026-12-10: "small posters crammed up
  at the top"): the Duo sizes subtract a header, tab row and bug button the shell doesn't draw,
  which left 224-point posters over half an empty screen. In the shell the strip runs to the
  build stamp (100dvh minus 166 folded / 185 open, measured in WebKit with the shell's user
  agent), and the width is held to ~85% of the card (`128cqw` tall, the `.cs-section` is a size
  container) so folded the next card still peeks in: 270x404 folded, 323x484 open, no page
  scroll. A strip filling the height alone was wider than the row. Offered if one-and-a-bit
  cards folded feels too much: a two-across (four open) grid. `filmClubFeedSize.test.js`.
- **Watchlist Years is a wall in the shell** (report 2026-12-11, folded: "the posters are all too
  small and way up at the top of my phone"): the Years row passes `grid` to `WatchlistRow`, which
  changes nothing by itself; duo.scss lays it out, under `html.duo-native` only, as two across
  folded (~170x255) and four across open (~200x300), scrolling down, every poster 2:3 so a line
  lines up. Other phones and the other tabs keep the sideways row. The Club tab was offered the
  same and not yet asked for. `watchlistYearsGrid.test.js`.
A new screen with tabs or main actions should publish them; a new game needs a `GAME_BANDS`
row (`nativeSpine.test.js` fails without one).

## Home's notices on the Duo: look at all of them (2026-12-11)
Matt: "There are only so many of these modals. Can you just actually go through each one of them and look at it."
There are thirteen notices (friendRequest, reconcile, rateDraft, letterboxdImport, update, bugFix, showtimes,
newsletter, setup, importedRatings, and the chores stickiness, tieBreak, awards); three open into something
(stickiness form, tiebreak form, the fixed-bug panel). The tester account only ever has a tiebreak, so the others
were never seen until a preview build forced each one on. What that found, and the rules it leaves:
- **`:has()` sees hidden things.** A chore's card is drawn in its own slot even while another notice has the
  pane, so tile colours are scoped to the slot that is showing (`.notice-slot:not([style*="display: none"])`).
- **A form starts at the size it ends at** (`paneFormStart` in duoMosaic.js). Starting small and growing twice
  showed the form cut off for half a second.
- On the Duo, never take a notice's card out of its slot while something it opened is up (the pane goes empty).
- Two-choice rows sit side by side on the open Duo, stacked folded; several friend requests are name, then two
  equal buttons, every row the same.
- After any change to a notice or the pane, look at every notice again in both shapes. The harness is in
  docs/duo-notice-sweep.md.

- **The shell's column head carries the version (2026-12-11).** The header and footer are gone in the shell, and with them the build stamp; Matt relies on it "to know when new code had come in". `NativeSpine.vue` shows `versionLabel()` at the head's foot (`.native-spine-version`, 8px, right-aligned: Matt, "even smaller, and let's right align it"), and `--spine-head` (108px) includes its line. Don't drop it in a redesign.
