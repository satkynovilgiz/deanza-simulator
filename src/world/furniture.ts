import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { pointInPoly, rng, type Manifest, type P2 } from './data';
import type { Collider } from './buildings';
import { Frame, type Mesher } from './mesher';
import type { Terrain } from './terrain';

/**
 * Estimated street furniture that OpenStreetMap does not map: recycling bins beside mapped waste baskets, and bike racks near building entrances.
 * The positions are plausible, not surveyed: everything placed here is listed with `estimated: true`. Sizes are typical US campus furniture (metres).
 * Every piece stands on the terrain, has a collider, and keeps clear of mapped path centrelines (PATH_CLEAR) and 3 m clear of doors.
 */
/** metres from a mapped path centreline: a bin beside an existing bin may sit at the path edge; a rack with bikes sticking out needs more */
export const PATH_CLEAR = { recycling: 1.2, bike_rack: 1.8 };
export const FURNITURE = {
  recyclingBin: { w: 0.6, d: 0.6, h: 0.98 },
  bikeRack: { len: 4.2, hoop: 0.86, gap: 0.8 }, // inverted-U hoops, 80 cm apart: one bike each side of each hoop
  bicycle: { len: 1.75, h: 1.05, wheel: 0.34 },
};
export interface Placed { kind: 'recycling' | 'bike_rack'; e: number; n: number; yaw: number; estimated: true }

const segDist = (p: P2, a: P2, b: P2) => { const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(a[0] + dx * t - p[0], a[1] + dy * t - p[1]); };

/** where the estimated pieces go: pure, so tests can check clearances without WebGL */
export function placeFurniture(m: Manifest, doors: { id: string; pos: P2 }[]): Placed[] {
  const out: Placed[] = [], solid = m.buildings.filter((b) => b.style !== 'canopy'), N = m.nav.nodes;
  const edges = m.nav.edges.map((e) => [N[e[0]], N[e[1]]] as [P2, P2]);
  const near = (p: P2, r: number) => edges.filter(([a, b]) => Math.min(Math.hypot(a[0] - p[0], a[1] - p[1]), Math.hypot(b[0] - p[0], b[1] - p[1])) < r + 60);
  const clear = (p: P2, half: number, yaw: number, path = 1.8, beside?: P2) => {
    const c = Math.cos(yaw), s = Math.sin(yaw), pts: P2[] = [-1, 0, 1].map((k) => [p[0] + c * half * k, p[1] + s * half * k]);
    if (!pointInPoly(p[0], p[1], m.campus) || pts.some((q) => solid.some((b) => pointInPoly(q[0], q[1], b.outline)))) return false;
    const es = near(p, half); if (pts.some((q) => es.some(([a, b]) => segDist(q, a, b) < path))) return false;
    if (doors.some((d) => pts.some((q) => Math.hypot(d.pos[0] - q[0], d.pos[1] - q[1]) < 3))) return false;
    return !out.some((o) => Math.hypot(o.e - p[0], o.n - p[1]) < half + 1.5) && !m.props.some((q) => !(beside && q[1] === beside[0] && q[2] === beside[1]) && Math.hypot(q[1] - p[0], q[2] - p[1]) < half + 0.8);
  };
  // recycling: a blue-lidded bin 0.75 m from each mapped waste basket, on whichever side is clear
  for (const [k, e, n] of m.props) if (k === 'waste_basket') for (const a of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) { const p: P2 = [e + Math.cos(a) * 0.75, n + Math.sin(a) * 0.75]; if (clear(p, 0.3, a, PATH_CLEAR.recycling, [e, n])) { out.push({ kind: 'recycling', e: p[0], n: p[1], yaw: a, estimated: true }); break; } }
  // bike racks: at most one per building, 5-7 m out from its first mapped entrance, parallel to the facade, on whichever side is clear
  const seen = new Set<string>();
  for (const d of doors) {
    if (seen.has(d.id)) continue; const b = m.buildings.find((x) => x.id === d.id); if (!b || b.style === 'canopy') continue;
    const cx = b.outline.reduce((s, q) => s + q[0], 0) / b.outline.length, cy = b.outline.reduce((s, q) => s + q[1], 0) / b.outline.length, L = Math.hypot(d.pos[0] - cx, d.pos[1] - cy) || 1, ox = (d.pos[0] - cx) / L, oy = (d.pos[1] - cy) / L, yaw = Math.atan2(ox, -oy);
    for (const [out_, side] of [[5, 6], [5, -6], [7, 7], [7, -7]]) { const p: P2 = [d.pos[0] + ox * out_ - oy * side, d.pos[1] + oy * out_ + ox * side]; if (clear(p, FURNITURE.bikeRack.len / 2 + 0.5, yaw, PATH_CLEAR.bike_rack)) { out.push({ kind: 'bike_rack', e: p[0], n: p[1], yaw, estimated: true }); seen.add(d.id); break; } }
  }
  return out;
}

