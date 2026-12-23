// Phase 6 browser regressions. npm run build && npm run preview, then npm run test:phase6 [-- section ...]
// Sections run in order; pass names to run only some, e.g. `npm run test:phase6 -- notice`.
// Emulated phones and tablets in desktop Chrome: real touch dispatch, not a physical device.
import { chromium } from 'playwright-core'; import { mkdirSync } from 'node:fs';
const BASE = process.env.URL ?? 'http://localhost:4173/', OUT = 'test-results/p6'; mkdirSync(OUT, { recursive: true });
const only = process.argv.slice(2); let fails = 0, passes = 0;
const ok = (n, c, x = '') => { console.log(c ? 'PASS' : 'FAIL', n, x); if (c) passes++; else fails++; };
const GPU = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'], NOGL = ['--disable-gpu', '--disable-3d-apis', '--disable-software-rasterizer'];
const browsers = {}; const browser = async (k) => (browsers[k] ??= await chromium.launch({ channel: 'chrome', headless: true, args: k === 'nogl' ? NOGL : GPU }));
const PHONE = { isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
async function open(path, o = {}, kind = 'gpu') {
  const c = await (await browser(kind)).newContext({ viewport: { width: 1280, height: 720 }, permissions: ['clipboard-read', 'clipboard-write'], ...o }), p = await c.newPage(); p.errs = [];
  p.on('console', (m) => m.type() === 'error' && p.errs.push(m.text().slice(0, 300))); p.on('pageerror', (e) => p.errs.push(e.message));
  await p.goto(BASE + path); await p.waitForFunction(() => window.__sim || window.__flat, null, { timeout: 120000 }); return p;
}
/** what a tap at the centre of `sel` would hit: 'ok', or the id/class of the element in the way */
const hit = (p, sel) => p.evaluate((sel) => { const e = document.querySelector(sel); if (!e) return 'missing'; const r = e.getBoundingClientRect(); if (!r.width) return 'hidden';
  if (r.bottom > innerHeight || r.right > innerWidth || r.top < 0 || r.left < 0) return `off screen ${r.left | 0},${r.top | 0}`; const t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
  return t === e || e.contains(t) ? 'ok' : `blocked by ${t?.id || t?.className || t?.tagName}`; }, sel);
const overflow = (p) => p.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - innerWidth);
const sections = {
  /** the fallback notice and other status lines must never take taps meant for the search box or the place card */
  async notice() {
    const modes = [['3D with a notice', '?test=1&place=nowhere-hall', 'gpu'], ['forced 2D', '?test=1&2d', 'gpu'], ['no WebGL', '?test=1', 'nogl']];
    const sizes = [['phone 390×844', { width: 390, height: 844 }], ['landscape 844×390', { width: 844, height: 390 }], ['narrow 320×568', { width: 320, height: 568 }]];
    for (const [mode, path, kind] of modes) for (const [size, viewport] of sizes) {
      const n = `${mode}, ${size}:`, p = await open(path, { viewport, ...PHONE }, kind), flat = await p.evaluate(() => !!window.__flat);
      if (!flat) await p.waitForFunction(() => document.querySelector('#hint').classList.contains('on'), null, { timeout: 5000 }).catch(() => {});
      const hintOn = await p.evaluate(() => document.querySelector('#hint').classList.contains('on')); ok(`${n} a notice is showing while the test acts`, hintOn);
      ok(`${n} the notice ignores taps`, (await p.evaluate(() => getComputedStyle(document.querySelector('#hint')).pointerEvents)) === 'none');
      ok(`${n} the notice is announced`, (await p.getAttribute('#hint', 'role')) === 'status');
      ok(`${n} search is reachable at once`, (await hit(p, '#q')) === 'ok', await hit(p, '#q'));
      await p.locator('#q').tap(); await p.keyboard.type('forum'); await p.waitForSelector('#results li', { timeout: 3000 }); ok(`${n} the first result is reachable`, (await hit(p, '#results li button')) === 'ok', await hit(p, '#results li button'));
      await p.locator('#results li button').first().tap(); await p.waitForSelector('#place:not([hidden]) h2');
      for (const [what, sel] of [['Directions', '#place .acts .primary'], ['Share', '#share'], ['Save', '#place .save'], ['Close', '#place .x']]) ok(`${n} ${what} is reachable right after selecting`, (await hit(p, sel)) === 'ok', await hit(p, sel));
      await p.locator('#place .acts .primary').tap(); ok(`${n} Directions works`, await p.waitForFunction(() => /min walk/.test(document.querySelector('#place .route')?.textContent ?? ''), null, { timeout: 5000 }).then(() => true, () => false));
      await p.locator('#place .save').tap(); ok(`${n} Save works`, (await p.getAttribute('#place .save', 'aria-pressed')) === 'true'); await p.locator('#place .save').tap();
      await p.locator('#share').tap({ timeout: 3000 }).then(() => ok(`${n} Share can be tapped`, true), (e) => ok(`${n} Share can be tapped`, false, e.message.split('\n')[0]));
      await p.locator('#place .x').tap(); await p.waitForTimeout(100);
      const cleared = await p.evaluate(() => (window.__flat ? window.__flat.map.route === null : document.querySelector('#guide').hidden) && document.querySelector('#place').hidden);
      ok(`${n} Close hides the card and cancels the route`, cleared); ok(`${n} no sideways scrolling`, (await overflow(p)) <= 0, `${await overflow(p)} px`);
      ok(`${n} no errors`, !p.errs.length, p.errs.join(' | ')); await p.screenshot({ path: `${OUT}/notice-${mode.replace(/\W+/g, '-')}-${viewport.width}x${viewport.height}.png` }); await p.context().close();
    }
  },
};
try { for (const [k, f] of Object.entries(sections)) if (!only.length || only.includes(k)) { console.log(`— ${k}`); await f(); } }
catch (e) { fails++; console.log('FAIL', e.message.slice(0, 600)); }
finally { for (const b of Object.values(browsers)) await b.close(); }
console.log(`${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
