import * as THREE from 'three';
import type { P2 } from './data';

/**
 * Original, unbranded parked vehicles: six generic types with typical US dimensions (metres), no logos and no number plates.
 * Each type is a side profile extruded across its width (body), plus a darker part with glass, tyres, bumpers and lamps.
 * LOD0 has wheels, wheel arches, glass and lamps; LOD1 is the body and a cabin block only. Vehicles face +X.
 * Parked cars are decoration: they never say anything about how full a real lot is.
 */
export type VehicleType = 'compact' | 'sedan' | 'suv' | 'pickup' | 'minivan' | 'ev';
interface Spec { L: number; W: number; H: number; body: P2[]; cabin: P2[]; wheel: number; axle: [number, number]; bed?: [number, number] }
// profiles run from the rear bumper (−L/2) to the front (+L/2), heights from the ground
export const VEHICLE_SPECS: Record<VehicleType, Spec> = {
  compact: { L: 4.1, W: 1.75, H: 1.45, wheel: 0.31, axle: [-1.3, 1.3], body: [[-2.05, 0.3], [2.0, 0.3], [2.05, 0.62], [1.75, 0.82], [0.85, 0.9], [-1.95, 0.92], [-2.05, 0.82]], cabin: [[-1.85, 0.88], [0.85, 0.88], [0.2, 1.42], [-1.45, 1.45], [-1.9, 1.2]] },
  sedan: { L: 4.85, W: 1.84, H: 1.45, wheel: 0.33, axle: [-1.42, 1.42], body: [[-2.42, 0.3], [2.36, 0.3], [2.42, 0.62], [2.12, 0.84], [1.05, 0.93], [-1.85, 0.97], [-2.42, 0.9]], cabin: [[-1.8, 0.92], [1.05, 0.9], [0.32, 1.42], [-1.15, 1.45], [-1.75, 1.05]] },
  suv: { L: 4.75, W: 1.94, H: 1.75, wheel: 0.37, axle: [-1.4, 1.4], body: [[-2.37, 0.36], [2.3, 0.36], [2.37, 0.75], [2.15, 1.02], [1.25, 1.08], [-2.3, 1.1], [-2.37, 1.0]], cabin: [[-2.3, 1.05], [1.25, 1.05], [0.62, 1.72], [-2.2, 1.75]] },
  pickup: { L: 5.6, W: 2.0, H: 1.9, wheel: 0.4, axle: [-1.85, 1.75], bed: [-2.8, -0.75], body: [[-2.8, 0.42], [2.75, 0.42], [2.8, 0.85], [2.6, 1.12], [1.4, 1.18], [-2.8, 1.2]], cabin: [[-0.75, 1.15], [1.4, 1.15], [0.85, 1.88], [-0.7, 1.9]] },
  minivan: { L: 5.15, W: 1.99, H: 1.78, wheel: 0.35, axle: [-1.55, 1.5], body: [[-2.57, 0.34], [2.5, 0.34], [2.57, 0.72], [2.3, 0.98], [1.6, 1.05], [-2.5, 1.08], [-2.57, 0.98]], cabin: [[-2.45, 1.02], [1.6, 1.0], [0.7, 1.72], [-2.3, 1.78]] },
  ev: { L: 4.7, W: 1.92, H: 1.55, wheel: 0.35, axle: [-1.45, 1.45], body: [[-2.35, 0.32], [2.3, 0.32], [2.35, 0.58], [2.12, 0.78], [1.2, 0.9], [-2.2, 0.98], [-2.35, 0.9]], cabin: [[-2.15, 0.94], [1.2, 0.88], [0.25, 1.5], [-1.35, 1.55], [-2.1, 1.12]] },
};
export const VEHICLE_TYPES = Object.keys(VEHICLE_SPECS) as VehicleType[];
/** neutral colours, weighted the way California car parks look: mostly white, silver, grey and black */
export const PAINT = [0xe9eaea, 0xe2e3e3, 0xd6d8d9, 0xb9bdc1, 0x9ea3a8, 0x7c8186, 0x55595e, 0x2a2d31, 0x1f2124, 0x2b3a50, 0x5d2a2c, 0xb4ad9c];

