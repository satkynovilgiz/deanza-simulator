import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Navigator } from '../src/nav';
import { clear, dedupe, layout, priority } from '../src/map3d/labels';
import { flight, flightTime, maxTilt, place, type Pose } from '../src/map3d/orbit';
import { hitBuilding, pickBuilding } from '../src/map3d/pick';
import { areas, BROWSE, infoFor, kindOf, ofKind } from '../src/places';
import { parseManifest, pointInPoly } from '../src/world/data';
const read = (p: string) => JSON.parse(readFileSync(p, 'utf8')), m = parseManifest(read('public/world/campus.json')), nav = new Navigator(m);
const A: Pose = { x: 0, z: 0, dist: 1000, az: 3, tilt: 0.8 }, B: Pose = { x: 300, z: -200, dist: 100, az: -3, tilt: 1 };

describe('map camera', () => {
  it('flies from exactly one pose to the other, the short way round', () => {
    const s = flight(A, B, 0), e = flight(A, B, 1); for (const k of ['x', 'z', 'dist', 'tilt'] as const) { expect(s[k]).toBeCloseTo(A[k], 6); expect(e[k]).toBeCloseTo(B[k], 6); }
    expect(Math.abs(e.az - A.az)).toBeLessThan(0.3); expect(Math.cos(e.az - B.az)).toBeCloseTo(1, 6);
  });
  it('moves without jumps and keeps flights short', () => { let p = flight(A, B, 0); for (let i = 1; i <= 200; i++) { const q = flight(A, B, i / 200); expect(Math.hypot(q.x - p.x, q.z - p.z)).toBeLessThan(6); p = q; } expect(flightTime(A, B)).toBeLessThanOrEqual(2.8); });
  it('looks north at azimuth 0 and east at a quarter turn', () => { for (const [az, x, z] of [[0, 0, -1], [Math.PI / 2, 1, 0]]) { const p = new THREE.Vector3(), q = new THREE.Quaternion(); place({ x: 0, z: 0, dist: 100, az, tilt: 1 }, 0, p, q); const d = new THREE.Vector3(0, 0, -1).applyQuaternion(q); expect(Math.sign(Math.round(d.x * 10))).toBe(x); expect(Math.sign(Math.round(d.z * 10)) + 0).toBe(z); expect(p.clone().addScaledVector(d, 100).length()).toBeLessThan(1e-6); } });
  it('allows a flatter view close up than from high above', () => { expect(maxTilt(50)).toBeGreaterThan(maxTilt(1500)); expect(maxTilt(50)).toBeLessThan(Math.PI / 2); });
});
describe('picking', () => {
  const box = { outline: [[0, 0], [10, 0], [10, 10], [0, 10]] as [number, number][], floor: 0, top: 5 };
  it('hits a roof from above, a wall from the side, and misses beside it', () => { expect(hitBuilding({ x: 5, y: 20, z: -5 }, { x: 0, y: -1, z: 0 }, box)).toBeCloseTo(15); expect(hitBuilding({ x: -10, y: 2, z: -5 }, { x: 1, y: 0, z: 0 }, box)).toBeCloseTo(10); expect(hitBuilding({ x: 15, y: 20, z: -5 }, { x: 0, y: -1, z: 0 }, box)).toBe(Infinity); expect(hitBuilding({ x: -10, y: 8, z: -5 }, { x: 1, y: 0, z: 0 }, box)).toBe(Infinity); });
  it('finds every named building from straight above its own middle', () => { for (const p of nav.places) if (p.b && pointInPoly(p.at[0], p.at[1], p.b.outline)) { const hit = pickBuilding({ x: p.at[0], y: 400, z: -p.at[1] }, { x: 0, y: -1, z: 0 }, m.buildings); expect(hit && hit.top >= p.b.top, p.name).toBe(true); } });
});
it('shows one label for nearby buildings that share a name, but both when far apart', () => { const l = (text: string, x: number, rank: number) => ({ text, x, y: 50, rank }); expect(dedupe([l('CDC', 400, 2), l('CDC', 300, 1), l('Library', 320, 1)]).map((k) => k.x)).toEqual([300, 320]); expect(dedupe([l('CDC', 100, 1), l('CDC', 900, 1)])).toHaveLength(2); });
it('drops lower-priority labels that would overlap', () => { const l = (x: number, rank: number) => ({ x, y: 50, w: 60, h: 20, rank }); expect(layout([l(100, 2), l(120, 0), l(300, 2)]).map((k) => k.x)).toEqual([120, 300]); });
it('orders labels: selection, destination, search matches, then landmarks, academic, services', () => {
  const sel = priority(1, 'service', 0, false), dest = priority(1, 'class', 1, false), match = priority(2, 'class', 2, false), land = priority(0, 'service', -1, false), acad = priority(1, 'class', -1, false), svc = priority(1, 'service', -1, false), num = priority(2, 'class', -1, false);
  expect([sel, dest, match, land, acad, svc, num]).toEqual([sel, dest, match, land, acad, svc, num].sort((a, b) => a - b)); expect(new Set([sel, dest, match, land, acad, svc, num]).size).toBe(7);
});
it('keeps a label already on screen when a new one of the same tier would collide, and needs extra room to show a new one', () => {
  const l = (x: number, shown: boolean) => ({ x, y: 50, w: 60, h: 20, rank: priority(1, 'class', -1, shown), pad: shown ? 0 : 6, shown });
  expect(layout([l(100, false), l(150, true)]).map((k) => k.x)).toEqual([150]); expect(layout([l(150, true), l(100, false)]).map((k) => k.x)).toEqual([150]);
  // 66 px apart: clear of each other by 6 px, enough for two shown labels but not for a newcomer next to a shown one
  expect(layout([l(100, true), l(166, true)])).toHaveLength(2); expect(layout([l(100, true), l(166, false)])).toHaveLength(1);
  // a shown label never outranks a higher tier
  expect(priority(1, 'class', -1, true)).toBeGreaterThan(priority(0, 'other', -1, false));
});
it('skips labels cut by the screen edge or under an open card', () => {
  expect(clear(100, 100, 60, 20, 800, 600, [])).toBe(true); expect(clear(20, 100, 60, 20, 800, 600, [])).toBe(false); expect(clear(400, 10, 60, 20, 800, 600, [])).toBe(false);
  const card = [{ l: 0, t: 0, r: 350, b: 600 }]; expect(clear(300, 100, 60, 20, 800, 600, card)).toBe(false); expect(clear(420, 100, 60, 20, 800, 600, card)).toBe(true);
});
describe('place information', () => {
  it('gives every category at least one building', () => { for (const c of BROWSE) expect(ofKind(nav, c.kind).length, c.label).toBeGreaterThan(0); });
  it('sorts well-known buildings into the expected category', () => { const k = (n: string) => kindOf(m.buildings.find((b) => b.name === n)!); expect(k('Library')).toBe('study'); expect(k('Campus Center')).toBe('service'); expect(k('Planetarium')).toBe('arts'); expect(k('Stelling Parking Structure')).toBe('parking'); });
  it('reports sizes from the data and never calls an estimated height measured', () => { for (const b of m.buildings) { const i = infoFor(b); expect(i.heightM).toBeCloseTo(b.top - b.floor); expect(i.areaM2).toBeGreaterThan(0); expect(i.heightMeasured).toBe(b.conf.height === 'measured'); } });
  it('places named areas inside the campus', () => { const a = areas(m); expect(a.length).toBe(4); for (const p of a) expect(pointInPoly(p.at[0], p.at[1], m.campus), p.name).toBe(true); });
});
it('ties every measured roof colour to a real building', () => { const r = read('data/overrides/roofs.json'), ids = new Set(m.buildings.map((b) => b.id)), keys = Object.keys(r.roofs ?? r).filter((k) => /^(way|relation)\//.test(k)); expect(keys.length).toBeGreaterThan(60); for (const k of keys) expect(ids.has(k), k).toBe(true); });
