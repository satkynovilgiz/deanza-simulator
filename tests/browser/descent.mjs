// Flies down into walking mode at many places and counts camera samples inside a tree crown or crossing a building.  npm run build && npm run preview, then node tests/browser/descent.mjs
import { chromium } from 'playwright-core';
const URL = process.env.URL ?? 'http://localhost:4173/?test=1', PLACES = ['Library', 'Campus Center', 'Administration Building', 'Planetarium', 'Media & Learning Center', 'Advanced Technology Center', 'Science Center SC1', 'Kirsch Center', 'Baldwin Winery Building', 'California History Center', 'Forum', 'Performing Arts', 'Seminar Building', 'Student Services', 'Visual & Performing Arts Center', 'Multicultural Center', 'Stelling Parking Structure', 'Flint', 'Child Development Center', 'Learning Center West'];
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] }), p = await (await b.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
await p.goto(URL); await p.waitForFunction(() => window.__sim, null, { timeout: 120000 }); await p.waitForTimeout(1500); let bad = 0, total = 0;
for (const name of PLACES) {
  // start from the view a visitor has after choosing the place on the map
  const ok = await p.evaluate((n) => { const s = __sim, r = s.nav.search(n)[0]; if (!r) return false; s.ui.choose(r.place); window.path = []; const f = () => { if (s.mode === 'enter' || s.mode === 'leave') window.path.push(s.cam.position.toArray()); if (s.mode !== 'play') requestAnimationFrame(f); }; return true; }, name);
  if (!ok) { console.log('skip', name); continue; } await p.waitForTimeout(2500);
  await p.evaluate((n) => { __sim.walkAt(n); const s = __sim, f = () => { if (s.mode === 'enter') window.path.push(s.cam.position.toArray()); if (s.mode !== 'play') requestAnimationFrame(f); }; requestAnimationFrame(f); }, name);
  await p.waitForFunction(() => __sim.mode === 'play' || __sim.mode === 'map', null, { timeout: 20000 }); await p.waitForTimeout(200);
  const r = await p.evaluate(() => { const s = __sim, T = s.forest.items, V = s.cam.position.constructor; let crown = 0, wall = 0; const P = window.path.map((a) => new V(...a));
    P.forEach((q, i) => { // crown core: the inner 80 % of the canopy, so grazing the outer leaves does not count
      for (const t of T) { const dx = (q.x - t.x) / (t.r * 0.8), dz = (q.z - t.z) / (t.r * 0.8), dy = (q.y - (t.y + t.h * 0.6)) / (t.h * 0.36); if (dx * dx + dy * dy + dz * dz < 1) { crown++; break; } }
      if (i && s.ph.blocked(P[i - 1], q)) wall++; });
    return { n: P.length, crown, wall, mode: s.mode }; });
  total++; if (r.crown || r.wall) bad++; console.log(`${name.padEnd(34)} frames ${String(r.n).padStart(3)} in crown ${String(r.crown).padStart(3)} through wall ${r.wall}`);
  await p.evaluate(() => __sim.toMap()); await p.waitForFunction(() => __sim.mode === 'map', null, { timeout: 20000 }); await p.waitForTimeout(300);
}
console.log(`${bad} of ${total} descents touched a crown or wall`); await b.close(); process.exit(bad ? 1 : 0);
