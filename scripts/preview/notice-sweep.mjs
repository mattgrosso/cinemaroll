// Every Home notice, card and opened, in the folded and open shell.
// node sweep.mjs <dist> <out>   env ONLY=name,name  SHAPES=folded,open  SEARCH=words
import { createRequire } from 'node:module';
import http from 'node:http';
import { readFileSync, existsSync, statSync, mkdirSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
const require = createRequire('/Users/mjg/code/meal-hat/');
const { chromium } = require('playwright');
const root = process.argv[2]; const out = process.argv[3]; mkdirSync(out, { recursive: true });
const types = { js: 'text/javascript', css: 'text/css', html: 'text/html', json: 'application/json', png: 'image/png', jpg: 'image/jpeg', svg: 'image/svg+xml', woff2: 'font/woff2' };
const srv = http.createServer((q, r) => { let f = root + decodeURIComponent(q.url.split('?')[0]); if (!existsSync(f) || statSync(f).isDirectory()) f = root + '/index.html'; r.writeHead(200, { 'content-type': types[f.split('.').pop()] || 'application/octet-stream' }); r.end(readFileSync(f)); }).listen(8196);
const token = execSync('node scripts/mint-test-token.mjs', { cwd: '/Users/mjg/code/cinemaroll', encoding: 'utf8' }).split('testToken=')[1].trim();
const DAY = 86400000;
const home = (notice, more = {}, data) => ({ Home: { computed: { currentNotice: notice, ...more }, ...(data ? { data } : {}) } });
const chore = (type, more = {}, data) => home(type, { activeModalType: type, ...more }, data);
const setup = (done) => [['rate', 'Rate your first film', 'Search for something you\'ve seen.'], ['install', 'Add Cinema Roll to your Home Screen', 'It opens like an app.'], ['letterboxd', 'Bring in your Letterboxd history', 'Or link your username.'], ['push', 'Turn on notifications', 'For friends\' films and your prompts.'], ['club', 'Set up your Film Club profile', 'A name friends will know you by.'], ['theaters', 'Pick your theaters', 'Hear when new films are listed.'], ['awards', 'Name your personal awards', 'Your own Oscars, every year.']].map(([id, label, hint], i) => ({ id, label, hint, done: i < done }));
const CASES = {
  friend1: { pv: home('friendRequest', { friendRequestsOnCard: [{ key: 'a', name: 'Brian Henderson' }] }) },
  friend3: { pv: home('friendRequest', { friendRequestsOnCard: [{ key: 'a', name: 'Brian Henderson' }, { key: 'b', name: 'Seth Rosenblatt-Montgomery' }, { key: 'c', name: 'Carrie' }] }) },
  reconcile: { pv: home('reconcile', { pendingReconciliations: [{}, {}], firstPendingReconciliationDbKey: 'x' }) },
  rateDraft: { pv: home('rateDraft', { rateDraftText: 'You were partway through rating The Assassination of Jesse James by the Coward Robert Ford.' }) },
  letterboxdRun: { pv: { ...home('letterboxdImport'), LetterboxdImport: { data: { state: { running: true, phase: 'films', processed: 412, total: 1876, doubtful: [] } }, computed: { hasResult: false, percent: 22, online: true } } } },
  letterboxdDone: { pv: { ...home('letterboxdImport'), LetterboxdImport: { data: { state: { running: false, imported: 1861, viewingsAdded: 2040, reviewsImported: 212, message: '', pending: false, doubtful: [{ key: 'a', title: 'The Thing', year: 1982, viewings: [1, 2], suggestion: { id: 1, title: 'The Thing', release_date: '1982-06-25', poster_path: '/tzGY49kseSE9QAKk47uuDGwnSCu.jpg' } }, { key: 'b', title: 'Crash', year: 1996, viewings: [1], suggestion: null }] } }, computed: { hasResult: true, shownDoubtful: [{ key: 'a', title: 'The Thing', year: 1982, viewings: [1, 2], suggestion: { id: 1, title: 'The Thing', release_date: '1982-06-25', poster_path: '/tzGY49kseSE9QAKk47uuDGwnSCu.jpg' } }, { key: 'b', title: 'Crash', year: 1996, viewings: [1], suggestion: null }], online: true } } } },
  update: { pv: home('update'), after: async (pg) => { await pg.evaluate(() => { document.body.classList.add('no-scroll'); document.querySelector('#app').__vue_app__.config.globalProperties.$store.state.updateAvailable = true; }); } },
  bugFix: { pv: { ...home('bugFix'), BugResolutionNotice: { computed: { ready: false }, data: { notices: [{ id: 'n1', reportSnippet: 'The tiebreak box isn\'t big enough to do the tiebreak', understood: 'The box was sized for the short notice and never grew when the two posters opened inside it.', fixed: 'The box now measures what is inside it and grows to fit, on the folded and the open screen.', resolvedAt: Date.now() - DAY }] } } }, open: '.home-notices .prompt-action-app' },
  showtimes: { pv: home('showtimes', { showtimesPromptText: '12 new films at your theaters since you last looked.' }) },
  newsletter: { pv: { ...home('newsletter'), NewsletterNotice: { computed: { unread: true, summary: '5 new films worth your time, plus Eternal Sunshine of the Spotless Mind at 25.' } } } },
  newsletterArt: { pv: { ...home('newsletter'), NewsletterNotice: { computed: { unread: true, summary: 'The General at 100.', art: 'https://image.tmdb.org/t/p/w780/tzGY49kseSE9QAKk47uuDGwnSCu.jpg' } } } },
  stripNewsletterArt: { pv: { ...home('newsletter', {}, { searchValue: 'zzqqxx' }), NewsletterNotice: { computed: { unread: true, summary: '5 new films worth your time, plus The General at 100.', art: 'https://image.tmdb.org/t/p/w780/tzGY49kseSE9QAKk47uuDGwnSCu.jpg' } } } },
  setup2: { pv: home('setup', { setupList: setup(2), setupDoneCount: 2 }) },
  imported: { pv: home('importedRatings', { importedRatingsText: '1,861 films still carry only their Letterboxd stars.' }) },
  stickiness: { pv: chore('stickiness', {}, { promptNow: Date.now() + 10 * DAY }), open: '.home-notices .prompt-action-stickiness', then: '.stickiness-trigger' },
  stickiness6: { pv: chore('stickiness', {}, { promptNow: Date.now() + 250 * DAY }), open: '.home-notices .prompt-action-stickiness', then: '.stickiness-trigger' },
  tieBreak: { pv: chore('tieBreak'), open: '.home-notices .prompt-action-tiebreak' },
  awards: { pv: chore('awards') },
  // The strip: no wall for a pane to sit in (a search that finds nothing).
  stripShowtimes: { pv: home('showtimes', { showtimesPromptText: '12 new films at your theaters since you last looked.' }, { searchValue: 'zzqqxx' }) },
  stripFriend: { pv: home('friendRequest', { friendRequestsOnCard: [{ key: 'a', name: 'Brian Henderson' }] }, { searchValue: 'zzqqxx' }) },
  stripUpdate: { pv: home('update', {}, { searchValue: 'zzqqxx' }), after: async (pg) => { await pg.evaluate(() => { document.querySelector('#app').__vue_app__.config.globalProperties.$store.state.updateAvailable = true; }); } },
};
const only = (process.env.ONLY || '').split(',').filter(Boolean);
const shapes = (process.env.SHAPES || 'folded,open').split(',');
const b = await chromium.launch();
const report = [];
const jobs = [];
for (const [name, c] of Object.entries(CASES)) if (!only.length || only.includes(name)) for (const shape of shapes) jobs.push({ name, c, shape });
const measure = (pg) => pg.evaluate(() => {
  const s = document.querySelector('.home-notices'); if (!s) return { none: true };
  const r = s.getBoundingClientRect();
  const clipped = [];
  // Anything inside whose box pokes out of the pane, or whose own content is cut.
  for (const e of s.querySelectorAll('*')) {
    if (!e.getClientRects().length) continue;
    const q = e.getBoundingClientRect();
    if (q.width < 2 || q.height < 2) continue;
    if (q.bottom > r.bottom + 1.5 || q.top < r.top - 1.5 || q.right > r.right + 1.5 || q.left < r.left - 1.5) clipped.push(`out:${e.tagName.toLowerCase()}.${String(e.className).split(' ')[0]}(${Math.round(q.left - r.left)},${Math.round(q.top - r.top)} ${Math.round(q.width)}x${Math.round(q.height)})`);
    const st = getComputedStyle(e);
    if ((st.overflow !== 'visible' || st.textOverflow === 'ellipsis') && (e.scrollHeight > e.clientHeight + 2 || e.scrollWidth > e.clientWidth + 2) && !e.classList.contains('lb-progress')) clipped.push(`cut:${e.tagName.toLowerCase()}.${String(e.className).split(' ')[0]}(${e.scrollWidth}x${e.scrollHeight} in ${e.clientWidth}x${e.clientHeight})`);
    if (/^(BUTTON|A|LABEL|INPUT)$/.test(e.tagName) && (q.height < 39.5 || q.width < 39.5)) clipped.push(`small:${e.tagName.toLowerCase()}.${String(e.className).split(' ')[0]}(${Math.round(q.width)}x${Math.round(q.height)})`);
  }
  return { pane: s.classList.contains('as-pane'), box: `${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}`, scrolls: s.scrollHeight > s.clientHeight + 1 ? `${s.scrollHeight}>${s.clientHeight}` : '', problems: [...new Set(clipped)].slice(0, 12) };
});
async function run ({ name, c, shape }) {
  const vp = shape === 'open' ? { width: 951, height: 669 } : { width: 466, height: 678 };
  const ctx = await b.newContext({ viewport: vp, screen: shape === 'open' ? { width: 669, height: 951 } : vp, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 CinemaRollNative/2', deviceScaleFactor: 1.5, hasTouch: true });
  await ctx.addInitScript((pv) => { window.__pv = pv; }, c.pv);
  const pg = await ctx.newPage(); pg.setDefaultTimeout(8000);
  const errs = []; pg.on('pageerror', (e) => errs.push(e.message.slice(0, 160)));
  await pg.goto(`http://localhost:8196/#/login?testToken=${token}`, { waitUntil: 'commit' });
  await pg.waitForTimeout(11000);
  if (c.after) { await c.after(pg); await pg.waitForTimeout(2500); }
  // SEARCH=words: type a search first, so the notice is the strip (no wall
  // for a pane); the last step clears it, which must bring the wall back.
  if (process.env.SEARCH) { await pg.locator('#search').fill(process.env.SEARCH); await pg.waitForTimeout(6000); }
  const steps = [['card', null], ...(c.open ? [['open', c.open]] : []), ...(c.then ? [['then', c.then]] : [])];
  for (const [step, sel] of steps) {
    let note = '';
    if (sel) { try { await pg.locator(sel).first().click(); const seen = []; for (let i = 0; i < 16; i++) { await pg.waitForTimeout(75); const z = await pg.evaluate(() => { const r = document.querySelector('.home-notices').getBoundingClientRect(); return Math.round(r.width) + 'x' + Math.round(r.height); }); if (seen[seen.length - 1] !== z) seen.push(z); } note = 'grew ' + seen.join(' > '); await pg.waitForTimeout(2200); } catch (e) { note = 'CLICK FAILED ' + sel; } }
    const file = `${name}-${shape}-${step}.png`;
    await pg.screenshot({ path: `${out}/${file}` });
    report.push({ name, shape, step, file, note, errs: errs.splice(0), ...(await measure(pg)) });
  }
  if (process.env.SEARCH) {
    await pg.evaluate(() => { const b = document.querySelector('.native-spine-search.spine-search-live, .band-clear, .filters-clear-all'); if (b) b.click(); });
    await pg.waitForTimeout(2500);
    const file = `${name}-${shape}-cleared.png`;
    await pg.screenshot({ path: `${out}/${file}` });
    const wall = await pg.evaluate(() => document.querySelectorAll('ul.main-wall li').length);
    report.push({ name, shape, step: 'cleared', file, note: `${wall} posters on the wall after clearing`, errs: errs.splice(0), ...(await measure(pg)) });
  }
  await ctx.close();
}
const lanes = Array.from({ length: 4 }, async () => { while (jobs.length) await run(jobs.shift()); });
await Promise.all(lanes);
report.sort((a, z) => (a.shape + a.name + a.step).localeCompare(z.shape + z.name + z.step));
for (const r of report) console.log(`${r.shape.padEnd(6)} ${r.name.padEnd(14)} ${r.step.padEnd(5)} ${r.none ? 'NO NOTICE SECTION' : `${r.pane ? 'pane' : 'BAND'} ${r.box}`} ${r.scrolls ? 'SCROLLS ' + r.scrolls : ''} ${r.note} ${r.errs.join(' | ')}\n${(r.problems || []).map((p) => '        ' + p).join('\n')}`);
// Contact sheets, one per shape.
for (const shape of shapes) {
  const mine = report.filter((r) => r.shape === shape);
  const w = shape === 'open' ? 470 : 310;
  const html = `<body style="margin:0;background:#888;font:12px sans-serif;display:flex;flex-wrap:wrap;gap:6px;padding:6px;width:${shape === 'open' ? 1440 : 1590}px">${mine.map((r) => `<div><div style="background:#fff;padding:1px 4px">${r.name} · ${r.step}</div><img src="file://${out}/${r.file}" style="width:${w}px;display:block"></div>`).join('')}</body>`;
  writeFileSync(`${out}/sheet-${shape}.html`, html);
  const pg = await b.newPage({ viewport: { width: shape === 'open' ? 1452 : 1602, height: 800 } });
  await pg.goto(`file://${out}/sheet-${shape}.html`); await pg.waitForTimeout(600);
  const h = await pg.evaluate(() => document.body.scrollHeight);
  for (let i = 0, y = 0; y < h; i++, y += 1400) await pg.screenshot({ path: `${out}/sheet-${shape}-${i}.png`, clip: { x: 0, y, width: shape === 'open' ? 1452 : 1602, height: Math.min(1400, h - y) }, fullPage: true });
  await pg.close();
}
await b.close(); srv.close();
