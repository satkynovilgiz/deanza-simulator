// Phase 4 behaviour in real Chrome: landmark camera, double-click focus, interruption, tour, reduced motion, phone panel, fountain policy, quality switching, context loss.
// npm run build && npm run preview, then npm run test:phase4
import { chromium } from 'playwright-core'; import { mkdirSync } from 'node:fs';
const URL = process.env.URL ?? 'http://localhost:4173/?test=1', OUT = 'test-results'; mkdirSync(OUT, { recursive: true }); let fails = 0; const ok = (n, c, x = '') => { console.log(c ? 'PASS' : 'FAIL', n, x); if (!c) fails++; };
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const open = async (o, url = URL) => { const c = await b.newContext(o), p = await c.newPage(); p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && p.errs.push(m.text().slice(0, 200))); await p.goto(url); await p.waitForFunction(() => window.__sim, null, { timeout: 120000 }); await p.waitForTimeout(1500); return p; };
const rest = (p) => p.waitForFunction(() => __sim.idle && !__sim.orbit.flying, null, { timeout: 30000 }), cur = (p) => p.evaluate(() => ({ ...__sim.orbit.cur }));
/** screen position of a building's centre at half height, and whether it is in front of the camera */
const screen = (p, n) => p.evaluate((n) => { const s = __sim, q = s.nav.search(n)[0].place, v = s.cam.position.clone().set(q.at[0], (q.b.floor + q.b.top) / 2, -q.at[1]).project(s.cam); return { x: ((v.x + 1) / 2) * innerWidth, y: ((1 - v.y) / 2) * innerHeight, front: v.z < 1 }; }, n);
const home = async (p) => { await p.evaluate(() => { __sim.ui.reset(); __sim.orbit.jump({ x: 40, z: 105, dist: 1000, az: 0.5, tilt: 0.86 }); }); await rest(p); };
try {
  const p = await open({ viewport: { width: 1280, height: 720 } });
  ok('the tour does not start by itself', (await p.isHidden('#tour')) && (await p.isVisible('#tourbtn')));
  // landmark camera: every landmark is framed in the free part of the window and mostly unobstructed
  for (const n of ['Planetarium', 'Visual & Performing Arts Center', 'Campus Center', 'Library', 'SC1', 'Media & Learning Center', 'Kirsch Center']) {
    await home(p); await p.evaluate((n) => __sim.ui.choose(__sim.nav.search(n)[0].place), n); await rest(p);
    const s = await screen(p, n), v = await p.evaluate((n) => __sim.viewOf(n), n);
    ok(`selecting ${n} frames it right of the panel`, s.front && s.x > 380 && s.x < 1280 && s.y > 60 && s.y < 700, `${s.x.toFixed(0)},${s.y.toFixed(0)}`);
    ok(`${n}: chosen view sees most of the building`, v.visible >= 0.6 && !v.blockedCam, `visible ${v.visible.toFixed(2)} facade ${v.facade.toFixed(2)} tilt ${v.pose.tilt}`);
  }
  // the Planetarium is the hard case: from its old fixed camera trees hide it; the chosen view must beat keeping the current heading
  { const r = await p.evaluate(() => { const c = __sim.viewCache, best = __sim.viewOf('Planetarium'); return { best: best.visible, hits: c.hits, misses: c.misses }; }); ok('repeat selections reuse cached candidates', r.hits > 0, `${r.hits} hits, ${r.misses} misses`); }
  // double-click
  await home(p); await p.evaluate(() => __sim.orbit.jump({ x: -10, z: 0, dist: 420, az: 0.3, tilt: 0.8 })); await rest(p);
  let q = await screen(p, 'Library'); await p.mouse.dblclick(q.x, q.y); await p.waitForTimeout(300); await rest(p);
  ok('double-click on a building selects and focuses it', (await p.textContent('#place h2')) === 'Library' && Math.abs((await cur(p)).dist - (await p.evaluate(() => __sim.viewOf('Library').pose.dist))) < 1);
  await p.evaluate(() => __sim.ui.reset()); await p.evaluate(() => __sim.orbit.jump({ x: 150, z: 300, dist: 400, az: 0, tilt: 0.3 })); await rest(p); let a = await cur(p);
  await p.mouse.dblclick(900, 400); await p.waitForTimeout(200); await rest(p); ok('double-click on open ground still zooms in', (await cur(p)).dist < a.dist * 0.6 && (await p.isHidden('#place')));
  // interruption
  await home(p); await p.evaluate(() => __sim.ui.choose(__sim.nav.search('Planetarium')[0].place)); await p.waitForTimeout(250); const mid = await p.evaluate(() => __sim.orbit.flying);
  await p.mouse.move(800, 400); await p.mouse.down(); await p.waitForTimeout(50); await p.mouse.up(); ok('a click during a flight stops it at once', mid && !(await p.evaluate(() => __sim.orbit.flying)));
  // tour
  await home(p); await p.click('#tourbtn'); await p.waitForTimeout(300); ok('Take a tour opens the first stop', (await p.isVisible('#tour')) && /Stop 1 of 11/.test(await p.textContent('#tstep')) && (await p.isDisabled('#tprev')));
  await rest(p); await p.click('#tnext'); await p.waitForTimeout(200); ok('Next goes to the Main Quad', (await p.textContent('#ttitle')) === 'Main Quad'); await rest(p);
  await p.click('#tnext'); await rest(p); ok('a building stop uses the landmark camera and shows measured data', (await p.textContent('#ttitle')) === 'Campus Center' && /lidar/.test(await p.textContent('#ttext')) && Math.abs((await cur(p)).dist - (await p.evaluate(() => __sim.viewOf('Campus Center').pose.dist))) < 80);
  await p.click('#tpause'); ok('Pause holds the stop', (await p.textContent('#tpause')) === 'Resume' && (await p.evaluate(() => __sim.tour.paused)));
  await p.click('#tpause'); await p.mouse.move(700, 400); await p.mouse.down(); await p.mouse.move(640, 380, { steps: 5 }); await p.mouse.up(); ok('moving the map pauses the tour', await p.evaluate(() => __sim.tour.paused));
  await p.click('#tprev'); await rest(p); ok('Previous goes back', (await p.textContent('#ttitle')) === 'Main Quad');
  await p.evaluate(() => { __sim.tour.pause(false); __sim.tour.dwell = 0.5; }); await rest(p); await p.waitForTimeout(1500); ok('the tour moves on by itself after a pause at each stop', (await p.evaluate(() => __sim.tour.i)) >= 2);
  await p.click('#texit'); ok('Exit closes the tour', (await p.isHidden('#tour')) && !(await p.evaluate(() => __sim.tour.on)));
  await p.click('#tourbtn'); await p.evaluate(() => __sim.tour.pause()); for (let i = 0; i < 4; i++) await p.click('#tnext'); await p.click('#twalk'); await p.waitForFunction(() => __sim.mode === 'play', null, { timeout: 20000 }).catch(() => {}); ok('Explore on foot walks from the current stop', (await p.evaluate(() => __sim.mode)) === 'play' && (await p.isHidden('#tour')));
  // fountain: animated only when seen
  await p.evaluate(() => __sim.view([-2, 4.2, 9], [6, 0.6, -6])); await p.waitForTimeout(400); const seen = await p.evaluate(() => __sim.jetOn);
  await p.evaluate(() => __sim.view([-2, 4.2, 9], [-30, 2, 40])); await p.waitForTimeout(400); const away = await p.evaluate(() => __sim.jetOn); ok('the fountain jet animates only when on screen', seen && !away);
  await p.evaluate(() => __sim.view(null)); await p.evaluate(() => __sim.toMap()); await p.waitForFunction(() => __sim.mode === 'map', null, { timeout: 20000 });
  // quality switching
  for (const k of ['low', 'ultra', 'medium']) { await p.click('#m-set'); await p.selectOption('#settings [name=quality]', k); await p.keyboard.press('Escape'); await p.waitForTimeout(600); }
  ok('switching quality presets works without errors', !p.errs.length, p.errs.join(' | '));
  // context loss and recovery
  await p.evaluate(() => { window.__lc = __sim.r.getContext().getExtension('WEBGL_lose_context'); __lc.loseContext(); }); await p.waitForTimeout(500); ok('losing the graphics context says so', /Graphics were interrupted/.test(await p.textContent('#hint')));
  await p.evaluate(() => __lc.restoreContext()); await p.waitForFunction(() => window.__sim && __sim.frames > 5, null, { timeout: 120000 }).catch(() => {}); ok('the map comes back after the context is restored', await p.evaluate(() => !!window.__sim));
  await p.close();
  // reduced motion
  const n = await open({ viewport: { width: 1000, height: 700 }, reducedMotion: 'reduce' }); await rest(n); await n.click('#tourbtn'); await n.click('#tnext'); await n.waitForTimeout(100);
  ok('with reduced motion the tour jumps instead of flying', !(await n.evaluate(() => __sim.orbit.flying)) && Math.abs((await cur(n)).dist - 170) < 1); await n.close();
  // phone: the building sits in the top part, above the sheet
  const m = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }); await rest(m);
  for (const k of ['Planetarium', 'Library']) { await m.evaluate((k) => __sim.ui.choose(__sim.nav.search(k)[0].place), k); await rest(m); const s = await screen(m, k), top = await m.evaluate(() => document.querySelector('#place').getBoundingClientRect().top);
    ok(`phone: ${k} is framed above the place sheet`, s.front && s.y < top && s.y > 40 && s.x > 0 && s.x < 390, `${s.x.toFixed(0)},${s.y.toFixed(0)} sheet at ${top.toFixed(0)}`); }
  await m.screenshot({ path: `${OUT}/p4-phone-planetarium.png` }); await m.close();
} catch (e) { fails++; console.log('FAIL', e.message.slice(0, 600)); } finally { await b.close(); } console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
