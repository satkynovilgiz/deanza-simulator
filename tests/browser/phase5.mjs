// Phase 5 behaviour in real Chrome: search responsiveness, landmark GLB loading, LOD and fallback, materials, parked cars, prop collision,
// lighting and weather, Find My Class (create, edit, delete, persistence, walking time, room confidence, routes), phone layout, reduced motion, keyboard.
// npm run build && npm run preview, then npm run test:phase5
import { chromium } from 'playwright-core'; import { mkdirSync } from 'node:fs';
const URL = process.env.URL ?? 'http://localhost:4173/?test=1', OUT = 'test-results'; mkdirSync(OUT, { recursive: true }); let fails = 0; const ok = (n, c, x = '') => { console.log(c ? 'PASS' : 'FAIL', n, x); if (!c) fails++; };
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const open = async (o, init) => { const c = await b.newContext(o); if (init) await c.addInitScript(init); const p = await c.newPage(); p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && p.errs.push(m.text().slice(0, 200))); p.ctx = c; return p; };
const go = async (p) => { await p.goto(URL); await p.waitForFunction(() => window.__sim, null, { timeout: 120000 }); await p.waitForTimeout(1500); };
const rest = (p) => p.waitForFunction(() => __sim.idle && !__sim.orbit.flying, null, { timeout: 30000 });
try {
  const p = await open({ viewport: { width: 1280, height: 720 } }); await go(p);

  // ---- search: functional (condition-based) and responsiveness (measured, reported, with a generous bound so only regressions fail)
  await p.click('#q'); const t0 = Date.now(); await p.keyboard.type('S3');
  await p.waitForFunction(() => __sim.hl.match.key && __sim.hl.match.key.length > 0, null, { timeout: 3000 }).then(() => ok('typing highlights matching buildings', true, `${Date.now() - t0} ms`), () => ok('typing highlights matching buildings', false));
  const lat = []; for (let i = 0; i < 5; i++) { await p.fill('#q', ''); await p.waitForTimeout(200); const s = await p.evaluate(async () => { const q = document.querySelector('#q'), t = performance.now(); q.value = 'Lib'; q.dispatchEvent(new Event('input', { bubbles: true })); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); return { ms: performance.now() - t, hit: !!__sim.hl.match.key }; }); lat.push(s.ms); if (!s.hit) ok('search highlight set within two frames', false); }
  lat.sort((a, b) => a - b); ok('search to rendered highlight: median under 250 ms', lat[2] < 250, `median ${lat[2].toFixed(0)} ms, max ${lat[4].toFixed(0)} ms over 5 runs`);
  await p.evaluate(() => __sim.ui.reset());

  // ---- landmark model: loads near the Library, switches LOD with distance, and hides the procedural copy it replaces
  const lib = async () => (await p.evaluate(() => __sim.models.state()))[0];
  await p.evaluate(() => __sim.view([9, 1.7, -1], [-22, 5, -5])); await p.waitForFunction(() => __sim.models.state()[0].status === 'ready', null, { timeout: 30000 }).catch(() => undefined); await p.waitForTimeout(800);
  let s = await lib(); ok('Library GLB loads when the camera is near', s.status === 'ready' && s.lod === 'LOD0', `${s.status} ${s.lod}`);
  ok('loaded model replaces the procedural Library (no duplicate surfaces)', s.procedural > 0 && !s.proceduralShown);
  await p.evaluate(() => __sim.view([-20, 260, 120], [-20, 0, -20])); await p.waitForTimeout(900); s = await lib(); ok('LOD1 from mid distance', s.lod === 'LOD1', s.lod);
  await p.evaluate(() => __sim.view([1400, 900, 900], [0, 0, 0])); await p.waitForTimeout(900); s = await lib(); ok('procedural beyond the model range', s.lod === 'procedural' && s.proceduralShown, s.lod);

  // ---- materials: new PBR maps are used, matt where they should be
  const pbr = await p.evaluate(() => { let concreteN = false, stuccoR = false, glassEnv = null; __sim.root.traverse((o) => { const m = o.material; if (!m || Array.isArray(m)) return; if (m.normalMap && m.roughnessMap && m.map?.image?.src?.includes('concrete')) concreteN = true; if (m.roughnessMap?.image?.src?.includes('stucco_r')) stuccoR = true; if (m.color && m.envMapIntensity !== undefined && m.roughness < 0.1 && m.metalness === 0 && m.color.getHex() === 0x07090a) glassEnv = m.envMapIntensity; }); return { concreteN, stuccoR, glassEnv }; });
  ok('concrete uses normal and roughness maps', pbr.concreteN); ok('stucco uses a roughness map', pbr.stuccoR); ok('glass reflection is softened, not mirror-like', pbr.glassEnv !== null && pbr.glassEnv < 1, String(pbr.glassEnv));

  // ---- parked cars and props
  const cars = await p.evaluate(() => ({ n: __sim.park.cars.length, types: new Set(__sim.park.cars.map((c) => c.type)).size, vis: __sim.park.parked.group.visible }));
  ok('parked cars of all six types are drawn', cars.n > 200 && cars.types === 6 && cars.vis, `${cars.n} cars`);
  const cols = await p.evaluate(() => { const racks = __sim.furn.placed; return { n: racks.length, with: racks.filter((r) => __sim.b.colliders.some((c) => c.t === 'box' && Math.abs(c.x - r.e) < 0.01 && Math.abs(c.z + r.n) < 0.01)).length, floating: racks.filter((r) => { const c = __sim.b.colliders.find((c) => c.t === 'box' && Math.abs(c.x - r.e) < 0.01 && Math.abs(c.z + r.n) < 0.01); return c && c.y - c.hy > __sim.ter.at(r.e, -r.n) + 0.05; }).length }; });
  ok('every estimated prop has a collider standing on the ground', cols.n > 0 && cols.with === cols.n && cols.floating === 0, `${cols.with}/${cols.n}, floating ${cols.floating}`);
  await p.evaluate(() => __sim.setQuality ? __sim.setQuality('low') : null); const lowCars = await p.evaluate(() => (__sim.setQuality ? __sim.park.parked.group.visible : null));
  if (lowCars !== null) { ok('decorative cars are off on Low quality', lowCars === false); await p.evaluate(() => __sim.setQuality('medium')); }

  // ---- lighting and weather
  await p.evaluate(() => { __sim.view(null); __sim.orbit.jump({ x: 2, z: -4, dist: 260, az: 5.2, tilt: 1.08 }); }); await rest(p);
  const sun = async () => p.evaluate(() => ({ i: __sim.sky.sun.intensity, y: __sim.sky.dir.y, exp: __sim.r.toneMappingExposure, dark: __sim.sky.dark }));
  await p.evaluate(() => __sim.setClock(13)); const noon = await sun(); await p.evaluate(() => __sim.setClock(19.9)); const eve = await sun(); await p.evaluate(() => __sim.setClock(21.8)); const night = await sun();
  ok('clock: noon sun is high and bright', noon.y > 0.85 && noon.i > 3.5, JSON.stringify(noon)); ok('clock: evening is lower and warmer', eve.y < 0.2 && eve.i < noon.i); ok('clock: night is dark with lamps on', night.dark && night.i < 1);
  let steps = []; for (let h = 18; h <= 21; h += 0.25) { await p.evaluate((h) => __sim.setClock(h), h); steps.push(await p.evaluate(() => __sim.sky.sun.intensity)); } const jump = Math.max(...steps.slice(1).map((v, i) => Math.abs(v - steps[i])));
  ok('clock: no sudden lighting jumps in 15-minute steps', jump < 1.2, `largest step ${jump.toFixed(2)}`);
  await p.evaluate(() => { __sim.setTime('afternoon'); __sim.setWeather('rain'); }); await p.waitForTimeout(600);
  const rain = await p.evaluate(() => ({ wet: __sim.sky.wet, rain: __sim.rain.mesh.visible, f: __sim.frames }));
  await p.waitForTimeout(600); const rf = await p.evaluate(() => __sim.frames); ok('rain: wet ground, falling streaks and continuous frames', rain.wet === 1 && rain.rain && rf > rain.f + 5, `${rf - rain.f} frames in 0.6 s`);
  await p.evaluate(() => __sim.setWeather('clear')); await p.waitForTimeout(400); await rest(p).then(() => ok('clear weather lets the map idle again', true), () => ok('clear weather lets the map idle again', false));

  // ---- Find My Class through the real UI
  await p.evaluate(() => { localStorage.removeItem('deanza.schedule.v1'); __sim.classes.sched.items = []; });
  await p.click('#classbtn'); ok('Find My Class opens as a dialog with focus on its title', (await p.isVisible('#classes')) && (await p.evaluate(() => document.activeElement?.id)) === 'classes-h');
  const add = async (course, room, days, start, end) => { await p.click('#classes .tabs .primary'); await p.fill('#classes input[name=course]', course); await p.fill('#classes input[name=room]', room); for (const d of days) await p.check(`#classes .days input[value="${d}"]`); const t = p.locator('#classes .times input'); await t.nth(0).fill(start); if (end) await t.nth(1).fill(end); await p.click('#classes .cform .primary'); };
  await p.click('#classes .tabs .primary'); await p.click('#classes .cform .primary'); ok('an empty class is refused with reasons', ((await p.textContent('#classes .err')) ?? '').includes('Enter the course')); await p.click('#classes .cform button:not(.primary)');
  await add('PHYS 4B', 'S35', [3], '17:30', '18:45'); await add('PHYS 4B Lab', 'ATC120', [3], '18:55', '21:00'); await add('Mystery', 'S999', [3], '09:00');
  ok('classes are created', (await p.evaluate(() => __sim.classes.sched.items.length)) === 3);
  await p.click('#classes .tabs button:nth-child(2)');
  const s35 = p.locator('#classes .cls', { hasText: 'PHYS 4B' }).first(); ok('S35: building likely, room not verified', ((await s35.locator('.conf').textContent()) === 'Building only') && ((await s35.locator('.fine').textContent()) ?? '').includes('not verified'));
  const s999 = p.locator('#classes .cls', { hasText: 'Mystery' }); ok('S999 is only a likely building (S9, as search says), never a placed room', (await s999.locator('.conf').textContent()) === 'Building only' && /Neither the building nor the room is verified/.test(await s999.textContent()) && /S9/.test(await s999.textContent()));
  // the PHYS 4B (S35) → Lab (ATC120) leg, the one with a 10-minute break; since 41d1168 the S999 class has a likely building and a leg too
  const legOf = async () => (await p.locator('#classes .leg').allTextContents()).find((t) => t.includes('walk') && t.includes('between classes')) ?? '', leg = await legOf(); const mm = /About (\d+) min walk \((\d+) m\), estimated/.exec(leg);
  ok('walking time between classes is estimated from route length', !!mm && Math.abs(+mm[1] - Math.ceil(+mm[2] / 1.3 / 60)) <= 0 && leg.includes('10 min between classes'), leg.slice(0, 90));
  await p.selectOption('#classes .foot select', '1'); const slow = await legOf(); const ms = /About (\d+) min walk \((\d+) m\)/.exec(slow);
  ok('walking speed changes the estimate', !!ms && +ms[1] === Math.ceil(+ms[2] / 1.0 / 60) && +ms[1] >= +mm[1], slow.slice(0, 40));
  await p.locator('#classes .leg button').first().click(); await p.waitForTimeout(500); ok('route between two classes is drawn on the map', await p.evaluate(() => !!__sim.route && __sim.route.length > 50));
  await s35.getByRole('button', { name: /Edit/ }).click(); await p.fill('#classes input[name=room]', 'S36'); await p.click('#classes .cform .primary'); ok('a class can be edited', (await p.evaluate(() => __sim.classes.sched.items.find((x) => x.course === 'PHYS 4B')?.room)) === 'S36');
  await s999.getByRole('button', { name: /Delete/ }).click(); await s999.getByRole('button', { name: /Confirm delete/ }).click(); ok('a class can be deleted after confirming', (await p.evaluate(() => __sim.classes.sched.items.length)) === 2);
  await go(p); ok('the schedule persists in this browser', (await p.evaluate(() => __sim.classes.sched.items.map((x) => x.room).sort().join())) === 'ATC120,S36');
  ok('the schedule is never sent anywhere', await p.evaluate(() => performance.getEntriesByType('resource').every((r) => !/schedule|S36|PHYS/i.test(r.name))));
  await p.click('#classbtn'); ok('the next class is named at the top', /^Next: PHYS 4B( Lab)? /.test((await p.textContent('#classes .next')) ?? ''), (await p.textContent('#classes .next')) ?? 'none');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#classes .foot button:has-text("Save to file")')]); const file = `${OUT}/p5-schedule.json`; await dl.saveAs(file);
  await p.evaluate(() => { localStorage.removeItem('deanza.schedule.v1'); __sim.classes.sched.items = []; __sim.classes.render(); });
  await p.setInputFiles('#classes .foot input[type=file]', file); await p.waitForFunction(() => __sim.classes.sched.items.length === 2, null, { timeout: 5000 }).then(() => ok('a schedule saved to a file loads back', true), () => ok('a schedule saved to a file loads back', false));
  await p.focus('#classes-h'); await p.keyboard.press('Escape'); ok('Escape closes Find My Class and returns focus', (await p.isHidden('#classes')) && (await p.evaluate(() => document.activeElement?.id)) === 'classbtn');

  // ---- keyboard: search to card without a mouse; H toggles photography mode
  await p.focus('#q'); await p.keyboard.type('Planetarium'); await p.keyboard.press('ArrowDown'); await p.keyboard.press('Enter'); await p.waitForTimeout(600); ok('keyboard: search, arrow and Enter open a place card', ((await p.textContent('#place h2')) ?? '').includes('Planetarium'));
  await p.evaluate(() => __sim.ui.reset()); await p.locator('#view').focus(); await p.keyboard.press('KeyH'); ok('H enters photography mode and keeps the attribution', (await p.isHidden('#find')) && (await p.isVisible('#credit'))); await p.keyboard.press('KeyH'); ok('H leaves photography mode', await p.isVisible('#find'));
  ok('no page errors on desktop', p.errs.length === 0, p.errs.join(' | ').slice(0, 300)); await p.ctx.close();

  // ---- reduced motion: trees still, no rain streaks
  const r = await open({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' }); await go(r);
  ok('reduced motion: tree movement off by default', await r.evaluate(() => JSON.parse(localStorage.getItem('deanza.settings.v1') ?? '{}').treeMotion !== true && !document.querySelector('#settings [name=treeMotion]').checked));
  await r.evaluate(() => __sim.setWeather('rain')); await r.waitForTimeout(400); ok('reduced motion: no falling rain streaks', await r.evaluate(() => !__sim.rain.mesh.visible && __sim.sky.wet === 1)); await r.ctx.close();

  // ---- phone: Find My Class is a bottom sheet that leaves the map visible
  const m = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }); await go(m);
  await m.tap('#classbtn'); const box = await m.locator('#classes').boundingBox(); ok('phone: Find My Class is a bottom sheet covering at most two thirds', !!box && Math.abs(box.y + box.height - 844) < 2 && box.height <= 844 * 0.66 && box.width >= 388, JSON.stringify(box));
  await m.screenshot({ path: `${OUT}/p5-phone-classes.png` }); ok('no page errors on the phone', m.errs.length === 0, m.errs.join(' | ').slice(0, 300)); await m.ctx.close();
} catch (e) { fails++; console.log('FAIL', e.message.slice(0, 600)); } finally { await b.close(); } console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
