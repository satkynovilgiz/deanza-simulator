import * as THREE from 'three';
import type { Manifest, P2 } from './data';
import type { Terrain } from './terrain';

const NEAR = 1800, FAR = 7600; // metres from the origin to the edge of each tile
/** Shared with the campus ground shader, which fades to the aerial image outside the campus boundary. */
export const around = { map: { value: null as THREE.Texture | null }, on: { value: 0 } };
export interface Surroundings { group: THREE.Group; far: THREE.Object3D; trees: Int16Array; houses: THREE.Group; update(cam: THREE.Vector3): void }

async function get(u: string) { const r = await fetch(u); if (!r.ok) throw new Error(`Could not load ${u}`); return r; }
const image = async (u: string, aniso: number) => { const t = await new THREE.TextureLoader().loadAsync(u); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso; return t; };

/** A draped height tile with a rectangular hole for the more detailed model inside it. */
function tile(h: Int16Array, half: number, step: number, hole: { w: number; e: number; n: number; s: number }, edge: (x: number, z: number) => number, mat: THREE.Material, skirt: number) {
  const n = (2 * half) / step + 1; if (h.length !== n * n) throw new Error('Surroundings: unexpected terrain size');
  const pos = new Float32Array((n * n + 4 * n) * 3), nor = new Float32Array(pos.length), uv = new Float32Array((n * n + 4 * n) * 2), ix: number[] = [], H = (c: number, r: number) => h[Math.min(n - 1, Math.max(0, r)) * n + Math.min(n - 1, Math.max(0, c))] / 10, v = new THREE.Vector3();
  const put = (i: number, c: number, r: number, dy: number) => {
    const x = -half + c * step, z = -half + r * step, rim = (x === hole.w || x === hole.e) && z >= hole.n && z <= hole.s || (z === hole.n || z === hole.s) && x >= hole.w && x <= hole.e;
    pos.set([x, (rim ? edge(x, z) : H(c, r)) + dy, z], i * 3); v.set(H(c - 1, r) - H(c + 1, r), 2 * step, H(c, r - 1) - H(c, r + 1)).normalize(); nor.set([v.x, v.y, v.z], i * 3); uv.set([c / (n - 1), 1 - r / (n - 1)], i * 2);
  };
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) put(r * n + c, c, r, 0);
  for (let r = 0; r < n - 1; r++) for (let c = 0; c < n - 1; c++) { const x = -half + (c + 0.5) * step, z = -half + (r + 0.5) * step; if (x > hole.w && x < hole.e && z > hole.n && z < hole.s) continue; const i = r * n + c; ix.push(i, i + n, i + 1, i + 1, i + n, i + n + 1); }
  let k = n * n; const side = (f: (i: number) => [number, number], flip: boolean) => { const s = k; for (let i = 0; i < n; i++) { const [c, r] = f(i); put(k++, c, r, -skirt); if (i) { const [c0, r0] = f(i - 1), a = r0 * n + c0, b = r * n + c, p = s + i - 1, q = s + i; if (flip) ix.push(a, b, p, b, q, p); else ix.push(a, p, b, b, p, q); } } };
  if (skirt) { side((i) => [i, 0], true); side((i) => [i, n - 1], false); side((i) => [0, i], false); side((i) => [n - 1, i], true); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(ix);
  const m = new THREE.Mesh(g, mat); m.matrixAutoUpdate = false; m.frustumCulled = false; return m;
}

/** drops the corners that matter least (smallest triangle with their neighbours) until each would change the area by more than `tol` m² */
function simplify(o: P2[], tol: number): P2[] {
  const p = [...o], ar = (i: number) => { const a = p[(i + p.length - 1) % p.length], b = p[i], c = p[(i + 1) % p.length]; return Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2; };
  while (p.length > 4) { let k = -1, best = tol; for (let i = 0; i < p.length; i++) { const v = ar(i); if (v < best) { best = v; k = i; } } if (k < 0) break; p.splice(k, 1); }
  return p;
}
/** The aerial photo carries the haze of the day it was flown: lift its black point and saturation slightly so the neighbourhood matches the clearer campus
 *  materials at the boundary. The scene fog then adds distance haze consistently for both. */
