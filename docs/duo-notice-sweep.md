# Looking at every Home notice on the Duo

Written 2026-12-11. The tester account only ever has a tiebreak, so most notices were never seen in the
shell until this. Two files in `scripts/preview/`:

- `vite.preview.mjs`: the app's own build plus one thing: any component's computeds and data can be replaced
  from `window.__pv[<file name>]` before load. Never deployed; it builds to a folder you name.
- `notice-sweep.mjs`: signs in as the tester (`yarn mint-test-token`), forces each notice on, in the folded
  (466x678) and open (951x669) shell, takes a picture of the card and of whatever it opens into, and prints for
  each: the pane's box, whether it scrolls, anything poking out of it, any button under 40 points, and how the
  box grew when opened. It also writes contact sheets (`sheet-folded-0.png`, …).

```sh
npx vite build --config scripts/preview/vite.preview.mjs --outDir /tmp/cr-pv --emptyOutDir
node scripts/preview/notice-sweep.mjs /tmp/cr-pv /tmp/cr-sweep      # ONLY=stickiness,friend3  SHAPES=folded
```

Playwright comes from `~/code/meal-hat/node_modules` and runs Chromium (WebKit stalls on Home). For the real
web view, serve the preview build to the simulator (`docs/ios-shell.md`). A new notice needs a line in `CASES`.

**Cost (2026-12-12).** Each job here is its own signed-in browser, and each one downloads the
tester's library from the production database. A full sweep is about forty sessions. Use
`ONLY=` and `SHAPES=` to run what you need, and read "Signed-in test sessions are real
traffic" in `.claude/rules/testing.md` before running it more than once or twice a day.
