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
  /** scene upkeep: frozen scenery never moves, the terrain uses its coarse level far away, and repeated switching does not leak GPU resources */
  async static() {
    const p = await open('?test=1'); await p.waitForFunction(() => !!__sim.ph, null, { timeout: 60000 });
    const snap = () => p.evaluate(() => __sim.frozen.map((g) => { let h = 0; g.traverse((o) => { for (const e of o.matrixWorld.elements) h = (h * 31 + Math.round(e * 1000)) | 0; }); return h; }).join());
    const mem = () => p.evaluate(() => ({ geo: __sim.r.info.memory.geometries, tex: __sim.r.info.memory.textures }));
    const a = await snap(), m0 = await mem();
    const lod = () => p.evaluate(() => { const g = __sim.root.children.find((c) => c.children[0]?.isLOD); let near = 0, far = 0; g?.children.forEach((l) => (l.getCurrentLevel() ? far++ : near++)); return { near, far }; });
    const marks = [];
    for (let i = 0; i < 5; i++) {
      for (const q of ['low', 'high', 'ultra', 'medium']) await p.evaluate((q) => __sim.setQuality(q), q);
      for (const w of ['rain', 'fog', 'clear']) { await p.evaluate((w) => __sim.setWeather(w), w); await p.waitForTimeout(150); }
      for (const h of [7, 20, 14]) { await p.evaluate((h) => __sim.setClock(h), h); await p.waitForTimeout(150); }
      await p.evaluate(() => { __sim.player.place(15.4, -14.4, 0); __sim.walk(); }); await p.waitForFunction(() => __sim.mode === 'play', null, { timeout: 30000 }); if (!i) { await p.waitForTimeout(600); const l = await lod(); ok('walking: near terrain chunks are detailed, distant ones coarse', l.near > 0 && l.far > 0, JSON.stringify(l)); }
      await p.keyboard.down('KeyW'); await p.waitForTimeout(1200); await p.keyboard.up('KeyW'); await p.keyboard.press('KeyM'); await p.waitForFunction(() => __sim.mode === 'map', null, { timeout: 30000 }); await p.waitForTimeout(400);
      marks.push(await mem());
    }
    ok('frozen scenery has not moved after quality, weather, light and walk switches', (await snap()) === a);
    // geometry is uploaded the first time it is drawn (terrain levels, near detail), so counts rise at first; a leak keeps rising
    const [m3, m4] = marks.slice(-2); ok('GPU resources level off over repeated switching', m4.geo === m3.geo && m4.tex === m3.tex, `start ${JSON.stringify(m0)}, rounds ${marks.map((m) => `${m.geo}/${m.tex}`).join(' ')}`);
    ok('no errors', !p.errs.length, p.errs.join(' | ')); await p.context().close();
  },
  /** what each start-up path downloads: the flat map never fetches the 3D code, and the 3D map is usable before walking physics arrives */
  async loading() {
    const files = (p) => { const l = []; p.on('requestfinished', async (r) => { const u = r.url(); if (/\.(js|wasm)(\?|$)/.test(u)) { const z = (await r.sizes().catch(() => null))?.responseBodySize ?? 0; l.push({ u: u.replace(/.*\/assets\//, ''), z }); } }); return l; };
    for (const [n, path, kind] of [['flat map (no WebGL)', '?test=1', 'nogl'], ['forced 2D', '?test=1&2d', 'gpu']]) {
      const c = await (await browser(kind)).newContext({ viewport: { width: 390, height: 844 }, ...PHONE }), p = await c.newPage(), l = files(p); await p.goto(BASE + path); await p.waitForFunction(() => window.__flat, null, { timeout: 60000 }); await p.waitForTimeout(1500);
      ok(`${n}: no Three.js, app or physics code is downloaded`, !l.some((x) => /^(three|main|rapier|GLTFLoader)-/.test(x.u)), l.map((x) => x.u).join(' ')); await c.close();
    }
    const c = await (await browser('gpu')).newContext({ viewport: { width: 1280, height: 720 } }), p = await c.newPage(), l = files(p), t0 = Date.now(); await p.goto(BASE + '?test=1');
    await p.waitForFunction(() => window.__sim, null, { timeout: 120000 }); const tMap = Date.now() - t0, early = await p.evaluate(() => !!__sim.ph);
    await p.fill('#q', 'library'); await p.keyboard.press('Enter'); await p.click('#place .acts .primary'); ok('3D: directions work whether or not physics has arrived', /min walk/.test(await p.textContent('#place .route')), `physics ready at map start: ${early}`);
    await p.waitForFunction(() => !!__sim.ph, null, { timeout: 60000 }); const tPh = Date.now() - t0; ok('3D: walking physics loads after the map', l.some((x) => /^rapier_wasm3d_bg-.*\.wasm$/.test(x.u)), `map ${tMap} ms, physics ${tPh} ms`);
    ok('3D: physics is fetched as a .wasm file, not inlined', !l.some((x) => x.u.startsWith('rapier-') && x.z > 400000), l.filter((x) => /rapier/.test(x.u)).map((x) => `${x.u} ${x.z}`).join(' '));
    await p.click('#walkhere'); ok('3D: Walk here works once physics is in', await p.waitForFunction(() => __sim.mode === 'play', null, { timeout: 30000 }).then(() => true, () => false)); await c.close();
    // walking requested before physics has arrived: the request waits, says so, then goes
    const c2 = await (await browser('gpu')).newContext({ viewport: { width: 1280, height: 720 } }), q = await c2.newPage(); let release; const gate = new Promise((f) => (release = f));
    await q.route('**/*.wasm', async (r) => { await gate; await r.continue(); }); await q.goto(BASE + '?test=1'); await q.waitForFunction(() => window.__sim, null, { timeout: 120000 });
    await q.evaluate(() => __sim.walk()); ok('walking before physics says it is loading', /Loading walking/.test(await q.textContent('#hint')) && (await q.evaluate(() => __sim.mode)) === 'map');
    release(); ok('…and starts by itself when physics arrives', await q.waitForFunction(() => __sim.mode === 'enter' || __sim.mode === 'play', null, { timeout: 30000 }).then(() => true, () => false)); await c2.close();
  },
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
