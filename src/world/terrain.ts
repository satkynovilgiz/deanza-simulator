import * as THREE from 'three';
import { DATUM } from '../geo';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Manifest } from './data';
export class Terrain {
  h: Float32Array; cols: number; rows: number; w: number; n: number; surf1!: ImageData; surf2!: ImageData;
  constructor(private m: Manifest, buf: ArrayBuffer) {
    const { cols, rows, z0, scale } = m.height, d = new Int16Array(buf); if (d.length !== cols * rows) throw new Error('Campus data invalid: terrain size');
    this.cols = cols; this.rows = rows; this.w = m.window.w; this.n = m.window.n; this.h = new Float32Array(cols * rows); let row0 = 0;
    for (let r = 0; r < rows; r++) { let v = (row0 += d[r * cols]); this.h[r * cols] = v * scale + z0 - DATUM; for (let c = 1; c < cols; c++) { v += d[r * cols + c]; this.h[r * cols + c] = v * scale + z0 - DATUM; } }
    // Lidar ground smooths the Library steps into a ramp. Lower it under the modelled landing, steps and cheek walls (extents from lidar and the facade photo).
    for (let n = -6; n <= 15; n++) for (let e = -23; e <= -20; e++) { const i = (this.n - n) * cols + (e - this.w); this.h[i] = Math.min(this.h[i], 0.8); }
    // The fountain platform is its own mesh. Replace its blurred lidar bump with the plaza plane either side so the curb stays crisp.
    for (let n = -3; n <= 12; n++) { const k = (this.n - n) * cols - this.w, a = this.h[k - 6], b = this.h[k + 10]; for (let e = -5; e < 10; e++) this.h[k + e] = a + ((b - a) * (e + 6)) / 16 - (e > -3 && e < 7 && n > -1 && n < 9 ? 0.15 : 0); }
  }
  /** terrain height at world x, z */
  at(x: number, z: number) {
    const c = Math.min(this.cols - 1.001, Math.max(0, x - this.w)), r = Math.min(this.rows - 1.001, Math.max(0, z + this.n)), c0 = Math.floor(c), r0 = Math.floor(r), tc = c - c0, tr = r - r0, i = r0 * this.cols + c0;
    return (this.h[i] * (1 - tc) + this.h[i + 1] * tc) * (1 - tr) + (this.h[i + this.cols] * (1 - tc) + this.h[i + this.cols + 1] * tc) * tr;
  }
  /** surface coverage (0..1) at world x,z: grass, planting, asphalt, court, paver, canopy */
  surface(x: number, z: number) {
    const a = this.surf1, u = Math.floor(((x - this.w) / (this.m.window.e - this.w)) * a.width), v = Math.floor(((z + this.n) / (this.n - this.m.window.s)) * a.height);
    if (u < 0 || v < 0 || u >= a.width || v >= a.height) return { grass: 0, bed: 1, asphalt: 0, court: 0, paver: 0, canopy: 0 };
    const i = (v * a.width + u) * 4, p = a.data, q = this.surf2.data; return { grass: p[i] / 255, bed: p[i + 1] / 255, asphalt: p[i + 2] / 255, court: q[i] / 255, paver: q[i + 1] / 255, canopy: q[i + 2] / 255 };
  }
  /** Ground for walking and close map views: 54 m chunks, each a THREE.LOD that draws its full surface within `far` metres and the
   *  coarse aerial-view grid beyond, where a 0.4 m height error is under a pixel. The renderer picks the level per chunk each frame
   *  (with 10 % hysteresis so a chunk does not flicker at the boundary); deeper skirts on the coarse level hide the seam. */
  build(mat: THREE.Material, far = 150) {
    const g = new THREE.Group(), S = 54;
    for (let r = 0; r < this.rows - 1; r += S) for (let c = 0; c < this.cols - 1; c += S) {
      const nc = Math.min(S, this.cols - 1 - c), nr = Math.min(S, this.rows - 1 - r), fine = this.chunk(c, r, nc, nr, mat), coarse = this.chunk(c, r, nc, nr, mat, true, 0.8);
      const lod = new THREE.LOD(), cx = this.w + c + nc / 2, cz = -this.n + r + nr / 2, cy = this.h[(r + (nr >> 1)) * this.cols + c + (nc >> 1)];
      for (const m of [fine, coarse]) { m.geometry.translate(-cx, -cy, -cz); m.geometry.computeBoundingSphere(); m.updateMatrix(); }
      lod.position.set(cx, cy, cz); lod.addLevel(fine, 0, 0.1); lod.addLevel(coarse, far, 0.1); lod.updateMatrix(); lod.matrixAutoUpdate = false; lod.updateMatrixWorld(true); g.add(lod);
    }
    return g;
  }
  /** one light mesh for views from the air; sits slightly low so painted markings stay on top */
  buildFar(mat: THREE.Material) {
    const S = 54, l: THREE.BufferGeometry[] = []; for (let r = 0; r < this.rows - 1; r += S) for (let c = 0; c < this.cols - 1; c += S) l.push(this.chunk(c, r, Math.min(S, this.cols - 1 - c), Math.min(S, this.rows - 1 - r), mat, true).geometry);
    const g = mergeGeometries(l), m = new THREE.Mesh(g, mat); l.forEach((x) => x.dispose()); g.translate(0, -0.12, 0); m.receiveShadow = true; m.visible = false; return m;
  }
  /** picks the coarsest grid that stays within 4 cm of the 1 m surface; skirts hide T-junctions */
  private chunk(c0: number, r0: number, nc: number, nr: number, mat: THREE.Material, light = false, skirt = 0.3) {
    const H = (c: number, r: number) => this.h[r * this.cols + c]; let step = light ? 3 : 1;
    for (const s of light ? [18, 9, 6] : [18, 9, 6, 3, 2]) {
      if (nc % s || nr % s) continue; let worst = 0, sum = 0;
      for (let r = 0; r <= nr; r++) for (let c = 0; c <= nc; c++) { const a = Math.min(nc - s, Math.floor(c / s) * s), b = Math.min(nr - s, Math.floor(r / s) * s), u = (c - a) / s, v = (r - b) / s; const e = Math.abs((H(c0 + a, r0 + b) * (1 - u) + H(c0 + a + s, r0 + b) * u) * (1 - v) + (H(c0 + a, r0 + b + s) * (1 - u) + H(c0 + a + s, r0 + b + s) * u) * v - H(c0 + c, r0 + r)); worst = Math.max(worst, e); sum += e; }
      if (worst < (light ? 0.4 : 0.09) && sum / ((nc + 1) * (nr + 1)) < (light ? 0.07 : 0.025)) { step = s; break; }
    }
    const w = Math.floor(nc / step), h = Math.floor(nr / step), pos: number[] = [], nor: number[] = [], idx: number[] = [], n = new THREE.Vector3();
    const push = (c: number, r: number, dy = 0) => { const x = Math.min(nc, c * step) + c0, y = Math.min(nr, r * step) + r0, l = Math.max(0, x - 1), q = Math.min(this.cols - 1, x + 1), t = Math.max(0, y - 1), b = Math.min(this.rows - 1, y + 1); pos.push(this.w + x, H(x, y) + dy, -this.n + y); n.set(H(l, y) - H(q, y), 2, H(x, t) - H(x, b)).normalize(); nor.push(n.x, n.y, n.z); };
    const W = w + (w * step < nc ? 1 : 0), R = h + (h * step < nr ? 1 : 0);
    for (let r = 0; r <= R; r++) for (let c = 0; c <= W; c++) push(c, r);
    for (let r = 0; r < R; r++) for (let c = 0; c < W; c++) { const i = r * (W + 1) + c; idx.push(i, i + W + 1, i + 1, i + 1, i + W + 1, i + W + 2); }
    const ring: [number, number][] = []; for (let c = 0; c < W; c++) ring.push([c, 0]); for (let r = 0; r < R; r++) ring.push([W, r]); for (let c = W; c > 0; c--) ring.push([c, R]); for (let r = R; r > 0; r--) ring.push([0, r]);
    const s = pos.length / 3; ring.forEach(([c, r]) => push(c, r, -skirt)); ring.forEach(([c, r], i) => { const j = (i + 1) % ring.length, a = r * (W + 1) + c, b = ring[j][1] * (W + 1) + ring[j][0]; idx.push(a, b, s + i, b, s + j, s + i); });
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); geo.setIndex(idx);
    const m = new THREE.Mesh(geo, mat); m.receiveShadow = true; m.matrixAutoUpdate = false; return m;
  }
}
