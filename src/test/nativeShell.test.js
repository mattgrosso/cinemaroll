import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { nativeShellVersion, isNativeShell, nativeGoogleSignIn, markNativeShell } from '../utils/nativeShell.js';
import { nativeColumnWidth, nativeStatusHeight, NATIVE_COLUMN, NATIVE_STATUS } from '../utils/duo.js';
import { emailHash, isOwner, handBackUrl } from '../components/NativeSignIn.vue';

const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1';
const SHELL = 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 CinemaRollNative/1';

afterEach(() => {
  delete window.webkit;
  delete window.__cinemarollAuthResult;
});

describe('knowing the iOS shell', () => {
  it('only the shell\'s own mark counts; every browser is 0', () => {
    expect(nativeShellVersion(SHELL)).toBe(1);
    expect(isNativeShell(SHELL)).toBe(true);
    expect(isNativeShell(SAFARI)).toBe(false);
    expect(isNativeShell('')).toBe(false);
    // The test browser is an ordinary browser.
    expect(isNativeShell()).toBe(false);
  });

  it('puts no class on the page in an ordinary browser', () => {
    const root = document.createElement('html');
    expect(markNativeShell(root)).toBe(false);
    expect(root.className).toBe('');
  });
});

describe('Google sign-in through the shell', () => {
  function shell () {
    const postMessage = vi.fn();
    window.webkit = { messageHandlers: { cinemarollAuth: { postMessage } } };
    return postMessage;
  }

  it('asks the shell and resolves with the tokens it hands back', async () => {
    const postMessage = shell();
    const waiting = nativeGoogleSignIn('hat');
    expect(postMessage).toHaveBeenCalledWith({ account: 'hat' });
    window.__cinemarollAuthResult({ accessToken: 'a', idToken: 'i' });
    await expect(waiting).resolves.toEqual({ accessToken: 'a', idToken: 'i' });
  });

  it('a dismissed sheet reads as a closed popup, so nothing is shouted', async () => {
    shell();
    const waiting = nativeGoogleSignIn();
    window.__cinemarollAuthResult({ error: 'cancelled' });
    await expect(waiting).rejects.toMatchObject({ code: 'auth/popup-closed-by-user' });
  });

  it('a real failure carries its words', async () => {
    shell();
    const waiting = nativeGoogleSignIn();
    window.__cinemarollAuthResult({ error: 'No network' });
    await expect(waiting).rejects.toThrow('No network');
  });

  it('with no shell to ask, it fails instead of hanging', async () => {
    await expect(nativeGoogleSignIn()).rejects.toThrow(/not available/);
  });
});

describe('the sign-in page the shell opens', () => {
  it('hands tokens back only for the owner', async () => {
    const owners = [await emailHash('Owner@Example.com ')];
    expect(await isOwner('owner@example.com', owners)).toBe(true);
    expect(await isOwner('someone@else.com', owners)).toBe(false);
    expect(await isOwner('', owners)).toBe(false);
    expect(await isOwner(undefined, owners)).toBe(false);
  });

  it('builds the hand-back link the shell reads', () => {
    expect(handBackUrl({ idToken: 'a b', accessToken: 'c' })).toBe('cinemaroll://auth#idToken=a+b&accessToken=c');
    expect(handBackUrl({ error: 'nope' })).toBe('cinemaroll://auth#error=nope');
  });

  it('no address is written in the page', () => {
    const source = readFileSync(resolve(process.cwd(), 'src/components/NativeSignIn.vue'), 'utf8');
    expect(source).not.toMatch(/[\w.]+@[\w-]+\.(com|org|net)/);
  });
});

