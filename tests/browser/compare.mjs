// Fixed set of views for before/after comparison. Same viewport, pixel ratio, quality, time and camera every run.
// usage: node tests/browser/compare.mjs <out-dir> [only-name ...]   (needs `npm run preview`)
import { chromium } from 'playwright-core'; import { mkdirSync } from 'node:fs';
const [out = 'test-results/compare', ...only] = process.argv.slice(2); mkdirSync(out, { recursive: true });
const URL = process.env.URL ?? 'http://localhost:4173/?test=1', D = Math.PI / 180;
/** `at` names a place whose mapped centre becomes the target; otherwise x,z are campus metres (z = −north) */
const VIEWS = [
  { name: '01-overview', x: 40, z: 105, dist: 1000, az: 28.6, tilt: 49 },
  { name: '02-main-quad', x: 2, z: -4, dist: 190, az: 20, tilt: 58 },
  { name: '03-library-entrance', eye: [9, 1.7, -1], look: [-22, 5, -5] },
  { name: '04-campus-center', eye: [-6, 1.7, -48], look: [40, 4, -52] },
  { name: '05-fountain', eye: [-2, 4.2, 9], look: [6, 0.6, -6] },
  { name: '06-planetarium', at: 'Planetarium', dist: 95, az: 200, tilt: 68 },
  { name: '07-vpac', at: 'Visual & Performing Arts Center', dist: 150, az: 150, tilt: 66 },
  { name: '08-science-center', at: 'SC1', dist: 130, az: 210, tilt: 64 },
  { name: '09-parking-structure', at: 'Stelling Parking Structure', dist: 220, az: 230, tilt: 60 },
  { name: '10-athletic-fields', x: 150, z: 330, dist: 420, az: 10, tilt: 55 },
  { name: '11-pavement', eye: [12, 1.6, -9], look: [4, 0, -3] },
  { name: '12-tree', eye: [26, 1.7, -4], look: [16.2, 6, -18.2] },
  { name: '13-info-card', select: 'Library' },
  { name: '14-walking', walk: true },
  { name: '15-mobile', phone: true },
  { name: '16-golden-hour', x: 2, z: -4, dist: 260, az: 300, tilt: 62, time: 'sunset' },
  { name: '17-night', x: 2, z: -4, dist: 260, az: 300, tilt: 62, time: 'night' },
  { name: '18-blue-hour', x: 2, z: -4, dist: 260, az: 300, tilt: 62, time: 'dusk' },
  { name: '19-night-quad', eye: [-14, 2.2, 16], look: [8, 2, -6], time: 'night' },
  { name: '20-midday', x: 2, z: -4, dist: 260, az: 300, tilt: 62, time: 'midday' },
].filter((v) => !only.length || only.some((o) => v.name.includes(o)));
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const open = async (phone) => {
  const c = await b.newContext(phone ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  await c.addInitScript(() => localStorage.setItem('deanza.settings.v1', JSON.stringify({ quality: 'medium', time: 'afternoon', minimap: true })));
  const p = await c.newPage(); p.on('pageerror', (e) => console.log('PAGEERROR', e.message)); p.on('console', (m) => m.type() === 'error' && console.log('error', m.text().slice(0, 300)));
  await p.goto(URL); await p.waitForFunction(() => window.__sim, null, { timeout: 120000 }); await p.waitForTimeout(3500); return p;
};
const settle = async (p) => { await p.waitForTimeout(500); await p.waitForFunction(() => __sim.idle || __sim.mode !== 'map', null, { timeout: 20000 }).catch(() => console.log('  never idle')); await p.waitForTimeout(400); };
let p = await open(false);
for (const v of VIEWS) {
  if (v.phone) { const m = await open(true); await settle(m); await m.screenshot({ path: `${out}/${v.name}.png` }); await m.context().close(); console.log(v.name); continue; }
  const time = v.time ?? 'afternoon', ok = await p.evaluate((t) => { try { __sim.setTime(t); return __sim.sky.key === undefined || __sim.sky.key === t; } catch { return false; } }, time);
  if (!ok) { console.log(v.name, `time "${time}" is not available`); await p.evaluate(() => __sim.setTime('afternoon')); continue; }
  if (v.select) { await p.evaluate((n) => { __sim.view(null); __sim.ui.choose(__sim.nav.search(n)[0].place); }, v.select); await p.waitForTimeout(3500); await settle(p); }
  else if (v.walk) { await p.evaluate(() => { __sim.ui.reset(); __sim.view(null); __sim.walk(); }); await p.waitForFunction(() => __sim.mode === 'play', null, { timeout: 20000 }); await p.waitForTimeout(1500); }
  else if (v.eye) await p.evaluate(([e, l]) => { __sim.ui.reset(); __sim.view(e, l); }, [v.eye, v.look]);
  else await p.evaluate(([v, D]) => { __sim.ui.reset(); __sim.view(null); const at = v.at && __sim.nav.search(v.at)[0]?.place.at; __sim.orbit.jump({ x: at ? at[0] : v.x, z: at ? -at[1] : v.z, dist: v.dist, az: v.az * D, tilt: v.tilt * D }); }, [v, D]);
  await settle(p); await p.screenshot({ path: `${out}/${v.name}.png` });
  console.log(v.name, await p.evaluate(() => { const i = __sim.r.info.render; return `calls ${i.calls} tris ${i.triangles}`; }));
  if (v.walk) { await p.evaluate(() => __sim.toMap()); await p.waitForFunction(() => __sim.mode === 'map', null, { timeout: 20000 }); }
  if (v.select) await p.evaluate(() => __sim.ui.reset());
}
await b.close();
