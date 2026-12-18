// Find My Class end to end through the real UI: add (S35, S17, ATC120, S999), Today/Week, a route between classes, reload persistence, delete.
// usage: node tests/browser/find-my-class.mjs [shot-dir]   (needs `npm run preview`)
import { chromium } from 'playwright-core';
const out = process.argv[2] ?? 'test-results/p5', b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const c = await b.newContext({ viewport: { width: 1280, height: 720 } }), p = await c.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
// fixed "today": Wednesday 16 Dec 2026, so the Today list is repeatable
await c.addInitScript(() => { const D = Date, fixed = new D('2026-12-16T10:00:00-08:00').getTime(); globalThis.Date = class extends D { constructor(...a) { super(...(a.length ? a : [fixed])); } static now() { return fixed; } }; localStorage.setItem('deanza.settings.v1', JSON.stringify({ quality: 'medium', time: 'afternoon' })); });
await p.goto('http://localhost:4173/?test=1'); await p.waitForFunction(() => window.__sim?.classes, null, { timeout: 90000 }); await p.waitForTimeout(2500);
const add = async (course, room, days, start, end) => { await p.click('#classes .tabs .primary'); await p.fill('#classes input[name=course]', course); await p.fill('#classes input[name=room]', room); for (const d of days) await p.check(`#classes .days input[value="${d}"]`); const t = p.locator('#classes .times input'); await t.nth(0).fill(start); if (end) await t.nth(1).fill(end); await p.click('#classes .cform .primary'); };
await p.click('#classbtn'); await add('PHYS 4B', 'S35', [1, 3], '17:30', '18:45'); await add('PHYS 4B Lab', 'S17', [3], '20:00', '22:50'); await add('CIS 22A', 'ATC120', [3], '18:55', '20:45'); await add('Test room', 'S999', [5], '09:00');
console.log('today:', await p.locator('#classes .cls strong').allTextContents(), '| chips:', await p.locator('#classes .conf').allTextContents());
console.log('legs:', await p.locator('#classes .leg').allTextContents());
await p.screenshot({ path: `${out}/40-find-my-class.jpg`, type: 'jpeg', quality: 88 });
await p.locator('#classes .leg button').first().click(); await p.waitForTimeout(4000); await p.screenshot({ path: `${out}/41-route-between-classes.jpg`, type: 'jpeg', quality: 88 });
await p.reload(); await p.waitForFunction(() => window.__sim?.classes, null, { timeout: 90000 }); console.log('after reload:', await p.evaluate(() => __sim.classes.sched.items.map((x) => `${x.course}@${x.room}`)));
await p.click('#classbtn'); await p.click('#classes .tabs button:nth-child(2)'); console.log('week heads:', await p.locator('#classes h3').allTextContents());
const s999 = p.locator('#classes .cls', { hasText: 'Test room' }); console.log('S999:', await s999.locator('.conf').textContent(), '|', await s999.locator('.fine').textContent());
await s999.getByRole('button', { name: /Delete/ }).click(); await s999.getByRole('button', { name: /Confirm delete/ }).click(); console.log('after delete:', await p.evaluate(() => __sim.classes.sched.items.length));
console.log('errors:', errs.length ? errs : 'none'); await b.close();
