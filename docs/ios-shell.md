# The iOS shell (`ios/`), started 2026-12-10

Matt, 2026-12-10: "if we made Cinema Roll a native app, would we be able to use that sidebar
and put our rainbow in there?" and then the two conditions that shaped it: "I want to be able to
just do it the same way that we do now, where you just deploy constantly", and "everybody else
who uses it should see no difference".

## What it is

A Capacitor 7 frame around the live website. `capacitor.config.json` (root, and the copy the
app bundles at `ios/App/App/capacitor.config.json`; keep them the same by hand) sets
`server.url` to `https://cinemaroll.org`, so **every `yarn deploy` reaches the installed app
like any browser**. Nothing under `ios/` needs rebuilding for an ordinary change.

Only Matt runs it: a direct install from this Mac to his iPhone Duo (`sh scripts/ios.sh phone`),
not TestFlight, not the App Store. The install lasts a year (paid developer team). Everyone
else uses the website and Home Screen web app exactly as before.

The page knows it is inside the shell by `CinemaRollNative/<n>` in the user agent
(`appendUserAgent`); `src/utils/nativeShell.js` is the only reader. **Every shell behaviour is
behind `isNativeShell()` or the `html.duo-native` class.** Raise the number when the page needs
to know the shell can do something new, and keep the page working on the older number: the
website updates at once, the shell only when it is reinstalled.

## What the shell is for: the Duo's column

In Safari or a Home Screen web app the page stops short of the phone's status column. In the
shell it covers the whole screen (measured in the Duo simulator: 466x678 folded,
`safe-area-inset-right` 84). `utils/duo.js` sets `duo-native`, `--duo-column` and
`--duo-status`; the block at the end of `assets/scss/duo.scss`:

- moves everything that is NOT the rainbow back out of the strip (the app box by a margin, each
  screen-pinned layer by its right edge), so every screen is laid out as on the web app;
- stands Home's rainbow bar in the strip, folded and open, its buttons starting below the
  phone's clock and Wi-Fi. Behind those is a colour taken from the banner photo (`--duo-cap`;
  red running all the way up was the first try and Matt asked for this instead), and violet
  runs down to the home bar.

**How far down the status items reach is measured, not assumed (2026-12-10).** A live activity
(a recording, a timer) joins the clock and pushes the rest down, over the first button. iOS 27.1
has `UIView.reservedRegions(kind: .occlusion)`; in the folded simulator the web view reports
`[382,0,84,174]` (the status strip, margins included) and `[399,29,37,37]` (the camera). There is
no change notice, so AppDelegate reads it once a second while in front and sets
`window.__cinemarollStatus.bottom` + the `cinemaroll-status` event; `nativeStatusHeight` in
duo.js uses it for `--duo-status`, falling back to fixed heights. Not yet seen with a live
activity running (the simulator has none); the log line "Cinema Roll status regions" shows what
the phone reports.

**A new `position: fixed` layer that spans the screen needs adding to that block's list**, or
it will run under the phone's clock in the shell.

## Sign-in

Google refuses to sign in inside an app's web view. So `loginWithGoogle` and `connectMovieHat`,
in the shell only, call `nativeGoogleSignIn` → the `cinemarollAuth` message → AppDelegate opens
the system sign-in sheet (`ASWebAuthenticationSession`, real Safari) on `/#/native-signin`
(`NativeSignIn.vue`). That page signs in with Google on a Firebase app of its own, kept for that
tab only, and goes to `cinemaroll://auth#idToken=…&accessToken=…`; the sheet closes, AppDelegate
calls `window.__cinemarollAuthResult`, and the page signs in with `signInWithCredential`.
Movie Hat (another Firebase project) is handed the access token only.

The page is at a public address, so it hands tokens back **only for the shell's owner**
(`OWNERS`, SHA-256 of the address, so no address is in the bundle). A second person using the
shell needs their hash added there.

Email and password sign-in works in the shell as it is. Apple sign-in is not wired for it.

## Notifications (shell 2, 2026-12-10)

