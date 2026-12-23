import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { Navigator, type Place } from '../src/nav';
import { MAX_STOPS, Trip } from '../src/trip';
import { walkMinutes } from '../src/schedule';
import { parseManifest } from '../src/world/data';

let nav: Navigator; const at = (q: string): Place => nav.search(q)[0].place;
beforeAll(() => { nav = new Navigator(parseManifest(JSON.parse(readFileSync('public/world/campus.json', 'utf8')))); });

describe('multi-stop trips', () => {
  it('plans the example trip leg by leg on the path network', () => {
    const t = new Trip(nav); for (const q of ['Campus Center', 'Library', 'S3', 'Planetarium']) t.add(at(q));
    const p = t.plan(); expect(p.legs).toHaveLength(3); expect(p.missing).toBe(0);
    expect(p.legs.map((l) => [l.from.name, l.to.name])).toEqual([['Campus Center', 'Library'], ['Library', 'S3'], ['S3', at('Planetarium').name]]);
    for (const l of p.legs) { expect(l.metres).toBeGreaterThan(10); expect(l.minutes).toBe(walkMinutes(l.metres)); expect(l.steps.at(-1)!.text).toBe(nav.arrival(l.to)); }
    expect(p.metres).toBeCloseTo(p.legs.reduce((a, l) => a + l.metres, 0), 6); expect(p.minutes).toBe(walkMinutes(p.metres));
    // the drawn line runs through every stop's approach point, in order, without repeating the joins
    const near = (q: [number, number], r: [number, number]) => Math.hypot(q[0] - r[0], q[1] - r[1]) < 0.01;
    let k = 0; for (const s of t.stops) { const a = nav.approach(s); const i = p.pts.findIndex((q, j) => j >= k && near(q, a)); expect(i, s.name).toBeGreaterThanOrEqual(k); k = i; }
    expect(p.pts.some((q, i) => i && near(q, p.pts[i - 1]))).toBe(false);
  });
  it('reorders, removes and reverses stops, and never keeps a place next to itself', () => {
    const t = new Trip(nav), [a, b, c] = ['Campus Center', 'Library', 'S3'].map(at); t.add(a); t.add(b); t.add(c);
    t.move(2, -1); expect(t.stops).toEqual([a, c, b]); t.move(0, -1); expect(t.stops).toEqual([a, c, b]);
    t.reverse(); expect(t.stops).toEqual([b, c, a]);
    t.add(c); t.remove(3); expect(t.stops).toEqual([b, c, a]); expect(t.add(a)).toBe(false);
    const u = new Trip(nav); u.add(a); u.add(b); u.add(a); u.remove(1); expect(u.stops).toEqual([a]);
    t.clear(); expect(t.stops).toEqual([]); expect(t.plan()).toMatchObject({ legs: [], metres: 0, minutes: 0, missing: 0 });
  });
  it('caps the number of stops and tells listeners about every change', () => {
    const t = new Trip(nav), n = { c: 0 }; t.on(() => n.c++); const ps = nav.places.filter((p) => p.b).slice(0, MAX_STOPS + 3);
    for (const p of ps) t.add(p); expect(t.stops).toHaveLength(MAX_STOPS); expect(n.c).toBe(MAX_STOPS);
    t.move(0, 1); t.reverse(); t.remove(0); t.clear(); expect(n.c).toBe(MAX_STOPS + 4);
  });
  it('reports legs mapped with steps, and avoiding steps never lengthens a leg that has none', () => {
    const t = new Trip(nav); t.add(at('Campus Center')); t.add(at('Library')); const a = t.plan(), b = t.plan(true);
    if (!a.steps) expect(b.metres).toBeCloseTo(a.metres, 3); else expect(b.missing > 0 || b.metres >= a.metres - 0.01).toBe(true);
    expect(b.legs.every((l) => !l.route || !l.route.steps)).toBe(true);
  });
});
