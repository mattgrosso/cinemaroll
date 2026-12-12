// Every main screen on the iPhone Duo, in each shape, as pictures.
// node scripts/preview/screen-tour.mjs <dist> <out>
//   env SHAPES=shell-portrait,safari-portrait,shell-open,shell-folded  ONLY=home,movie
// Written 2026-12-12 for the open phone turned upright ("open portrait").
// Signs in as the tester (yarn mint-test-token); Chromium, as notice-sweep.mjs.
import { createRequire } from 'node:module';
import http from 'node:http';
import { readFileSync, existsSync, statSync, mkdirSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
const require = createRequire('/Users/mjg/code/meal-hat/');
const { chromium } = require('playwright');
const root = process.argv[2]; const out = process.argv[3]; mkdirSync(out, { recursive: true });
const types = { js: 'text/javascript', css: 'text/css', html: 'text/html', json: 'application/json', png: 'image/png', jpg: 'image/jpeg', svg: 'image/svg+xml', woff2: 'font/woff2' };
const PORT = 8197;
const srv = http.createServer((q, r) => { let f = root + decodeURIComponent(q.url.split('?')[0]); if (!existsSync(f) || statSync(f).isDirectory()) f = root + '/index.html'; r.writeHead(200, { 'content-type': types[f.split('.').pop()] || 'application/octet-stream' }); r.end(readFileSync(f)); }).listen(PORT);
const token = execSync('node scripts/mint-test-token.mjs', { cwd: '/Users/mjg/code/cinemaroll', encoding: 'utf8' }).split('testToken=')[1].trim();
const NATIVE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 CinemaRollNative/2';
const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Mobile/15E148 Safari/604.1';
// The shell's page covers the phone's column (84 points); Safari's stops short of it.
const SHAPES = {
  'shell-portrait': { viewport: { width: 669, height: 951 }, screen: { width: 669, height: 951 }, ua: NATIVE },
  'safari-portrait': { viewport: { width: 585, height: 951 }, screen: { width: 669, height: 951 }, ua: SAFARI },
  'shell-open': { viewport: { width: 951, height: 669 }, screen: { width: 669, height: 951 }, ua: NATIVE },
  'shell-folded': { viewport: { width: 466, height: 678 }, screen: { width: 466, height: 678 }, ua: NATIVE }
};
const openSettings = async (pg) => { await pg.locator('.chip-settings').first().click(); };
// The Rate page needs a film: the first in the library, re-rated.
const openRate = async (pg) => pg.evaluate(() => { const st = document.querySelector('#app').__vue_app__.config.globalProperties.$store; const m = (st.getters.allMediaAsArray || []).find((e) => e.movie && e.movie.backdrop_path); st.commit('setMovieToRate', m.movie); location.hash = '#/rate-movie'; });
const SCREENS = {
  home: { path: '/' },
  settings: { path: '/', after: openSettings },
  movie: { path: 'MOVIE' },
  movieScrolled: { path: 'MOVIE', after: async (pg) => { await pg.mouse.move(400, 500); await pg.mouse.wheel(0, 900); } },
  rate: { path: '/', after: openRate },
  insights: { path: '/insights?tab=overview' },
  activity: { path: '/insights?tab=activity' },
  awards: { path: '/insights?tab=awards' },
  places: { path: '/insights?tab=places' },
  showtimes: { path: '/showtimes' },
  filmClub: { path: '/film-club?tab=activity' },
  friends: { path: '/film-club?tab=friends' },
  watchlist: { path: '/watchlist?tab=foryou' },
  years: { path: '/watchlist?tab=years' },
  games: { path: '/games' },
  wordle: { path: '/games/wordle' },
  timeline: { path: '/games/timeline' },
  web: { path: '/web' },
  wrapped: { path: '/year-in-review' }
};
const only = (process.env.ONLY || '').split(',').filter(Boolean);
const shapes = (process.env.SHAPES || 'shell-portrait,safari-portrait').split(',');
const b = await chromium.launch();
const report = [];
let movieId = process.env.MOVIE || null;
async function run (shape) {
  const s = SHAPES[shape];
  const ctx = await b.newContext({ viewport: s.viewport, screen: s.screen, userAgent: s.ua, deviceScaleFactor: 1, hasTouch: true });
  const pg = await ctx.newPage(); pg.setDefaultTimeout(8000);
  const errs = []; pg.on('pageerror', (e) => errs.push(e.message.slice(0, 160)));
  await pg.goto(`http://localhost:${PORT}/#/login?testToken=${token}`, { waitUntil: 'commit' });
  await pg.waitForTimeout(11000);
  if (!movieId) movieId = await pg.evaluate(() => { const st = document.querySelector('#app').__vue_app__.config.globalProperties.$store; const all = st.getters.allMediaAsArray || []; const m = all.find((e) => e.movie && e.movie.id && e.movie.backdrop_path); return m && m.movie.id; });
  for (const [name, sc] of Object.entries(SCREENS)) {
    if (only.length && !only.includes(name)) continue;
    const path = sc.path === 'MOVIE' ? `/movie/${movieId}` : sc.path;
    await pg.evaluate((p) => { location.hash = '#' + p; }, path);
    await pg.waitForTimeout(3500);
    if (sc.after) { await sc.after(pg); await pg.waitForTimeout(1500); }
    const file = `${name}-${shape}.png`;
    await pg.screenshot({ path: `${out}/${file}` });
    const info = await pg.evaluate(() => {
      const h = document.documentElement;
      const wide = [...document.querySelectorAll('.app-main *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 2 && r.right > innerWidth + 2; }).slice(0, 4).map((e) => `${e.tagName.toLowerCase()}.${String(e.className).split(' ')[0]}`);
      return { classes: [...h.classList].filter((c) => c.startsWith('duo')).join(' '), scrollW: h.scrollWidth, w: innerWidth, overflow: wide };
    });
    report.push({ name, shape, file, ...info, errs: errs.splice(0) });
  }
  await ctx.close();
}
for (const shape of shapes) await run(shape);
for (const r of report) console.log(`${r.shape.padEnd(16)} ${r.name.padEnd(14)} ${r.classes.padEnd(30)} ${r.scrollW > r.w ? `SCROLLS SIDEWAYS ${r.scrollW}>${r.w}` : ''} ${r.overflow.length ? 'past edge: ' + r.overflow.join(' ') : ''} ${r.errs.join(' | ')}`);
// One contact sheet per shape.
for (const shape of shapes) {
  const mine = report.filter((r) => r.shape === shape);
  const html = `<body style="margin:0;background:#888;font:12px sans-serif;display:flex;flex-wrap:wrap;gap:6px;padding:6px;width:1600px">${mine.map((r) => `<div><div style="background:#fff;padding:1px 4px">${r.name}</div><img src="file://${out}/${r.file}" style="width:${shape.includes('open') ? 380 : 260}px;display:block"></div>`).join('')}</body>`;
  writeFileSync(`${out}/sheet-${shape}.html`, html);
  const pg = await b.newPage({ viewport: { width: 1612, height: 800 } });
  await pg.goto(`file://${out}/sheet-${shape}.html`); await pg.waitForTimeout(800);
  await pg.screenshot({ path: `${out}/sheet-${shape}.png`, fullPage: true });
  await pg.close();
}
await b.close(); srv.close();