class Geo {
  p: number[] = []; c: number[] = [];
  /** a closed side profile (x along the car, y up) extruded between z = −w and z = +w; `top` narrows the upper vertices to w1 */
  prism(prof: P2[], w: number, col: number, w1 = w, from = -Infinity) {
    const C = new THREE.Color(col), wz = (q: P2) => (q[1] > from ? w1 : w), tri = THREE.ShapeUtils.triangulateShape(prof.map((q) => new THREE.Vector2(...q)), []), ccw = THREE.ShapeUtils.area(prof.map((q) => new THREE.Vector2(...q))) > 0;
    const put = (x: number, y: number, z: number) => { this.p.push(x, y, z); this.c.push(C.r, C.g, C.b); };
    for (const t of tri) { const o = ccw ? t : [t[0], t[2], t[1]]; for (const i of o) put(prof[i][0], prof[i][1], wz(prof[i])); for (const i of [...o].reverse()) put(prof[i][0], prof[i][1], -wz(prof[i])); }
    prof.forEach((a, i) => { const b = prof[(i + 1) % prof.length], s = ccw ? 1 : -1; const A: [number, number, number] = [a[0], a[1], wz(a) * s], B: [number, number, number] = [b[0], b[1], wz(b) * s], Cc: [number, number, number] = [b[0], b[1], -wz(b) * s], D: [number, number, number] = [a[0], a[1], -wz(a) * s]; for (const v of [A, D, Cc, A, Cc, B]) put(...v); });
  }
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, col: number) { this.prism([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], (z1 - z0) / 2, col); const n = this.p.length; for (let i = n - 108; i < n; i += 3) this.p[i + 2] += (z0 + z1) / 2; }
  geo() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3)); g.computeVertexNormals(); g.computeBoundingSphere(); return g; }
}

/** body (painted per instance) and detail (glass, tyres, trim, lamps; vertex colours) for one type at one level of detail */
export function vehicleGeometry(t: VehicleType, lod: 0 | 1) {
  const s = VEHICLE_SPECS[t], w = s.W / 2, body = new Geo(), det = new Geo();
  if (s.bed) { // pickup: cab and bonnet in front, an open bed behind with low sides
    const bed = s.bed; body.prism([[bed[1], 0.42], [s.L / 2 - 0.05, 0.42], [s.L / 2, 0.85], [s.L / 2 - 0.2, 1.12], [1.4, 1.18], [bed[1], 1.2]], w, 0xffffff);
    body.box(bed[0], bed[1], 0.42, 0.75, -w, w, 0xffffff); body.box(bed[0], bed[1], 0.75, 1.2, -w, -w + 0.08, 0xffffff); body.box(bed[0], bed[1], 0.75, 1.2, w - 0.08, w, 0xffffff); body.box(bed[0], bed[0] + 0.08, 0.75, 1.2, -w, w, 0xffffff);
  } else body.prism(s.body, w, 0xffffff);
  // cabin: painted pillars and roof, narrower than the body (tumblehome)
  body.prism(s.cabin.map(([x, y]): P2 => [x, y + 0.01]), w - 0.02, 0xffffff, w - 0.2, s.cabin[0][1] + 0.08);
  // glass sits just outside the cabin on both sides and front/rear
  det.prism(s.cabin.map(([x, y]): P2 => [x + (x > 0 ? -0.06 : 0.06), y + (y > s.cabin[0][1] + 0.05 ? -0.06 : 0.12)]), w + 0.004, 0x10161b, w - 0.17, s.cabin[0][1] + 0.12);
  if (lod === 0) {
    for (const x of s.axle) for (const z of [-1, 1]) { // tyre with a lighter hub
      const ring = (r: number): P2[] => Array.from({ length: 12 }, (_, i) => [x + r * Math.cos((i / 12) * 6.283), s.wheel + r * Math.sin((i / 12) * 6.283)]);
      const g = new Geo(); g.prism(ring(s.wheel), 0.11, 0x161616); g.prism(ring(s.wheel * 0.55), 0.115, 0x8b8f93); for (let i = 0; i < g.p.length; i += 3) g.p[i + 2] += z * (w - 0.12); det.p.push(...g.p); det.c.push(...g.c);
    }
    const f = s.L / 2, r = -s.L / 2, ly = s.body[2][1] - 0.05;
    det.box(f - 0.04, f + 0.01, ly - 0.1, ly + 0.04, -w + 0.12, -w + 0.45, 0xe8e8e0); det.box(f - 0.04, f + 0.01, ly - 0.1, ly + 0.04, w - 0.45, w - 0.12, 0xe8e8e0); // headlamps
    det.box(r - 0.01, r + 0.04, ly - 0.05, ly + 0.08, -w + 0.1, -w + 0.4, 0x7a1414); det.box(r - 0.01, r + 0.04, ly - 0.05, ly + 0.08, w - 0.4, w - 0.1, 0x7a1414); // tail lamps
    det.box(f - 0.06, f + 0.03, 0.28, 0.46, -w + 0.05, w - 0.05, 0x2b2c2e); det.box(r - 0.03, r + 0.06, 0.28, 0.46, -w + 0.05, w - 0.05, 0x2b2c2e); // bumpers
    if (t !== 'ev') det.box(f - 0.02, f + 0.02, 0.5, ly - 0.12, -w * 0.45, w * 0.45, 0x2f3134); // grille; the EV has a closed front
  } else for (const x of s.axle) det.box(x - s.wheel, x + s.wheel, 0.02, s.wheel * 1.6, -w + 0.02, w - 0.02, 0x161616); // wheels as one dark band from afar
  return { body: body.geo(), detail: det.geo() };
}