/** a plain unbranded bicycle along +X: two wheels, diamond frame, bar and saddle; ~200 triangles */
function bicycleGeometry() {
  const { wheel: r } = FURNITURE.bicycle, parts: THREE.BufferGeometry[] = [];
  for (const x of [-0.52, 0.52]) parts.push(new THREE.TorusGeometry(r, 0.022, 4, 16).translate(x, r, 0));
  const bar = (a: THREE.Vector3, b: THREE.Vector3, t = 0.018) => { const g = new THREE.CylinderGeometry(t, t, a.distanceTo(b), 5); g.translate(0, a.distanceTo(b) / 2, 0); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize())); g.translate(a.x, a.y, a.z); parts.push(g); };
  const V = (x: number, y: number) => new THREE.Vector3(x, y, 0), rear = V(-0.52, r), front = V(0.52, r), crank = V(-0.05, r - 0.02), seat = V(-0.2, 0.82), head = V(0.36, 0.86);
  bar(rear, crank); bar(rear, seat); bar(crank, seat); bar(crank, head, 0.024); bar(seat, head); bar(head, front); bar(head, V(0.33, 1.0)); bar(seat, V(-0.22, 0.92));
  parts.push(new THREE.BoxGeometry(0.06, 0.04, 0.52).translate(0.33, 1.0, 0), new THREE.BoxGeometry(0.24, 0.05, 0.1).translate(-0.24, 0.94, 0));
  const g = mergeGeometries(parts.map((p) => p.toNonIndexed()))!; g.computeVertexNormals(); return g;
}

export const BICYCLE_COLOURS = [0x1d1f22, 0x2b4a6b, 0x8a1f24, 0xb8bcc0, 0x3c5a3a, 0xd8d6cf];

/** builds the estimated furniture into the shared mesher (bins, racks) plus one instanced mesh of parked bicycles */
export function buildFurniture(m: Manifest, ter: Terrain, M: Mesher, col: Collider[], doors: { id: string; pos: P2 }[]) {
  const placed = placeFurniture(m, doors), r = rng(77), bikes: THREE.Matrix4[] = [], Q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0);
  for (const p of placed) {
    const z = Math.min(...[-0.5, 0, 0.5].map((k) => ter.at(p.e + Math.cos(p.yaw) * k, -(p.n + Math.sin(p.yaw) * k)))), f = new Frame(M, [p.e, p.n], Math.cos(p.yaw), Math.sin(p.yaw)); // base sits at the lowest corner and is sunk 10 cm: nothing floats on a slope
    if (p.kind === 'recycling') {
      const { w, d, h } = FURNITURE.recyclingBin; f.box('concrete', -w / 2, w / 2, -d / 2, d / 2, z - 0.1, z + h - 0.14, 0xd9cfbd); f.box('plain', -w / 2 - 0.01, w / 2 + 0.01, -d / 2 - 0.01, d / 2 + 0.01, z + h - 0.14, z + h, 0x2f5f8f);
      col.push({ t: 'box', x: p.e, y: z + h / 2, z: -p.n, hx: w / 2, hy: h / 2, hz: d / 2, yaw: p.yaw }); continue;
    }
    const { len, hoop, gap } = FURNITURE.bikeRack, n = Math.round(len / gap);
    for (let i = 0; i < n; i++) { const x = -len / 2 + gap * (i + 0.5); f.box('metal', x - 0.025, x + 0.025, -0.38, -0.33, z - 0.1, z + hoop, 0x3b3d40); f.box('metal', x - 0.025, x + 0.025, 0.33, 0.38, z - 0.1, z + hoop, 0x3b3d40); f.box('metal', x - 0.025, x + 0.025, -0.38, 0.38, z + hoop - 0.05, z + hoop, 0x3b3d40); }
    col.push({ t: 'box', x: p.e, y: z + hoop / 2, z: -p.n, hx: len / 2, hy: hoop / 2, hz: 0.4, yaw: p.yaw });
    // parked bicycles: some hoops used, bikes perpendicular to the rack, front wheel through the hoop
    for (let i = 0; i < n; i++) if (r() < 0.45) { const x = -len / 2 + gap * (i + 0.5) + 0.12, w = f.w(x, 0, z), side = r() < 0.5 ? 0 : Math.PI;
      bikes.push(new THREE.Matrix4().compose(new THREE.Vector3(w[0], z, w[2]), Q.setFromAxisAngle(Y, p.yaw + Math.PI / 2 + side + (r() - 0.5) * 0.12), new THREE.Vector3(1, 1, 1))); }
  }
  const im = new THREE.InstancedMesh(bicycleGeometry(), new THREE.MeshStandardMaterial({ name: 'bicycle', roughness: 0.45, metalness: 0.4 }), Math.max(1, bikes.length));
  bikes.forEach((x, i) => { im.setMatrixAt(i, x); im.setColorAt(i, new THREE.Color(BICYCLE_COLOURS[Math.floor(r() * BICYCLE_COLOURS.length)])); }); im.count = bikes.length; im.castShadow = true; im.receiveShadow = true; im.name = 'bicycles';
  return { placed, bicycles: im };
}
