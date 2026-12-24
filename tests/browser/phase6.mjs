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
/** A private copy of the build on its own port, so a test can go offline, break files and publish new deployments without touching
 *  the preview server. site.fail: paths answered 404; site.cut: paths whose connection is dropped halfway; site.hits: paths asked for;
 *  site.downloads: paths fetched past the HTTP cache (the worker's own downloads use cache: 'reload', which sends Pragma: no-cache).
 *  deploy(u, change) rewrites a file and its entry in sw.js (size, hash, version), as a real deployment would. */
async function privateSite(port) {
  const fs = await import('node:fs'), path = await import('node:path'), os = await import('node:os'), { createServer } = await import('node:http'), { createHash } = await import('node:crypto');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'p6-site-')); fs.cpSync('dist', dir, { recursive: true });
  const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.webp': 'image/webp', '.wasm': 'application/wasm', '.glb': 'model/gltf-binary', '.bin': 'application/octet-stream', '.txt': 'text/plain' };
  const site = { fail: new Set(), cut: new Set(), hits: [], downloads: [] };
  const srv = createServer((q, r) => {
    const u = decodeURIComponent(new URL(q.url, 'http://x').pathname).slice(1) || 'index.html', f = path.join(dir, u); site.hits.push(u); if (/no-cache/.test(q.headers.pragma ?? '')) site.downloads.push(u);
    if (site.fail.has(u) || !f.startsWith(dir) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
    const buf = fs.readFileSync(f); r.writeHead(200, { 'content-type': TYPES[path.extname(f)] ?? 'application/octet-stream', 'content-length': buf.length, 'cache-control': 'no-cache' });
    if (site.cut.has(u)) { r.write(buf.subarray(0, buf.length >> 1)); setTimeout(() => r.destroy(), 50); return; }
    r.end(buf);
  });
  await new Promise((res) => srv.listen(port, res));
  const hash = (b) => createHash('sha256').update(b).digest('hex').slice(0, 16);
  const deploy = (u, change) => {
    const f = path.join(dir, u); fs.writeFileSync(f, change(fs.readFileSync(f)));
    const swf = path.join(dir, 'sw.js'), s = fs.readFileSync(swf, 'utf8'), m = JSON.parse(s.match(/const __OFFLINE__=(\{.*?\});\n/)[1]), old = m.v, buf = fs.readFileSync(f);
    const e = [...m.core, ...m.pack].find((x) => x.u === u); e.b = buf.length; e.h = hash(buf);
    m.v = createHash('sha256').update([...m.core, ...m.pack].map((x) => `${x.u}:${x.h}`).join('\n')).digest('hex').slice(0, 12);
    fs.writeFileSync(swf, s.replace(/const __OFFLINE__=\{.*?\};\n/, `const __OFFLINE__=${JSON.stringify(m)};\n`).replace(`version ${old}`, `version ${m.v}`)); return m.v;
  };
  /** the worker's own report: version, core and 3D files saved */
  const st = (p) => p.evaluate(() => new Promise((res) => { const c = navigator.serviceWorker.controller; if (!c) { res(null); return; } const ch = new MessageChannel(); ch.port1.onmessage = (e) => res(e.data); c.postMessage({ t: 'status' }, [ch.port2]); }));
  const close = () => new Promise((res) => { srv.closeAllConnections?.(); srv.close(() => { fs.rmSync(dir, { recursive: true, force: true }); res(); }); });
  return { SITE: `http://localhost:${port}/`, site, deploy, st, close, dir };
}
const sections = {
  /** Labels during a camera flight: never two overlapping (a dropped label leaves at once instead of fading out where it was), and
   *  ordinary labels never under the search box, category chips or Map/Walk switch. Sampled every 100 ms through a flight. */
  async labelflight() {
    const probe = (p) => p.evaluate(() => {
      const top = ['#box', '#chips', '#modes'].map((q) => document.querySelector(q)?.getBoundingClientRect()).filter((r) => r && r.width);
      const ls = [...document.querySelectorAll('#labels .lb')].filter((e) => { const s = getComputedStyle(e); return s.visibility !== 'hidden' && +s.opacity > 0.05; }).map((e) => ({ t: e.textContent.trim(), sel: e.classList.contains('sel'), r: e.querySelector('span').getBoundingClientRect() }));
      const hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom, ov = [], under = [];
      for (let i = 0; i < ls.length; i++) { for (let j = i + 1; j < ls.length; j++) if (hit(ls[i].r, ls[j].r)) ov.push(`${ls[i].t} × ${ls[j].t}`); if (!ls[i].sel && top.some((t) => hit(ls[i].r, t))) under.push(ls[i].t); }
      return { n: ls.length, ov, under };
    });
    for (const [w, h] of [[1440, 900], [320, 568]]) {
      const p = await open('?test=1', { viewport: { width: w, height: h }, ...(w < 1024 ? PHONE : {}) }); await p.waitForFunction(() => document.querySelector('#load').hidden, null, { timeout: 120000 }); await p.waitForTimeout(800);
      const ov = new Set(), under = new Set(); let seen = 0; const take = async () => { const r = await probe(p); r.ov.forEach((o) => ov.add(o)); r.under.forEach((u) => under.add(u)); seen = Math.max(seen, r.n); };
      await take(); await p.fill('#q', 'library'); await p.waitForTimeout(250); await p.keyboard.press('Enter');
      for (let i = 0; i < 40; i++) { await take(); await p.waitForTimeout(100); }
      ok(`${w}×${h}: labels were shown during the flight`, seen > 0, `${seen}`);
      ok(`${w}×${h}: no two labels overlap at any point of a camera flight`, !ov.size, [...ov].slice(0, 3).join(' | '));
      ok(`${w}×${h}: no ordinary label under the search box, chips or Map/Walk switch`, !under.size, [...under].join(', '));
      await p.context().close();
    }
  },
  /** The release sweep: seven window sizes in Chrome (emulated phones and tablets, not physical devices). For each: console errors,
   *  failed requests, broken images, sideways overflow, the essential controls reachable, and a screenshot with and without a
   *  building card. Plus the flat map at a phone and a desktop size. */
  async sweep() {
    const SIZES = [[1440, 900], [1280, 720], [1024, 768], [768, 1024], [390, 844], [375, 667], [320, 568]];
    for (const [w, h] of SIZES) {
      const phone = w < 1024, bad = [];
      const p = await open('?test=1', { viewport: { width: w, height: h }, ...(phone ? PHONE : {}) });
      p.on('requestfailed', (r) => bad.push(`${r.url().split('/').pop()} ${r.failure()?.errorText}`)); p.on('response', (r) => { if (r.status() >= 400) bad.push(`${r.url().split('/').pop()} ${r.status()}`); });
      await p.waitForFunction(() => document.querySelector('#load').hidden, null, { timeout: 120000 }).catch(() => 0); await p.waitForTimeout(800);
      const imgs = await p.evaluate(() => [...document.images].filter((i) => i.complete && i.naturalWidth === 0).map((i) => i.src.slice(-40)));
      const ctl = { search: await hit(p, '#q'), settings: await hit(p, '#m-set'), zoom: await hit(p, phone ? '#c-home' : '#c-in'), classes: await hit(p, '#classbtn') };
      await p.screenshot({ path: `${OUT}/sweep-${w}x${h}.png` });
      await p.fill('#q', 'library'); await p.waitForTimeout(300); await p.keyboard.press('Enter'); await p.waitForSelector('#place:not([hidden])', { timeout: 10000 }).catch(() => 0);
      // the camera flies to the building first; the screenshot waits until it has stopped (labels cross-fade during the flight)
      for (let t = 0, last = null; t < 40; t++) { const c = await p.evaluate(() => __sim.cam.position.toArray()); if (last && Math.hypot(c[0] - last[0], c[1] - last[1], c[2] - last[2]) < 0.05) break; last = c; await p.waitForTimeout(250); }
      await p.waitForTimeout(400);
      const card = { directions: await hit(p, '#place .acts button.primary'), close: await hit(p, '#place button[aria-label="Close place"]') };
      await p.screenshot({ path: `${OUT}/sweep-${w}x${h}-card.png` });
      const over = await overflow(p);
      ok(`${w}×${h}: no console errors, failed requests or broken images`, !p.errs.length && !bad.length && !imgs.length, [...p.errs, ...bad, ...imgs].slice(0, 3).join(' | '));
      ok(`${w}×${h}: no sideways overflow`, over <= 0, `${over}px`);
      ok(`${w}×${h}: search, settings, zoom and Find My Class can be tapped`, Object.values(ctl).every((v) => v === 'ok'), JSON.stringify(ctl));
      ok(`${w}×${h}: the building card's Directions and Close can be tapped`, Object.values(card).every((v) => v === 'ok'), JSON.stringify(card));
      await p.context().close();
    }
    for (const [w, h] of [[390, 844], [1280, 720]]) {
      const p = await open('?2d&test=1', { viewport: { width: w, height: h }, ...(w < 1024 ? PHONE : {}) }); await p.waitForTimeout(600);
      await p.screenshot({ path: `${OUT}/sweep-flat-${w}x${h}.png` });
      ok(`flat map ${w}×${h}: no errors, no overflow, search reachable`, !p.errs.length && (await overflow(p)) <= 0 && (await hit(p, '#q')) === 'ok', p.errs.join(' | '));
      await p.context().close();
    }
  },
  /** Keyboard use, accessible names, dialogs, reduced motion and recovery from a lost WebGL context */
  async a11y() {
    const p = await open('?test=1'); await p.waitForFunction(() => document.querySelector('#load').hidden, null, { timeout: 120000 });
    const unnamed = await p.evaluate(() => [...document.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role=button]')].filter((e) => {
      const r = e.getBoundingClientRect(); if (!r.width || getComputedStyle(e).visibility === 'hidden') return false;
      const name = e.getAttribute('aria-label') || e.getAttribute('aria-labelledby') || e.getAttribute('title') || (e.textContent ?? '').trim() || (e.labels && [...e.labels].some((l) => l.textContent.trim())) || e.getAttribute('placeholder');
      return !name; }).map((e) => e.id || e.className || e.tagName));
    ok('every visible control has an accessible name', !unnamed.length, unnamed.join(' '));
    ok('the map canvas describes how to use it', ((await p.getAttribute('#view', 'aria-label')) ?? '').length > 40);
    ok('dialogs are labelled', await p.evaluate(() => [...document.querySelectorAll('dialog')].every((d) => d.getAttribute('aria-labelledby') && document.getElementById(d.getAttribute('aria-labelledby')))));
    // keyboard: / to search, arrows and Enter to choose, Escape to close
    await p.click('#view'); await p.keyboard.press('/'); ok('/ moves focus to search', await p.evaluate(() => document.activeElement?.id === 'q'));
    await p.keyboard.type('library'); await p.waitForTimeout(300); await p.keyboard.press('ArrowDown'); await p.keyboard.press('Enter'); await p.waitForSelector('#place:not([hidden])', { timeout: 10000 }).catch(() => 0);
    ok('arrow keys and Enter open a result', await p.isVisible('#place') && /Library/.test(await p.textContent('#place')));
    await p.keyboard.press('Tab'); const ring = await p.evaluate(() => { const e = document.activeElement, s = e && getComputedStyle(e); return s ? s.outlineStyle !== 'none' || s.boxShadow !== 'none' : false; });
    ok('a focused control shows a focus ring', ring);
    await p.keyboard.press('Escape'); await p.waitForTimeout(300);
    ok('Escape closes the card (and nothing else opens)', !(await p.isVisible('#place')) && !(await p.evaluate(() => !!document.querySelector('dialog[open]'))));
    await p.focus('#m-set'); await p.keyboard.press('Enter'); await p.waitForTimeout(300); ok('Settings opens from the keyboard', await p.isVisible('#dlg-pause'));
    await p.keyboard.press('Escape'); await p.waitForTimeout(300); ok('Escape closes Settings and returns focus to its button', !(await p.isVisible('#dlg-pause')) && (await p.evaluate(() => document.activeElement?.id)) === 'm-set', await p.evaluate(() => document.activeElement?.id));
    ok('status messages are announced politely', await p.evaluate(() => ['#hint', '#netstate', '#update'].every((s) => { const e = document.querySelector(s); return !e || e.getAttribute('role') === 'status' || e.getAttribute('aria-live'); })));
    // a lost WebGL context: a notice, then a reload when the browser gives it back
    await p.evaluate(() => { window.__lose = document.querySelector('#view').getContext('webgl2').getExtension('WEBGL_lose_context'); window.__lose.loseContext(); }); await p.waitForTimeout(500);
    ok('a lost graphics context is explained', /Graphics were interrupted/.test(await p.textContent('#hint')));
    p.errs = []; await Promise.all([p.waitForEvent('load', { timeout: 30000 }).catch(() => 0), p.evaluate(() => window.__lose.restoreContext())]);
    ok('when it comes back the map starts again', await p.waitForFunction(() => window.__sim && document.querySelector('#load').hidden, null, { timeout: 120000 }).then(() => true, () => false));
    ok('a11y: no errors', !p.errs.length, p.errs.join(' | ')); await p.context().close();
    // JavaScript memory: open and close building cards 30 times; the heap after garbage collection must not keep growing
    const h = await open('?test=1'); await h.waitForFunction(() => document.querySelector('#load').hidden, null, { timeout: 120000 });
    const cdp = await h.context().newCDPSession(h), heap = async () => { await cdp.send('HeapProfiler.collectGarbage'); await h.waitForTimeout(300); await cdp.send('HeapProfiler.collectGarbage'); return (await cdp.send('Runtime.getHeapUsage')).usedSize / 1e6; };
    const names = ['library', 'planetarium', 'science', 'campus center', 'kirsch', 'flint'], cycle = async (n) => { for (let i = 0; i < n; i++) { await h.fill('#q', names[i % names.length]); await h.waitForTimeout(120); await h.keyboard.press('Enter'); await h.waitForTimeout(250); await h.keyboard.press('Escape'); await h.waitForTimeout(100); } };
    await cycle(6); const m0 = await heap(); await cycle(30); const m1 = await heap(); await cycle(30); const m2 = await heap();
    ok('the JavaScript heap does not keep growing with repeated use', m2 - m1 < 2 && m2 - m0 < 4, `${m0.toFixed(1)} → ${m1.toFixed(1)} → ${m2.toFixed(1)} MB after garbage collection`);
    console.log(`  heap after garbage collection: ${m0.toFixed(1)} → ${m1.toFixed(1)} → ${m2.toFixed(1)} MB (6, 36, 66 cards)`); await h.context().close();
    // reduced motion: no CSS transitions, and choosing a place does not fly the camera
    const r = await open('?test=1', { reducedMotion: 'reduce' }); await r.waitForFunction(() => document.querySelector('#load').hidden, null, { timeout: 120000 });
    ok('with reduced motion, interface transitions are off', await r.evaluate(() => [...document.querySelectorAll('#place, #find, #classes, .netbar, #controls button')].every((e) => parseFloat(getComputedStyle(e).transitionDuration) === 0)));
    await r.fill('#q', 'planetarium'); await r.waitForTimeout(300); await r.keyboard.press('Enter'); await r.waitForTimeout(150);
    const a = await r.evaluate(() => __sim.cam.position.toArray()); await r.waitForTimeout(600); const b = await r.evaluate(() => __sim.cam.position.toArray());
    ok('with reduced motion, choosing a place moves the camera at once instead of flying', Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 0.5, `${Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]).toFixed(2)} m after the first frame`);
    await r.context().close();
  },
  /** Other engines available on this machine: Microsoft Edge (Chromium) and Playwright's WebKit build (Safari's engine, not Safari
   *  itself; on Windows, so not an iPhone). Firefox is not installed here. */
  async engines() {
    const { webkit } = await import('playwright-core');
    for (const [name, launch] of [['Edge', () => chromium.launch({ channel: 'msedge', headless: true, args: GPU })], ['WebKit', () => webkit.launch({ headless: true }).catch(async (e) => { const { readdirSync } = await import('node:fs'), dir = `${process.env.LOCALAPPDATA}/ms-playwright`, wk = readdirSync(dir).filter((d) => /^webkit-\d+$/.test(d)).sort().pop(); if (!wk) throw e; console.log(`  (WebKit: using the installed ${wk} build)`); return webkit.launch({ headless: true, executablePath: `${dir}/${wk}/Playwright.exe` }); })]]) {
      let b; try { b = await launch(); } catch (e) { console.log(`SKIP ${name}: ${e.message.split('\n')[0]}`); continue; }
      try {
        const c = await b.newContext({ viewport: { width: 1280, height: 720 } }), p = await c.newPage(), errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text().slice(0, 200)));
        await p.goto(BASE + '?test=1'); const kind = await p.waitForFunction(() => (window.__sim && document.querySelector('#load').hidden ? '3D' : window.__flat ? '2D' : ''), null, { timeout: 120000 }).then((h) => h.jsonValue(), () => 'none');
        ok(`${name}: the map starts (${kind})`, kind === '3D' || kind === '2D');
        await p.fill('#q', 'library'); await p.waitForTimeout(400); await p.keyboard.press('Enter'); await p.waitForSelector('#place:not([hidden])', { timeout: 10000 }).catch(() => 0);
        ok(`${name}: search opens a building card`, await p.isVisible('#place'));
        await p.screenshot({ path: `${OUT}/engine-${name.toLowerCase()}.png` });
        ok(`${name}: no errors`, !errs.length, errs.slice(0, 3).join(' | '));
      } finally { await b.close(); }
    }
  },
  /** Offline recovery on a private copy of the build: interrupted and failed downloads, resuming on reconnection, damaged cache
   *  entries, a deployment reaching a returning visitor at once, 3D files carried over to a new version, a data-only deployment
   *  that is not mixed in, a failed update that leaves the working version alone, the storage limit, and clearing saved map files
   *  without touching local data. */
  async recovery() {
    const { SITE, site, deploy, st, close } = await privateSite(4182);
    const ctx = await (await browser('gpu')).newContext({ viewport: { width: 1280, height: 720 } }); let p = await ctx.newPage(); p.errs = [];
    p.on('console', (m) => m.type() === 'error' && p.errs.push(m.text().slice(0, 300))); p.on('pageerror', (e) => p.errs.push(e.message));
    /** closes the tab and opens the map again in the same browser profile: with no page left on the old version, the waiting one
     *  takes over */
    const reopen = async () => { await p.close(); const n = await ctx.newPage(); n.errs = []; n.on('console', (m) => m.type() === 'error' && n.errs.push(m.text().slice(0, 300))); n.on('pageerror', (e) => n.errs.push(e.message)); await n.goto(SITE + '?test=1&sw=1'); return n; };
    const state = () => p.textContent('#offline .off-state'), until = (re, ms = 60000) => p.waitForFunction((re) => new RegExp(re).test(document.querySelector('#offline .off-state').textContent), re.source, { timeout: ms }).then(() => true, () => false);
    const settings = async () => { if (!(await p.isVisible('#dlg-pause'))) await p.click('#m-set'); };
    const packHits = () => site.hits.filter((u) => /^(assets\/(main|three|GLTFLoader|rapier)|world\/(height|surf)|tex\/|models\/|context\/)/.test(u));
    const ready = () => p.waitForFunction(() => window.__sim && document.querySelector('#load').hidden, null, { timeout: 120000 }).then(() => true, () => false);
    try {
      await p.goto(SITE + '?test=1&sw=1'); await ready(); await p.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 30000 });
      await p.evaluate(() => { localStorage.setItem('deanza.schedule.v1', JSON.stringify([{ id: 'k', course: 'PHYS 4B', room: 'S35', days: [1, 3], start: '17:30', end: '18:45' }])); localStorage.setItem('deanza.saved.v1', '["library"]'); localStorage.setItem('deanza.theme.v1', 'dark'); });
      // an interrupted download keeps what arrived
      site.cut.add('models/campus-center.glb'); await settings(); await p.click('#offline .off-get');
      ok('an interrupted download says so and keeps what arrived', await until(/download stopped: models\/campus-center\.glb/), await state());
      const a = await st(p); ok('the files before the break are kept', a.pack.have > 0 && a.pack.have < a.pack.files, `${a.pack.have}/${a.pack.files}`);
      ok('Settings offers to finish it, with what is left', /^Finish 3D download \(\d+(\.\d)? MB\)$/.test(await p.textContent('#offline .off-get')));
      // a missing model stops it with the reason
      site.cut.clear(); site.fail.add('models/library.glb'); await p.click('#offline .off-get');
      ok('a missing model stops the download with the reason', await until(/models\/library\.glb: HTTP 404/), await state());
      // reconnecting finishes it without being asked again, fetching only what is missing
      site.fail.clear(); site.hits = []; await ctx.setOffline(true); await p.waitForTimeout(300); await ctx.setOffline(false);
      ok('reconnecting finishes the download by itself', await until(/3D map: downloaded/, 120000), await state());
      const fetched = packHits(); ok('only the missing files were fetched again', fetched.length && fetched.every((u) => u >= 'models/library.glb') && !fetched.includes('models/campus-center.glb'), fetched.slice(0, 4).join(' '));
      // damaged cache entries are found, deleted and fetched again (on a page this version served: the first visit's page was not)
      await p.reload(); await ready(); const cn = (await st(p)).v, dmg = await p.evaluate(async (v) => {
        const bad = (len) => new Response(new Uint8Array(len), { headers: { 'x-offline-hash': '0000000000000000' } });
        await (await caches.open(`deanza-map-${v}-3d`)).put(new URL('tex/grass.webp', location.href).href, bad(10));
        await (await caches.open(`deanza-map-${v}-core`)).put(new URL('world/campus.json', location.href).href, bad(10));
        const r = await fetch('tex/grass.webp'); return { status: r.status, bytes: (await r.arrayBuffer()).byteLength };
      }, cn);
      const want = (await p.evaluate(() => fetch('sw.js').then((r) => r.text()))).match(/"u":"tex\/grass\.webp","b":(\d+)/)[1];
      const saved = () => p.evaluate(async (v) => (await (await (await caches.open(`deanza-map-${v}-3d`)).match(new URL('tex/grass.webp', location.href).href))?.arrayBuffer())?.byteLength, cn);
      ok('a damaged 3D file is answered with a whole copy from the network', dmg.status === 200 && dmg.bytes === +want, JSON.stringify(dmg));
      ok('and the saved download is repaired with it', (await saved()) === +want, String(await saved()));
      await p.reload(); ok('a damaged core file is repaired and the page still starts', await ready());
      const r1 = await st(p); ok('the core is whole again after the repair', r1.core.have === r1.core.files);
      await settings(); ok('Settings shows the 3D download whole again', await until(/3D map: downloaded/, 60000), await state());
      await p.keyboard.press('Escape');
      // a new deployment reaches a returning visitor at once; unchanged 3D files are carried over to it
      site.hits = []; site.downloads = []; deploy('tex/grass.webp', (b) => { const c = Buffer.from(b); c[c.length >> 1] ^= 0xff; return c; }); const v2 = deploy('index.html', (h) => String(h).replace('</head>', '<meta name="x-deploy" content="2">\n</head>'));
      await p.reload(); await ready();
      ok('a returning visitor gets the new deployment on the next load, online', !!(await p.$('meta[name=x-deploy]')));
      ok('that newer page takes its data from the network, not from the old version’s caches', site.hits.includes('world/campus.json') && site.hits.includes('tex/grass.webp'), site.hits.filter((u) => !u.startsWith('assets')).slice(0, 6).join(' '));
      await p.waitForSelector('#update:not([hidden])', { timeout: 30000 }).catch(() => 0); ok('the update notice follows', await p.isVisible('#update'));
      // the new version is in charge at the latest when the visitor's tabs close (the browser decides when a requested takeover
      // happens; the Reload button is tested in the offline section)
      p = await reopen(); await ready(); const s2 = await st(p); const d2 = await p.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); return { waiting: r?.waiting?.state, installing: r?.installing?.state, update: !!document.querySelector('#update:not([hidden])'), load: !document.querySelector('#load').hidden }; });
      ok('after Reload the new version is in charge', s2.v === v2, `${s2.v} vs ${v2} ${JSON.stringify(d2)}`);
      await settings(); ok('the changed 3D file is fetched again by itself after the update', await until(/3D map: downloaded/, 60000), await state());
      const again = site.downloads.filter((u) => !/^(index\.html|sw\.js|assets\/(index|classes)|world\/campus|icons|manifest|THIRD)/.test(u)); ok('unchanged 3D files were carried over, not downloaded again', again.length === 1 && again[0] === 'tex/grass.webp', again.join(' '));
      ok('only the new version’s caches remain', (await p.evaluate(() => caches.keys())).every((k) => k.startsWith(`deanza-map-${v2}-`)));
      // a deployment that changes only data the visitor has not saved is not mixed in: the page moves to the new version
      await p.click('#offline .off-del'); await until(/not downloaded/); await p.keyboard.press('Escape');
      const v3 = deploy('world/height.bin', (b) => { const c = Buffer.from(b); c[1000] ^= 0x01; return c; }); p.errs = []; site.hits = [];
      await p.reload(); await p.waitForFunction(() => !!document.querySelector('meta[name=x-deploy]') && window.__sim && document.querySelector('#load').hidden, null, { timeout: 90000 }).catch(() => 0);
      ok('after a data-only deployment the page reloads itself into the new data instead of mixing it in', (await p.evaluate(() => !!window.__sim && document.querySelector('#load').hidden)) && site.hits.filter((u) => u === 'world/height.bin').length >= 2, `height.bin requested ${site.hits.filter((u) => u === 'world/height.bin').length} times`);
      p = await reopen(); await ready();
      const diag = await p.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); return { waiting: r?.waiting?.state, installing: r?.installing?.state, retry: !document.querySelector('#retry').hidden, load: !document.querySelector('#load').hidden, text: document.querySelector('#loadtext')?.textContent }; });
      ok('and the new version is in charge after the tab closes', (await st(p))?.v === v3, `${(await st(p))?.v} vs ${v3} ${JSON.stringify(diag)}`);
      // a failed update leaves the working version alone and is tried again later
      const v4 = deploy('THIRD_PARTY.txt', (b) => Buffer.concat([b, Buffer.from('\n')])); site.fail.add('THIRD_PARTY.txt');
      await p.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r.update())).catch(() => 0); await p.waitForTimeout(4000);
      ok('an update whose files cannot all be fetched does not install', !(await p.isVisible('#update')) && (await st(p)).v === v3);
      ok('the current version keeps working', await p.evaluate(() => fetch('world/campus.json').then((r) => r.ok)));
      site.fail.clear(); await p.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r.update())); await p.waitForSelector('#update:not([hidden])', { timeout: 30000 }).catch(() => 0);
      ok('it installs on the next try', await p.isVisible('#update')); p = await reopen(); await ready();
      ok('and runs once the tab is reopened', (await st(p)).v === v4);
      // storage limits. Enforced by the browser during the download (Chrome's quota override; it does not change what
      // navigator.storage.estimate reports), and checked before starting when the browser reports too little room (estimate replaced)
      const cdp = await ctx.newCDPSession(p); await cdp.send('Storage.overrideQuotaForOrigin', { origin: SITE.slice(0, -1), quotaSize: 4e6 });
      await settings(); await p.click('#offline .off-get'); ok('running out of room during the download stops it with that reason', await until(/download stopped: the device has no more room for the 3D map/, 60000), await state());
      const q = await st(p); ok('and keeps what fitted', q.pack.have < q.pack.files, `${q.pack.have}/${q.pack.files}`); await cdp.send('Storage.overrideQuotaForOrigin', { origin: SITE.slice(0, -1) });
      await p.evaluate(() => Object.defineProperty(navigator.storage, 'estimate', { configurable: true, value: async () => ({ quota: 5e6, usage: 4.5e6 }) })); site.downloads = [];
      await p.click('#offline .off-get'); ok('a browser that reports too little room is told before anything downloads', await until(/not enough room on this device for the 3D map: it needs [\d.]+ MB, and the browser allows about 500 kB more/, 5000), await state());
      await p.waitForTimeout(1500); ok('and nothing is fetched', site.downloads.length === 0, site.downloads.slice(0, 3).join(' '));
      // clearing saved map files keeps the visitor's own data
      await p.click('#offline .off-clear'); ok('clearing says the local data is unchanged', await until(/cleared .* Your classes, saved places and settings are unchanged/, 30000), await state());
      const c = await st(p), local = await p.evaluate(() => ['deanza.schedule.v1', 'deanza.saved.v1', 'deanza.theme.v1', 'deanza.offline3d.v1'].map((k) => localStorage.getItem(k)));
      ok('clearing removes the 3D files and saves the basic map again', c.pack.have === 0 && c.core.have === c.core.files);
      ok('clearing keeps classes, saved places and settings, and forgets the download request', /PHYS 4B/.test(local[0]) && local[1] === '["library"]' && local[2] === 'dark' && local[3] === null, JSON.stringify(local));
      await p.screenshot({ path: `${OUT}/offline-settings.png` });
    } finally { await ctx.close(); await close(); }
  },
  /** Installable app and offline use, on a private copy of the build served by this test (so it can go offline and publish a new
   *  deployment): manifest and icons, the automatic core, offline start on the flat map with search and Find My Class, the optional
   *  3D download with its size, a 3D start offline, removing the download without touching local data, and a new deployment
   *  reaching a returning visitor through the update notice. */
  async offline() {
    const { SITE, site, deploy, st, close } = await privateSite(4181);
    const ctx = await (await browser('gpu')).newContext({ viewport: { width: 1280, height: 720 } }), p = await ctx.newPage(); p.errs = [];
    p.on('console', (m) => m.type() === 'error' && p.errs.push(m.text().slice(0, 300))); p.on('pageerror', (e) => p.errs.push(e.message));
    try {
      await p.goto(SITE + '?test=1&sw=1'); await p.waitForFunction(() => window.__sim, null, { timeout: 120000 });
      await p.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 30000 }).catch(() => 0);
      ok('a service worker controls the page after the first visit', await p.evaluate(() => !!navigator.serviceWorker.controller));
      const man = await p.evaluate(async () => { const l = document.querySelector('link[rel=manifest]'); const m = await (await fetch(l.href)).json(); const icons = await Promise.all(m.icons.map((i) => new Promise((res) => { const im = new Image(); im.onload = () => res(`${im.naturalWidth}x${im.naturalHeight}` === i.sizes); im.onerror = () => res(false); im.src = new URL(i.src, l.href).href; }))); return { name: m.name, display: m.display, start: m.start_url, icons, maskable: m.icons.some((i) => i.purpose === 'maskable') }; });
      ok('the manifest says it is unofficial and installs standalone', /unofficial/i.test(man.name) && man.display === 'standalone' && man.start === './', JSON.stringify(man));
      ok('every manifest icon loads at its stated size, with a maskable one', man.icons.length === 3 && man.icons.every(Boolean) && man.maskable);
      const s0 = await st(p);
      ok('the core is saved automatically and the 3D download is not', s0 && s0.core.have === s0.core.files && s0.core.bytes < 700000 && s0.pack.have === 0 && s0.pack.bytes > 10e6, JSON.stringify(s0 && { core: s0.core, pack: s0.pack }));
      await p.click('#m-set'); await p.waitForFunction(() => /not downloaded/.test(document.querySelector('#offline .off-state').textContent));
      const mb = (s0.pack.bytes / 1e6).toFixed(1);
      ok('Settings shows the 3D download with its size', (await p.textContent('#offline .off-get')) === `Download 3D map (${mb} MB)` && (await p.isVisible('#offline .off-get')), await p.textContent('#offline .off-state'));
      await p.keyboard.press('Escape');
      // local data that must survive everything below
      await p.evaluate(() => { localStorage.setItem('deanza.schedule.v1', JSON.stringify([{ id: 'k', course: 'PHYS 4B', room: 'S35', days: [1, 3], start: '17:30', end: '18:45' }])); localStorage.setItem('deanza.saved.v1', JSON.stringify(['library'])); });
      // offline without the 3D download: the flat map, search and Find My Class
      await ctx.setOffline(true); await p.reload(); await p.waitForFunction(() => window.__flat, null, { timeout: 30000 }).catch(() => 0);
      ok('offline without the 3D download, the page starts on the flat map', await p.evaluate(() => !!window.__flat && document.body.dataset.mode === 'flat'));
      ok('it says why, and that search and Find My Class work offline', /offline and the 3D map is not saved/.test(await p.textContent('#hint')));
      await p.screenshot({ path: `${OUT}/offline-flat.png` }); ok('the offline indicator is shown', await p.isVisible('#netstate') && /Offline/.test(await p.textContent('#netstate')));
      await p.fill('#q', 'library'); await p.waitForTimeout(300); ok('search works offline', (await p.$$('#results li')).length > 0);
      await p.keyboard.press('Escape'); await p.click('#classbtn'); await p.waitForSelector('#classes:not([hidden])', { timeout: 10000 }).catch(() => 0);
      ok('Find My Class opens offline on the flat map with the saved class', await p.isVisible('#classes') && /PHYS 4B/.test(await p.textContent('#classes')));
      ok('the flat map Find My Class has no Walk button', !(await p.$('#classes button:has-text("Walk there")')));
      await p.keyboard.press('Escape');
      await ctx.setOffline(false); await p.waitForTimeout(300); ok('the indicator goes away when the connection is back', !(await p.isVisible('#netstate')));
      // the optional download
      await p.goto(SITE + '?test=1&sw=1'); await p.waitForFunction(() => window.__sim, null, { timeout: 120000 }); await p.click('#m-set'); await p.click('#offline .off-get');
      await p.waitForFunction(() => /Downloading the 3D map: .* of /.test(document.querySelector('#offline .off-state').textContent), null, { timeout: 30000 }).then(() => ok('the download shows its progress', true), () => ok('the download shows its progress', false));
      await p.waitForFunction(() => /3D map: downloaded/.test(document.querySelector('#offline .off-state').textContent), null, { timeout: 180000 }).catch(() => 0);
      const s1 = await st(p); ok('the 3D download completes', s1.pack.have === s1.pack.files && s1.pack.got === s1.pack.bytes, JSON.stringify(s1.pack));
      ok('after the download, Settings offers to remove it', await p.isVisible('#offline .off-del') && !(await p.isVisible('#offline .off-get')));
      await p.keyboard.press('Escape');
      await ctx.setOffline(true); site.hits = []; p.errs = []; await p.reload(); await p.waitForFunction(() => window.__sim, null, { timeout: 120000 }).catch(() => 0); await p.waitForTimeout(3000);
      ok('with the download, the 3D map starts offline', await p.evaluate(() => !!window.__sim && !window.__flat && !document.querySelector('#retry:not([hidden])')));
      /* the browser's own update check for sw.js is not covered by Playwright's offline emulation; a device that is really offline cannot make it */ const reached = site.hits.filter((u) => u !== 'sw.js'); ok('nothing the page asked for reached the network while offline', reached.length === 0, reached.slice(0, 5).join(' '));
      ok('no errors starting offline', !p.errs.length, p.errs.join(' | '));
      await ctx.setOffline(false);
      await p.click('#m-set'); await p.click('#offline .off-del'); await p.waitForFunction(() => /not downloaded/.test(document.querySelector('#offline .off-state').textContent), null, { timeout: 15000 }).catch(() => 0);
      const s2 = await st(p), kept = await p.evaluate(() => [localStorage.getItem('deanza.schedule.v1'), localStorage.getItem('deanza.saved.v1')]);
      ok('removing the 3D download empties it and keeps the core', s2.pack.have === 0 && s2.core.have === s2.core.files);
      ok('removing it keeps the schedule and saved places', /PHYS 4B/.test(kept[0]) && kept[1] === '["library"]', JSON.stringify(kept));
      await p.keyboard.press('Escape');
      // a new deployment reaches a returning visitor
      const v2 = deploy('index.html', (h) => String(h).replace('</head>', '<meta name="x-deploy" content="2">\n</head>'));
      await p.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r.update()));
      await p.waitForSelector('#update:not([hidden])', { timeout: 30000 }).catch(() => 0);
      await p.screenshot({ path: `${OUT}/offline-update.png` }); ok('a new deployment shows the update notice', await p.isVisible('#update') && /new version/.test(await p.textContent('#update')));
      ok('until then the page keeps its own version', !(await p.$('meta[name=x-deploy]')));
      await Promise.all([p.waitForEvent('load', { timeout: 30000 }).catch(() => 0), p.click('#update button')]); await p.waitForFunction(() => window.__sim, null, { timeout: 120000 }).catch(() => 0);
      const s3 = await st(p), keys = await p.evaluate(() => caches.keys());
      ok('Reload switches to the new version', !!(await p.$('meta[name=x-deploy]')) && s3?.v === v2, `${s3?.v} vs ${v2}`);
      ok('the old version’s caches are deleted after the switch', keys.length && keys.every((k) => k.startsWith(`deanza-map-${v2}-`)), keys.join(' '));
      ok('offline: no errors', !p.errs.length, p.errs.join(' | '));
    } finally { await ctx.close(); await close(); }
  },
  /** .ics import (preview, duplicates, conflicts, skipped events, cancel, add) and export, all in the browser; JSON still loads */
  async calendar() {
    const ICS = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//test//EN',
      'BEGIN:VEVENT', 'UID:1', 'SUMMARY:PHYS 4B', 'DTSTART;TZID=America/Los_Angeles:20261214T173000', 'DTEND;TZID=America/Los_Angeles:20261214T184500', 'RRULE:FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20270325T235959Z', 'EXDATE;TZID=America/Los_Angeles:20270118T173000', 'LOCATION:Room S35\\, De Anza College', 'END:VEVENT',
      'BEGIN:VEVENT', 'UID:2', 'SUMMARY:CHEM 1A', 'DTSTART:20261215T190000Z', 'DTEND:20261215T201500Z', 'RRULE:FREQ=WEEKLY;BYDAY=TU,TH;COUNT=20', 'LOCATION:SC1102', 'END:VEVENT',
      'BEGIN:VEVENT', 'UID:3', 'SUMMARY:HIST 17A', 'DTSTART;TZID=America/Los_Angeles:20261214T180000', 'DURATION:PT1H', 'RRULE:FREQ=WEEKLY;BYDAY=MO', 'LOCATION:Zoom', 'END:VEVENT',
      'BEGIN:VEVENT', 'UID:4', 'SUMMARY:Winter break', 'DTSTART;VALUE=DATE:20261221', 'END:VEVENT',
      'BEGIN:VEVENT', 'UID:5', 'SUMMARY:Study group', 'DTSTART:20261214T173000', 'RRULE:FREQ=WEEKLY;INTERVAL=2', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    const p = await open('?test=1'); await p.clock.setFixedTime(new Date('2026-12-14T09:00:00-08:00'));
    const saved = [{ id: 'x', course: 'PHYS 4B', room: 'S35', days: [1, 3], start: '17:30', end: '18:45', from: '2026-12-14', until: '2027-03-25', except: ['2027-01-18'] }];
    await p.evaluate((c) => localStorage.setItem('deanza.schedule.v1', JSON.stringify(c)), saved); await p.reload(); await p.waitForFunction(() => window.__sim, null, { timeout: 120000 });
    const requests = []; p.on('request', (r) => { if (!r.url().startsWith('http://localhost')) requests.push(r.url()); });
    await p.click('#classbtn'); await p.waitForSelector('#classes:not([hidden])');
    await p.setInputFiles('#classes .foot input[type=file]', { name: 'classes.ics', mimeType: 'text/calendar', buffer: Buffer.from(ICS) }); await p.waitForSelector('#classes .icsprev');
    const rows = await p.$$eval('#classes .icslist li', (l) => l.map((x) => ({ t: x.querySelector('strong').textContent, when: x.querySelector('.when').textContent, on: x.querySelector('input').checked, off: x.querySelector('input').disabled, chips: [...x.querySelectorAll('.conf')].map((c) => c.textContent) })));
    ok('the preview lists every class it found, in campus time', rows.length === 3 && rows[1].when.startsWith('Tue Thu · 11:00 AM–12:15 PM · SC1102') && rows[0].when.includes('1 date without class'), JSON.stringify(rows));
    ok('a class already saved is shown, unticked and locked', rows[0].t === 'PHYS 4B' && !rows[0].on && rows[0].off && rows[0].chips.includes('Already in your schedule'));
    ok('an online class is read from its location', rows[2].when.includes('Online'));
    ok('a class that overlaps a saved one is named', rows[2].chips.some((c) => c === 'Overlaps PHYS 4B'), JSON.stringify(rows[2].chips));
    await p.screenshot({ path: `${OUT}/calendar-preview.png` });
    ok('preview text stays inside the panel', await p.$$eval('#classes .icslist .when', (l) => { const box = document.querySelector('#classes').getBoundingClientRect(); return l.every((x) => x.getBoundingClientRect().right <= box.right + 1 && x.scrollWidth <= x.clientWidth + 1); }));
    const sk = await p.$$eval('#classes details.skipped li', (l) => l.map((x) => x.textContent));
    ok('skipped events are listed with their reasons', sk.length === 2 && sk.some((x) => /Winter break: it is an all-day event/.test(x)) && sk.some((x) => /Study group: it repeats every 2 weeks/.test(x)), sk.join(' | '));
    ok('nothing is stored before Add', (await p.evaluate(() => JSON.parse(localStorage.getItem('deanza.schedule.v1')).length)) === 1);
    await p.click('#classes .icsprev .acts button:has-text("Cancel")'); ok('Cancel leaves the schedule as it was', (await p.evaluate(() => JSON.parse(localStorage.getItem('deanza.schedule.v1')).length)) === 1 && /Nothing was changed/.test(await p.textContent('#classes .status')));
    await p.setInputFiles('#classes .foot input[type=file]', { name: 'classes.ics', mimeType: 'text/calendar', buffer: Buffer.from(ICS) }); await p.waitForSelector('#classes .icsprev');
    await p.locator('#classes .icslist li', { hasText: 'HIST 17A' }).locator('input').uncheck(); ok('unticking a class updates the count', (await p.textContent('#classes .icsprev .primary')) === 'Add 1 class');
    await p.click('#classes .icsprev .primary'); const st = await p.evaluate(() => JSON.parse(localStorage.getItem('deanza.schedule.v1')));
    ok('Add stores only the ticked classes', st.length === 2 && st[1].course === 'CHEM 1A' && st[1].start === '11:00' && st[1].until === '2027-02-18' && /1 class added/.test(await p.textContent('#classes .status')), JSON.stringify(st[1]));
    // export, and the file reads back
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#classes .foot button:has-text("Calendar file (.ics)")')]); const out = `${OUT}/p6-classes.ics`; await dl.saveAs(out);
    const text = (await import('node:fs')).readFileSync(out, 'utf8');
    ok('the exported calendar is in campus time with weekly rules', dl.suggestedFilename() === 'de-anza-classes.ics' && text.includes('TZID:America/Los_Angeles') && text.includes('DTSTART;TZID=America/Los_Angeles:20261214T173000') && text.includes('RRULE:FREQ=WEEKLY;BYDAY=TU,TH') && text.includes('EXDATE;TZID=America/Los_Angeles:20270118T173000'));
    await p.evaluate(() => { localStorage.removeItem('deanza.schedule.v1'); __sim.classes.sched.items = []; __sim.classes.render(); });
    await p.setInputFiles('#classes .foot input[type=file]', out); await p.waitForSelector('#classes .icsprev'); await p.click('#classes .icsprev .primary');
    ok('the exported file imports back to the same classes', (await p.evaluate(() => JSON.parse(localStorage.getItem('deanza.schedule.v1')).map((c) => `${c.course} ${c.days} ${c.start}-${c.end} ${c.until} ${c.except ?? ''}`).join(' | '))) === 'PHYS 4B 1,3 17:30-18:45 2027-03-25 2027-01-18 | CHEM 1A 2,4 11:00-12:15 2027-02-18 ');
    // JSON files still load through the same button
    const [jd] = await Promise.all([p.waitForEvent('download'), p.click('#classes .foot button:has-text("Save to file")')]); const jf = `${OUT}/p6-schedule.json`; await jd.saveAs(jf);
    await p.evaluate(() => { localStorage.removeItem('deanza.schedule.v1'); __sim.classes.sched.items = []; __sim.classes.render(); });
    await p.setInputFiles('#classes .foot input[type=file]', jf); await p.waitForFunction(() => __sim.classes.sched.items.length === 2, null, { timeout: 5000 }).then(() => ok('JSON schedule files still load', true), () => ok('JSON schedule files still load', false));
    await p.setInputFiles('#classes .foot input[type=file]', { name: 'bad.ics', mimeType: 'text/calendar', buffer: Buffer.from('BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nSUMMARY:Half') }); await p.waitForTimeout(300);
    ok('a broken calendar shows a preview with nothing to add', (await p.textContent('#classes .icsprev .primary')) === 'Nothing to add'); await p.keyboard.press('Escape');
    ok('calendar files are read locally: no requests leave the page', requests.length === 0, requests.join(' '));
    ok('calendar: no errors', !p.errs.length, p.errs.join(' | ')); await p.context().close();
  },
  /** Find My Class planning: campus time on a device in another zone, current and next class, week grid, online and hybrid
   *  classes, term dates, overnight hint, editing and deleting */
  async planning() {
    const CLASSES = [
      { id: 'a', course: 'PHYS 4B', room: 'S35', days: [1, 3], start: '17:30', end: '18:45', notes: 'Bring lab notebook' },
      { id: 'b', course: 'PHYS 4B Lab', room: 'S17', days: [1], start: '18:40', end: '20:00' },
      { id: 'c', course: 'HIST 17A', room: '', days: [1, 2], start: '19:00', end: '20:15', mode: 'online' },
      { id: 'd', course: 'MATH 1C', room: 'S43', days: [2, 4], start: '09:30', end: '10:45', mode: 'hybrid', from: '2026-09-21', until: '2026-12-11' },
    ];
    // a phone set to Tokyo time; at the campus it is Monday 14 December 2026, 5:45 PM
    const p = await open('?test=1', { timezoneId: 'Asia/Tokyo' }); await p.clock.setFixedTime(new Date('2026-12-14T17:45:00-08:00'));
    await p.evaluate((c) => localStorage.setItem('deanza.schedule.v1', JSON.stringify(c)), CLASSES); await p.reload(); await p.waitForFunction(() => window.__sim, null, { timeout: 120000 });
    await p.click('#classbtn'); await p.waitForSelector('#classes:not([hidden])');
    ok('a device in another time zone is told times are campus time', /Asia\/Tokyo, 17 h ahead of the campus/.test(await p.textContent('#classes .zone')));
    ok('today is the campus day (Monday), not the device day (Tuesday)', (await p.textContent('#classes .list h3')).includes('Monday'));
    const now = await p.$$eval('#classes .next.now', (n) => n.map((x) => x.textContent));
    ok('the class going on now shows minutes left', now.length === 1 && now[0].includes('PHYS 4B') && now[0].includes('60 min left'), now.join(' | '));
    ok('the next class follows', /Next: PHYS 4B Lab in 55 min/.test(await p.textContent('#classes .next:not(.now)')));
    const legs = await p.$$eval('#classes .leg', (n) => n.map((x) => x.textContent));
    ok('overlapping classes are flagged', legs.some((l) => /overlap by 5 min/.test(l) && /Times overlap/.test(l)), legs.join(' | '));
    ok('no walk is offered to or from an online class', legs.some((l) => /No walk: HIST 17A is online/.test(l)) && !(await p.$$eval('#classes .leg', (n) => n.some((x) => /HIST 17A/.test(x.textContent) && x.querySelector('button')))), legs.join(' | '));
    ok('an online class has no Show or Walk there buttons', await p.evaluate(() => { const r = [...document.querySelectorAll('#classes article.cls')].find((a) => a.textContent.includes('HIST 17A')); return !!r && r.textContent.includes('Online') && ![...r.querySelectorAll('button')].some((b) => /Show|Walk/.test(b.textContent)); }));
    ok('courses are colour-coded', await p.evaluate(() => { const c = [...document.querySelectorAll('#classes article.cls')].map((a) => getComputedStyle(a).borderLeftColor); return c.length >= 3 && new Set(c).size >= 2; }));
    await p.click('#classes .tabs button:nth-child(2)');
    const g = await p.evaluate(() => { const w = document.querySelector('#classes .week'); return w && { hidden: w.getAttribute('aria-hidden'), today: w.querySelector('.dh.today')?.textContent, blocks: w.querySelectorAll('.blk').length, now: !!w.querySelector('.col.today .nowline'), side: [...w.querySelectorAll('.col.today .blk')].map((b) => b.style.width) }; });
    ok('the week grid marks today, the current time and every meeting', g && g.hidden === 'true' && g.today === 'Mon' && g.blocks === 7 && g.now, JSON.stringify(g));
    ok('overlapping classes sit side by side in the grid', g.side.includes('50%'), JSON.stringify(g.side));
    ok('the week list marks today and shows term dates and hybrid classes', await p.evaluate(() => !!document.querySelector('#classes h3.today .badge') && /Term: Sep 21 to Dec 11/.test(document.querySelector('#classes').textContent) && [...document.querySelectorAll('#classes .conf.mode')].some((x) => x.textContent === 'Hybrid')));
    await p.screenshot({ path: `${OUT}/planning-week.png` });
    // the add form: online hides the room, an end before the start explains midnight, editing and deleting
    await p.click('#classes .tabs .primary'); await p.selectOption('#classes select[name=mode]', 'online');
    ok('choosing Online hides the room and building', await p.evaluate(() => document.querySelector('#classes input[name=room]').closest('label').hidden && document.querySelector('#classes select[name=building]').closest('label').hidden));
    const times = await p.$$('#classes .times input'); await times[0].fill('21:00'); await times[1].fill('01:00');
    ok('an end time before the start explains classes past midnight', /past midnight/.test(await p.textContent('#classes .over')));
    await p.fill('#classes input[name=course]', 'ENGL 1A'); await p.check('#classes .days input[value="5"]'); await times[1].fill('22:15'); await p.click('#classes .cform .primary');
    ok('an online class saves without a room', /ENGL 1A saved/.test(await p.textContent('#classes .status')) && (await p.evaluate(() => JSON.parse(localStorage.getItem('deanza.schedule.v1')).find((c) => c.course === 'ENGL 1A')?.mode)) === 'online');
    const del = p.locator('#classes article.cls', { hasText: 'ENGL 1A' }).locator('button', { hasText: 'Delete' }); await del.click(); await p.locator('#classes article.cls', { hasText: 'ENGL 1A' }).locator('button', { hasText: 'Confirm delete' }).click();
    ok('deleting asks once, then removes the class', (await p.evaluate(() => JSON.parse(localStorage.getItem('deanza.schedule.v1')).some((c) => c.course === 'ENGL 1A'))) === false);
    ok('planning: no errors', !p.errs.length, p.errs.join(' | ')); await p.context().close();
  },
  /** multi-stop routes: build, reorder, remove, reverse, preview (animated only when asked, never with reduced motion), walk leg to leg, keep state across map and walk, 2D map, phone layout */
  async trip() {
    const add = async (p, q) => { await p.fill('#q', q); await p.press('#q', 'Enter'); await p.waitForSelector('#place:not([hidden])'); await p.evaluate(() => document.querySelector('#addstop').click()); await p.waitForTimeout(120); };
    const names = (p) => p.evaluate(() => [...document.querySelectorAll('#trip li .name')].map((b) => b.textContent));
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const p = await open('?test=1'); for (const q of ['Campus Center', 'Library', 'S3', 'Planetarium']) await add(p, q);
    ok('adding four places lists four numbered stops', same(await names(p), ['Campus Center', 'Library', 'S3', 'Planetarium']));
    ok('the card says which stop a place became', (await p.textContent('#addstop')).includes('Stop 4 on your route'));
    const legs = await p.evaluate(() => [...document.querySelectorAll('#trip .leg')].map((l) => l.textContent)), total = await p.textContent('#trip .sum strong');
    ok('each leg shows its distance and time, and there is a total', legs.length === 3 && legs.every((l) => / m · \d+ min to /.test(l)) && /about \d+ min walking/.test(total), `${legs.join(' / ')} | ${total}`);
    ok('the route line is on the map, ending at the last stop', await p.evaluate(() => __sim.trip.line && __sim.trip.shown && __sim.trip.dest === 'Planetarium'));
    await p.click('#trip button[aria-label="Move S3 earlier"]'); ok('moving a stop reorders the route', same(await names(p), ['Campus Center', 'S3', 'Library', 'Planetarium']));
    ok('the first stop cannot move earlier', await p.evaluate(() => document.querySelector('#trip li:first-child button[aria-label$="earlier"]').disabled));
    await p.click('#trip button[aria-label="Reverse route"]'); ok('reverse turns the order around', same(await names(p), ['Planetarium', 'Library', 'S3', 'Campus Center']) && (await p.evaluate(() => __sim.trip.dest)) === 'Campus Center');
    await p.click('#trip button[aria-label="Remove Library"]'); ok('removing a stop re-plans the rest', same(await names(p), ['Planetarium', 'S3', 'Campus Center']) && (await p.$$('#trip .leg')).length === 2);
    await p.evaluate(() => document.querySelector('#place .x')?.click()); await p.waitForTimeout(200);
    await p.click('#trip-preview'); await p.waitForTimeout(250); ok('preview flies along the route when motion is allowed', await p.evaluate(() => __sim.orbit.flying));
    // walking: start at the first stop; arriving at a stop moves on to the next leg
    await p.click('#trip-walk'); await p.waitForFunction(() => __sim.mode === 'play', null, { timeout: 30000 }); await p.waitForTimeout(400);
    let t = await p.evaluate(() => __sim.trip); ok('walking starts at the first stop and heads for the second', t.dest === 'S3' && same(t.next, ['Campus Center']), JSON.stringify(t));
    await p.keyboard.press('KeyM'); await p.waitForFunction(() => __sim.mode === 'map', null, { timeout: 30000 }); t = await p.evaluate(() => __sim.trip);
    ok('switching to the map keeps the stops, the line and the next leg', t.stops.length === 3 && t.line && same(t.next, ['Campus Center']), JSON.stringify(t));
    await p.click('#m-walk'); await p.waitForFunction(() => __sim.mode === 'play', null, { timeout: 30000 }); await p.waitForTimeout(300);
    const placed = await p.evaluate(() => { const [x, z] = __sim.pin; for (const r of [1, 2, 2.5]) for (let i = 0; i < 8; i++) if (__sim.player.place(x + Math.cos(i) * r, z + Math.sin(i) * r, 0)) return true; return false; });
    await p.waitForFunction(() => __sim.trip.dest === 'Campus Center', null, { timeout: 8000 }).catch(() => {});
    t = await p.evaluate(() => ({ ...__sim.trip, hint: document.querySelector('#hint').textContent }));
    ok('reaching a stop starts the next leg and says so', placed && t.dest === 'Campus Center' && t.next.length === 0 && t.hint.startsWith('Reached S3. Next: Campus Center'), JSON.stringify(t));
    await p.keyboard.press('KeyM'); await p.waitForFunction(() => __sim.mode === 'map', null, { timeout: 30000 });
    await p.click('#trip-clear'); ok('clear removes the panel and the line', await p.evaluate(() => document.querySelector('#trip').hidden && !__sim.trip.line && !__sim.trip.shown));
    ok('trip: no errors', !p.errs.length, p.errs.join(' | ')); await p.context().close();
    // reduced motion: preview frames the route without flying
    const r = await open('?test=1', { reducedMotion: 'reduce' }); for (const q of ['Library', 'Planetarium']) await add(r, q); await r.evaluate(() => document.querySelector('#place .x')?.click());
    await r.click('#trip-preview'); await r.waitForTimeout(150); ok('with reduced motion the preview does not fly', await r.evaluate(() => !__sim.orbit.flying));
    await r.waitForTimeout(300); ok('after the preview every stop is labelled on the map', await r.evaluate(() => ['Library', 'Planetarium'].every((t) => [...document.querySelectorAll('.lb.on.sel')].some((l) => l.textContent.trim() === t)))); await r.context().close();
    // phone: the panel starts as a summary with its actions, opens on request, and does not overflow
    const ph = await open('?test=1', { viewport: { width: 390, height: 844 }, ...PHONE }); for (const q of ['Library', 'S3', 'Planetarium']) await add(ph, q); await ph.evaluate(() => document.querySelector('#place .x')?.click()); await ph.waitForTimeout(300);
    const h0 = await ph.evaluate(() => document.querySelector('#trip').getBoundingClientRect().height); ok('phone: the route panel starts collapsed', h0 < 160 && (await hit(ph, '#trip-walk')) === 'ok', `${h0 | 0}px`);
    await ph.locator('#trip .toggle').tap(); await ph.waitForTimeout(150); ok('phone: the stop list opens on request', (await ph.evaluate(() => document.querySelectorAll('#trip li').length === 3 && document.querySelector('#trip .toggle').getAttribute('aria-expanded') === 'true')) && (await overflow(ph)) <= 0);
    await ph.context().close();
    // 2D map: same panel, line drawn, no walking; preview moves the view to fit the route
    const f = await open('?2d&test=1'); for (const q of ['Library', 'S3']) await add(f, q);
    ok('2D map: the route is drawn and walking is not offered', await f.evaluate(() => window.__flat.map.route?.pts.length > 2 && document.querySelector('#trip-walk').hidden));
    const v0 = await f.evaluate(() => [window.__flat.map.cx, window.__flat.map.cy, window.__flat.map.z].join()); await f.click('#trip-preview');
    ok('2D map: preview moves the view to the route', (await f.evaluate(() => [window.__flat.map.cx, window.__flat.map.cy, window.__flat.map.z].join())) !== v0);
    ok('trip 2D: no errors', !f.errs.length, f.errs.join(' | ')); await f.context().close();
  },
  /** classroom search spellings, confidence tags, turn-by-turn steps, arrival line and automatic re-routing */
  async classroom() {
    const p = await open('?test=1'), first = async (q) => { await p.fill('#q', ''); await p.fill('#q', q); await p.waitForTimeout(250); return p.evaluate(() => { const b = document.querySelector('#results li button'); return b ? { name: b.querySelector('.t').firstChild.textContent.trim(), tag: b.querySelector('.tag')?.textContent ?? '', note: b.querySelector('small').textContent } : null; }); };
    for (const q of ['S35', 'S-35', 'Room S35', 'PHYS S35']) { const r = await first(q); ok(`"${q}" offers building S3 as a probable building, not a room`, r?.name === 'S3' && r.tag === 'Probable building' && /not verified/.test(r.note), JSON.stringify(r)); }
    let r = await first('Building S3'); ok('"Building S3" is the building itself, with no tag', r?.name === 'S3' && !r.tag, JSON.stringify(r));
    r = await first('Z12'); ok('an unknown code offers nothing', r === null);
    await p.fill('#q', 'Room S35'); await p.waitForTimeout(250); await p.press('#q', 'ArrowDown'); await p.press('#q', 'Enter'); await p.waitForSelector('#place:not([hidden])');
    ok('the card keeps the uncertainty note', /not verified/.test(await p.textContent('#place .note')));
    await p.click('#place .acts .primary'); await p.waitForSelector('#place details.steps');
    const steps = await p.evaluate(() => [...document.querySelectorAll('#place details.steps li')].map((l) => l.textContent));
    ok('directions list turn-by-turn steps', steps.length >= 2 && /^Head (north|south|east|west)/.test(steps[0]), steps.join(' / '));
    ok('the last step says the entrance is not documented', (steps.at(-1) ?? '').endsWith('The entrance is not documented'), steps.at(-1));
    await p.fill('#q', 'library'); await p.press('#q', 'Enter'); await p.waitForSelector('#place:not([hidden])'); await p.click('#place .acts .primary'); await p.waitForSelector('#place details.steps');
    ok('a documented entrance is named in the last step', (await p.evaluate(() => [...document.querySelectorAll('#place details.steps li')].at(-1).textContent)).startsWith('Arrive at Library: '));
    await p.click('#startroute'); await p.waitForFunction(() => __sim.mode === 'play', null, { timeout: 30000 }); await p.waitForTimeout(500);
    const before = await p.evaluate(() => document.querySelector('#gdist').textContent);
    // step well off the route: after a moment the route is rebuilt from here, and the student is told
    const moved = await p.evaluate(() => { const q = __sim.player.pos; for (const [dx, dz] of [[30, 0], [-30, 0], [0, 30], [0, -30], [22, 22], [-22, -22]]) if (__sim.player.place(q.x + dx, q.z + dz, 0)) return true; return false; });
    await p.waitForTimeout(2600); const after = await p.evaluate(() => ({ hint: document.querySelector('#hint').textContent, on: document.querySelector('#hint').classList.contains('on'), dist: document.querySelector('#gdist').textContent, guide: !document.querySelector('#guide').hidden }));
    ok('leaving the route rebuilds it from where you are and says so', moved && after.guide && /Off the route|No connected path/.test(after.hint), JSON.stringify({ moved, before, ...after }));
    ok('classroom: no errors', !p.errs.length, p.errs.join(' | ')); await p.context().close();
  },
  /** map labels and the building card: no overlaps, nothing under the card, steady while rotating, details folded */
  async labels() {
    const p = await open('?test=1'), boxes = () => p.evaluate(() => [...document.querySelectorAll('.lb.on')].map((e) => { const r = e.getBoundingClientRect(); return { t: e.textContent, l: r.left, r: r.right, t0: r.top, b: r.bottom, sel: e.classList.contains('sel') }; }));
    const overlaps = (B) => { let n = 0; for (let i = 0; i < B.length; i++) for (let j = i + 1; j < B.length; j++) { const a = B[i], b = B[j]; if (a.l < b.r - 1 && a.r > b.l + 1 && a.t0 < b.b - 1 && a.b > b.t0 + 1) n++; } return n; };
    const still = () => p.waitForFunction(() => __sim.idle && !__sim.orbit.flying, null, { timeout: 30000 }).then(() => p.waitForTimeout(300)); await still();
    let B = await boxes(); ok('overview shows labels without overlaps', B.length >= 5 && overlaps(B) === 0, `${B.length} labels`);
    await p.fill('#q', 'library'); await p.press('#q', 'Enter'); await p.waitForSelector('#place:not([hidden])'); await still();
    B = await boxes(); const card = await p.evaluate(() => document.querySelector('#place').getBoundingClientRect().right);
    ok('the selected building keeps its label', B.some((b) => b.sel && /Library/.test(b.t)));
    ok('no other label sits under the open card', B.filter((b) => !b.sel).every((b) => b.l >= card), `${B.filter((b) => !b.sel && b.l < card).map((b) => b.t).join(', ')}`);
    ok('labels still do not overlap with a place open', overlaps(B) === 0);
    // turn the camera in small steps and count labels that appear or disappear between steps
    let flips = 0, prev = new Set(B.map((b) => b.t));
    for (let i = 0; i < 12; i++) { await p.evaluate(() => __sim.orbit.rotateBy(0.035, 0)); await p.waitForTimeout(120); const now = new Set((await boxes()).map((b) => b.t)); for (const t of now) if (!prev.has(t)) flips++; for (const t of prev) if (!now.has(t)) flips++; prev = now; }
    ok('labels stay steady while rotating 24 degrees', flips <= 8, `${flips} changes over 12 steps`);
    ok('student information comes before map data', await p.evaluate(() => { const e = document.querySelector('#place .entry'), d = document.querySelector('#place details.meta'); return !!e && !!d && !d.open && (e.compareDocumentPosition(d) & Node.DOCUMENT_POSITION_FOLLOWING) > 0 && /Entrance/.test(e.textContent); }));
    await p.click('#place details.meta summary'); ok('map data opens and shows the lidar height', await p.evaluate(() => document.querySelector('#place details.meta').open && /measured by lidar/.test(document.querySelector('#place details.meta').innerText)));
    ok('the official link opens in a new tab', await p.evaluate(() => { const a = document.querySelector('#place details.meta a'); return a && a.href.startsWith('https://www.deanza.edu/') && a.target === '_blank' && a.rel.includes('noopener'); }));
    ok('labels: no errors', !p.errs.length, p.errs.join(' | ')); await p.context().close();
  },
  /** design system: theme switch and persistence, no overlap of the card with the Find My Class button, SVG close buttons */
  async design() {
    const p = await open('?test=1');
    ok('starts in the light theme by default (system light)', (await p.evaluate(() => document.documentElement.dataset.theme)) === 'light');
    await p.evaluate(() => document.querySelector('#m-set').click()); await p.selectOption('select[name=theme]', 'dark');
    ok('choosing Dark switches the panels at once', await p.evaluate(() => document.documentElement.dataset.theme === 'dark' && getComputedStyle(document.querySelector('#dlg-pause')).backgroundColor !== 'rgb(255, 255, 255)'));
    await p.reload(); await p.waitForFunction(() => window.__sim, null, { timeout: 120000 }); ok('the theme is kept after reloading', (await p.evaluate(() => document.documentElement.dataset.theme)) === 'dark');
    await p.fill('#q', 'campus center'); await p.press('#q', 'Enter'); await p.waitForSelector('#place:not([hidden])'); await p.waitForTimeout(400);
    const gap = await p.evaluate(() => { const a = document.querySelector('#place').getBoundingClientRect(), b = document.querySelector('#classbtn').getBoundingClientRect(); return b.height ? b.top - a.bottom : 99; });
    ok('an open card ends above the Find My Class button', gap >= 0, `${gap.toFixed(0)} px`);
    ok('close buttons are SVG icons with a name', await p.evaluate(() => ['#place .x', '#qclear', '#gstop'].every((q) => { const e = document.querySelector(q); return e && e.querySelector('svg') && e.getAttribute('aria-label') && !e.textContent.trim(); })));
    ok('the selected map label stays a dark chip in the dark theme', await p.evaluate(() => { const e = document.querySelector('.lb.sel span'); return !e || getComputedStyle(e).backgroundColor === 'rgb(28, 33, 38)'; }));
    await p.evaluate(() => document.querySelector('#m-set').click()); await p.selectOption('select[name=theme]', 'auto'); ok('Automatic follows the system again', (await p.evaluate(() => document.documentElement.dataset.theme)) === 'light');
    const f = await open('?2d&test=1', {}, 'gpu'); await f.evaluate(() => localStorage.setItem('deanza.theme.v1', 'dark')); await f.reload(); await f.waitForFunction(() => window.__flat, null, { timeout: 60000 });
    ok('the 2D map uses the theme too', (await f.evaluate(() => document.documentElement.dataset.theme)) === 'dark');
    ok('design: no errors', !p.errs.length && !f.errs.length, [...p.errs, ...f.errs].join(' | ')); await p.context().close(); await f.context().close();
  },
  /** landmark models, ground and street changes of Tasks 04 and 05, in the built app */
  async surroundings() {
    const p = await open('?test=1');
    const st = await p.evaluate(() => { let s = null; __sim.root.traverse((o) => { if (o.name === 'streets') s = o.userData; }); return s; });
    ok('streets are drawn, with divided roads paired', st && st.roads > 30 && st.paired > 200, JSON.stringify(st));
    ok('contact shade lies under the surveyed trees', await p.evaluate(() => { let n = 0; __sim.root.traverse((o) => { if (o.name === 'contact-shade') n = Math.max(n, o.count); }); return n === __sim.forest.items.length; }));
    await p.fill('#q', 'parking structure'); await p.press('#q', 'Enter'); await p.waitForSelector('#place:not([hidden])');
    const note = await p.textContent('#place .parking-note').catch(() => '');
    ok('a parking card says the map has no live space, permit or rate data', /does not show free spaces, permits or rates/.test(note ?? ''), note);
    await p.fill('#q', 'library'); await p.press('#q', 'Enter'); await p.waitForTimeout(300); ok('other places carry no parking note', !(await p.$('#place .parking-note')));
    // walk to the Campus Center: its model must load, replace the procedural building and stay error free
    await p.evaluate(() => __sim.walk()); await p.waitForFunction(() => __sim.mode === 'play', null, { timeout: 60000 }); await p.evaluate(() => __sim.player.place(38, 12, 0));
    ok('the Campus Center model loads near it', await p.waitForFunction(() => __sim.models.list.some((e) => e.o.name === 'Campus Center' && e.model), null, { timeout: 30000 }).then(() => true, () => false));
    ok('surroundings: no errors', !p.errs.length, p.errs.join(' | ')); await p.context().close();
  },
  /** touch gestures on the map and in walking, dispatched as real touch events */
  async touch() {
    const p = await open('?test=1', { viewport: { width: 390, height: 844 }, ...PHONE }), rest = () => p.waitForFunction(() => __sim.idle && !__sim.orbit.flying, null, { timeout: 30000 }), cur = () => p.evaluate(() => ({ ...__sim.orbit.cur }));
    const cdp = await p.context().newCDPSession(p), T = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
    const glide = async (from, to, n = 10, keep = true) => { await T('touchStart', from); for (let i = 1; i <= n; i++) { await T('touchMove', from.map(([x, y], j) => [x + ((to[j][0] - x) * i) / n, y + ((to[j][1] - y) * i) / n])); await p.waitForTimeout(16); } if (!keep) return; await T('touchEnd', []); };
    const screen = (name) => p.evaluate((name) => { const s = __sim, q = s.nav.places.find((x) => x.name === name), v = s.cam.position.clone().set(q.at[0], q.b.top, -q.at[1]).project(s.cam); return [((v.x + 1) / 2) * innerWidth, ((1 - v.y) / 2) * innerHeight]; }, name);
    await rest(); await p.tap('#c-home'); await rest();
    let a = await cur(); await glide([[150, 420], [240, 420]], [[150, 300], [240, 300]]); await rest(); let c = await cur();
    ok('two fingers sliding up together tilt the map', Math.abs(c.tilt - a.tilt) > 0.08 && Math.abs(c.az - a.az) < 0.02 && Math.abs(c.dist / a.dist - 1) < 0.05, `tilt ${a.tilt.toFixed(2)}→${c.tilt.toFixed(2)} az ${(c.az - a.az).toFixed(3)} dist ×${(c.dist / a.dist).toFixed(2)}`);
    a = c; await glide([[150, 450], [240, 450]], [[100, 450], [290, 450]]); await rest(); c = await cur(); ok('spreading two fingers zooms in without tilting', c.dist < a.dist * 0.8 && Math.abs(c.tilt - a.tilt) < 0.02, `dist ${a.dist.toFixed(0)}→${c.dist.toFixed(0)} tilt ${(c.tilt - a.tilt).toFixed(3)}`);
    // one finger lifts from a pinch and the other keeps panning, with no jump
    a = await cur(); await glide([[150, 450], [240, 450]], [[130, 450], [260, 450]], 6, false); await T('touchMove', [[130, 450]]); const mid = await cur();
    for (let i = 1; i <= 8; i++) { await T('touchMove', [[130 + i * 12, 450 + i * 8]]); await p.waitForTimeout(16); } await T('touchEnd', []); await rest(); c = await cur();
    ok('after a pinch the remaining finger pans on', Math.hypot(c.x - mid.x, c.z - mid.z) > 5 && !(await p.isVisible('#place')), `${Math.hypot(c.x - mid.x, c.z - mid.z).toFixed(1)} m`);
    // a drag across a building does not select it; a cancelled touch neither selects nor flings
    await p.tap('#c-home'); await rest(); let [x, y] = await screen('Library'); await glide([[x, y]], [[x + 60, y + 40]]); await rest(); ok('dragging across a building does not select it', !(await p.isVisible('#place')));
    a = await cur(); await T('touchStart', [[x, y]]); await T('touchMove', [[x + 3, y + 2]]); await T('touchCancel', []); await p.waitForTimeout(300); c = await cur(); ok('a cancelled touch neither selects nor moves the map', !(await p.isVisible('#place')) && Math.hypot(c.x - a.x, c.z - a.z) < 1);
    // double-tap focuses the building under the finger
    await p.tap('#c-home'); await rest(); [x, y] = await screen('Campus Center'); a = await cur(); await p.touchscreen.tap(x, y); await p.waitForTimeout(90); await p.touchscreen.tap(x, y); await p.waitForTimeout(500); await rest(); c = await cur();
    ok('double-tap focuses the building', (await p.textContent('#place h2')) === 'Campus Center' && c.dist < a.dist * 0.7, `dist ${a.dist.toFixed(0)}→${c.dist.toFixed(0)}`);
    ok('the page itself never scrolls', (await p.evaluate(() => [scrollX, scrollY, document.documentElement.scrollTop, document.body.scrollTop].every((v) => v === 0))));
    // switching to walking while the camera is still flying, and while a finger is down
    await p.tap('#place .x'); await p.evaluate(() => __sim.orbit.flyTo({ x: 200, z: 100, dist: 600 })); await p.evaluate(() => __sim.walk()); ok('walking during a camera flight starts cleanly', await p.waitForFunction(() => __sim.mode === 'play', null, { timeout: 30000 }).then(() => true, () => false));
    await p.keyboard.press('KeyM'); await p.waitForFunction(() => __sim.mode === 'map', null, { timeout: 30000 }); await rest();
    await T('touchStart', [[200, 400]]); await T('touchMove', [[220, 420]]); await p.evaluate(() => __sim.walk()); await T('touchMove', [[260, 460]]); await T('touchEnd', []);
    ok('walking with a finger still on the map starts cleanly', await p.waitForFunction(() => __sim.mode === 'play', null, { timeout: 30000 }).then(() => true, () => false)); await p.waitForTimeout(600);
    // walking: the stick moves the player, one finger turns, two fingers pinch the camera distance
    const pad = await p.evaluate(() => { const r = document.querySelector('#pad').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2, r.width / 2]; }), p0 = await p.evaluate(() => __sim.player.travelled);
    await T('touchStart', [[pad[0], pad[1]]]); await T('touchMove', [[pad[0], pad[1] - pad[2] * 0.8]]); await p.waitForTimeout(1500); await T('touchEnd', []);
    ok('the touch stick walks', (await p.evaluate(() => __sim.player.travelled)) - p0 > 0.8, `${((await p.evaluate(() => __sim.player.travelled)) - p0).toFixed(2)} m`);
    const y0 = await p.evaluate(() => __sim.input.yaw); await glide([[250, 300]], [[330, 300]]); ok('one finger turns the walking camera', Math.abs((await p.evaluate(() => __sim.input.yaw)) - y0) > 0.2);
    const z0 = await p.evaluate(() => __sim.input.zoom), y1 = await p.evaluate(() => __sim.input.yaw); await glide([[220, 300], [300, 300]], [[180, 300], [340, 300]]);
    ok('two fingers pinch the walking camera nearer or farther without turning it', (await p.evaluate(() => __sim.input.zoom)) < z0 - 0.3 && Math.abs((await p.evaluate(() => __sim.input.yaw)) - y1) < 0.05, `zoom ${z0.toFixed(2)}→${(await p.evaluate(() => __sim.input.zoom)).toFixed(2)}`);
    await p.evaluate(() => window.dispatchEvent(new Event('blur'))); await T('touchStart', [[pad[0], pad[1]]]); await T('touchMove', [[pad[0], pad[1] - pad[2] * 0.8]]); const t1 = await p.evaluate(() => __sim.player.travelled); await p.waitForTimeout(800); await T('touchEnd', []);
    ok('the stick still works after the window loses focus', (await p.evaluate(() => __sim.player.travelled)) - t1 > 0.4);
    ok('touch: no errors', !p.errs.length, p.errs.join(' | ')); await p.context().close();
  },
  /** the phone place card is a bottom sheet with three heights; short landscape screens and desktops keep the side panel */
  async sheet() {
    const rest = (p) => p.waitForFunction(() => __sim.idle && !__sim.orbit.flying, null, { timeout: 30000 });
    const sel = async (p, q = 'library') => { await p.evaluate((q) => __sim.ui.choose(__sim.nav.search(q)[0].place), q); await p.waitForSelector('#place:not([hidden])'); await p.waitForTimeout(350); await rest(p); };
    const st = (p) => p.evaluate(() => ({ s: document.querySelector('#place').dataset.sheet ?? null, h: Math.round(document.querySelector('#place').getBoundingClientRect().height), top: Math.round(document.querySelector('#place').getBoundingClientRect().top) }));
    /** the selected building's roof centre on screen, and whether it is above the sheet */
    const seen = (p) => p.evaluate(() => { const s = __sim, b = s.ui.selected.b, c = b.outline.reduce((a, o) => [a[0] + o[0] / b.outline.length, a[1] + o[1] / b.outline.length], [0, 0]), v = s.cam.position.clone().set(c[0], b.top, -c[1]).project(s.cam); const y = ((1 - v.y) / 2) * innerHeight, x = ((v.x + 1) / 2) * innerWidth, top = document.querySelector('#place').getBoundingClientRect().top; return { x: Math.round(x), y: Math.round(y), clear: y < top - 8 && y > 60 && x > 0 && x < innerWidth }; });
    const p = await open('?test=1', { viewport: { width: 390, height: 844 }, ...PHONE }); await rest(p); await sel(p);
    let a = await st(p); ok('phone: the card opens as a half-height sheet', a.s === 'half' && Math.abs(a.h - 844 * 0.46) < 30, JSON.stringify(a));
    let v = await seen(p); ok('phone: the selected building is in view above the sheet', v.clear, JSON.stringify(v));
    const ctl = await p.evaluate(() => Math.round(document.querySelector('#controls').getBoundingClientRect().bottom)); ok('phone: map controls sit above the sheet', ctl <= a.top, `${ctl} vs ${a.top}`);
    ok('phone: the handle is labelled and reachable', (await p.getAttribute('#place .sheet-handle', 'aria-label')) === 'Show all details' && (await hit(p, '#place .sheet-handle')) === 'ok', await hit(p, '#place .sheet-handle'));
    await p.locator('#place .sheet-handle').tap(); await p.waitForTimeout(350); a = await st(p); ok('phone: tapping the handle expands the sheet', a.s === 'full' && a.h > 844 * 0.8, JSON.stringify(a));
    const cdp = await p.context().newCDPSession(p), T = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
    const scrolled = await p.evaluate(() => { const c = document.querySelector('#place'); return c.scrollHeight > c.clientHeight; });
    if (scrolled) { await T('touchStart', [[195, 700]]); for (let i = 1; i <= 8; i++) { await T('touchMove', [[195, 700 - i * 30]]); await p.waitForTimeout(16); } await T('touchEnd', []); await p.waitForTimeout(300); ok('phone: the expanded sheet scrolls with a finger', (await p.evaluate(() => document.querySelector('#place').scrollTop)) > 20 && (await st(p)).s === 'full'); }
    await p.focus('#place .sheet-handle'); await p.keyboard.press('ArrowDown'); await p.waitForTimeout(350); ok('phone: ArrowDown on the handle steps the sheet down', (await st(p)).s === 'half');
    a = await st(p); const hy = a.top + 12; await T('touchStart', [[195, hy]]); for (let i = 1; i <= 10; i++) { await T('touchMove', [[195, hy + i * 26]]); await p.waitForTimeout(16); } await T('touchEnd', []); await p.waitForTimeout(400);
    a = await st(p); ok('phone: dragging the handle down collapses to the title and actions', a.s === 'peek' && a.h < 260, JSON.stringify(a)); await rest(p);
    ok('phone: Directions still reachable when collapsed', (await hit(p, '#place .acts .primary')) === 'ok', await hit(p, '#place .acts .primary'));
    const small = await p.evaluate(() => [...document.querySelectorAll('#place button, #chips .chip, #controls button')].filter((b) => b.offsetParent && b.getBoundingClientRect().height < 43.5).map((b) => `${b.className || b.id || b.textContent}:${b.getBoundingClientRect().height | 0}`));
    ok('phone: touch targets are at least 44 px tall', !small.length, small.join(' '));
    ok('phone: no sideways scrolling', (await overflow(p)) <= 0); await p.screenshot({ path: `${OUT}/sheet-390x844-peek.png` });
    // rotate to landscape and back
    await p.setViewportSize({ width: 844, height: 390 }); await p.waitForTimeout(500); a = await st(p); ok('rotated to landscape: the sheet becomes the side panel', a.s === null && (await p.evaluate(() => document.querySelector('#place').getBoundingClientRect().right)) < 844 * 0.6, JSON.stringify(a));
    await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(500); a = await st(p); ok('rotated back: the sheet returns', a.s !== null && (await overflow(p)) <= 0, JSON.stringify(a));
    await p.locator('#place .x').tap(); await p.waitForTimeout(200); ok('closing the card frees the controls', (await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--sheet-h').trim())) === '0px');
    ok('phone: no errors', !p.errs.length, p.errs.join(' | ')); await p.context().close();
    // short phone opens at the title and actions; tiny landscape gets a side panel
    const q = await open('?test=1', { viewport: { width: 375, height: 667 }, ...PHONE }); await rest(q); await sel(q, 'forum'); a = await st(q); v = await seen(q);
    ok('375×667: opens collapsed with the building in view', a.s === 'peek' && v.clear, JSON.stringify({ a, v })); await q.screenshot({ path: `${OUT}/sheet-375x667.png` });
    await q.setViewportSize({ width: 320, height: 568 }); await sel(q, 'library'); await q.locator('#place .sheet-handle').tap(); await q.waitForTimeout(300); await q.locator('#place .sheet-handle').tap(); await q.waitForTimeout(400); // the card folds its map data away; open it so the expanded sheet has more than a screen of content to scroll
    await q.evaluate(() => { document.querySelector('#place details.meta').open = true; }); await q.waitForTimeout(200);
    const cq = await q.context().newCDPSession(q), TQ = (type, pts) => cq.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) }), can = await q.evaluate(() => { const c = document.querySelector('#place'); return c.scrollHeight - c.clientHeight; });
    await TQ('touchStart', [[160, 500]]); for (let i = 1; i <= 8; i++) { await TQ('touchMove', [[160, 500 - i * 30]]); await q.waitForTimeout(16); } await TQ('touchEnd', []); await q.waitForTimeout(400);
    ok('320×568: the expanded sheet scrolls with a finger and stays expanded', can > 0 && (await q.evaluate(() => document.querySelector('#place').scrollTop)) > 20 && (await st(q)).s === 'full', `overflow ${can}px`); await q.context().close();
    const r = await open('?test=1', { viewport: { width: 568, height: 320 }, ...PHONE }); await rest(r); await sel(r, 'forum'); const box = await r.evaluate(() => { const b = document.querySelector('#place').getBoundingClientRect(); return { l: b.left | 0, r: b.right | 0, b: b.bottom | 0 }; });
    v = await seen(r); ok('568×320 landscape: the card is a side panel and the building is beside it', !(await st(r)).s && box.r < 568 * 0.62 && box.b <= 320 && v.x > box.r, JSON.stringify({ box, v })); await r.screenshot({ path: `${OUT}/sheet-568x320.png` }); await r.context().close();
    const d = await open('?test=1', { viewport: { width: 1280, height: 720 } }); await rest(d); await sel(d); v = await seen(d);
    ok('desktop: no sheet, and the building is right of the panel', !(await st(d)).s && v.x > (await d.evaluate(() => document.querySelector('#place').getBoundingClientRect().right)), JSON.stringify(v)); await d.context().close();
  },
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
    // a leaked geometry is one still on the GPU but no longer in the scene, so the GPU count can never pass the scene's own count
    const inScene = await p.evaluate(() => { const g = new Set(); __sim.root.traverse((o) => { if (o.geometry) g.add(o.geometry); }); return g.size; }), last = marks.at(-1);
    ok('no GPU geometry or texture leaks over repeated switching', last.geo <= inScene && last.tex <= marks[1].tex && last.geo - marks[1].geo < 10, `start ${JSON.stringify(m0)}, rounds ${marks.map((m) => `${m.geo}/${m.tex}`).join(' ')}, geometries in the scene ${inScene}`);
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
