// Measures how long a search keystroke takes to reach the screen, split into stages.  npm run build && npm run preview, then node tests/browser/search-latency.mjs [runs]
// Stages, all relative to the keydown: input event, search results in the list, highlight geometry swapped, label shown, next rendered frame.
import { chromium } from 'playwright-core';
const URL = process.env.URL ?? 'http://localhost:4173/?test=1', RUNS = +(process.argv[2] ?? 8);
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await (await b.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
await p.goto(URL); await p.waitForFunction(() => window.__sim, null, { timeout: 120000 }); await p.waitForFunction(() => __sim.idle && !__sim.orbit.flying, null, { timeout: 30000 });
await p.evaluate(() => {
  const t = (window.__lat = { marks: [] }), mark = (k) => t.cur && !(k in t.cur) && (t.cur[k] = performance.now() - t.cur.key);
  window.addEventListener('keydown', () => { t.cur = { key: performance.now() }; t.marks.push(t.cur); }, true);
  document.querySelector('#q').addEventListener('input', () => mark('input'));
  new MutationObserver(() => { if (document.querySelector('#results li')) mark('results'); }).observe(document.querySelector('#results'), { childList: true });
  new MutationObserver(() => { if (document.querySelector('.lb.on.sel')) mark('label'); }).observe(document.querySelector('#labels'), { attributes: true, subtree: true, attributeFilter: ['class'] });
  const r = __sim.r, render = r.render.bind(r); r.render = (s, c) => { const a = performance.now(); render(s, c); if (t.cur) { mark('frame'); t.cur.renderMs ??= performance.now() - a; } };
  const hl = __sim.hl; if (hl) for (const h of [hl.match]) { const set = h.set.bind(h); h.set = (l) => { const a = performance.now(), x = set(l); if (l.length) { mark('highlight'); if (t.cur) t.cur.geomMs ??= performance.now() - a; } return x; }; }
});
const rows = [];
for (let i = 0; i < RUNS; i++) {
  await p.keyboard.press('Escape'); await p.waitForFunction(() => __sim.idle, null, { timeout: 30000 }); await p.waitForTimeout(400);
  await p.keyboard.press('/'); await p.evaluate(() => (__lat.cur = null));
  await p.keyboard.type('S3'); await p.waitForFunction(() => document.querySelector('.lb.on.sel'), null, { timeout: 5000 }).catch(() => null); await p.waitForTimeout(300);
  rows.push(await p.evaluate(() => __lat.marks.slice(-2)));
}
const st = (k) => { const v = rows.flat().map((r) => r[k]).filter((x) => x !== undefined).sort((a, b) => a - b); return v.length ? `${k}: median ${v[v.length >> 1].toFixed(1)} ms, max ${v[v.length - 1].toFixed(1)} ms (${v.length})` : `${k}: never`; };
for (const k of ['input', 'results', 'highlight', 'geomMs', 'label', 'frame', 'renderMs']) console.log(st(k));
console.log('each run, first and second key to frame:', rows.map((r) => r.map((k) => (k?.frame ?? -1).toFixed(0)).join('/')).join('  '));
await b.close();
