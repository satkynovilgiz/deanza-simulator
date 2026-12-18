import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { CampusBuilder } from '../src/world/buildings';
import { parseManifest, pointInPoly, type Manifest, type P2 } from '../src/world/data';
import { FURNITURE, PATH_CLEAR, placeFurniture } from '../src/world/furniture';

let m: Manifest, doors: { id: string; pos: P2 }[];
beforeAll(() => { m = parseManifest(JSON.parse(readFileSync('public/world/campus.json', 'utf8'))); const k = new CampusBuilder(); for (const x of m.buildings) k.add(x); doors = k.doors; });
const segDist = (p: P2, a: P2, b: P2) => { const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(a[0] + dx * t - p[0], a[1] + dy * t - p[1]); };

describe('estimated furniture', () => {
  it('is deterministic and marked as estimated', () => { const a = placeFurniture(m, doors); expect(placeFurniture(m, doors)).toEqual(a); expect(a.every((p) => p.estimated)).toBe(true); expect(a.filter((p) => p.kind === 'bike_rack').length).toBeGreaterThan(10); expect(a.filter((p) => p.kind === 'recycling').length).toBeGreaterThan(0); });
  it('leaves paths, doors and buildings walkable', () => {
    const N = m.nav.nodes, edges = m.nav.edges.map((e) => [N[e[0]], N[e[1]]] as [P2, P2]);
    for (const p of placeFurniture(m, doors)) {
      const half = p.kind === 'bike_rack' ? FURNITURE.bikeRack.len / 2 : 0.3, ends: P2[] = [-1, 0, 1].map((k) => [p.e + Math.cos(p.yaw) * half * k, p.n + Math.sin(p.yaw) * half * k]);
      for (const q of ends) {
        expect(Math.min(...edges.map(([a, b]) => segDist(q, a, b))), `${p.kind} at ${p.e.toFixed(1)},${p.n.toFixed(1)}`).toBeGreaterThanOrEqual(PATH_CLEAR[p.kind]);
        expect(Math.min(...doors.map((d) => Math.hypot(d.pos[0] - q[0], d.pos[1] - q[1])))).toBeGreaterThanOrEqual(3);
        expect(m.buildings.some((b) => b.style !== 'canopy' && pointInPoly(q[0], q[1], b.outline))).toBe(false);
      }
    }
  }, 30000);
});
