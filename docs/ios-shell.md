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
  phone's clock and Wi-Fi, red running up behind them and violet down to the home bar.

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

## Not there yet

- **Notifications.** A web view has no Push API. The plan: the shell registers with Apple and
  hands the page its device token, the page stores it beside the web subscriptions, and the two
  push Lambdas send to it through APNs. Until then Settings says so, and notifications still
  come through the Home Screen web app.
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
