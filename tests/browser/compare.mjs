// Fixed set of views for before/after comparison. Same viewport, pixel ratio, quality, time and camera every run.
// usage: node tests/browser/compare.mjs <out-dir> [only-name ...]   (needs `npm run preview`)
import { chromium } from 'playwright-core'; import { mkdirSync } from 'node:fs';
const [out = 'test-results/compare', ...only] = process.argv.slice(2); mkdirSync(out, { recursive: true });
// FMT=jpg saves JPEG at quality 88, as committed in docs/visual
const URL = process.env.URL ?? 'http://localhost:4173/?test=1', D = Math.PI / 180, JPG = process.env.FMT === 'jpg', snap = (p, n) => p.screenshot(JPG ? { path: `${out}/${n}.jpg`, type: 'jpeg', quality: 88 } : { path: `${out}/${n}.png` });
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
  // the camera the app itself chooses after a selection, always starting from the same overview pose
  { name: '21-planetarium-selected', select: 'Planetarium', from: { x: 40, z: 105, dist: 1000, az: 28.6, tilt: 49 } },
  { name: '22-mlc', at: 'Media & Learning Center', dist: 170, az: 120, tilt: 62 },
  { name: '23-vpac-selected', select: 'Visual & Performing Arts Center', from: { x: 40, z: 105, dist: 1000, az: 28.6, tilt: 49 } },
  { name: '24-campus-center-selected', select: 'Campus Center', from: { x: 40, z: 105, dist: 1000, az: 28.6, tilt: 49 } },
  // Phase 4 additions; fixed cameras, so geometry and material changes are compared, not camera choices
  { name: '25-parking-lot', x: 246, z: 175, dist: 150, az: 30, tilt: 62 },
  { name: '26-science-selected', select: 'SC1', from: { x: 40, z: 105, dist: 1000, az: 28.6, tilt: 49 } },
  { name: '27-library-selected', select: 'Library', from: { x: 40, z: 105, dist: 1000, az: 28.6, tilt: 49 } },
  { name: '28-fountain-golden', eye: [-2, 4.2, 9], look: [6, 0.6, -6], time: 'golden' },
  { name: '29-fountain-night', eye: [-2, 4.2, 9], look: [6, 0.6, -6], time: 'night' },
  { name: '30-planetarium-east', at: 'Planetarium', dist: 75, az: 270, tilt: 74 },
  { name: '31-kirsch', at: 'Kirsch Center', dist: 120, az: 160, tilt: 64 },
  // Phase 5 additions
  { name: '32-bike-rack', eye: [15.5, 1.7, -43.5], look: [9.4, 0.4, -48.2] },
  { name: '33-cars-close', eye: [232, 2.2, -160], look: [250, 0.6, -178] },
  { name: '34-rain', x: 2, z: -4, dist: 260, az: 300, tilt: 62, weather: 'rain' },
  { name: '35-rain-street', eye: [12, 1.6, -9], look: [-14, 3, -4], weather: 'rain' },
  { name: '36-morning-fog', x: 2, z: -4, dist: 260, az: 300, tilt: 62, weather: 'fog' },
  { name: '37-overcast', eye: [9, 1.7, -1], look: [-22, 5, -5], weather: 'overcast' },
  { name: '38-partly-cloudy', eye: [-14, 2.2, 16], look: [8, 6, -6], weather: 'partly' },
  // Stevens Creek Blvd at Stelling Rd, from the south-west corner, about a second-storey height
  { name: '44-intersection', eye: [368, 7, -262], look: [400, 0, -292] },
  { name: '45-intersection-map', x: 398, z: -288, dist: 220, az: 200, tilt: 58 },
  { name: '39-clock-0715', x: 2, z: -4, dist: 260, az: 300, tilt: 62, clock: 7.25 },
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
  if (v.phone) { const m = await open(true); await settle(m); await snap(m, v.name); await m.context().close(); console.log(v.name); continue; }
  const time = v.time ?? 'afternoon', ok = await p.evaluate((t) => { try { __sim.setTime(t); return __sim.sky.key === undefined || __sim.sky.key === t; } catch { return false; } }, time);
  if (!ok) { console.log(v.name, `time "${time}" is not available`); await p.evaluate(() => __sim.setTime('afternoon')); continue; }
  if (v.weather || v.clock) { const has = await p.evaluate(([w, c]) => { if (!__sim.setWeather) return false; __sim.setWeather(w ?? 'clear'); if (c) __sim.setClock(c); return true; }, [v.weather, v.clock]); if (!has) { console.log(v.name, 'weather and clock are not available'); continue; } }
  if (v.select) { if (v.from) { await p.evaluate(([f, D]) => { __sim.ui.reset(); __sim.view(null); __sim.orbit.jump({ x: f.x, z: f.z, dist: f.dist, az: f.az * D, tilt: f.tilt * D }); }, [v.from, D]); await settle(p); } await p.evaluate((n) => { __sim.view(null); __sim.ui.choose(__sim.nav.search(n)[0].place); }, v.select); await p.waitForTimeout(3500); await settle(p); }
  else if (v.walk) { await p.evaluate(() => { __sim.ui.reset(); __sim.view(null); __sim.walk(); }); await p.waitForFunction(() => __sim.mode === 'play', null, { timeout: 20000 }); await p.waitForTimeout(1500); }
  else if (v.eye) await p.evaluate(([e, l]) => { __sim.ui.reset(); __sim.view(e, l); }, [v.eye, v.look]);
  else await p.evaluate(([v, D]) => { __sim.ui.reset(); __sim.view(null); const at = v.at && __sim.nav.search(v.at)[0]?.place.at; __sim.orbit.jump({ x: at ? at[0] : v.x, z: at ? -at[1] : v.z, dist: v.dist, az: v.az * D, tilt: v.tilt * D }); }, [v, D]);
  await settle(p); await snap(p, v.name);
  console.log(v.name, await p.evaluate(() => { const i = __sim.r.info.render; return `calls ${i.calls} tris ${i.triangles}`; }));
  if (v.walk) { await p.evaluate(() => __sim.toMap()); await p.waitForFunction(() => __sim.mode === 'map', null, { timeout: 20000 }); }
  if (v.select) await p.evaluate(() => __sim.ui.reset());
  if (v.weather || v.clock) await p.evaluate(() => { __sim.setWeather('clear'); __sim.setTime('afternoon'); });
}
await b.close();
