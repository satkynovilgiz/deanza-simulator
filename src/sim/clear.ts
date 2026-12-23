import * as THREE from 'three';
import type { P2 } from '../world/data';
import type { Terrain } from '../world/terrain';
import type { Physics } from './physics';
/** true when a person can walk the straight line a→b on paving: no planting, level change, wall, trunk or planter in a 0.9 m wide strip.
 *  Until walking physics has loaded nothing counts as clear, so routes keep to the mapped path network rather than cut corners. */
export function pavedLine(phys: () => Physics | null, ter: Terrain) {
  const A = new THREE.Vector3(), B = new THREE.Vector3();
  return (a: P2, b: P2) => {
    const ph = phys(); if (!ph) return false;
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.01) return true; const nx = -(b[1] - a[1]) / L, ny = (b[0] - a[0]) / L, n = Math.ceil(L / 0.5); let last = NaN;
    for (let i = 0; i <= n; i++) { const e = a[0] + ((b[0] - a[0]) * i) / n, m = a[1] + ((b[1] - a[1]) * i) / n, s = ter.surface(e, -m); if (s.grass + s.bed > 0.35) return false; const g = ter.at(e, -m), y = ph.ground(e, g + 2, -m, 4); if (y === null || y > g + 0.3 || Math.abs(y - last) > 0.16) return false; last = y; }
    for (const o of [-0.45, 0, 0.45]) for (let i = 0; i < n; i += 4) { const t = [i / n, Math.min(1, (i + 4) / n)].map((q) => [a[0] + (b[0] - a[0]) * q + nx * o, a[1] + (b[1] - a[1]) * q + ny * o]); for (const h of [0.35, 1.1]) { A.set(t[0][0], ter.at(t[0][0], -t[0][1]) + h, -t[0][1]); B.set(t[1][0], ter.at(t[1][0], -t[1][1]) + h, -t[1][1]); if (ph.blocked(A, B)) return false; } }
    return true;
  };
}
