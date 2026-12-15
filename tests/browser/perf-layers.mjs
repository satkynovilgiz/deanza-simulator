// Frame cost while the map turns: GPU time (timer queries), CPU time spent in render(), and frame interval.
// Same camera path, viewport, pixel ratio and quality every run.  Then each layer is hidden in turn.
// usage: node tests/browser/perf-layers.mjs [quality] [--layers]   (needs `npm run preview`)
import { chromium } from 'playwright-core';
const args = process.argv.slice(2), quality = args.find((a) => !a.startsWith('--')) ?? 'medium', layers = args.includes('--layers');
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const c = await b.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 }); await c.addInitScript((q) => localStorage.setItem('deanza.settings.v1', JSON.stringify({ quality: q, time: 'afternoon' })), quality);
const p = await c.newPage(); p.on('pageerror', (e) => console.log('PAGEERROR', e.message)); await p.goto(process.env.URL ?? 'http://localhost:4173/?test=1'); await p.waitForFunction(() => window.__sim, null, { timeout: 120000 }); await p.waitForTimeout(5000);
// GPU timing around every render() call
await p.evaluate(() => {
  const s = __sim, gl = s.r.getContext(), ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'), R = s.r.render.bind(s.r), pend = [];
  window.__perf = { gpu: [], cpu: [], reset() { this.gpu = []; this.cpu = []; } };
  s.r.render = (...a) => {
    for (let i = pend.length - 1; i >= 0; i--) if (gl.getQueryParameter(pend[i], gl.QUERY_RESULT_AVAILABLE)) { if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) __perf.gpu.push(gl.getQueryParameter(pend[i], gl.QUERY_RESULT) / 1e6); gl.deleteQuery(pend[i]); pend.splice(i, 1); }
    const q = ext && pend.length < 4 ? gl.createQuery() : null; if (q) gl.beginQuery(ext.TIME_ELAPSED_EXT, q); const t = performance.now(); R(...a); __perf.cpu.push(performance.now() - t); if (q) { gl.endQuery(ext.TIME_ELAPSED_EXT); pend.push(q); }
  };
});
const run = (n) => p.evaluate(async (n) => {
  const s = __sim, f = []; __perf.reset(); let l = performance.now();
  for (let i = 0; i < 90; i++) { s.orbit.rotateBy(0.008, 0); await new Promise((r) => requestAnimationFrame(r)); const k = performance.now(); if (i > 9) f.push(k - l); l = k; }
  const med = (a) => { const x = [...a].slice(8).sort((p, q) => p - q); return x.length ? x[Math.floor(x.length / 2)] : NaN; }, p95 = (a) => { const x = [...a].sort((p, q) => p - q); return x[Math.floor(x.length * 0.95)]; };
  const i = s.r.info.render, fmt = (v) => v.toFixed(1).padStart(5);
  return `${n.padEnd(22)} gpu ${fmt(med(__perf.gpu))}  cpu ${fmt(med(__perf.cpu))}  frame ${fmt(med(f))} p95 ${fmt(p95(f))}  calls ${String(i.calls).padStart(4)} tris ${String(i.triangles).padStart(8)} dpr ${s.r.getPixelRatio().toFixed(2)}`;
}, n);
console.log('quality', quality, await p.evaluate(() => { const g = __sim.r.getContext(), e = g.getExtension('WEBGL_debug_renderer_info'); return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : '?'; }));
for (const [n, d, tilt] of [['whole campus', 1000, 0.9], ['quarter', 420, 0.9], ['close', 150, 0.9], ['low angle', 300, 1.25]]) { await p.evaluate(([d, t]) => __sim.orbit.jump({ x: 20, z: 20, dist: d, az: 0.5, tilt: t }), [d, tilt]); await p.waitForTimeout(700); console.log(await run(n)); }
if (layers) {
  await p.evaluate(() => __sim.orbit.jump({ x: 20, z: 20, dist: 1000, az: 0.5, tilt: 0.9 })); await p.waitForTimeout(500);
  for (const k of await p.evaluate(() => Object.keys(__sim.layers).filter((k) => __sim.layers[k]))) {
    await p.evaluate((k) => { const l = [__sim.layers[k]].flat(); window.__keep = l.map((o) => o.visible); l.forEach((o) => (o.visible = false)); }, k); console.log(await run(`without ${k}`)); await p.evaluate((k) => [__sim.layers[k]].flat().forEach((o, i) => (o.visible = window.__keep[i])), k);
  }
}
// walking
await p.evaluate(() => __sim.walk()); await p.waitForFunction(() => __sim.mode === 'play', null, { timeout: 20000 }); await p.waitForTimeout(1500);
console.log(await p.evaluate(async () => { const s = __sim, f = []; __perf.reset(); let l = performance.now(); for (let i = 0; i < 90; i++) { s.yaw(i * 0.03); await new Promise((r) => requestAnimationFrame(r)); const k = performance.now(); if (i > 9) f.push(k - l); l = k; } const med = (a) => { const x = [...a].slice(8).sort((p, q) => p - q); return x[Math.floor(x.length / 2)]; }; const i = s.r.info.render; return `${'walking, turning'.padEnd(22)} gpu ${med(__perf.gpu).toFixed(1).padStart(5)}  cpu ${med(__perf.cpu).toFixed(1).padStart(5)}  frame ${med(f).toFixed(1).padStart(5)}            calls ${String(i.calls).padStart(4)} tris ${String(i.triangles).padStart(8)} dpr ${s.r.getPixelRatio().toFixed(2)}`; }));
await b.close();