export const AERIAL_GRADE = { black: 0.035, gain: 1.07, sat: 1.1 };
function dehaze<T extends THREE.Material>(m: T) {
  m.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
    { vec3 c = max(diffuseColor.rgb - ${AERIAL_GRADE.black}, 0.) * ${AERIAL_GRADE.gain.toFixed(3)}; float l = dot(c, vec3(.2126, .7152, .0722)); diffuseColor.rgb = max(mix(vec3(l), c, ${AERIAL_GRADE.sat.toFixed(3)}), 0.); }`); };
  m.customProgramCacheKey = () => 'dehaze'; return m;
}
/** Simple massing for mapped neighbourhood footprints. Positions are mapped; most heights and every roof shape are assumed.
 *  `far` builds a lighter version for distant views: corners that change the area by under 4 m² are dropped and roofs are flat. */
function houses(rows: [number, number, number, number[]][], map: THREE.Texture, far = false) {
  const cells = new Map<string, { p: number[]; n: number[]; u: number[]; c: number[]; wall: number[]; roof: number[] }>(), wallC = new THREE.Color(), V2 = (l: P2[]) => l.map((q) => new THREE.Vector2(...q));
  const TINT = [0xe6ddcd, 0xd9cfbf, 0xefe8db, 0xcfc8bd, 0xe3d3bd];
  rows.forEach(([g, h, , flat], k) => {
    const o: P2[] = []; for (let i = 0; i < flat.length; i += 2) o.push([flat[i] / 10, flat[i + 1] / 10]); if (THREE.ShapeUtils.area(V2(o)) < 0) o.reverse(); if (far) { const s = simplify(o, 4); o.length = 0; o.push(...s); }
    const cx = o.reduce((a, q) => a + q[0], 0) / o.length, cy = o.reduce((a, q) => a + q[1], 0) / o.length, key = `${Math.floor(cx / 900)},${Math.floor(cy / 900)}`; let b = cells.get(key); if (!b) cells.set(key, (b = { p: [], n: [], u: [], c: [], wall: [], roof: [] }));
    const y0 = g / 10 - 1.5, top = (g + h) / 10, area = Math.abs(THREE.ShapeUtils.area(V2(o))), house = !far && area < 420 && h < 60, eave = house ? top - 1.5 : top; wallC.set(TINT[k % TINT.length]);
    const vert = (x: number, y: number, z: number, nx: number, ny: number, nz: number) => { b.p.push(x, y, z); b.n.push(nx, ny, nz); b.u.push((x + NEAR) / (2 * NEAR), (NEAR - z) / (2 * NEAR)); b.c.push(wallC.r, wallC.g, wallC.b); return b.p.length / 3 - 1; };
    const inner = o.map((q): P2 => [cx + (q[0] - cx) * 0.42, cy + (q[1] - cy) * 0.42]);
    o.forEach((a, i) => {
      const j = (i + 1) % o.length, c = o[j], L = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1, nx = (c[1] - a[1]) / L, nz = (c[0] - a[0]) / L, s = vert(a[0], y0, -a[1], nx, 0, nz); vert(c[0], y0, -c[1], nx, 0, nz); vert(c[0], eave, -c[1], nx, 0, nz); vert(a[0], eave, -a[1], nx, 0, nz); b.wall.push(s, s + 1, s + 2, s, s + 2, s + 3);
      if (house) { const d = 0.85, A = inner[i], C = inner[j], t = vert(a[0], eave, -a[1], nx * 0.4, d, nz * 0.4); vert(c[0], eave, -c[1], nx * 0.4, d, nz * 0.4); vert(C[0], top, -C[1], nx * 0.4, d, nz * 0.4); vert(A[0], top, -A[1], nx * 0.4, d, nz * 0.4); b.roof.push(t, t + 1, t + 2, t, t + 2, t + 3); }
    });
    const cap = house ? inner : o, s = b.p.length / 3; cap.forEach((q) => vert(q[0], top, -q[1], 0, 1, 0)); for (const t of THREE.ShapeUtils.triangulateShape(V2(cap), [])) b.roof.push(s + t[0], s + t[1], s + t[2]);
  });
  const group = new THREE.Group(), walls = new THREE.MeshLambertMaterial({ vertexColors: true }), roofs = new THREE.MeshLambertMaterial({ map });
  for (const b of cells.values()) { const g = new THREE.BufferGeometry(); for (const [n, d, k] of [['position', b.p, 3], ['normal', b.n, 3], ['uv', b.u, 2], ['color', b.c, 3]] as const) g.setAttribute(n, new THREE.Float32BufferAttribute(d, k)); g.setIndex([...b.wall, ...b.roof]); g.addGroup(0, b.wall.length, 0); g.addGroup(b.wall.length, b.roof.length, 1); const m = new THREE.Mesh(g, [walls, roofs]); m.matrixAutoUpdate = false; g.computeBoundingSphere(); group.add(m); }
  return group;
}

/** Terrain, imagery, buildings and tree positions beyond the modelled campus, all from public data (see docs/sources.md). */
export async function loadSurroundings(base: string, m: Manifest, ter: Terrain, aniso: number): Promise<Surroundings> {
  const u = `${base}context/`, [near, far, hn, hf, b, t] = await Promise.all([image(`${u}near.webp`, aniso), image(`${u}far.webp`, aniso), get(`${u}near.bin`).then((r) => r.arrayBuffer()), get(`${u}far.bin`).then((r) => r.arrayBuffer()), get(`${u}buildings.json`).then((r) => r.json()), get(`${u}trees.bin`).then((r) => r.arrayBuffer())]);
  const w = m.window, group = new THREE.Group(), H = new Int16Array(hn), n = (2 * NEAR) / 10 + 1;
  const nearMesh = tile(H, NEAR, 10, { w: w.w, e: w.e, n: -w.n, s: -w.s }, (x, z) => ter.at(x, z) - 0.02, dehaze(new THREE.MeshLambertMaterial({ map: near })), 60), farMesh = tile(new Int16Array(hf), FAR, 100, { w: -NEAR, e: NEAR, n: -NEAR, s: NEAR }, (x, z) => H[Math.round((z + NEAR) / 10) * n + Math.round((x + NEAR) / 10)] / 10, dehaze(new THREE.MeshLambertMaterial({ map: far })), 0);
  const full = houses(b.rows, near), light = houses(b.rows, near, true), hs = new THREE.Group(); hs.add(full, light); group.add(nearMesh, farMesh, hs); around.map.value = near; around.on.value = 1;
  // trees: x, n, height, conifer flag in decimetres -> add ground height from the tile
  const raw = new Int16Array(t), out = new Int16Array((raw.length / 4) * 5); for (let i = 0, j = 0; i < raw.length; i += 4, j += 5) { const c = Math.round((raw[i] / 10 + NEAR) / 10), r = Math.round((NEAR - raw[i + 1] / 10) / 10); out.set([raw[i], -raw[i + 1], H[r * n + c], raw[i + 2], raw[i + 3]], j); }
  // the light houses take over a cell once the camera is far from it (both versions share cells, built in the same order)
  const pairs = full.children.map((m, i) => [m, light.children[i]] as const);
  // 80 m of hysteresis so a cell on the boundary does not flick between versions while the camera drifts
  const update = (cam: THREE.Vector3) => { for (const [a, b] of pairs) { const s = (a as THREE.Mesh).geometry.boundingSphere!, d = cam.distanceTo(s.center) - s.radius, far = b.visible ? d > 620 : d > 700; a.visible = !far; b.visible = far; } };
  return { group, far: farMesh, trees: out, houses: hs, update };
}
