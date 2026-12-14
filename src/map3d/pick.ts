import { pointInPoly, type Building } from '../world/data';
type V = { x: number; y: number; z: number };
/** Distance along a ray to a building's extruded footprint, or Infinity. Works on the mapped outline, so trees never steal a click. */
export function hitBuilding(o: V, d: V, b: Pick<Building, 'outline' | 'floor' | 'top'>, pad = 0): number {
  const top = b.top + pad, e0 = o.x, n0 = -o.z, de = d.x, dn = -d.z; let best = Infinity;
  if (d.y < 0) { const t = (top - o.y) / d.y; if (t > 0 && pointInPoly(e0 + de * t, n0 + dn * t, b.outline)) best = t; }
  for (let i = 0; i < b.outline.length; i++) {
    const a = b.outline[i], c = b.outline[(i + 1) % b.outline.length], sx = c[0] - a[0], sy = c[1] - a[1], den = de * sy - dn * sx; if (Math.abs(den) < 1e-12) continue;
    const t = ((a[0] - e0) * sy - (a[1] - n0) * sx) / den, u = ((a[0] - e0) * dn - (a[1] - n0) * de) / den; if (t <= 0 || t >= best || u < 0 || u > 1) continue;
    const y = o.y + d.y * t; if (y >= b.floor - 0.5 && y <= top) best = t;
  }
  return best;
}
export function pickBuilding(o: V, d: V, list: Building[]): Building | null { let best = Infinity, r: Building | null = null; for (const b of list) { const t = hitBuilding(o, d, b); if (t < best) { best = t; r = b; } } return r; }