A web view has no Push API. The shell registers with Apple and keeps
`window.__cinemarollDevice = { token, sandbox, permission }` current; permission is asked only
when the Settings switch asks (`cinemarollPush`), never at launch. `utils/push.js` branches on
`isNativeShell()`: turning notifications on saves `{ apns: <token>, sandbox, … }` at
`{topKey}/push/subscriptions/<id>`, the same place and id scheme as a web subscription, and
remembers "on" in localStorage (`cinemaroll.nativePush`). Both Lambdas' `sendToAccount` hand a
row with `apns` to `aws-lambda/apnsSend.js` with the SAME payload string web-push gets, so
wording, tag, tap target and icon number are decided once. A dead token (410, BadDeviceToken)
prunes the row. Lambda env: `APNS_KEY` (the team key Mailroom uses,
`~/.config/mailroom/AuthKey_Q448JZA5WZ.p8`, newlines as `\n`), `APNS_KEY_ID`, `APNS_TEAM_ID`.
A build installed from the Mac is Debug, so `sandbox: true` and Apple's sandbox host.

In the shell the page also sets the icon's number (`cinemarollBadge`, from `refreshAppBadge`)
and takes notifications down (`cinemarollClear` / `cinemarollDelivered`). A tap carries
`navigate`; a Cinema Roll address becomes its route, anything else opens in Safari.

Each device has its own row, so a phone with BOTH the shell and the Home Screen web app turned
on gets every notification twice. Turn the web app's off (or delete it) once the shell's work.

## Sign-in, first try (2026-12-10)

Matt's first sign-in showed Firebase's "Unable to process request due to missing initial state"
page in the sheet; closing it and trying again worked. The redirect's saved state was missing
on the first pass (a known Safari storage quirk on the first visit). Left as it is: sign-in is
about once a year. If it recurs, make the page wait for a tap and use the popup first.

## A blank screen heals itself (2026-12-11)

Matt: "several times I've opened [it] and [been] greeted with just this blank screen … when I
force quit it and come back it works." The screenshot was the bare web view (its background
colour), still scrollable. **Cause not found**: killing the web view's content and graphics
processes in the simulator, and a deploy while in the background, all recovered on their own.
So the shell checks what it looks like instead: 4 and 7 seconds after coming forward it takes a
small picture of the web view, and if that is one flat colour both times with nothing loading,
it loads the site again (once per coming-forward, twice in ten minutes at most) with what the
page said about itself in `?healed=`. The page reports that note (`takeHealNote`, a
console.error, so it reaches Sentry): **search Sentry for "found a blank screen" to learn the
cause.** `simctl launch … --test-blank` empties the page after 12 seconds to watch it work.

### It came back, and the first version could not see it (2026-12-12)

