import * as THREE from 'three';
import { pointInPoly, rng, type Manifest, type P2 } from './data';
import { PAINT, ParkedCars, VEHICLE_SPECS, type Parked, type VehicleType } from './vehicles';
import type { Terrain } from './terrain';
import type { Collider } from './buildings';
import { Frame, type Mesher } from './mesher';

type Draw = (g: CanvasRenderingContext2D, X: (e: number) => number, Y: (n: number) => number, s: number) => void;

/** A painted sheet laid on the terrain. Coordinates inside `draw` are campus metres. */
function decal(ter: Terrain, e0: number, e1: number, n0: number, n1: number, pxPerM: number, draw: Draw) {
  const c = document.createElement('canvas'); c.width = Math.round((e1 - e0) * pxPerM); c.height = Math.round((n1 - n0) * pxPerM); const g = c.getContext('2d')!; draw(g, (e) => (e - e0) * pxPerM, (n) => (n1 - n) * pxPerM, pxPerM);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; const W = Math.ceil((e1 - e0) / 3), H = Math.ceil((n1 - n0) / 3), geo = new THREE.PlaneGeometry(e1 - e0, n1 - n0, W, H), p = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) { const e = p.getX(i) + (e0 + e1) / 2, n = p.getY(i) + (n0 + n1) / 2; p.setXYZ(i, e, ter.at(e, -n) + 0.05, -n); } geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: 0xc9cac4, map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 })); m.receiveShadow = true; m.renderOrder = 1; return m;
}
/** repeating mown bands so turf does not read as flat colour */
const turf = (g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, a: string, b: string, n: number) => { for (let i = 0; i < n; i++) { g.fillStyle = i % 2 ? a : b; g.fillRect(x, y + (h * i) / n, w, h / n + 1); } };