describe('the Duo\'s column inside the shell', () => {
  it('takes the measured strip, and the known width when the measurement is missing or odd', () => {
    expect(nativeColumnWidth(84)).toBe(84);
    expect(nativeColumnWidth(0)).toBe(NATIVE_COLUMN);
    expect(nativeColumnWidth(400)).toBe(NATIVE_COLUMN);
  });

  it('the rainbow starts where the shell says the phone\'s status items end, so a live activity pushes it down', () => {
    expect(nativeStatusHeight(174, false)).toBe(174);
    expect(nativeStatusHeight(232, false)).toBe(232);
    // A shell too old to say, or an answer that makes no sense: the known heights.
    expect(nativeStatusHeight(undefined, false)).toBe(NATIVE_STATUS.folded);
    expect(nativeStatusHeight(0, true)).toBe(NATIVE_STATUS.open);
    expect(nativeStatusHeight(2000, true)).toBe(NATIVE_STATUS.open);
    // An answer shorter than the items can be is not believed (the logo under the Wi-Fi ring, 2026-12-10).
    expect(nativeStatusHeight(124, false)).toBe(NATIVE_STATUS.folded);
    expect(nativeStatusHeight(110, true)).toBe(110);
    expect(nativeStatusHeight(70, true)).toBe(NATIVE_STATUS.open);
  });

  it('every shell rule is behind html.duo-native, so no browser is touched', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/assets/scss/duo.scss'), 'utf8');
    const block = css.slice(css.indexOf('/* ---- Inside the iOS shell')).replace(/\/\*[\s\S]*?\*\//g, '');
    const selectors = block.split('}').map((rule) => rule.split('{')[0].trim()).filter(Boolean);
    expect(selectors.length).toBeGreaterThan(8);
    for (const selector of selectors) {
      for (const part of selector.split(/,\n/)) expect(part.trim(), part).toMatch(/^html\.duo-native/);
    }
  });
});

describe('notifications in the shell', () => {
  it('Apple\'s body is built from the same payload the web push carries', async () => {
    const { apnsBody, isDeadToken, isShellRow, sendToShell } = await import('../../aws-lambda/apnsSend.js');
    const payload = JSON.stringify({ notification: { title: 'Stickiness: Sinners', body: 'How has it sat?', navigate: 'https://www.cinemaroll.org/#/?open=stickiness', tag: 'chores', app_badge: 3 } });
    expect(apnsBody(payload)).toEqual({
      aps: { alert: { title: 'Stickiness: Sinners', body: 'How has it sat?' }, sound: 'default', 'thread-id': 'chores', badge: 3 },
      navigate: 'https://www.cinemaroll.org/#/?open=stickiness',
      tag: 'chores'
    });
    expect(apnsBody('not json')).toBe(null);
    expect(apnsBody(JSON.stringify({ notification: { body: 'no title' } }))).toBe(null);

    expect(isShellRow({ apns: 'ab'.repeat(32) })).toBe(true);
    expect(isShellRow({ endpoint: 'https://web.push.apple.com/x', keys: {} })).toBe(false);
    expect(isDeadToken({ status: 410, reason: 'Unregistered' })).toBe(true);
    expect(isDeadToken({ status: 400, reason: 'BadDeviceToken' })).toBe(true);
    expect(isDeadToken({ status: 400, reason: 'BadTopic' })).toBe(false);
    expect(isDeadToken({ status: 0, reason: 'timeout' })).toBe(false);

    const env = { APNS_KEY: 'k', APNS_KEY_ID: 'id' };
    const send = vi.fn(async () => ({ status: 200, reason: '' }));
    const sub = { apns: 'ab'.repeat(32), sandbox: true };
    await expect(sendToShell(sub, payload, { env, send })).resolves.toMatchObject({ delivered: true, dead: false });
    expect(send.mock.calls[0][0]).toMatchObject({ deviceToken: sub.apns, sandbox: true, collapseId: 'chores' });
    // A dead token is reported so the row is pruned; no key sends nothing.
    await expect(sendToShell(sub, payload, { env, send: async () => ({ status: 410, reason: 'Unregistered' }) })).resolves.toMatchObject({ delivered: false, dead: true });
    const quiet = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await expect(sendToShell(sub, payload, { env: {}, send })).resolves.toMatchObject({ delivered: false, reason: 'no key' });
    quiet.mockRestore();
    expect(send).toHaveBeenCalledTimes(1);
    // Not a device token: never sent.
    await expect(sendToShell({ apns: '../x' }, payload, { env, send })).resolves.toMatchObject({ delivered: false });
  });

  it('both senders hand the shell\'s row to Apple before looking for a web subscription', () => {
    for (const file of ['aws-lambda/push-notify.js', 'aws-lambda/newsletter.js']) {
      const source = readFileSync(resolve(process.cwd(), file), 'utf8');
      const shell = source.indexOf('if (isShellRow(sub))');
      expect(shell, file).toBeGreaterThan(0);
      expect(shell, file).toBeLessThan(source.indexOf('if (!sub || !sub.endpoint || !sub.keys) return;'));
    }
  });

  it('the shell\'s row is a device token, never an endpoint, and browsers are untouched', async () => {
    const { nativeRecord, pushSupport } = await import('../utils/push.js');
    const record = nativeRecord({ token: 'abc123', sandbox: true }, 5);
    expect(record).toMatchObject({ apns: 'abc123', sandbox: true, createdAt: 5 });
    expect(record.id).toMatch(/^sub-/);
    expect(record.endpoint).toBeUndefined();
    expect(pushSupport().native).toBe(false);
  });
});