Matt opened it to the dark screen again (only the clock and Wi-Fi showing) with the healer
installed, and Sentry had nothing. In the simulator a **load that never finishes** looks exactly
like that (the web view's own `#212529`, nothing drawn), and the first healer was blind to it
twice over: it stood down while anything was loading, and WebKit's `takeSnapshot` never answers
during a stuck load. Likeliest cause, not yet proven on the phone: the page comes through its
service worker, and after a long time away the worker (or the web view's network process) never
answers the reload.

What the shell does now (`lookForBlank`):

- looks at 4, 7, 11 and 15 seconds, at **what is on screen** (`drawHierarchy`), believed only
  once it has seen a drawn page on this phone (`screenLookWorks`); WebKit's picture is a second
  opinion and gets one second to answer;
- blank twice and not loading, or still blank and loading at 15 seconds: load again. The second
  heal in ten minutes removes the service worker's registration first;
- every blank look is written to UserDefaults (`blankTrail`: how the app came forward, loading
  or not, progress, both pictures) so a force quit keeps it, and the next page that draws
  reports it. **Search Sentry for "saw a blank screen"**: `load=1 snap=silent` is a stuck load,
  `snap=drawn screen=flat` is a page that rendered but never reached the glass.

**A frozen page** (later the same day). Matt: taps on the tiebreak did nothing, then on coming
back to the app the screen was blank again. A page whose script is stuck does both, and it
explains the silence better than anything: it cannot answer the shell either. So the shell asks
the page a nothing question every second (`feelPulse`); 12 seconds of silence with the app in
front and nothing loading is written down (`page silent 12s (frozen)`) and healed. A load into
a frozen page's process waits for ever (simulator), so that heal ends the process first with
WebKit's private `_killWebContentProcessAndResetState` (fine for a direct install; skipped if
iOS drops it). What froze the page is NOT known: the tiebreak tap works in Chromium and WebKit
at the Duo's size. The Sentry report will say whether it was a freeze, a stuck load, or a page
that never reached the glass. `--test-frozen` watches it work.

**What the phone itself says (2026-12-13).** A third and fourth freeze (a film's page not laid
out again after the open phone was turned, then blank on coming back). Still not reproduced:
turning and folding every screen in WebKit with the shell's identity, in a development build
that reports runaway Vue updates, found nothing. But the phone keeps reports, and they can be
read from the Mac:

```sh
xcrun devicectl device info files --device <udid> --domain-type systemCrashLogs      # list
xcrun devicectl device copy from --device <udid> --domain-type systemCrashLogs --source <name> --destination <file>
```

`com.apple.WebKit.WebContent.cpu_resource-2026-12-12-171316.ips` covers the minutes of the dead
tiebreak tap: a page's script at 54% of a core for 168 seconds, about 120 calls deep in a
four-call cycle, which is what Vue drawing components again and again looks like. So the
freeze is the PAGE's script spinning, not the load and not the shell. What sets it off is
still unknown. (The same listing shows Mailroom's shell crashing whenever it goes to the
background: `App-*.ips`, an assertion in state restoration.)

To catch it: the page counts component redraws and, on a busy second, tells the shell which
components and which screen (`watchRedraws`, `cinemarollCrumb`). The shell keeps a journal
that nothing clears, `Documents/shell-journal.txt` (came forward / left, every change of the
screen's size, an answer slower than 0.7s, a silence, a heal, and those busy seconds):

```sh
xcrun devicectl device copy from --device <udid> --domain-type appDataContainer \
  --domain-identifier com.mattgrosso.cinemaroll --source Documents/shell-journal.txt --destination <file>
```

Read that first after any report of a freeze; Sentry has never shown a single shell report,
so do not wait for one. A silent page is now ended and loaded again after 5 seconds, not 12.

**Busy is not frozen** (Sentry, the same day): the 5-second rule reloaded a page 16 seconds old,
fresh from its own reload for a new version, drawn in full, that answered the heal's question at
once: launch work had held it 7 seconds. So a silence is now asked one last question (1.5 seconds
to answer) before any heal; a page that answers is left alone and the journal says
`busy Ns, recovered`. And a page gets 20 seconds after a load or a new address (not the hash)
before the 5-second rule applies. Why launch can block for 7 seconds is still open.

**The first frozen page Sentry heard of (2026-12-15).** "page silent 7s (frozen) at /movie/…
load=0 prog=100": not a stuck load, and it did not answer the last question. The journal: the
app came forward with the phone open-sized (951x669) at Home, a film's page opened, the shape
went to folded (466x678) a second later, and the page never answered again. The journal had no
busy line from the freeze, because the once-a-second report is a timer and a page stuck in one
long run of redraws never runs timers. Playwright WebKit with the shell's identity (opening the
film page and folding at once, and every page size from 380 to 960 wide) did not freeze. Two
changes so the next one names itself: the page counts redraws in `beforeUpdate` (it runs inside
a run of redraws; `updated` waits for the run to end) and reports from inside one at 1,000
redraws and every 5,000 after (`STORM_REDRAWS`, journal lines start `STORM`); and the shell's
heal note carries the last three busy lines and the last change of shape (`before()`), so the
Sentry message has them without reading the phone. What sets the freeze off is still unknown.

**The second (2026-12-15, 00:25 on the phone).** "page silent 9s (frozen) at /insights?year=2014&tab=awards":
the phone was opened (466x678 → 951x669) 38 seconds BEFORE, and the page answered every second until it
stopped, with no busy or STORM line from it at all, so not a redraw storm. The heal's last question got not
silence but "JavaScript execution targeted a frame that is not in an app-bound domain", which is what a web
view says with no page in it. The phone kept no WebKit, cpu_resource or Jetsam report for that night, and
WebKit can end its own content process (over its memory limit) without one. Likeliest: the page's process
died, not spun. (The `?fresh=` in the note is the page's update reload at launch, 00:14, not a new load.)
Playwright WebKit with the shell's identity, folding and opening Awards 2014 four times, answered within
21 ms throughout (the tester's library is far smaller than Matt's). Three changes so the next one says which:
the shell reads the content process id every second (`_webProcessIdentifier`, private) and journals an end or
change (`page process 123 -> gone`), and the heal note carries `proc=` and `process:`; a ping that comes back
with an error no longer counts as an answer (`pulse error:` in the journal, `pulse=` in the note); and a busy
line names unnamed components by what they draw under their nearest named parent (`componentLabel`,
`Cinema-Roll>div.home`) instead of "anonymous" (launch on Home redrew one ~700 times a second).

**A page that answers but has stopped drawing (2027-01-01).** Matt sent a screenshot of Home half drawn at
launch (posters, but no search bar, no rainbow, no notice card), "it froze it looking like this", and had to
close the app. The journal for those 19 seconds (22:36:29 to 22:36:48) held only the launch and the size: the
page answered every pulse, promptly. He could scroll the posters (iOS scrolls without the page) but no more
loaded. So the script was alive and the page was getting no frames: nothing new painted, and nothing waiting
on a frame or on an element coming into view ran. The pulse only ever proved the script was alive, and the
1.176.17 rule (a page that answers is busy, not frozen) meant nothing would reload it. Now the pulse is
`framePulse`: it asks the page for one frame and says how long the last one asked for has been owed, with
`visibilityState`. `watchFrames`: a frame owed on 4 prompt answers in a row (page visible, app active, nothing
presented over it, not loading) journals `no frame for Ns though the page answers … nudged` and hides and shows
the web view; at 8 it heals with `drawing: true` (`page answers but drew nothing for Ns (drawing stopped)`),
which skips the busy-not-frozen escape, so Sentry hears of it. `frames back … (after the nudge)` means the
nudge was enough, which would say WebKit had the view's visibility wrong. A slow answer neither counts nor
clears (a busy page owes frames honestly). `--test-no-frames` stubs `requestAnimationFrame` after 12 seconds:
in the simulator a normal launch stayed quiet for 40 seconds, and the test nudged at 4s and reloaded at 8s.
WHY the frames stop at launch is still unknown; the launch was journaled twice in the same second. Playwright
WebKit could not reproduce it (it hangs on the minted-token sign-in on every build, so it tells nothing).

**The simulator tells Sentry nothing (2027-01-02).** That test launch reached Sentry as "drawing stopped" and
read like a phone freezing; the simulator's journal had the same second and the same `proc=`, right after
`test: the page gets no more frames`. `AppDelegate.tellsSentry` is false in a simulator build: no `?healed=`
on the reload, and the blank trail is dropped once a page draws (`simulator: N blank notes kept here`). Read
the journal for what a test did. A shell note in Sentry from this build on is a real phone.

**Not frozen: a link that left the site (2026-12-15, the third, on Showtimes).** "page silent 7s (frozen) at
/showtimes", the same "not in an app-bound domain" answer as Insights, but `proc=` unchanged: the process was
alive. Reproduced in the simulator against the live site at once: a page that goes to any other site (a
theater's page from a Showtimes card, the Alamo shortcut, Letterboxd, Wikipedia, Claude) is turned away by the
web view and opened in Safari, but WebKit is left believing the page is outside the app-bound domains and
refuses every question from the shell from then on. Coming back, the shell heard nothing for 5 seconds and
"healed" a healthy page as frozen. Two changes: the page hands every outside link, `window.open` and
`goTo` address to the shell (`handOffOutsideLinks` in `nativeShell.js`, hook `cinemarollOpen`, a shell
without the hook gets the link as before), so WebKit never sees it; and if the error comes anyway, the
shell reloads the page where it was and journals `page not app-bound at …, loaded again`, no freeze and no
Sentry note. A new outside link needs nothing: the document-wide listener catches it. Only a new
`window.location.href = <another site>` must use `goTo` instead. The Insights report may have been this too
(the awards tab links out to Wikipedia). `--test-not-app-bound` (the old way, past the page) and
`--test-outside-link` (a tapped link, the new way) watch it in the simulator.

**Not frozen: a process iOS ended while away (2026-12-27).** "page silent 6s (frozen) at / load=0" after an hour
in the background, and the journal had `page process 83072 -> 83327 at / load=0` the very second the app came
forward. iOS ends a background app's web process when it wants the memory, and the new process had no page in
it, so it never answered; the shell waited out the five-second rule and "healed" it as frozen (six seconds of
blank, and a Sentry note for something ordinary). Now a changed or ended process with nothing loading is asked
once whether `#app` has anything drawn (`checkNewProcess`): drawn means WebKit swapped processes on its own and
it is left alone (`page process changed, page still drawn`); anything else is reloaded where it was at once,
journal only (`page process ended (…) at …, loaded again`), at most once in 30 seconds. And a busy line whose
lateness is longer than the app has been in front is time away (iOS holds a background page's timers): the
page restarts its second on `visibilitychange` / `pagehide` / `pageshow` / `cinemaroll-foreground`, and the
shell journals any that still slip through as `(time away)` and keeps them out of the heal's note (the report
carried "0 redraws, 2009552ms late"). `--test-process-ended` ends the process (with its state reset) when the
app goes to the background and empties the page on coming back: in the simulator WebKit brings the page back
by itself in a new process, which the phone didn't, so the empty page stands in for the phone's empty process.
Background the app (`simctl launch … com.apple.Preferences`), come back, and read the journal.

**Busy, answered late (2026-12-31).** "page silent 7s (frozen) at / load=0" on Home, yet the heal's own question
was answered (`page={"rs":"complete","kids":1,…,"vis":"visible","age":90347}`): a drawn page, open a day, that
had missed the 1.5-second last question. The busy lines before it: Home's grid tiles redrawing with the page 17
seconds late. Now the last question waits 4 seconds (`lastQuestionWait`), and a page that answers the heal's
question with its description is not reloaded: journal only, `busy, recovered (late answer)`. The silence is
written down (and so reaches Sentry) only after the page has failed both questions. Why Home blocks for 17
seconds after coming forward is still open (the sync on return plus Home rebuilding is the guess); the journal
shows what ran just before.

To watch it: serve `dist/` from a server whose `/hang` never answers, point the simulator build
at it, and `simctl launch … --test-stuck`.

The same day (12-11): the status height is now sent every second and the page ignores it unless it
changed. It used to be sent only on change, so a page that reloaded itself for a new version
forgot it and fell back to the fixed heights (the unexplained "124 when folded").

## Not there yet

- **Offline.** `WKAppBoundDomains` + `limitsNavigationsToAppBoundDomains` are set so the
  service worker can register in the web view; not yet confirmed on the phone.
- **The phone turned the other way** (column on the left) is not handled.

## Building

`sh scripts/ios.sh phone | sim | sim local [route]` (the header says what each does). Xcode is
at `~/code/Xcode.app`. Traps, all met in Mailroom's shell first:

- never run `npx cap sync` (it repoints the Capacitor package at GitHub and Xcode's checkout
  hangs on this Mac; the package is vendored in `ios/vendor`, its frameworks fetched by
  `ios/fetch-capacitor.sh`);
- the project is objectVersion 60: a new `.swift` file needs `project.pbxproj` entries or it is
  silently not built;
- the app must keep the scene life cycle (`SceneDelegate.swift`) or it quits at launch on iOS 27.

To look at a screen in the simulator without Google: `yarn mint-test-token`, then
`sh scripts/ios.sh sim local "/login?testToken=<token>"` with `dist/` served on :8093. The fold
can't be scripted; the open shape is checked in Playwright WebKit at 951x669 with the shell's
user agent.