/** Track, football, soccer, tennis and ball fields. Positions are read from the NAIP aerial; lines follow standard dimensions. */
export function sports(ter: Terrain, k: number): THREE.Group {
  const out = new THREE.Group(), WHITE = '#f3f3ec';
  out.add(decal(ter, 40, 146, -406, -221, 13 * k, (g, X, Y, s) => {
    const cx = 96, cy = -313.6, st = 42.2, oval = (r: number) => { g.beginPath(); g.arc(X(cx), Y(cy + st), r * s, Math.PI, 0); g.arc(X(cx), Y(cy - st), r * s, 0, Math.PI); g.closePath(); };
    oval(46.6); g.fillStyle = '#a9635a'; g.fill(); g.fillRect(X(51), Y(-236), 18 * s, 150 * s); g.lineWidth = 0.09 * s; g.strokeStyle = '#f0e3da'; for (let i = 0; i <= 8; i++) { oval(36.5 + i * 1.22); g.stroke(); }
    const x0 = cx - 24.4, y1 = cy + 54.9, yd = 0.9144; turf(g, X(62.5), Y(-257), 68 * s, 114 * s, '#3f6b43', '#487649', 24); g.fillStyle = WHITE; g.fillRect(X(x0 - 1.6), Y(y1 + 1.6), 52 * s, 113 * s); turf(g, X(x0), Y(y1), 48.8 * s, 109.8 * s, '#3a6640', '#427047', 24);
    g.strokeStyle = WHITE; g.fillStyle = WHITE; g.lineWidth = 0.14 * s; for (let i = 10; i <= 110; i += 5) { g.beginPath(); g.moveTo(X(x0), Y(y1 - i * yd)); g.lineTo(X(x0 + 48.8), Y(y1 - i * yd)); g.stroke(); }
    for (let i = 11; i < 110; i++) for (const q of [0.3, 16.3, 32, 47.9]) g.fillRect(X(x0 + q), Y(y1 - i * yd), 0.6 * s, 0.1 * s);
    g.font = `700 ${1.9 * s}px Georgia, serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; for (let i = 20; i <= 100; i += 10) for (const [q, a] of [[7, -Math.PI / 2], [41.8, Math.PI / 2]]) { g.save(); g.translate(X(x0 + q), Y(y1 - i * yd)); g.rotate(a); g.fillText(String(i <= 60 ? i - 10 : 110 - i), 0, 0); g.restore(); }
    g.fillStyle = '#c9a227'; g.font = `800 ${6.2 * s}px Georgia, serif`; for (const [y, a] of [[y1 - 5 * yd, 0], [y1 - 115 * yd, Math.PI]]) { g.save(); g.translate(X(cx), Y(y)); g.rotate(a); g.fillText('DE ANZA', 0, 0, 36 * s); g.restore(); }
  }));
  out.add(decal(ter, 156, 366, -426, -222, 9 * k, (g, X, Y, s) => {
    // soccer
    turf(g, X(159), Y(-224), 82 * s, 125 * s, '#4a7a45', '#52844b', 20); g.strokeStyle = WHITE; g.lineWidth = 0.14 * s; const x0 = 165, x1 = 235, y1 = -230, y0 = -339, cx = 200, box = (a: number, b: number, c: number, d: number) => g.strokeRect(X(a), Y(d), (b - a) * s, (d - c) * s);
    box(x0, x1, y0, y1); g.beginPath(); g.moveTo(X(x0), Y(-284.5)); g.lineTo(X(x1), Y(-284.5)); g.moveTo(X(cx + 9.15), Y(-284.5)); g.arc(X(cx), Y(-284.5), 9.15 * s, 0, 7); g.stroke(); box(cx - 20.15, cx + 20.15, y1 - 16.5, y1); box(cx - 20.15, cx + 20.15, y0, y0 + 16.5); box(cx - 9.16, cx + 9.16, y1 - 5.5, y1); box(cx - 9.16, cx + 9.16, y0, y0 + 5.5);
    for (const [y, a] of [[y1 - 11, 0.64], [y0 + 11, Math.PI + 0.64]]) { g.beginPath(); g.arc(X(cx), Y(y), 9.15 * s, a, a + Math.PI - 1.28); g.stroke(); }
    // tennis
    g.fillStyle = '#a5594f'; g.fillRect(X(243), Y(-239.5), 120 * s, 36 * s); g.lineWidth = 0.1 * s; for (const c of [256, 273, 289.5, 305.5, 322, 338, 354]) { const a = c - 5.485, b = c + 5.485, t = -246.1, d = t - 23.77, m = (t + d) / 2; g.fillStyle = '#5f8a72'; g.fillRect(X(a), Y(t), 10.97 * s, 23.77 * s); box(a, b, d, t); box(a + 1.37, b - 1.37, d, t); box(a + 1.37, b - 1.37, m - 6.4, m + 6.4); g.beginPath(); g.moveTo(X(c), Y(m - 6.4)); g.lineTo(X(c), Y(m + 6.4)); g.stroke(); g.save(); g.strokeStyle = '#2e3436'; g.lineWidth = 0.18 * s; g.beginPath(); g.moveTo(X(a - 0.9), Y(m)); g.lineTo(X(b + 0.9), Y(m)); g.stroke(); g.restore(); }
    // ball fields: grass fan with a dirt warning track, skinned infield, grass diamond
    const ball = (hx: number, hy: number, base: number, R: number, skin: number, grass: boolean, ex: number, ey: number) => {
      const fan = (pad: number) => { g.beginPath(); g.moveTo(X(hx - 7), Y(hy - 7)); g.lineTo(X(hx - 7), Y(hy + ey - pad)); g.ellipse(X(hx - 7), Y(hy - 7), (ex + 7 - pad) * s, (ey + 7 - pad) * s, 0, -Math.PI / 2, 0); g.closePath(); }; fan(0); g.fillStyle = '#9d6a4b'; g.fill(); fan(R); g.fillStyle = '#5f7d41'; g.fill();
      g.fillStyle = '#a97150'; g.beginPath(); g.moveTo(X(hx - 1.5), Y(hy - 1.5)); g.arc(X(hx + base * 0.5), Y(hy + base * 0.5), skin * s, -Math.PI * 0.75 + 0.45, Math.PI * 0.25 - 0.45); g.closePath(); g.fill(); g.beginPath(); g.arc(X(hx), Y(hy), 3.9 * s, 0, 7); g.fill();
      g.save(); g.beginPath(); g.rect(X(hx - 1.5), Y(hy + base + 12), (base + 13.5) * s, (base + 13.5) * s); g.clip(); g.beginPath(); g.arc(X(hx + base * 0.55), Y(hy + base * 0.55), skin * s, 0, 7); g.fill(); g.restore();
      if (grass) { g.fillStyle = '#5c7a40'; g.fillRect(X(hx + 1.8), Y(hy + base - 1.8), (base - 3.6) * s, (base - 3.6) * s); } g.fillStyle = '#a97150'; g.beginPath(); g.arc(X(hx + (base * 0.5)), Y(hy + base * 0.5), (grass ? 2.7 : 0.1) * s, 0, 7); g.fill();
      g.strokeStyle = WHITE; g.lineWidth = 0.12 * s; g.beginPath(); g.moveTo(X(hx), Y(hy + ey - R - 4)); g.lineTo(X(hx), Y(hy)); g.lineTo(X(hx + ex - R - 4), Y(hy)); g.stroke(); g.fillStyle = WHITE; for (const [a, b] of [[0, 0], [base, 0], [base, base], [0, base]]) g.fillRect(X(hx + a) - 0.25 * s, Y(hy + b) - 0.25 * s, 0.5 * s, 0.5 * s);
    };
    ball(256, -386, 27.4, 5, 24, true, 98, 98); ball(167, -419, 18.3, 3, 18, false, 58, 60);
  }));
  return out;
}

/** West grandstand: position and size from the aerial, height and row count estimated. */
export function grandstand(ter: Terrain, M: Mesher, col: Collider[]) {
  const z = ter.at(51, 318), f = new Frame(M, [50.4, -357], 0, 1), L = 76, rows = 11, d = 0.86, h = 0.42; // x runs north, y runs west, away from the track
  for (let i = 0; i < rows; i++) f.box('plain', 0, L, i * d, (i + 1) * d, z - 0.5, z + 1 + i * h, i % 2 ? 0xc9ccce : 0xdadcdd);
  for (let x = 6; x < L; x += 12.8) for (let i = 0; i < rows; i++) f.box('plain', x - 0.6, x + 0.6, i * d - 0.02, i * d + 0.4, z + 0.8 + i * h, z + 1.02 + i * h, 0x9aa0a4);
  f.box('plain', L / 2 - 9, L / 2 + 9, rows * d, rows * d + 3, z - 0.5, z + 1 + rows * h + 2.6, 0xd9d2c4); f.box('plain', L / 2 - 8.6, L / 2 + 8.6, rows * d - 0.05, rows * d, z + 1 + rows * h + 0.8, z + 1 + rows * h + 1.9, 0x27302f);
  col.push({ t: 'box', x: 50.4 - (rows * d) / 2, y: z + 1.8, z: 357 - L / 2, hx: (rows * d) / 2, hy: 2.6, hz: L / 2, yaw: 0 });
}

/** Parking stalls along the mapped aisles. The lots and aisles are mapped; stall lines and parked cars are illustrative. */
/** Lots from OSM; stall lines and parked cars are illustrative (stalls are not surveyed). Cars avoid mapped footpaths, building entrances and aisles.
 *  Zebra crossings are drawn where a mapped footpath crosses a mapped lot aisle. Nothing here describes real occupancy. */
export function parking(m: Manifest, ter: Terrain, col: Collider[], entrances: P2[] = []) {
  const g = new THREE.Group(), aisles = m.roads.filter((r) => r[1] <= 8).map((r) => r[2]), segs: [P2, P2][] = aisles.flatMap((l) => l.slice(1).map((q, i) => [l[i], q] as [P2, P2])), r = rng(31), line: number[] = [], cars: Parked[] = [], used = new Map<string, P2[]>();
  const lots = m.parking, trees = m.trees.filter((t) => lots.some((p) => pointInPoly(t[0], t[1], p))), solid = m.buildings.filter((b) => b.style !== 'canopy');
  const segDist = (e: number, n: number, list: [P2, P2][]) => { let d = 1e9; for (const [a, b] of list) { const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((e - a[0]) * dx + (n - a[1]) * dy) / (dx * dx + dy * dy || 1))); d = Math.min(d, Math.hypot(a[0] + dx * t - e, a[1] + dy * t - n)); } return d; };
  const roadDist = (e: number, n: number) => segDist(e, n, segs);
  // footpaths (not driveways or steps) that run through or beside the lots
  const N = m.nav.nodes, foot: [P2, P2][] = m.nav.edges.filter((x) => !x[3]).map((x) => [N[x[0]], N[x[1]]] as [P2, P2]).filter(([a, b]) => lots.some((p) => pointInPoly(a[0], a[1], p) || pointInPoly(b[0], b[1], p) || pointInPoly((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, p)));
  const taken = (e: number, n: number) => { const i = Math.floor(e / 6), j = Math.floor(n / 6); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const q of used.get(`${i + a},${j + b}`) ?? []) if (Math.hypot(q[0] - e, q[1] - n) < 2.5) return true; return false; };
  // type mix: mostly sedans, SUVs and compacts, some pickups, minivans and electric cars; chosen per stall from a fixed seed
  const pick = (q: number): VehicleType => (q < 0.3 ? 'sedan' : q < 0.55 ? 'suv' : q < 0.7 ? 'compact' : q < 0.8 ? 'pickup' : q < 0.88 ? 'minivan' : 'ev');
  for (const [a, b] of segs) {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 14) continue; const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
    for (const s of [-1, 1]) for (let d = 6; d < L - 5; d += 2.7) {
      const at = (x: number, y: number): P2 => [a[0] + ux * (d + x) - uy * y * s, a[1] + uy * (d + x) + ux * y * s], c = at(1.35, 6); if (!lots.some((p) => [at(0, 3.6), at(2.7, 3.6), at(0, 8.4), at(2.7, 8.4)].every((q) => pointInPoly(q[0], q[1], p))) || roadDist(...c) < 5.4 || taken(...c) || trees.some((t) => Math.hypot(t[0] - c[0], t[1] - c[1]) < 2.2) || solid.some((x) => pointInPoly(c[0], c[1], x.outline))) continue;
      // a stall across a mapped footpath or in front of a door is left without lines or a car
      if (segDist(...c, foot) < 2.4 || entrances.some((q) => Math.hypot(q[0] - c[0], q[1] - c[1]) < 6)) continue;
      const k = `${Math.floor(c[0] / 6)},${Math.floor(c[1] / 6)}`; used.set(k, [...(used.get(k) ?? []), c]);
      for (const x of [0, 2.7]) { const q = [at(x - 0.05, 3.5), at(x + 0.05, 3.5), at(x + 0.05, 8.3), at(x - 0.05, 8.3)], v = (i: number) => [q[i][0], ter.at(q[i][0], -q[i][1]) + 0.05, -q[i][1]]; line.push(...v(0), ...v(1), ...v(2), ...v(0), ...v(2), ...v(3)); }
      if (r() < 0.55) {
        const type = pick(r()), spec = VEHICLE_SPECS[type], back = r() < 0.2 ? Math.PI : 0, yaw = Math.atan2(uy, ux) + (s > 0 ? Math.PI / 2 : -Math.PI / 2) + back, y = ter.at(c[0], -c[1]), paint = PAINT[Math.floor(r() * PAINT.length)];
        cars.push({ type, x: c[0], y: y + 0.02, z: -c[1], yaw, paint }); col.push({ t: 'box', x: c[0], y: y + spec.H / 2, z: -c[1], hx: spec.L / 2, hy: spec.H / 2, hz: spec.W / 2, yaw });
      }
    }
  }
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(line, 3)); lg.computeVertexNormals(); const paintMat = new THREE.MeshLambertMaterial({ color: 0xdfe0dc, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 }), lm = new THREE.Mesh(lg, paintMat); lm.receiveShadow = true; g.add(lm);
  // zebra crossings: 0.5 m bars across the aisle where a mapped footpath crosses it
  const zebra: number[] = [], cross = (p: P2, q: P2, a: P2, b: P2): P2 | null => { const d = (q[0] - p[0]) * (b[1] - a[1]) - (q[1] - p[1]) * (b[0] - a[0]); if (Math.abs(d) < 1e-9) return null; const t = ((a[0] - p[0]) * (b[1] - a[1]) - (a[1] - p[1]) * (b[0] - a[0])) / d, u = ((a[0] - p[0]) * (q[1] - p[1]) - (a[1] - p[1]) * (q[0] - p[0])) / d; return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t] : null; };
  const crossings: P2[] = [];
  for (const [p, q] of foot) for (const [a, b] of segs) { const x = cross(p, q, a, b); if (!x || crossings.some((c) => Math.hypot(c[0] - x[0], c[1] - x[1]) < 6)) continue; crossings.push(x);
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
    for (let o = -2.75; o <= 2.75; o += 1) { const v = (s: number, t: number) => { const e = x[0] + ux * s - uy * t, n = x[1] + uy * s + ux * t; return [e, ter.at(e, -n) + 0.05, -n]; }; zebra.push(...v(-1.5, o), ...v(1.5, o), ...v(1.5, o + 0.5), ...v(-1.5, o), ...v(1.5, o + 0.5), ...v(-1.5, o + 0.5)); }
  }
  if (zebra.length) { const zg = new THREE.BufferGeometry(); zg.setAttribute('position', new THREE.Float32BufferAttribute(zebra, 3)); zg.computeVertexNormals(); const zm = new THREE.Mesh(zg, paintMat); zm.receiveShadow = true; zm.name = 'crossings'; g.add(zm); }
  const parked = new ParkedCars(cars); g.add(parked.group);
  g.userData = { stalls: line.length / 36, cars: cars.length, crossings: crossings.length }; return { group: g, parked, cars, crossings };
}
