// Screenshots of the opening map and a selected place at every Phase 6 viewport, plus the flat map on a phone.
// usage: node tests/browser/viewports.mjs <out-dir>   (needs `npm run preview`). Emulated sizes in desktop Chrome, not physical devices.
import { chromium } from 'playwright-core'; import { mkdirSync } from 'node:fs';
const out = process.argv[2] ?? 'test-results/viewports', BASE = process.env.URL ?? 'http://localhost:4173/'; mkdirSync(out, { recursive: true });
const SIZES = [[1440, 900], [1280, 720], [1024, 768], [820, 1180], [768, 1024], [412, 915], [390, 844], [375, 667], [320, 568]];
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] }); const report = [];
for (const [w, h] of SIZES) {
  const touch = w < 1024, c = await b.newContext({ viewport: { width: w, height: h }, isMobile: touch, hasTouch: touch, deviceScaleFactor: 1 }), p = await c.newPage(), errs = [];
  p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text().slice(0, 200)));
  await p.goto(`${BASE}?test=1`); await p.waitForFunction(() => window.__sim, null, { timeout: 120000 }); await p.waitForFunction(() => __sim.idle && !__sim.orbit.flying, null, { timeout: 30000 }); await p.waitForTimeout(800);
  await p.screenshot({ path: `${out}/${w}x${h}-map.jpg`, type: 'jpeg', quality: 85 });
  await p.evaluate(() => __sim.ui.choose(__sim.nav.search('library')[0].place)); await p.waitForFunction(() => __sim.idle && !__sim.orbit.flying, null, { timeout: 30000 }); await p.waitForTimeout(800);
  await p.screenshot({ path: `${out}/${w}x${h}-library.jpg`, type: 'jpeg', quality: 85 });
  const o = await p.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - innerWidth); report.push(`${w}x${h}: overflow ${o}px, errors ${errs.length}`); await c.close();
}
const c = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }), p = await c.newPage(); await p.goto(`${BASE}?test=1&2d`); await p.waitForFunction(() => window.__flat, null, { timeout: 60000 }); await p.waitForTimeout(500);
await p.screenshot({ path: `${out}/390x844-flat.jpg`, type: 'jpeg', quality: 85 }); await b.close(); console.log(report.join('\n'));
