import * as THREE from 'three';
import { pointInPoly, type Manifest, type P2 } from './data';
import { wettable, type Tex } from './materials';

/** Streets outside the campus, drawn as asphalt ribbons over the aerial photo so they hold up at eye level.
 *  Centrelines are mapped (OpenStreetMap). Widths are the data's road-class defaults (15, 13, 11, 9 m), not surveyed.
 *  The concrete gutter, double yellow centre line and dashed lane lines are illustrative: lane counts and markings are not in the data.
 *  The freeway is left as the aerial photo: its class width (15 m) is far narrower than the real road. */
export const STREET_MIN_WIDTH = 9;
const STEP = 2, LIFT = 0.07, MARGIN = 3, JOIN = 0.6;

export interface StreetGeometry { pos: Float32Array; rd: Float32Array; jd: Float32Array; index: Uint32Array; roads: number; length: number }
interface Ground { at(x: number, z: number): number }

/** points where two different roads meet: shared vertices, and one road's end lying on another road */
export function junctions(m: Manifest): P2[] {
  const seen = new Map<string, Set<number>>(), out: P2[] = [], key = (p: P2) => `${Math.round(p[0] / JOIN)},${Math.round(p[1] / JOIN)}`;
  m.roads.forEach((r, i) => { for (const p of r[2]) { const k = key(p), s = seen.get(k) ?? new Set<number>(); s.add(i); seen.set(k, s); } });
  for (const [k, s] of seen) if (s.size > 1) { const [a, b] = k.split(',').map(Number); out.push([a * JOIN, b * JOIN]); }
  return out;
}

const isStreet = (name: string, width: number) => width >= STREET_MIN_WIDTH && !/freeway|highway|expressway/i.test(name);

export function streetGeometry(m: Manifest, ter: Ground): StreetGeometry {
  const w = m.window, J = junctions(m), pos: number[] = [], rd: number[] = [], jd: number[] = [], index: number[] = []; let roads = 0, length = 0;
  const inside = (p: P2) => p[0] > w.w + MARGIN && p[0] < w.e - MARGIN && p[1] > w.s + MARGIN && p[1] < w.n - MARGIN && !pointInPoly(p[0], p[1], m.campus);
  const jDist = (p: P2) => { let d = 1e9; for (const j of J) d = Math.min(d, Math.hypot(p[0] - j[0], p[1] - j[1])); return d; };
  for (const [name, width, line] of m.roads) {
    if (!isStreet(name, width) || line.length < 2) continue;
    // resample every STEP metres so the ribbon follows the terrain; split where it leaves the window or enters the campus
    const pts: P2[] = [line[0]]; for (let i = 1; i < line.length; i++) { const a = line[i - 1], b = line[i], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / STEP)); for (let k = 1; k <= n; k++) pts.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]); }
    let run: P2[] = []; const flush = () => { if (run.length > 1) { length += emit(run, width / 2); roads++; } run = []; };
    for (const p of pts) { if (inside(p)) run.push(p); else flush(); } flush();
  }
  function emit(run: P2[], hw: number) {
    const base = pos.length / 3; let along = 0;
    for (let i = 0; i < run.length; i++) {
      const p = run[i], a = run[Math.max(0, i - 1)], b = run[Math.min(run.length - 1, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
      if (i) along += Math.hypot(p[0] - run[i - 1][0], p[1] - run[i - 1][1]);
      const nx = -dy / l, ny = dx / l, j = jDist(p);
      for (const s of [-1, 1]) { const e = p[0] + nx * hw * s, n = p[1] + ny * hw * s; pos.push(e, ter.at(e, -n) + LIFT, -n); rd.push(hw * s, along, hw, hw >= 5.5 ? 1 : 0); jd.push(j); }
      if (i) { const k = base + i * 2; index.push(k - 2, k, k - 1, k - 1, k, k + 1); }
    }
    return along;
  }
  return { pos: new Float32Array(pos), rd: new Float32Array(rd), jd: new Float32Array(jd), index: new Uint32Array(index), roads, length };
}

/** One draw call for every street. Markings are drawn in the shader from the across/along coordinates, so they cost no geometry. */
export function buildStreets(m: Manifest, ter: Ground, t: Tex) {
  const g = streetGeometry(m, ter), geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(g.pos, 3)); geo.setAttribute('rd', new THREE.BufferAttribute(g.rd, 4)); geo.setAttribute('jd', new THREE.BufferAttribute(g.jd, 1));
  geo.setIndex(new THREE.BufferAttribute(g.index, 1)); geo.computeVertexNormals(); geo.computeBoundingSphere();
  const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(1.08, 1.05, 1.0), map: t.asphalt, roughness: 0.92, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const w = m.window, win = { value: new THREE.Vector4(w.w, w.e, -w.n, -w.s) };
  mat.onBeforeCompile = (s) => {
    s.uniforms.win = win;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 rd; attribute float jd; varying vec4 vRd; varying float vJd; varying vec2 vXZ;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRd = rd; vJd = jd; vXZ = position.xz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vRd; varying float vJd; varying vec2 vXZ; uniform vec4 win;').replace('#include <map_fragment>', `
      /* dissolve over the last 15 m before the terrain ends, so the streets do not stop in a straight line */
      float ed = min(min(vXZ.x - win.x, win.y - vXZ.x), min(vXZ.y - win.z, win.w - vXZ.y));
      if (fract(sin(dot(floor(vXZ * 4.), vec2(12.99, 78.23))) * 43758.55) > smoothstep(3., 18., ed)) discard;
      vec2 sp = vec2(vRd.x, vRd.y); diffuseColor *= texture2D(map, sp / 2.2);
      float a = abs(vRd.x), hw = vRd.z, aw = fwidth(vRd.x) * .75 + .004;
      /* markings and the gutter fade out where roads meet, so they do not run through intersections */
      float jf = smoothstep(hw + 2., hw + 5., vJd), mk = vRd.w * jf;
      /* concrete gutter pan along both edges */
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.6, .59, .56), smoothstep(hw - .6 - aw, hw - .6 + aw, a) * .85 * jf);
      float yel = 1. - smoothstep(.055 - aw, .055 + aw, abs(a - .15));
      float dash = step(fract(vRd.y / 12.), .25) * (1. - smoothstep(.06 - aw, .06 + aw, abs(a - (hw - .6) * .5))) * step(6., hw);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.82, .64, .2), yel * mk * .9);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.86, .86, .84), dash * mk * .85);`);
  };
  mat.customProgramCacheKey = () => 'streets';
  const mesh = new THREE.Mesh(geo, wettable(mat, 0.6, 0.6)); mesh.receiveShadow = true; mesh.name = 'streets'; mesh.userData = { roads: g.roads, length: g.length };
  return mesh;
}
