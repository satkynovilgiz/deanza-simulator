// Checks a landmark model (as exported by export.ts, loaded back from its GLB) against the building it replaces.
// Used by tools/landmarks/validate.ts (npm run models:check) and by tests/models.test.ts, which also feeds it broken models
// to prove each check fires. Every check is about something that has gone wrong, or could, in this pipeline:
//   structure    LOD0, LOD1 and collision nodes, the export version, LOD0 heavier than LOD1
//   alignment    root at the footprint centroid and floor height; the model's plan centred on the footprint
//   dimensions   plan extent within the mapped outline plus porches and eaves; height within the measured roof and parapet
//   orientation  model upright (y up) and its long axis along the footprint's long axis, not turned or mirrored
//   ground       walls reach the floor (not floating) and nothing digs below the lowest measured ground round the building
//   materials    only names the app can map to its shared materials; no textures, or no texture without an image
//   surfaces     no duplicated triangles (z-fighting) and few faces whose winding disagrees with their normals
//   colliders    collision boxes inside the drawn model and covering it in plan
import * as THREE from 'three';
import { centroid, type Building } from '../../src/world/data';

export const ALLOWED = ['stucco', 'tile', 'plain', 'glass', 'slats', 'concrete', 'panel', 'timber', 'metal', 'collision'];
export interface Issue { check: string; level: 'error' | 'warning'; text: string }
export interface Report { id: string; issues: Issue[]; stats: Record<string, number> }

const tris = (o: THREE.Object3D) => { let n = 0; o.traverse((c) => { const g = (c as THREE.Mesh).geometry; if (g) n += (g.index?.count ?? g.attributes.position.count) / 3; }); return Math.round(n); };
/** every triangle of a subtree in the root's space (the root is placed at the building, so this is building-local) */
function triangles(o: THREE.Object3D, root: THREE.Object3D, fn: (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, n: THREE.Vector3 | null) => void) {
  root.updateMatrixWorld(true); const inv = root.matrixWorld.clone().invert(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  o.traverse((x) => {
    const me = x as THREE.Mesh; if (!me.isMesh) return; const g = me.geometry, p = g.attributes.position, nr = g.attributes.normal, ix = g.index, m = inv.clone().multiply(me.matrixWorld), nm = new THREE.Matrix3().getNormalMatrix(m);
    const cnt = ix ? ix.count : p.count;
    for (let i = 0; i < cnt; i += 3) {
      const i0 = ix ? ix.getX(i) : i, i1 = ix ? ix.getX(i + 1) : i + 1, i2 = ix ? ix.getX(i + 2) : i + 2;
      a.fromBufferAttribute(p, i0).applyMatrix4(m); b.fromBufferAttribute(p, i1).applyMatrix4(m); c.fromBufferAttribute(p, i2).applyMatrix4(m);
      if (nr) n.fromBufferAttribute(nr, i0).add(new THREE.Vector3().fromBufferAttribute(nr, i1)).add(new THREE.Vector3().fromBufferAttribute(nr, i2)).applyMatrix3(nm);
      fn(a, b, c, nr ? n : null);
    }
  });
}
/** principal axis angle of a 2D point set (radians, modulo pi) and how elongated it is (0 round .. 1 a line) */
export function axis(pts: [number, number][]) {
  const n = pts.length, mx = pts.reduce((s, p) => s + p[0], 0) / n, my = pts.reduce((s, p) => s + p[1], 0) / n; let xx = 0, yy = 0, xy = 0;
  for (const [x, y] of pts) { xx += (x - mx) ** 2; yy += (y - my) ** 2; xy += (x - mx) * (y - my); }
  const t = (xx + yy) / 2, d = Math.sqrt(((xx - yy) / 2) ** 2 + xy * xy); return { angle: 0.5 * Math.atan2(2 * xy, xx - yy), elong: t > 0 ? d / t : 0 };
}
/** points spread over a polygon's edges, so a long wall counts more than a short one */
const edgeSamples = (poly: [number, number][], step = 1) => { const out: [number, number][] = []; for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.max(1, Math.round(L / step)); for (let j = 0; j < k; j++) out.push([a[0] + ((b[0] - a[0]) * j) / k, a[1] + ((b[1] - a[1]) * j) / k]); } return out; };