// Matt, 2026-12-10: "our auto refresh after a change hasn't really been
// working since we've moved to this iOS app … I'm having to force quit".
describe('the shell refreshes itself after a deploy', () => {
  const app = readFileSync('src/App.vue', 'utf8');

  it('looks for a new deploy even with no service worker, but only in the shell', () => {
    expect(app).toContain("if (!hasWorker && !isNativeShell()) {");
    expect(app).toContain('if (!hasWorker) return;');
  });

  it('goes straight to the reload that cannot land on the old app', () => {
    expect(app).toContain("...(isNativeShell() ? { wait: async () => 'stuck' } : {})");
  });
});

// Matt, 2026-12-11: "several times I've opened [it] and [been] greeted with
// just this blank screen … when I force quit it and come back it works."
describe('the shell heals a blank screen and says what it saw', () => {
  const delegate = readFileSync('ios/App/App/AppDelegate.swift', 'utf8');

  it('looks after coming forward, never more than twice in ten minutes', () => {
    expect(delegate).toContain('watchForBlank()');
    expect(delegate).toContain('guard heals.count < 2');
    // 2026-12-12: it no longer stands down while a load is under way (a load
    // that never finishes IS the blank screen); it waits for one to be stuck.
    expect(delegate).not.toContain('if web.isLoading { blankStreak = 0; return }');
    expect(delegate).toContain('!loading || since >= AppDelegate.stuckAfter');
  });

  it('writes blank looks down where a force quit keeps them, and a drawn page reports them', () => {
    expect(delegate).toContain('UserDefaults.standard.set(Array(trail.suffix(30)), forKey: AppDelegate.trailKey)');
    expect(delegate).toContain('The iOS shell saw a blank screen: ');
  });

  it('a page that stops answering is ended and loaded again', () => {
    expect(delegate).toContain('guard quiet >= limit, !web.isLoading, !checkingSilence');
    expect(delegate).toContain('self.heal(what: said, frozen: true)');
  });

  // Sentry, 2026-12-13: a page 16 seconds old, fresh from its own reload for
  // a new version, was busy 7 seconds with launch work and reloaded for it,
  // though it answered the heal's question at once. Busy is not frozen.
  it('a silent page is asked once more, and one that answers is left alone', () => {
    expect(delegate).toContain('static let frozenAfterLoad = 20.0');
    expect(delegate).toContain('let limit = young ? AppDelegate.frozenAfterLoad : AppDelegate.frozenAfter');
    expect(delegate).toMatch(/guard !settled, error == nil else \{ return \}[\s\S]*recovered at[\s\S]*asyncAfter\(deadline: \.now\(\) \+ AppDelegate\.lastQuestionWait\)[\s\S]*guard !settled else \{ return \}[\s\S]*self\.heal\(what: said, frozen: true\)/);
  });

  // Sentry, 2026-12-31: Home, silent 7s after coming forward (its own redraws
  // held it 17s), answered the heal's own question (drawn, visible, a day old)
  // and was reloaded and reported as frozen anyway.
  it('a page that answers the heal\'s question is busy, not frozen: no reload, no note', () => {
    expect(delegate).toContain('static let lastQuestionWait = 4.0');
    const heal = delegate.slice(delegate.indexOf('func heal(what: String'), delegate.indexOf('// ----- how far down'));
    expect(heal).toMatch(/if frozen && !drawing && said\.hasPrefix\("\{"\) \{[\s\S]*?self\.heals\.removeLast\(\)[\s\S]*?busy, recovered \(late answer\)[\s\S]*?return\s*\}/);
    // The silence is written down (and so reaches Sentry) only after the page fails it.
    expect(heal.indexOf('if frozen { self.note(what) }')).toBeGreaterThan(heal.indexOf('busy, recovered (late answer)'));
    const pulse = delegate.slice(delegate.indexOf('func feelPulse()'), delegate.indexOf('// ----- a page WebKit thinks'));
    expect(pulse).not.toContain('self.note(said)');
  });

  // Sentry, 2027-01-02: the simulator's own `--test-no-frames` launch arrived
  // as if a phone had frozen. Both ways a note leaves the shell are closed there.
  it('the simulator keeps its notes to itself; a phone still tells Sentry', () => {
    expect(delegate).toMatch(/#if targetEnvironment\(simulator\)\s*static let tellsSentry = false\s*#else\s*static let tellsSentry = true\s*#endif/);
    expect(delegate.match(/URLQueryItem\(name: "healed"/g)).toHaveLength(1);
    expect(delegate).toMatch(/if AppDelegate\.tellsSentry \{ parts\.queryItems = \[URLQueryItem\(name: "healed"/);
    const tell = delegate.slice(delegate.indexOf('func tellTrail()'), delegate.indexOf('web.evaluateJavaScript(js)', delegate.indexOf('func tellTrail()')));
    expect(tell).toMatch(/guard AppDelegate\.tellsSentry else \{[\s\S]*?removeObject[\s\S]*?return\s*\}/);
  });

  it('the page reports the note and takes it out of the address', async () => {
    const { takeHealNote } = await import('../utils/nativeShell.js');
    const replaced = [];
    const history = { state: null, replaceState: (state, title, url) => replaced.push(url) };
    expect(takeHealNote({ search: '?healed=snap%3Dflat&open=1', pathname: '/', hash: '#/' }, history)).toBe('snap=flat');
    expect(replaced).toEqual(['/?open=1#/']);
    expect(takeHealNote({ search: '', pathname: '/', hash: '#/' }, history)).toBe(null);
    expect(replaced.length).toBe(1);
  });

  it('a page that reloaded itself is told the status height again', () => {
    expect(delegate).not.toContain('guard js != lastStatus else { return }');
  });
});

// 2026-12-13: the page froze on the phone and nothing could reproduce it, so
// the page tells the shell what it is busy redrawing, before it can freeze.
describe('the page says what it is busy with', () => {
  it('names the busiest components first', async () => {
    const { busiest } = await import('../utils/nativeShell.js');
    expect(busiest({ Home: 40, ResultTile: 900, Header: 2 }, 2)).toBe('ResultTile 900, Home 40');
  });

  it('only in the shell, and only on a busy second', async () => {
    const { watchRedraws, BUSY_REDRAWS } = await import('../utils/nativeShell.js');
    expect(watchRedraws({ mixin: () => { throw new Error('not in a browser'); } })).toBe(null);
    const source = readFileSync(resolve(process.cwd(), 'src/utils/nativeShell.js'), 'utf8');
    expect(source).toMatch(/if \(total >= BUSY_REDRAWS \|\| late > 1500\)/);
    expect(BUSY_REDRAWS).toBeGreaterThanOrEqual(200);
    const delegate = readFileSync(resolve(process.cwd(), 'ios/App/App/AppDelegate.swift'), 'utf8');
    expect(delegate).toContain('"cinemarollCrumb"');
    expect(delegate).toContain('shell-journal.txt');
    // Sentry, 2026-12-27: a process iOS ended while away is loaded again at
    // once, and lateness from time away stays out of the heal's note.
    expect(delegate).toContain('if !web.isLoading { checkNewProcess(web) }');
    expect(delegate).toContain('if away { return }');
    expect(delegate).toContain('--test-process-ended');
  });

  // Sentry, 2026-12-15: the page froze on a film's page as the phone was
  // folded, and the journal had nothing, because the report waited for a timer
  // a stuck page never runs. A long run of redraws is told from inside it.
  it('tells a redraw storm from inside it, before any timer can run', async () => {
    vi.useFakeTimers();
    try {
      const { watchRedraws, STORM_REDRAWS, STORM_EVERY, isStormMark } = await import('../utils/nativeShell.js');
      const mixins = [];
      const sent = [];
      let clock = 0;
      const timer = watchRedraws({ mixin: (m) => mixins.push(m) }, { shell: true, now: () => clock, post: (body) => sent.push(body), where: () => '#/movie/858024' });
      const redraw = (name) => {
        for (const m of mixins) for (const hook of ['beforeUpdate', 'updated']) m[hook]?.call({ $options: { name } });
      };
      // One unbroken run: no timer gets a turn, the clock only moves.
      for (let i = 0; i < STORM_REDRAWS + STORM_EVERY; i++) { clock += 1; redraw(i % 4 ? 'MovieDetail' : 'NameRow'); }
      expect(sent.length).toBe(2);
      expect(sent[0]).toMatchObject({ at: '#/movie/858024', redraws: STORM_REDRAWS, storm: true });
      expect(sent[0].busiest).toMatch(/^MovieDetail \d+, NameRow \d+$/);
      expect(sent[1].redraws).toBe(STORM_REDRAWS + STORM_EVERY);
      expect(sent[1].late).toBe(STORM_REDRAWS + STORM_EVERY - 1000);
      expect(isStormMark(STORM_REDRAWS - 1)).toBe(false);
      clearInterval(timer);
    } finally {
      vi.useRealTimers();
    }
  });

  // Sentry, 2026-12-27: "busy at #/: 0 redraws, 2009552ms late" was an hour in
  // the background (iOS holds the page's timers), and the heal's note read it
  // as a freeze. Leaving or coming back starts the second again.
  it('does not count time in the background as lateness', async () => {
    vi.useFakeTimers();
    try {
      const { watchRedraws } = await import('../utils/nativeShell.js');
      const sent = [];
      let clock = 0;
      const timer = watchRedraws({ mixin: () => {} }, { shell: true, now: () => clock, post: (body) => sent.push(body), where: () => '#/' });
      clock = 3600 * 1000; // an hour away
      window.dispatchEvent(new Event('cinemaroll-foreground'));
      clock += 1000;
      vi.advanceTimersByTime(1000);
      expect(sent).toEqual([]);
      // A second that really is late is still told.
      clock += 4000;
      vi.advanceTimersByTime(1000);
      expect(sent.length).toBe(1);
      expect(sent[0].late).toBe(3000);
      clearInterval(timer);
    } finally {
      vi.useRealTimers();
    }
  });

  // Sentry, 2026-12-15: "busy at #/: 717 redraws; anonymous 717". An unnamed
  // component is told by what it draws, under its nearest named parent.
  it('names an unnamed component by its root element and named parent', async () => {
    const { componentLabel } = await import('../utils/nativeShell.js');
    const app = { $options: { name: 'Cinema-Roll' } };
    const home = document.createElement('div');
    home.className = 'home-page wide';
    expect(componentLabel({ $options: {}, $el: home, $parent: { $options: {}, $parent: app } })).toBe('Cinema-Roll>div.home-page');
    expect(componentLabel({ $options: { __file: 'src/components/MovieDetail.vue' } })).toBe('MovieDetail');
    expect(componentLabel({ $options: {}, $el: document.createTextNode('') })).toBe('anonymous');
    const fragment = document.createElement('section');
    const start = document.createTextNode('');
    fragment.append(start, Object.assign(document.createElement('li'), { className: 'tile' }));
    expect(componentLabel({ $options: {}, $el: start })).toBe('li.tile');
  });

  it('the heal\'s note carries the last busy lines and the last change of shape', () => {
    const delegate = readFileSync(resolve(process.cwd(), 'ios/App/App/AppDelegate.swift'), 'utf8');
    expect(delegate).toContain('recentBusy.append(line)');
    expect(delegate).toContain('lastSizeChange = ');
    expect(delegate).toMatch(/let note = "url=[^\n]*\\\(self\.before\(\)\)"/);
  });
});

// Sentry, 2026-12-15 (Showtimes; Insights the night before): a tapped link to
// another site left WebKit believing the page was outside the app-bound
// domains, every question from the shell failed, and the shell reloaded a
// healthy page as frozen. Reproduced in the simulator (--test-not-app-bound).
describe('links that leave the site go to the shell', () => {
  const here = { href: 'https://cinemaroll.org/#/showtimes', host: 'cinemaroll.org' };

  it('knows an outside address: another host or another app, never our own pages', async () => {
    const { isOutsideUrl } = await import('../utils/nativeShell.js');
    expect(isOutsideUrl('https://drafthouse.com/austin/show/x', here)).toBe(true);
    expect(isOutsideUrl('shortcuts://run-shortcut?name=Alamo', here)).toBe(true);
    expect(isOutsideUrl('letterboxd://x-callback-url/search?query=Heat', here)).toBe(true);
    expect(isOutsideUrl('https://cinemaroll.org/#/movie/1', here)).toBe(false);
    expect(isOutsideUrl('#/insights', here)).toBe(false);
    expect(isOutsideUrl('/data/academy-awards.json', here)).toBe(false);
    expect(isOutsideUrl('javascript:void(0)', here)).toBe(false);
    expect(isOutsideUrl('', here)).toBe(false);
  });

  function shellPage () {
    const posted = [];
    window.webkit = { messageHandlers: { cinemarollOpen: { postMessage: (body) => posted.push(body.url) } } };
    const doc = document.implementation.createHTMLDocument('page');
    const opened = [];
    const win = { location: here, open: (url) => { opened.push(url); return {}; } };
    return { posted, doc, win, opened };
  }

  function tap (doc, href, { cancelFirst = false } = {}) {
    const a = doc.createElement('a');
    a.setAttribute('href', href);
    const img = doc.createElement('img');
    a.appendChild(img);
    doc.body.appendChild(a);
    if (cancelFirst) a.addEventListener('click', (e) => e.preventDefault());
    const event = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    img.dispatchEvent(event);
    return event.defaultPrevented;
  }

  it('in the shell, a tapped outside link is handed over and never navigates', async () => {
    const { handOffOutsideLinks } = await import('../utils/nativeShell.js');
    const { posted, doc, win } = shellPage();
    handOffOutsideLinks({ shell: true, doc, win });
    expect(tap(doc, 'https://drafthouse.com/austin/show/x')).toBe(true);
    expect(tap(doc, 'shortcuts://run-shortcut?name=Alamo')).toBe(true);
    expect(posted).toEqual(['https://drafthouse.com/austin/show/x', 'shortcuts://run-shortcut?name=Alamo']);
  });

  it('our own links, and a tap the page already cancelled (a swipe), are left alone', async () => {
    const { handOffOutsideLinks } = await import('../utils/nativeShell.js');
    const { posted, doc, win } = shellPage();
    handOffOutsideLinks({ shell: true, doc, win });
    expect(tap(doc, '#/movie/1')).toBe(false);
    tap(doc, 'https://drafthouse.com/x', { cancelFirst: true });
    expect(posted).toEqual([]);
  });

  it('window.open to another site is handed over too; our own goes on as ever', async () => {
    const { handOffOutsideLinks } = await import('../utils/nativeShell.js');
    const { posted, doc, win, opened } = shellPage();
    handOffOutsideLinks({ shell: true, doc, win });
    expect(win.open('https://claude.ai/new?q=x', '_blank')).toBe(null);
    win.open('/#/insights', '_blank');
    expect(posted).toEqual(['https://claude.ai/new?q=x']);
    expect(opened).toEqual(['/#/insights']);
  });

  it('a browser, or a shell too old to take it, keeps the link', async () => {
    const { handOffOutsideLinks, openOutside } = await import('../utils/nativeShell.js');
    const doc = document.implementation.createHTMLDocument('page');
    expect(handOffOutsideLinks({ shell: false, doc, win: {} })).toBe(false);
    expect(tap(doc, 'https://drafthouse.com/x')).toBe(false);
    // In the shell but with no cinemarollOpen hook: nothing is swallowed.
    expect(openOutside('https://drafthouse.com/x', { shell: true, here })).toBe(false);
  });

  it('the places that set location.href to another site go through goTo', () => {
    for (const file of ['src/services/LetterboxdUrlService.js', 'src/components/MovieDetail.vue', 'src/components/DBGridLayoutSearchResult.vue']) {
      const source = readFileSync(resolve(process.cwd(), file), 'utf8');
      expect(source, file).not.toMatch(/window\.location\.href = /);
      expect(source, file).toContain('goTo(');
    }
    expect(readFileSync(resolve(process.cwd(), 'src/main.js'), 'utf8')).toContain('handOffOutsideLinks();');
  });

  it('the shell opens what it is handed, and a page it cannot ask is loaded again, not called frozen', () => {
    const delegate = readFileSync(resolve(process.cwd(), 'ios/App/App/AppDelegate.swift'), 'utf8');
    expect(delegate).toContain('"cinemarollOpen"');
    expect(delegate).toContain('UIApplication.shared.open(url)');
    expect(delegate).toContain('WKError.javaScriptAppBoundDomain.rawValue');
    expect(delegate).toMatch(/if let error = error \{\s*if self\.isNotAppBound\(error\) \{ self\.reloadNotAppBound\(web\); return \}/);
    expect(delegate).toMatch(/func reloadNotAppBound[\s\S]*lastPulse = Date\(\)[\s\S]*web\.reload\(\)/);
  });
});
