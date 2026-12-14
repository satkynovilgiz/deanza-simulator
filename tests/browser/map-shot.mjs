// usage: node tests/browser/map-shot.mjs [WxH] name "x,z,dist,azDeg,tiltDeg[,time]" ...   (needs `npm run preview`)
import { chromium } from 'playwright-core';
const a = process.argv.slice(2), size = /^\d+x\d+$/.test(a[0]) ? a.shift().split('x').map(Number) : [1280, 720], b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: size[0], height: size[1] } }), seen = new Set(), say = (k) => { if (!seen.has(k)) { seen.add(k); console.log(k); } }; p.on('console', (m) => ['error', 'warning'].includes(m.type()) && say(m.text().slice(0, 900))); p.on('pageerror', (e) => say(e.message));
const t = Date.now(); await p.goto(process.env.URL ?? 'http://localhost:4173/?test=1'); await p.waitForFunction(() => window.__sim || !document.querySelector('#retry').hidden, null, { timeout: 120000 }); console.log('ready ms', Date.now() - t); await p.waitForTimeout(4000);
for (let i = 0; i + 1 < a.length; i += 2) {
  const [x, z, dist, az, tilt, time] = a[i + 1].split(','), k = Math.PI / 180; await p.evaluate(([q, time]) => { if (time) __sim.setTime(time); __sim.orbit.jump(q); __sim.sky.last.x = 1e9; }, [{ x: +x, z: +z, dist: +dist, az: az * k, tilt: tilt * k }, time]); await p.waitForTimeout(400); await p.waitForFunction(() => __sim.idle, null, { timeout: 15000 }).catch(() => say('never idle')); await p.waitForTimeout(250);
  await p.screenshot({ path: `test-results/${a[i]}.png` }); console.log(a[i], await p.evaluate(() => { const i = __sim.r.info.render; return `calls ${i.calls} tris ${i.triangles}`; }));
}
await b.close();