/** `root` is the model's root node (the one export.ts names after the landmark); `b` the building it stands for */
export function checkModel(root: THREE.Object3D, b: Building, o: { version?: number; reach?: number } = {}): Report {
  const issues: Issue[] = [], err = (check: string, text: string) => issues.push({ check, level: 'error', text }), warn = (check: string, text: string) => issues.push({ check, level: 'warning', text });
  const l0 = root.getObjectByName('LOD0'), l1 = root.getObjectByName('LOD1'), col = root.getObjectByName('collision'), stats: Record<string, number> = {};
  // structure
  if (!l0 || !l1 || !col) { err('structure', `missing node(s): ${[!l0 && 'LOD0', !l1 && 'LOD1', !col && 'collision'].filter(Boolean).join(', ')}`); return { id: b.id, issues, stats }; }
  stats.lod0 = tris(l0); stats.lod1 = tris(l1); stats.collision = tris(col);
  if (o.version !== undefined && root.userData.version !== o.version) err('structure', `export version ${root.userData.version}, code expects ${o.version}: run npm run models`);
  if (root.userData.id !== undefined && root.userData.id !== b.id) err('structure', `model is for ${root.userData.id}, not ${b.id}`);
  if (!(stats.lod1 > 0 && stats.lod0 > stats.lod1 * 1.5)) err('structure', `LOD0 (${stats.lod0}) should be well above LOD1 (${stats.lod1})`);
  if (!stats.collision) err('structure', 'collision mesh is empty');
  if (!root.userData.evidence) warn('structure', 'no evidence statement in the file');
  // alignment: the root sits at the footprint centroid and the floor
  const c = centroid(b.outline), off = Math.hypot(root.position.x - c[0], root.position.z + c[1]); stats.rootOffset = +off.toFixed(3);
  if (off > 0.05) err('alignment', `root is ${off.toFixed(2)} m from the footprint centroid`); if (Math.abs(root.position.y - b.floor) > 0.05) err('alignment', `root height ${root.position.y.toFixed(2)} m, floor is ${b.floor.toFixed(2)} m`);
  // gather LOD0 in building-local space
  const box = new THREE.Box3(), plan: [number, number][] = []; let near = 0, below = 0, flipped = 0, all = 0; const seen = new Map<string, number>(); let dup = 0;
  // walls go down to the lowest measured ground round the building (b.low, from lidar), plus footings; nothing should go further
  const deep = Math.min(-2.5, b.low - b.floor - 1);
  let upArea = 0; const key = (v: THREE.Vector3) => `${Math.round(v.x * 200)},${Math.round(v.y * 200)},${Math.round(v.z * 200)}`, e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), fn = new THREE.Vector3();
  triangles(l0, root, (a, bb, cc, n) => {
    box.expandByPoint(a).expandByPoint(bb).expandByPoint(cc); all++;
    for (const v of [a, bb, cc]) { if (Math.abs(v.y) < 0.15) near++; if (v.y < deep) below++; }
    e1.subVectors(bb, a); e2.subVectors(cc, a); fn.crossVectors(e1, e2); const ar = fn.length() / 2; if (ar < 1e-6) return;
    if (n && n.lengthSq() > 1e-8 && fn.dot(n) < 0) flipped++; if (fn.y / (2 * ar) > 0.7) upArea += ar;
    const cen = new THREE.Vector3().add(a).add(bb).add(cc).divideScalar(3); if (Math.abs(fn.y) / (2 * ar) < 0.3 && cen.y < 1.5) plan.push([cen.x + root.position.x, -(cen.z + root.position.z)]);
    const k = [key(a), key(bb), key(cc)].sort().join('|'); const s = seen.get(k) ?? 0; if (s) dup++; seen.set(k, s + 1);
  });
  stats.triangles = all; stats.duplicates = dup; stats.flipped = flipped;
  // dimensions, in world terms: plan extent against the outline, height against the measured roof and parapet
  const reach = o.reach ?? 6, xs = b.outline.map((p) => p[0]), ns = b.outline.map((p) => p[1]), ox = root.position.x, oz = root.position.z;
  const [minX, maxX, minN, maxN] = [box.min.x + ox, box.max.x + ox, -(box.max.z + oz), -(box.min.z + oz)];
  const over = Math.max(Math.min(...xs) - minX, maxX - Math.max(...xs), Math.min(...ns) - minN, maxN - Math.max(...ns)); stats.overhang = +over.toFixed(2);
  if (over > reach) err('dimensions', `model reaches ${over.toFixed(1)} m beyond the mapped outline (allowed ${reach} m for porches and eaves)`);
  const under = Math.max(maxX - minX < (Math.max(...xs) - Math.min(...xs)) * 0.8 ? 1 : 0, maxN - minN < (Math.max(...ns) - Math.min(...ns)) * 0.8 ? 1 : 0); if (under) err('dimensions', 'model covers less than 80 % of the mapped outline: scaled or cropped');
  const height = box.max.y, roof = b.top - b.floor, par = (b.parapet ?? b.top) - b.floor; stats.height = +height.toFixed(2);
  const units = Math.max(0, ...b.units.map((u) => u[4])); if (height > Math.max(roof, par) + units + 1.5) err('dimensions', `model is ${height.toFixed(1)} m tall; measured roof ${roof.toFixed(1)} m, parapet ${par.toFixed(1)} m, rooftop plant ${units.toFixed(1)} m`);
  if (height < roof * 0.85) err('dimensions', `model is ${height.toFixed(1)} m tall, below the measured roof (${roof.toFixed(1)} m)`);
  // orientation: upright, and the long axis of the walls near the ground follows the footprint's
  if (box.max.y - box.min.y < Math.min(box.max.x - box.min.x, box.max.z - box.min.z) * 0.05) err('orientation', 'model is flat in y: exported lying down?');
  // roofs cover a building's footprint, so an upright model has at least that much up-facing surface; one lying on its side has only a wall's worth
  const foot = Math.abs(b.outline.reduce((s, p, i) => { const q = b.outline[(i + 1) % b.outline.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2); stats.upCover = +(upArea / foot).toFixed(2);
  if (upArea < foot * 0.5) err('orientation', `up-facing surface is ${(stats.upCover * 100).toFixed(0)} % of the footprint: not upright`);
  // the exporter bakes everything into the root's frame; a rotated node is a turned or tipped model (a turn baked into the vertices of a
  // near-square footprint cannot be told from geometry alone, so for elongated footprints the wall axis is compared below as well)
  l0.updateMatrixWorld(true); const inv = root.matrixWorld.clone().invert(), q = new THREE.Quaternion();
  for (const x of [l0, l1, col, ...l0.children]) { new THREE.Matrix4().multiplyMatrices(inv, x.matrixWorld).decompose(new THREE.Vector3(), q, new THREE.Vector3()); const deg = (2 * Math.acos(Math.min(1, Math.abs(q.w))) * 180) / Math.PI; if (deg > 1) { err('orientation', `${x.name || 'a mesh'} is rotated ${deg.toFixed(0)}° from the building frame`); break; } }
  const fa = axis(edgeSamples(b.outline)), ma = plan.length > 20 ? axis(plan) : null;
  if (ma && fa.elong > 0.15 && ma.elong > 0.15) { let d = Math.abs(ma.angle - fa.angle) % Math.PI; d = Math.min(d, Math.PI - d); stats.axisDeg = +((d * 180) / Math.PI).toFixed(1); if (d > (20 * Math.PI) / 180) err('orientation', `walls run ${stats.axisDeg}° off the footprint's long axis`); }
  // ground: something stands on the floor; little goes deep below it (foundations and the step down to the plaza are fine)
  if (near < 12) err('ground', 'no geometry at floor level: the model floats'); if (below > 0) err('ground', `${below} vertices more than ${(-deep).toFixed(1)} m below the floor (lowest ground ${(b.low - b.floor).toFixed(1)} m)`);
  // materials
  const names = new Set<string>(); let noImage = 0, textures = 0;
  root.traverse((x) => { const me = x as THREE.Mesh; if (!me.isMesh) return; for (const m of [me.material].flat() as THREE.MeshStandardMaterial[]) { names.add(m.name); for (const t of [m.map, m.normalMap, m.roughnessMap, m.aoMap].filter(Boolean) as THREE.Texture[]) { textures++; if (!t.image) noImage++; } } });
  for (const n of names) if (!ALLOWED.includes(n)) err('materials', `material "${n || '(unnamed)'}" has no shared app material`);
  if (noImage) err('materials', `${noImage} texture(s) without an image`); else if (textures) warn('materials', `${textures} embedded texture(s): models are meant to use the app's materials`);
  // surfaces
  if (dup > all * 0.002) err('surfaces', `${dup} duplicated triangles (z-fighting)`); else if (dup) warn('surfaces', `${dup} duplicated triangle(s)`);
  if (flipped > all * 0.02) err('surfaces', `${flipped} of ${all} faces wound against their normals (inside out)`);
  // colliders: inside the drawn model and covering its walls in plan
  const cb = new THREE.Box3(); triangles(col, root, (a, bb, cc) => { cb.expandByPoint(a).expandByPoint(bb).expandByPoint(cc); });
  if (!cb.isEmpty()) {
    const out = Math.max(box.min.x - cb.min.x, cb.max.x - box.max.x, box.min.z - cb.min.z, cb.max.z - box.max.z, cb.max.y - box.max.y); stats.colliderOut = +out.toFixed(2);
    if (out > 0.6) err('colliders', `collision reaches ${out.toFixed(2)} m outside the drawn model`);
    const cover = ((cb.max.x - cb.min.x) * (cb.max.z - cb.min.z)) / Math.max(1e-6, (box.max.x - box.min.x) * (box.max.z - box.min.z)); stats.colliderCover = +cover.toFixed(2);
    if (cover < 0.6) err('colliders', `collision covers ${(cover * 100).toFixed(0)} % of the model's plan`);
  }
  return { id: b.id, issues, stats };
}
