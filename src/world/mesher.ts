import * as THREE from 'three';
export type Mat = 'stucco' | 'tile' | 'plain' | 'glass' | 'slats' | 'concrete' | 'panel' | 'timber' | 'metal';
type V3 = [number, number, number];
class Buf { p: number[] = []; n: number[] = []; u: number[] = []; c: number[] = []; i: number[] = []; }
/** runs `f` with fine detail routed to the far-culled meshes */
export function fine<T>(m: Mesher, f: () => T): T { const was = m.detail; m.detail = true; try { return f(); } finally { m.detail = was; } }
/** Collects world-space geometry per material and spatial cell, then merges to a few draw calls. */
export class Mesher {
  cell = 260; bufs = new Map<string, Buf>();
  /** while set, geometry goes into separate meshes that are hidden from far away (mullions, tile ends, rails) */
  detail = false;
  /** while set, geometry is kept apart under this id (a landmark that a loaded model can replace) */
  group = '';
  constructor(private cells = true) {}
  private buf(m: Mat, x: number, z: number) {
    const k = (this.cells ? `${m}|${Math.floor(x / this.cell)}|${Math.floor(z / this.cell)}` : m) + (this.group ? `|g:${this.group}` : '') + (this.detail ? '|d' : ''); let b = this.bufs.get(k);
    if (!b) this.bufs.set(k, (b = new Buf())); return b;
  }
  /** planar polygon fan / triangulated; pts counter-clockwise seen from the front. uv in metres along the plane. */
  poly(m: Mat, pts: V3[], col = 0xffffff, uvs?: [number, number][], shade?: number[], tris?: number[][]) {
    const a = new THREE.Vector3(...pts[0]), n = new THREE.Vector3();
    // with explicit triangles the outline may be clockwise or have holes, so only the triangles say which way it faces
    if (tris) for (const t of tris) n.add(new THREE.Vector3(...pts[t[1]]).sub(a.set(...pts[t[0]])).cross(new THREE.Vector3(...pts[t[2]]).sub(a)));
    else for (let i = 1; i < pts.length - 1; i++) n.add(new THREE.Vector3(...pts[i]).sub(a).cross(new THREE.Vector3(...pts[i + 1]).sub(a)));
    if (n.lengthSq() < 1e-12) return; n.normalize();
    const b = this.buf(m, pts[0][0], pts[0][2]), s = b.p.length / 3, c = new THREE.Color(col);
    let ux: V3, uy: V3;
    if (Math.abs(n.y) > 0.95) { ux = [1, 0, 0]; uy = [0, 0, -1]; }
    else { const h = Math.hypot(n.x, n.z); ux = [n.z / h, 0, -n.x / h]; const up = new THREE.Vector3(n.x, n.y, n.z).cross(new THREE.Vector3(...ux)); uy = [up.x, up.y, up.z]; }
    pts.forEach((p, i) => {
      b.p.push(...p); b.n.push(n.x, n.y, n.z); const k = shade ? shade[i] : 1; b.c.push(c.r * k, c.g * k, c.b * k);
      if (uvs) b.u.push(...uvs[i]); else b.u.push(p[0] * ux[0] + p[1] * ux[1] + p[2] * ux[2], p[0] * uy[0] + p[1] * uy[1] + p[2] * uy[2]);
    });
    if (tris) for (const t of tris) b.i.push(s + t[0], s + t[1], s + t[2]);
    else for (let i = 1; i < pts.length - 1; i++) b.i.push(s, s + i, s + i + 1);
  }
  build(mats: Record<Mat, THREE.Material>) {
    const g = new THREE.Group();
    for (const [k, b] of this.bufs) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(b.p, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.n, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.u, 2)); geo.setAttribute('color', new THREE.Float32BufferAttribute(b.c, 3)); geo.setIndex(b.i);
      const name = k.split('|')[0] as Mat, me = new THREE.Mesh(geo, mats[name]); me.castShadow = name !== 'glass' && name !== 'slats' && name !== 'panel'; me.receiveShadow = true; me.matrixAutoUpdate = false; me.name = k; me.userData.detail = k.endsWith('|d'); me.userData.group = /\|g:([^|]+)/.exec(k)?.[1] ?? ''; geo.computeBoundingSphere(); g.add(me);
    }
    this.bufs.clear(); return g;
  }
}
/** A 2D frame on the ground: x along a wall, y inwards, z up. */
export class Frame {
  constructor(public m: Mesher, public o: [number, number], public ux: number, public uy: number) {}
  static edge(m: Mesher, a: [number, number], b: [number, number]) { const l = Math.hypot(b[0] - a[0], b[1] - a[1]); return new Frame(m, a, (b[0] - a[0]) / l, (b[1] - a[1]) / l); }
  /** local -> world; inward is left of the edge for counter-clockwise footprints */
  w(x: number, y: number, z: number): V3 { return [this.o[0] + this.ux * x - this.uy * y, z, -(this.o[1] + this.uy * x + this.ux * y)]; }
  quad(mat: Mat, a: V3, b: V3, c: V3, d: V3, col?: number, uvs?: [number, number][], shade?: number[]) { this.m.poly(mat, [this.w(...a), this.w(...b), this.w(...c), this.w(...d)], col, uvs, shade); }
  box(mat: Mat, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, col = 0xffffff, o: { bottom?: boolean; top?: boolean; ao?: number } = {}) {
    const ao = o.ao ?? 1, s = [ao, ao, 1, 1];
    this.quad(mat, [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], col, undefined, s); this.quad(mat, [x1, y1, z0], [x0, y1, z0], [x0, y1, z1], [x1, y1, z1], col, undefined, s);
    this.quad(mat, [x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], col, undefined, s); this.quad(mat, [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], col, undefined, s);
    if (o.top !== false) this.quad(mat, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], col);
    if (o.bottom) this.quad(mat, [x0, y1, z0], [x1, y1, z0], [x1, y0, z0], [x0, y0, z0], col);
  }
  /** Extrude a closed (y,z) profile between x0 and x1. Counter-clockwise in (y right, z up). Optional holes are (y,z) loops. */
  profile(mat: Mat, pts: [number, number][], x0: number, x1: number, col = 0xffffff, hole?: [number, number][]) {
    const V = (l: [number, number][]) => l.map((p) => new THREE.Vector2(...p));
    const all = hole ? [...pts, ...hole] : pts, tr = THREE.ShapeUtils.triangulateShape(V(pts), hole ? [V(hole)] : []);
    // face at x1 looks towards +x, face at x0 towards -x
    const sgn = THREE.ShapeUtils.area(V(pts)) > 0 ? 1 : -1;
    const f = (x: number, flip: boolean) => {
      for (const t of tr) { const q = t.map((i) => all[i]); const ar = (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[1][1] - q[0][1]) * (q[2][0] - q[0][0]); const ord = ar > 0 !== flip ? [0, 1, 2] : [0, 2, 1]; this.m.poly(mat, ord.map((i) => this.w(x, q[i][0], q[i][1])), col); }
    };
    f(x1, false); f(x0, true);
    const side = (l: [number, number][], out: boolean) => { for (let i = 0; i < l.length; i++) { const a = l[i], b = l[(i + 1) % l.length]; if (out) this.quad(mat, [x0, a[0], a[1]], [x0, b[0], b[1]], [x1, b[0], b[1]], [x1, a[0], a[1]], col); else this.quad(mat, [x1, a[0], a[1]], [x1, b[0], b[1]], [x0, b[0], b[1]], [x0, a[0], a[1]], col); } };
    side(pts, sgn > 0); if (hole) side(hole, THREE.ShapeUtils.area(V(hole)) < 0);
  }
}
