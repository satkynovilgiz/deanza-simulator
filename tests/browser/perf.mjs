import { chromium } from 'playwright-core';
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } }); await p.goto('http://localhost:4173/?test=1'); await p.waitForFunction(() => window.__sim, null, { timeout: 90000 }); await p.waitForTimeout(2500);
const m = async (n, f) => { await p.evaluate(f); await p.waitForTimeout(500); console.log(n.padEnd(22), await p.evaluate(async () => { const r = __sim.r, gl = r.getContext(), px = new Uint8Array(4); let t = performance.now(), k = 0, c = 0; while (k < 60) { await new Promise((f) => requestAnimationFrame(f)); const a = performance.now(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); c += performance.now() - a; k++; } return `${((performance.now() - t) / 60).toFixed(1)} ms  gpuwait ${(c / 60).toFixed(1)}  calls ${r.info.render.calls} tris ${r.info.render.triangles}`; })); };
await p.evaluate(() => __sim.walk(null)); await p.waitForTimeout(2600);
await m('play', () => {}); await m('no shadow redraw', () => { const s = __sim.r.shadowMap; Object.defineProperty(s, 'needsUpdate', { set() {}, get() { return false; }, configurable: true }); });
await m('dpr .5', () => __sim.r.setPixelRatio(0.5)); await m('dpr 1', () => __sim.r.setPixelRatio(1));
await m('list', () => { const sc = __sim.dev.group.parent; window.sc = sc; window.kids = sc.children.map((c, i) => `${i}:${c.type}/${c.name}/${c.children.length}`); });
const kids = await p.evaluate(() => kids); console.log(kids.join(' | '));
for (let i = 0; i < kids.length; i++) if (i < 3 && /Group|Mesh|Instanced/.test(kids[i])) { await p.evaluate((i) => { for (const [j, c] of sc.children.entries()) { c.__v ??= c.visible; c.visible = j === i ? false : c.__v; } }, i); await m('hide ' + kids[i], () => {}); }
await b.close();
