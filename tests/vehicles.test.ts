import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { CampusBuilder } from '../src/world/buildings';
import { parseManifest, pointInPoly, type Manifest, type P2 } from '../src/world/data';
import { parking } from '../src/world/site';
import { Terrain } from '../src/world/terrain';
import { VEHICLE_SPECS, VEHICLE_TYPES, vehicleGeometry } from '../src/world/vehicles';

let m: Manifest, ter: Terrain, doors: P2[];
beforeAll(() => { m = parseManifest(JSON.parse(readFileSync('public/world/campus.json', 'utf8'))); const b = readFileSync('public/world/height.bin'); ter = new Terrain(m, b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); const k = new CampusBuilder(); for (const x of m.buildings) k.add(x); doors = k.doors.map((d) => d.pos); });
const segDist = (p: P2, a: P2, b: P2) => { const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(a[0] + dx * t - p[0], a[1] + dy * t - p[1]); };

describe('vehicle library', () => {
  it('has six types with typical US dimensions', () => {
    expect(VEHICLE_TYPES).toHaveLength(6);
    for (const t of VEHICLE_TYPES) { const s = VEHICLE_SPECS[t]; expect(s.L, t).toBeGreaterThan(3.8); expect(s.L, t).toBeLessThan(6); expect(s.W, t).toBeGreaterThan(1.65); expect(s.W, t).toBeLessThan(2.1); expect(s.H, t).toBeGreaterThan(1.35); expect(s.H, t).toBeLessThan(2); }
    expect(VEHICLE_SPECS.pickup.L).toBeGreaterThan(VEHICLE_SPECS.compact.L + 1);
  });
  it('keeps each model inside its stated size, and LOD1 is lighter than LOD0', () => {
    for (const t of VEHICLE_TYPES) {
      const s = VEHICLE_SPECS[t], g0 = vehicleGeometry(t, 0), g1 = vehicleGeometry(t, 1);
      for (const g of [g0.body, g0.detail]) { g.computeBoundingBox(); const b = g.boundingBox!; expect(b.max.x - b.min.x, t).toBeLessThan(s.L + 0.12); expect(b.max.z - b.min.z, t).toBeLessThan(s.W + 0.05); expect(b.max.y, t).toBeLessThan(s.H + 0.06); expect(b.min.y, t).toBeGreaterThanOrEqual(-0.001); }
      expect(g1.body.attributes.position.count + g1.detail.attributes.position.count).toBeLessThan(g0.body.attributes.position.count + g0.detail.attributes.position.count);
    }
  });
});

describe('parked cars', () => {
  it('are placed the same way every time', () => { const a = parking(m, ter, [], doors).cars, b = parking(m, ter, [], doors).cars; expect(b).toEqual(a); expect(a.length).toBeGreaterThan(200); });
  it('stand inside mapped lots, clear of footpaths, entrances and each other', () => {
    const { cars } = parking(m, ter, [], doors), N = m.nav.nodes, foot = m.nav.edges.filter((e) => !e[3]).map((e) => [N[e[0]], N[e[1]]] as [P2, P2]).filter(([a, b]) => m.parking.some((l) => pointInPoly(a[0], a[1], l) || pointInPoly(b[0], b[1], l) || pointInPoly((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, l)));
    for (const c of cars) {
      const p: P2 = [c.x, -c.z]; expect(m.parking.some((l) => pointInPoly(p[0], p[1], l))).toBe(true);
      expect(Math.min(...doors.map((d) => Math.hypot(d[0] - p[0], d[1] - p[1])))).toBeGreaterThanOrEqual(6);
      expect(Math.min(...foot.map(([a, b]) => segDist(p, a, b)))).toBeGreaterThanOrEqual(2.4);
    }
    let close = 0; for (let i = 0; i < cars.length; i++) for (let j = i + 1; j < cars.length; j++) if (Math.hypot(cars[i].x - cars[j].x, cars[i].z - cars[j].z) <= 2.4) close++; expect(close).toBe(0);
  }, 30000);
  it('leave a realistic share of stalls empty and mix every type', () => {
    const r = parking(m, ter, [], doors), share = r.cars.length / r.group.userData.stalls; expect(share).toBeGreaterThan(0.4); expect(share).toBeLessThan(0.7);
    expect(new Set(r.cars.map((c) => c.type)).size).toBe(6);
  });
});
