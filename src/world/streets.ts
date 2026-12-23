import * as THREE from 'three';
import { pointInPoly, type Manifest, type P2 } from './data';
import { wettable, type Tex } from './materials';

/** Streets outside the campus, drawn as asphalt ribbons over the aerial photo so they hold up at eye level.
 *  Centrelines are mapped (OpenStreetMap). Widths are the data's road-class defaults (15, 13, 11, 9 m), not surveyed.
 *  The concrete gutter, double yellow centre line and dashed lane lines are illustrative: lane counts and markings are not in the data.
 *  The freeway is left as the aerial photo: its class width (15 m) is far narrower than the real road.
 *  Divided roads are mapped as one line per direction. Their ribbons are marked as paired: no yellow centre line (each half is one way),
 *  and no gutter where one half overlaps the other, so overlapping halves never draw two sets of markings.
 *  Crosswalks are drawn where two streets at least 11 m wide meet. They are illustrative too: crossing positions are not in the data. */
export const STREET_MIN_WIDTH = 9;
const STEP = 2, LIFT = 0.07, MARGIN = 3, JOIN = 0.6;

/** per vertex: `rd` across, along, half-width, wide; `jd` distance to any junction; `ov` [this edge inside a parallel street, ribbon paired with one,
 *  distance to a junction of two wide streets, this edge inside a crossing street]; `nd` the road's normal with a fixed sign, so overlapping halves agree on crosswalk bars */
export interface StreetGeometry { pos: Float32Array; rd: Float32Array; jd: Float32Array; ov: Float32Array; nd: Float32Array; index: Uint32Array; roads: number; length: number; paired: number }
interface Ground { at(x: number, z: number): number }

/** points where two different roads meet: shared vertices, and one road's end lying on another road; `minWidth` keeps only meetings
 *  of two differently named roads both at least that wide (where crosswalks are drawn) */
export function junctions(m: Manifest, minWidth = 0): P2[] {
  const seen = new Map<string, Set<number>>(), out: P2[] = [], key = (p: P2) => `${Math.round(p[0] / JOIN)},${Math.round(p[1] / JOIN)}`;
  m.roads.forEach((r, i) => { if (r[1] < minWidth) return; for (const p of r[2]) { const k = key(p), s = seen.get(k) ?? new Set<number>(); s.add(i); seen.set(k, s); } });
  for (const [k, s] of seen) if (s.size > 1 && (!minWidth || new Set([...s].map((i) => m.roads[i][0])).size > 1)) { const [a, b] = k.split(',').map(Number); out.push([a * JOIN, b * JOIN]); }
  return out;
}

/** street centreline segments in 25 m buckets, to find a parallel street near a point quickly */
function segmentIndex(lines: { id: number; hw: number; line: P2[] }[]) {
  const C = 25, cells = new Map<string, { id: number; hw: number; a: P2; b: P2; ux: number; uy: number }[]>();
  for (const l of lines) for (let i = 1; i < l.line.length; i++) {
    const a = l.line[i - 1], b = l.line[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 1e-6) continue; const sg = { id: l.id, hw: l.hw, a, b, ux: (b[0] - a[0]) / L, uy: (b[1] - a[1]) / L };
    for (let x = Math.floor((Math.min(a[0], b[0]) - 12) / C); x <= Math.floor((Math.max(a[0], b[0]) + 12) / C); x++) for (let y = Math.floor((Math.min(a[1], b[1]) - 12) / C); y <= Math.floor((Math.max(a[1], b[1]) + 12) / C); y++) { const k = `${x},${y}`, c = cells.get(k) ?? []; c.push(sg); cells.set(k, c); }
  }
  /** nearest segment of another street that runs parallel (within 25°), or with `across`, one that crosses (more than 25° off): distance and half-width */
  return (p: P2, id: number, ux: number, uy: number, across = false) => {
    let best = { d: 1e9, hw: 0 }; for (const sg of cells.get(`${Math.floor(p[0] / C)},${Math.floor(p[1] / C)}`) ?? []) {
      if (sg.id === id || (Math.abs(sg.ux * ux + sg.uy * uy) < 0.9) !== across) continue;
      const t = Math.max(0, Math.min(1, ((p[0] - sg.a[0]) * sg.ux + (p[1] - sg.a[1]) * sg.uy) / Math.hypot(sg.b[0] - sg.a[0], sg.b[1] - sg.a[1]))), x = sg.a[0] + (sg.b[0] - sg.a[0]) * t, y = sg.a[1] + (sg.b[1] - sg.a[1]) * t, d = Math.hypot(p[0] - x, p[1] - y);
      if (d < best.d) best = { d, hw: sg.hw };
    }
    return best;
  };
}