/** distance at which parked cars switch from LOD0 to LOD1 */
export const VEHICLE_LOD = 90;
export interface Parked { type: VehicleType; x: number; y: number; z: number; yaw: number; paint: number }

/** Instanced parked cars: one InstancedMesh per type, part and level of detail, re-sorted when the camera has moved 15 m. Shared materials. */
export class ParkedCars {
  group = new THREE.Group(); private m: Record<string, THREE.InstancedMesh> = {}; private last = new THREE.Vector3(1e9, 0, 0);
  constructor(public cars: Parked[]) {
    const paint = new THREE.MeshStandardMaterial({ name: 'car-paint', roughness: 0.32, metalness: 0.3, envMapIntensity: 0.9 }), detail = new THREE.MeshStandardMaterial({ name: 'car-detail', vertexColors: true, roughness: 0.3, metalness: 0.1 });
    for (const t of VEHICLE_TYPES) { const n = cars.filter((c) => c.type === t).length; if (!n) continue; for (const lod of [0, 1] as const) { const g = vehicleGeometry(t, lod); for (const [k, geo, mat] of [['body', g.body, paint], ['detail', g.detail, detail]] as const) { const im = new THREE.InstancedMesh(geo, mat, n); im.count = 0; im.castShadow = k === 'body'; im.receiveShadow = true; im.frustumCulled = false; if (k === 'body') im.setColorAt(0, new THREE.Color()); this.m[`${t}|${lod}|${k}`] = im; this.group.add(im); } } }
    this.group.name = 'vehicles';
  }
  update(cam: THREE.Vector3, force = false) {
    if (!force && this.last.distanceToSquared(cam) < 225) return false; this.last.copy(cam);
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), P = new THREE.Vector3(), S = new THREE.Vector3(1, 1, 1), C = new THREE.Color(), n: Record<string, number> = {};
    for (const c of this.cars) {
      const lod = Math.hypot(c.x - cam.x, c.z - cam.z, (c.y - cam.y) * 0.5) < VEHICLE_LOD ? 0 : 1; M.compose(P.set(c.x, c.y, c.z), Q.setFromAxisAngle(Y, c.yaw), S);
      for (const k of ['body', 'detail']) { const key = `${c.type}|${lod}|${k}`, im = this.m[key], i = (n[key] = (n[key] ?? -1) + 1); im.setMatrixAt(i, M); if (k === 'body') im.setColorAt(i, C.setHex(c.paint)); }
    }
    for (const [k, im] of Object.entries(this.m)) { im.count = (n[k] ?? -1) + 1; im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; }
    return true;
  }
}
