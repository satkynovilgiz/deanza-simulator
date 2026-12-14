// usage: node tests/browser/shot.mjs name "camx,y,z" "tx,ty,tz" ...   (needs `npm run preview`)
import { chromium } from 'playwright-core';
const a = process.argv.slice(2), b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } }); const seen = new Set(); p.on('console', (m) => { const k = m.text().slice(0, 600); if (['error', 'warning'].includes(m.type()) && !seen.has(k)) { seen.add(k); console.log(m.type(), k); } }); p.on('pageerror', (e) => console.log('PAGEERROR', e.message)); p.on('requestfailed', (r) => console.log('FAILED', r.url()));
const t = Date.now(); await p.goto('http://localhost:4173/?test=1'); await p.waitForFunction(() => !document.querySelector('#load') || document.querySelector('#load').hidden || !document.querySelector('#retry').hidden, null, { timeout: 90000 }); console.log('ready ms', Date.now() - t, await p.textContent('#loadtext'));
console.log(await p.evaluate(() => { const g = document.createElement('canvas').getContext('webgl2'); const e = g.getExtension('WEBGL_debug_renderer_info'); return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : '?'; }));
await p.waitForTimeout(1500); await p.screenshot({ path: 'test-results/00-opening.png' });
if (a.length) await p.addStyleTag({ content: '#explore,#modes,#credit{display:none!important}' });
for (let i = 0; i + 2 < a.length; i += 3) { const n = (s) => s.split(',').map(Number); await p.evaluate(([c, t]) => window.__sim.view(c, t), [n(a[i + 1]), n(a[i + 2])]); await p.waitForTimeout(900); await p.screenshot({ path: `test-results/${a[i]}.png` }); console.log(a[i], await p.evaluate(() => { const s = window.__sim.dev.stats(), i = window.__sim.r.info.render; return JSON.stringify({ ...s, calls: i.calls, tris: i.triangles }); })); }
await b.close();