const isStreet = (name: string, width: number) => width >= STREET_MIN_WIDTH && !/freeway|highway|expressway/i.test(name);

export function streetGeometry(m: Manifest, ter: Ground): StreetGeometry {
  const w = m.window, J = junctions(m), X = junctions(m, 11), pos: number[] = [], rd: number[] = [], jd: number[] = [], ov: number[] = [], nd: number[] = [], index: number[] = []; let roads = 0, length = 0, paired = 0;
  const inside = (p: P2) => p[0] > w.w + MARGIN && p[0] < w.e - MARGIN && p[1] > w.s + MARGIN && p[1] < w.n - MARGIN && !pointInPoly(p[0], p[1], m.campus);
  const near = (p: P2, L: P2[]) => { let d = 1e9; for (const j of L) d = Math.min(d, Math.hypot(p[0] - j[0], p[1] - j[1])); return d; };
  const streets = m.roads.map(([name, width, line], id) => ({ id, name, hw: width / 2, line })).filter((r) => isStreet(r.name, r.hw * 2) && r.line.length > 1), parallel = segmentIndex(streets);
  for (const { id, hw: half, line } of streets) {
    const width = half * 2;
    // resample every STEP metres so the ribbon follows the terrain; split where it leaves the window or enters the campus
    const pts: P2[] = [line[0]]; for (let i = 1; i < line.length; i++) { const a = line[i - 1], b = line[i], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / STEP)); for (let k = 1; k <= n; k++) pts.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]); }
    let run: P2[] = []; const flush = () => { if (run.length > 1) { length += emit(run, width / 2, id); roads++; } run = []; };
    for (const p of pts) { if (inside(p)) run.push(p); else flush(); } flush();
  }
  function emit(run: P2[], hw: number, id: number) {
    const base = pos.length / 3; let along = 0;
    for (let i = 0; i < run.length; i++) {
      const p = run[i], a = run[Math.max(0, i - 1)], b = run[Math.min(run.length - 1, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
      if (i) along += Math.hypot(p[0] - run[i - 1][0], p[1] - run[i - 1][1]);
      const nx = -dy / l, ny = dx / l, j = near(p, J), xw = near(p, X), pr = parallel(p, id, dx / l, dy / l), pair = pr.d < hw + pr.hw + 2 ? 1 : 0, sg = nx > 1e-6 || (Math.abs(nx) <= 1e-6 && ny > 0) ? 1 : -1; paired += pair;
      for (const s of [-1, 1]) {
        const e = p[0] + nx * hw * s, n = p[1] + ny * hw * s, q = parallel([e, n], id, dx / l, dy / l), inside = q.d < q.hw - 0.3 ? 1 : 0, c = parallel([e, n], id, dx / l, dy / l, true), cross = c.d < c.hw ? 1 : 0;
        pos.push(e, ter.at(e, -n) + LIFT, -n); rd.push(hw * s, along, hw, hw >= 5.5 ? 1 : 0); jd.push(j); ov.push(inside, pair, xw, cross); nd.push(nx * sg, ny * sg);
      }
      if (i) { const k = base + i * 2; index.push(k - 2, k, k - 1, k - 1, k, k + 1); }
    }
    return along;
  }
  return { pos: new Float32Array(pos), rd: new Float32Array(rd), jd: new Float32Array(jd), ov: new Float32Array(ov), nd: new Float32Array(nd), index: new Uint32Array(index), roads, length, paired };
}

/** One draw call for every street. Markings are drawn in the shader from the across/along coordinates, so they cost no geometry. */
export function buildStreets(m: Manifest, ter: Ground, t: Tex) {
  const g = streetGeometry(m, ter), geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(g.pos, 3)); geo.setAttribute('rd', new THREE.BufferAttribute(g.rd, 4)); geo.setAttribute('jd', new THREE.BufferAttribute(g.jd, 1)); geo.setAttribute('ov', new THREE.BufferAttribute(g.ov, 4)); geo.setAttribute('nd', new THREE.BufferAttribute(g.nd, 2));
  geo.setIndex(new THREE.BufferAttribute(g.index, 1)); geo.computeVertexNormals(); geo.computeBoundingSphere();
  const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(1.08, 1.05, 1.0), map: t.asphalt, roughness: 0.92, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const w = m.window, win = { value: new THREE.Vector4(w.w, w.e, -w.n, -w.s) };
  mat.onBeforeCompile = (s) => {
    s.uniforms.win = win;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 rd; attribute float jd; attribute vec4 ov; attribute vec2 nd; varying vec4 vRd; varying float vJd; varying vec4 vOv; varying vec2 vNd; varying vec2 vXZ;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRd = rd; vJd = jd; vOv = ov; vNd = nd; vXZ = position.xz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vRd; varying float vJd; varying vec4 vOv; varying vec2 vNd; varying vec2 vXZ; uniform vec4 win;').replace('#include <map_fragment>', `
      /* dissolve over the last 15 m before the terrain ends, so the streets do not stop in a straight line */
      float ed = min(min(vXZ.x - win.x, win.y - vXZ.x), min(vXZ.y - win.z, win.w - vXZ.y));
      if (fract(sin(dot(floor(vXZ * 4.), vec2(12.99, 78.23))) * 43758.55) > smoothstep(3., 18., ed)) discard;
      vec2 sp = vec2(vRd.x, vRd.y); diffuseColor *= texture2D(map, sp / 2.2);
      float a = abs(vRd.x), hw = vRd.z, aw = fwidth(vRd.x) * .75 + .004;
      /* markings and the gutter fade out where roads meet, so they do not run through intersections */
      float jf = smoothstep(hw + 2., hw + 5., vJd), mk = vRd.w * jf;
      /* concrete gutter pan along both edges */
      /* no gutter where this edge lies inside the other half of a divided road */
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.6, .59, .56), smoothstep(hw - .6 - aw, hw - .6 + aw, a) * .85 * jf * (1. - smoothstep(.3, .7, vOv.x)));
      /* paired halves of a divided road are one way: one dashed lane line in the middle, no yellow centre line */
      float pr = step(.5, vOv.y), yel = (1. - smoothstep(.055 - aw, .055 + aw, abs(a - .15))) * (1. - pr);
      float dash = step(fract(vRd.y / 12.), .25) * mix((1. - smoothstep(.06 - aw, .06 + aw, abs(a - (hw - .6) * .5))) * step(6., hw), 1. - smoothstep(.06 - aw, .06 + aw, a), pr);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.82, .64, .2), yel * mk * .9);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.86, .86, .84), dash * mk * .85);
      /* crosswalk (illustrative): bars 0.6 m wide every 1.2 m, a 3 m band just outside a junction of two wide streets; phased across the road in
         world space, so overlapping halves draw the same bars; never inside the crossing street itself */
      float cw = step(hw + 1., vOv.z) * step(vOv.z, hw + 4.) * step(a, hw - .7) * (1. - smoothstep(.2, .5, vOv.w)), bar = smoothstep(.3 - aw, .3 + aw, abs(fract(dot(vXZ * vec2(1., -1.), vNd) / 1.2) - .5) * 1.2);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.88, .88, .86), cw * (1. - bar) * .9);`);
  };
  mat.customProgramCacheKey = () => 'streets';
  const mesh = new THREE.Mesh(geo, wettable(mat, 0.6, 0.6)); mesh.receiveShadow = true; mesh.name = 'streets'; mesh.userData = { roads: g.roads, length: g.length, paired: g.paired };
  return mesh;
}
