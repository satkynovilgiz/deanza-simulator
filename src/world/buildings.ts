import * as THREE from 'three';
import { fine, Frame, Mesher } from './mesher';
import { hash, pointInPoly, rng, type Building, type P2 } from './data';
import roofs from '../../data/overrides/roofs.json';
import { capRadius, landmarkOverride, type LandmarkOverride } from './landmarks';
import { barrelRoof, curtainWall, handrail, pier, rooftopUnit, slatScreen, slopedGlazing, timberFascia, wallLight } from './kit';

/** roof colour measured from the NAIP aerial (tools/build_context.py) */
const ROOF: Record<string, string> = roofs, roofColour = (id: string, fallback: number) => {
  // the aerial clips bright membrane roofs to near-white; ease only the top of the range so they keep their tone instead of glaring
  const c = new THREE.Color(ROOF[id] ? parseInt(ROOF[id].slice(1), 16) : fallback), h = { h: 0, s: 0, l: 0 }; c.getHSL(h, THREE.SRGBColorSpace);
  if (h.l > 0.64) c.setHSL(h.h, h.s, 0.64 + (h.l - 0.64) * 0.4, THREE.SRGBColorSpace); return c.getHex(THREE.SRGBColorSpace);
};

/** Static collision shapes, independent of render detail. World axes; yaw about +Y. */
export type Collider = { t: 'box'; x: number; y: number; z: number; hx: number; hy: number; hz: number; yaw: number } | { t: 'tri'; v: number[]; i: number[] };
export interface Sign { text: string; pos: [number, number, number]; yaw: number; h: number; kind: 'letters' | 'plaque' }

/** buildings repainted at different times are not one identical white: a few close, warm and cool tints, chosen per building and stable */
export const STUCCO_TINT = [0xffffff, 0xfcf6ec, 0xf7f4ee, 0xfffaf1, 0xf4f1ea];
/** the stucco tint of one building: stable for its id */
export const stuccoTint = (id: string) => STUCCO_TINT[hash(id) % STUCCO_TINT.length];
const WOOD = 0x4a2a20, DARK = 0x2b211c, FRAME = 0x2a2320, CAP = 0x3a302a, GREY = 0x9a9a96;
const V2 = (l: P2[]) => l.map((p) => new THREE.Vector2(...p));

export class CampusBuilder {
  m = new Mesher(); colliders: Collider[] = []; signs: Sign[] = []; doors: { id: string; pos: [number, number] }[] = [];
  /** detailed landmark parts from kit.ts instead of the light procedural ones; used by the GLB export (tools/landmarks) */
  kit = false;
  constructor(m?: Mesher) { if (m) this.m = m; }

  box(f: Frame, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) {
    const c = f.w((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    this.colliders.push({ t: 'box', x: c[0], y: c[1], z: c[2], hx: Math.abs(x1 - x0) / 2, hy: (z1 - z0) / 2, hz: Math.abs(y1 - y0) / 2, yaw: Math.atan2(f.uy, f.ux) });
  }
  flat(poly: P2[], holes: P2[][], z: number, mat: 'stucco' | 'plain' | 'concrete', col: number) {
    const all = [...poly, ...holes.flat()], tr = THREE.ShapeUtils.triangulateShape(V2(poly), holes.map(V2));
    this.m.poly(mat, all.map((p) => [p[0], z, -p[1]]), col, undefined, undefined, tr.map((t) => { const [a, b, c] = t.map((i) => all[i]); return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0 ? t : [t[0], t[2], t[1]]; }));
    return { all, tr };
  }
  slab(b: Building) {
    const { all, tr } = this.flat(b.outline, [], b.floor, 'concrete', 0xf4efe6), base = Math.min(b.low, b.floor) - 0.7, v: number[] = [], ix: number[] = [];
    all.forEach((p) => v.push(p[0], b.floor, -p[1])); tr.forEach((t) => ix.push(...t));
    b.outline.forEach((p, i) => {
      const q = b.outline[(i + 1) % b.outline.length]; this.m.poly('concrete', [[p[0], base, -p[1]], [q[0], base, -q[1]], [q[0], b.floor, -q[1]], [p[0], b.floor, -p[1]]], 0xe6dfd2);
      const s = v.length / 3; v.push(p[0], base, -p[1], q[0], base, -q[1], q[0], b.floor, -q[1], p[0], b.floor, -p[1]); ix.push(s, s + 1, s + 2, s, s + 2, s + 3);
    });
    this.colliders.push({ t: 'tri', v, i: ix });
  }
  /** glazed or solid infill standing just proud of the wall plane y, between x0..x1 and z0..z1 */
  glazing(f: Frame, x0: number, x1: number, y: number, z0: number, z1: number, o: { cols?: number; transom?: number; door?: boolean; frame?: number; trim?: number | null } = {}) {
    const t = 0.07, c = o.frame ?? FRAME, n = o.cols ?? Math.max(1, Math.round((x1 - x0) / 1.25));
    f.quad('glass', [x0, y - 0.03, z0], [x1, y - 0.03, z0], [x1, y - 0.03, z1], [x0, y - 0.03, z1]);
    fine(this.m, () => {
    // A plaster surround and sill standing 18 cm proud of the wall, so the glass reads as set back in a reveal and casts a shadow line.
    // The walls are single planes, so a real recess would need holes cut in them; this gives the same silhouette at eye level for a few triangles.
    if (o.trim !== null) {
      const w = 0.15, d = 0.18, tc = o.trim ?? 0xf3ede3, lo = o.door ? z0 - 0.02 : z0 - 0.08;
      f.box('stucco', x0 - w, x0, y - d, y, lo, z1 + w, tc, { ao: 0.9 }); f.box('stucco', x1, x1 + w, y - d, y, lo, z1 + w, tc, { ao: 0.9 }); f.box('stucco', x0, x1, y - d, y, z1, z1 + w, tc, { bottom: true });
      if (!o.door) f.box('stucco', x0 - w - 0.06, x1 + w + 0.06, y - d - 0.07, y, z0 - 0.09, z0, 0xe6dfd3, { bottom: true });
    }
    for (let i = 0; i <= n; i++) { const x = x0 + ((x1 - x0) * i) / n; f.box('plain', x - t / 2, x + t / 2, y - 0.1, y, z0, z1, c); }
    f.box('plain', x0, x1, y - 0.1, y, z1 - t, z1 + 0.04, c, { bottom: true }); f.box('plain', x0, x1, y - 0.12, y, z0, z0 + (o.door ? 0.12 : t), c);
    if (o.transom) f.box('plain', x0, x1, y - 0.1, y, o.transom, o.transom + t, c, { bottom: true });
    if (o.door) for (let i = 0; i < n; i++) { const x = x0 + ((x1 - x0) * (i + (i % 2 ? 0.12 : 0.88))) / n; f.box('plain', x - 0.02, x + 0.02, y - 0.16, y - 0.12, z0 + 0.8, z0 + 1.35, 0xb9b4a8); }
    });
  }
  ribbed(f: Frame, x0: number, x1: number, y: number, z0: number, z1: number) {
    f.quad('plain', [x0, y - 0.02, z0], [x1, y - 0.02, z0], [x1, y - 0.02, z1], [x0, y - 0.02, z1], 0xaaa698);
    fine(this.m, () => { for (let x = x0 + 0.1; x < x1 - 0.05; x += 0.3) f.box('plain', x, x + 0.09, y - 0.08, y - 0.02, z0, z1, 0xbdb8aa, { top: false }); });
  }
  core(b: Building, P: number, roofCol: number, wall: 'stucco' | 'plain' = 'stucco', wc = 0xffffff, lm: LandmarkOverride | null = null) {
    b.cores.forEach((poly, k) => {
      const holes = b.coreHoles[k] ?? [], roof = Math.min(b.top, P - 0.15), rings = [poly, ...holes.map((h) => h)];
      rings.forEach((r, ri) => {
        const ccw = THREE.ShapeUtils.area(V2(r)) > 0 === (ri === 0) ? r : [...r].reverse();
        ccw.forEach((p, i) => {
          const q = ccw[(i + 1) % ccw.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]); if (L < 0.02) return;
          const f = Frame.edge(this.m, p, q), mid = b.floor + 1.1;
          f.quad(wall, [0, 0, b.floor - 0.3], [L, 0, b.floor - 0.3], [L, 0, mid], [0, 0, mid], wc, undefined, [0.74, 0.74, 1, 1]); f.quad(wall, [0, 0, mid], [L, 0, mid], [L, 0, P], [0, 0, P], wc);
          f.quad(wall, [L, 0.25, roof], [0, 0.25, roof], [0, 0.25, P], [L, 0.25, P], wc); f.box('plain', -0.04, L + 0.04, -0.06, 0.3, P, P + 0.09, CAP, { bottom: true });
          if (L > 0.3) this.box(f, 0, L, 0, Math.min(0.4, L), b.floor - 1, P);
        });
      });
      this.flat(poly, holes, roof, 'plain', roofCol);
    });
    for (const u of b.units) { if (lm?.absorbUnits?.(u)) continue; const f = new Frame(this.m, [u[0], u[1]], 1, 0); if (this.kit) rooftopUnit(f, u[2], u[3], b.top - 0.1, u[4] + 0.1); else f.box('plain', -u[2] / 2, u[2] / 2, -u[3] / 2, u[3] / 2, b.top - 0.1, b.top + u[4], 0xb4b6b4); }
  }
  /** covered walkway with mission-tile lean-to roof, columns, timber slats and end walls */
  arcade(b: Building, k: Building['modules'][0], r: () => number) {
    const f = Frame.edge(this.m, k.a, k.b), L = Math.hypot(k.b[0] - k.a[0], k.b[1] - k.a[1]), d = k.d, z = b.floor, sl = (k.ridge - k.eave) / d, lib = b.landmark === 'library';
    const east = f.uy > 0.95, north = f.ux < -0.95, front = lib && east && L > 20, tall = k.eave - z > 5, zt = (y: number) => k.eave + sl * y;
    // the Campus Center's south front is the one photographed (2018): its model gets the detailed tile roof, the other sides stay light
    const ccFront = b.landmark === 'campus-center' && f.ux > 0.95 && L > 15;
    // tiles
    const ov = 0.42, len = (y: number) => (Math.hypot(1, sl) * (y + ov)) / 2.4, n0 = 0.12, kit = this.kit && front, tiles = this.kit && (front || ccFront);
    if (tiles) barrelRoof(f, 0, L, -ov, d, (y) => zt(y) + n0); else {
    f.quad('tile', [0, -ov, zt(-ov) + n0], [L, -ov, zt(-ov) + n0], [L, d, zt(d) + n0], [0, d, zt(d) + n0], 0xffffff, [[0, 0], [L / 2.4, 0], [L / 2.4, len(d)], [0, len(d)]]);
    f.quad('plain', [L, -ov, zt(-ov)], [0, -ov, zt(-ov)], [0, d, zt(d)], [L, d, zt(d)], 0x5a3a2c); f.quad('plain', [0, -ov, zt(-ov) - 0.1], [L, -ov, zt(-ov) - 0.1], [L, -ov, zt(-ov) + 0.1], [0, -ov, zt(-ov) + 0.1], DARK);
    fine(this.m, () => { for (let x = 0.15; x < L - 0.1; x += 0.3) { // barrel ends give the eave its scalloped edge
      const y0 = -ov - 0.05, y1 = -ov + 0.28, R = 0.105, u: [number, number] = [0.06 + Math.floor(r() * 8) / 8, 0.1 + Math.floor(r() * 6) / 6], uv = [u, u, u, u] as [number, number][], a = [Math.PI, 2.2, 0.94, 0];
      const pt = (q: number, y: number): [number, number, number] => [x + Math.cos(q) * R, y, zt(y) + n0 - 0.03 + Math.sin(q) * R * 1.15];
      for (let i = 0; i < 3; i++) f.quad('tile', pt(a[i], y0), pt(a[i + 1], y0), pt(a[i + 1], y1), pt(a[i], y1), 0xe8dcd4, uv);
      f.quad('plain', pt(a[0], y0), pt(a[3], y0), pt(a[2], y0), pt(a[1], y0), 0x5b2f22);
    } }); }
    // end walls
    const prof = (arch: boolean, flare: number): [number, number][] => {
      const p: [number, number][] = [[-0.22 - flare, z - 0.4]];
      if (arch) { const c = d / 2 + 0.05, w = Math.min(1.05, d / 2 - 0.62), s = z + 2.05; p.push([c - w, z - 0.4]); for (let i = 0; i <= 10; i++) { const q = Math.PI - (Math.PI * i) / 10; p.push([c + w * Math.cos(q), s + w * Math.sin(q)]); } p.push([c + w, z - 0.4]); }
      p.push([d + 0.05, z - 0.4], [d + 0.05, k.ridge + 0.5], [-0.22, k.eave + 0.28]); if (flare) p.push([-0.22 - flare * 0.35, k.eave - 0.9]); return p;
    };
    const arch = d >= 2.9 && !lib && b.style === 'deanza';
    for (const [x0, x1] of [[-0.02, 0.4], [L - 0.4, L + 0.02]]) {
      f.profile('stucco', prof(arch, lib ? 0.55 : 0), x0, x1, 0xffffff);
      if (arch) { const c = d / 2 + 0.05, w = Math.min(1.05, d / 2 - 0.62); this.box(f, x0, x1, -0.2, c - w, z - 0.5, z + 4); this.box(f, x0, x1, c + w, d, z - 0.5, z + 4); } else this.box(f, x0, x1, -0.4, d, z - 0.5, k.eave);
    }
    // columns, beam and slat screens
    const n = Math.max(1, front ? 6 : Math.round(L / (tall ? 4.4 : 4.1))), bay = L / n, cw = 0.21, deanza = b.style === 'deanza', h = tall ? 1.15 : 0.8;
    f.box('plain', 0.3, L - 0.3, 0.08, 0.34, k.eave - 0.22, k.eave - 0.02, WOOD, { bottom: true });
    for (let i = 1; i < n; i++) { const x = i * bay; if (kit) pier(f, x, cw, -0.04, 0.42, z - 0.3, k.eave - 0.05); else f.box('stucco', x - cw, x + cw, -0.04, 0.42, z - 0.3, k.eave - 0.05, 0xffffff, { ao: 0.82 }); this.box(f, x - cw, x + cw, -0.04, 0.42, z - 0.5, k.eave); }
    if (kit) for (let i = 0; i < n; i++) slatScreen(f, i * bay + (i ? cw : 0.4), (i + 1) * bay - (i < n - 1 ? cw : 0.4), 0.16, k.eave - 0.2 - h, k.eave - 0.2);
    else if (deanza) fine(this.m, () => { for (let i = 0; i < n; i++) {
      const x0 = i * bay + (i ? cw : 0.4), x1 = (i + 1) * bay - (i < n - 1 ? cw : 0.4), t = k.eave - 0.2, u = (x1 - x0) / 1.2, uv: [number, number][] = [[0, 0], [u, 0], [u, 1], [0, 1]];
      f.quad('slats', [x0, 0.16, t - h], [x1, 0.16, t - h], [x1, 0.16, t], [x0, 0.16, t], 0xffffff, uv); f.quad('slats', [x1, 0.26, t - h], [x0, 0.26, t - h], [x0, 0.26, t], [x1, 0.26, t], 0x999999, uv); f.quad('plain', [x0, 0.26, t - h], [x1, 0.26, t - h], [x1, 0.16, t - h], [x0, 0.16, t - h], DARK);
    } });
    // recessed wall behind the arcade
    const top = Math.min(zt(d) - 0.35, k.eave - (deanza ? 0.15 : 0.1));
    for (let i = 0; i < n; i++) {
      const x0 = i * bay + 0.55, x1 = (i + 1) * bay - 0.55; if (x1 - x0 < 1) continue; const q = r();
      if (front) {
        if (i === 0 || i === 5) { this.ribbed(f, x0, x1, d, z + 0.02, z + 2.7); this.ribbed(f, x0, x1, d, z + 3.5, top); }
        else if (kit) curtainWall(f, x0 - 0.1, x1 + 0.1, d, z, top, { cols: 3, transom: z + 2.45, doors: i === 1 || i === 4 ? [1] : [] });
        else { this.glazing(f, x0 - 0.1, x1 + 0.1, d, z, top, { cols: 3, transom: z + 2.45, door: i === 1 || i === 4, trim: null }); }
        continue;
      }
      const glassy = b.landmark === 'campus-center' || b.landmark === 'administration' || lib;
      if (n > 2 ? i === Math.floor(n / 2) : q > 0.5) { this.glazing(f, (x0 + x1) / 2 - 0.95, (x0 + x1) / 2 + 0.95, d, z, z + 2.75, { cols: 2, transom: z + 2.15, door: true }); const c = f.w((x0 + x1) / 2, -0.8, 0); this.doors.push({ id: b.id, pos: [c[0], -c[2]] }); }
      else if (glassy || q < 0.62) this.glazing(f, x0, x1, d, z + (glassy ? 0.35 : 1.0), z + 2.75, {});
      else if (q > 0.85) f.box('plain', x0 + 0.3, x0 + 1.3, d - 0.06, d, z, z + 2.15, 0x5a3327);
      if (tall && !front) this.glazing(f, x0, x1, d, z + (k.eave - z > 8 ? 4.6 : 3.4), top, {});
    }
    if (front) { this.doors.push({ id: b.id, pos: [f.w(L / 2, -2, 0)[0], -f.w(L / 2, -2, 0)[2]] }); const c = f.w(L / 2, d - 0.06, (k.ridge + k.par) / 2 + 0.06); this.signs.push({ text: 'A. ROBERT DE HART LEARNING CENTER', pos: c, yaw: Math.atan2(f.uy, f.ux), h: 0.42, kind: 'letters' }); this.libraryPorch(b, f, L); }
    if (b.landmark === 'administration' && north && L > 12 && d < 3) this.signs.push({ text: 'ADMINISTRATION', pos: f.w(L / 2, d - 0.06, (k.ridge + k.par) / 2 + 0.05), yaw: Math.atan2(f.uy, f.ux), h: 0.34, kind: 'letters' });
    if (b.landmark === 'campus-center' && f.ux > 0.95 && L > 15) this.greenhouse(b, f, L, k);
  }
  /** Steps and landing from lidar: landing 3 m deep, 0.7 m above the plaza; five risers as in the reference photo. */
  libraryPorch(b: Building, f: Frame, L: number) {
    const z = b.floor, c = L / 2, w = 8.4, y0 = -2.6, run = 0.36, rise = 0.146;
    f.box('concrete', c - 11.4, c + 11.4, y0, 0.05, z - 1.2, z + 0.0, 0xf0eadf);
    for (let i = 0; i < 5; i++) f.box('concrete', c - w, c + w, y0 - run * (i + 1), y0 - run * i + 0.02, z - 1.4, z - rise * (i + 1) + 0.0, i % 2 ? 0xd9d2c6 : 0xe3dccf);
    const A = f.w(c - w, y0, z), B = f.w(c + w, y0, z), C = f.w(c + w, y0 - run * 5, z - rise * 5), D = f.w(c - w, y0 - run * 5, z - rise * 5);
    this.colliders.push({ t: 'tri', v: [...D, ...C, ...B, ...A], i: [0, 1, 2, 0, 2, 3] }); this.box(f, c - 11.4, c + 11.4, y0, 0.05, z - 1.2, z);
    for (const s of [-1, 1]) {
      const a = c + s * w, e = c + s * 11.4, x0 = Math.min(a, e), x1 = Math.max(a, e); f.box('stucco', x0, x1, y0 - 0.25, y0, z - 1.4, z + 0.55, 0xf6f0e6, { ao: 0.85 }); this.box(f, x0, x1, y0 - 0.25, y0, z - 1.4, z + 0.55);
      const cx = a + s * 0.15; f.box('stucco', cx - 0.15, cx + 0.15, y0 - run * 5, y0, z - 1.4, z + 0.05, 0xf6f0e6); this.box(f, cx - 0.15, cx + 0.15, y0 - run * 5, y0, z - 1.4, z + 0.05);
      // photo: a metal rail down each end of the flight (the lamp standards beside the steps are props, see props.ts)
      if (this.kit) { const rx = cx + s * 0.32; handrail(f, [[rx, y0 + 0.1, z], [rx, y0 - run * 5 - 0.25, z - rise * 5]], { post: 0.9 }); }
      else fine(this.m, () => { for (const [q, h] of [[0.1, 0.95], [run * 5, 0.95 - rise * 4.2]]) f.box('plain', cx - 0.025, cx + 0.025, y0 - q - 0.05, y0 - q, z + 0.0 - (q > 1 ? 0.75 : 0), z + h, 0x1c1c1e);
      f.quad('plain', [cx - 0.03, y0 - run * 5, z + 0.95 - rise * 4.2], [cx + 0.03, y0 - run * 5, z + 0.95 - rise * 4.2], [cx + 0.03, y0, z + 0.98], [cx - 0.03, y0, z + 0.98], 0x1c1c1e); });
    }
  }
  /** Sloped-glass dining extension on the south front, west part (2018 photo; aerial gives ~17 m x 5 m). */
  greenhouse(b: Building, f: Frame, L: number, k: Building['modules'][0]) {
    const z = b.floor, x0 = 4.2, n = 6, bay = Math.min(3.6, (L - 6) / n), x1 = x0 + bay * n, y = -4.6, lo = 2.35, hi = k.eave - z - 0.15;
    f.box('concrete', x0, x1, y, 0, z - 0.8, z + 0.02, 0xe6dfd2);
    for (let i = 0; i <= n; i++) {
      const x = x0 + i * bay, end = i === 0 || i === n, p: [number, number][] = [[y - 0.1, z - 0.4], [0.2, z - 0.4], [0.2, z + hi + 0.2], [y - 0.1, z + lo + 0.2]]; if (end) f.profile('stucco', p, x - 0.2, x + 0.2); else f.profile('stucco', [[y - 0.1, z - 0.4], [y + 0.35, z - 0.4], [y + 0.35, z + lo + 0.34], [y - 0.1, z + lo + 0.2]], x - 0.18, x + 0.18);
      if (end) for (const [cy, hw, h] of [[-3.2, 0.42, 1.7], [-1.6, 0.48, 2.5]]) this.archWindow(f, x + (i ? 0.2 : -0.2), cy, hw, z + 0.7, z + h, i ? 1 : -1);
      if (this.kit && !end) wallLight(f, x, y - 0.1, z + 1.75); // photo: a small lamp on each glazing pier, at about door-head height
      if (i < n && this.kit) {
        // the same bay from kit parts (photo, 2018-11-28): clerestory in a reveal, battened fascia, sloped glass with raised bars and a mid rail
        const a = x + 0.18, c = x + bay - 0.18; f.box('stucco', a, c, y, y + 0.2, z - 0.4, z + 0.85);
        curtainWall(f, a, c, y + 0.14, z + 0.85, z + lo - 0.35, { cols: 3, depth: 0.12 }); timberFascia(f, a, c, y - 0.06, z + lo - 0.35, z + lo + 0.05);
        slopedGlazing(f, x + 0.18, x + bay - 0.18, y, z + lo + 0.1, 0, z + hi, 3);
        const t = 0.45; fine(this.m, () => f.box('plain', x + 0.18, x + bay - 0.18, y * (1 - t) - 0.05, y * (1 - t) + 0.05, z + lo + 0.12 + (hi - lo) * t, z + lo + 0.2 + (hi - lo) * t, 0x46484a));
      } else if (i < n) {
        const a = x + 0.18, c = x + bay - 0.18; f.box('stucco', a, c, y, y + 0.2, z - 0.4, z + 0.85); this.glazing(f, a, c, y + 0.06, z + 0.85, z + lo - 0.35, { cols: 3, trim: null }); f.box('plain', a, c, y - 0.06, y + 0.15, z + lo - 0.35, z + lo + 0.05, WOOD, { bottom: true });
        f.quad('glass', [x, y, z + lo + 0.1], [x + bay, y, z + lo + 0.1], [x + bay, 0, z + hi], [x, 0, z + hi]); for (let j = 0; j <= 3; j++) { const q = x + (bay * j) / 3; f.quad('plain', [q - 0.04, y - 0.1, z + lo + 0.13], [q + 0.04, y - 0.1, z + lo + 0.13], [q + 0.04, 0, z + hi + 0.05], [q - 0.04, 0, z + hi + 0.05], j % 3 ? 0x4d4a48 : 0x3a2a24); }
        const t = 0.45; f.quad('plain', [x, y * (1 - t), z + lo + 0.12 + (hi - lo) * t], [x + bay, y * (1 - t), z + lo + 0.12 + (hi - lo) * t], [x + bay, 0, z + hi + 0.04], [x, 0, z + hi + 0.04], 0x55585c);
      }
    }
    this.box(f, x0 - 0.2, x1 + 0.2, y - 0.1, 0.1, z - 1, z + 3); const s = f.w(1.1, -0.3, z + 2.9); this.signs.push({ text: 'CAMPUS CENTER', pos: s, yaw: Math.atan2(f.uy, f.ux), h: 0.6, kind: 'plaque' });
  }
  archWindow(f: Frame, x: number, yc: number, hw: number, z0: number, zs: number, dir: 1 | -1) {
    const pts: [number, number][] = [[yc - hw, z0], [yc + hw, z0]]; for (let i = 0; i <= 8; i++) { const q = (Math.PI * i) / 8; pts.push([yc + hw * Math.cos(q), zs + hw * Math.sin(q)]); }
    const mk = (s: number, o: number) => pts.map((p) => f.w(x + dir * o, yc + (p[0] - yc) * s, z0 + (p[1] - z0) * (s > 1 ? 1.04 : 1))); const a = mk(1.14, 0.015), g = mk(1, 0.03);
    if (dir < 0) { a.reverse(); g.reverse(); } this.m.poly('plain', a, 0xbfae92); this.m.poly('glass', g);
  }
  garage(b: Building) {
    const P = b.top + 1, lv = Math.max(2, Math.round((b.top - b.floor) / 3.05)), h = (b.top - b.floor) / lv; this.flat(b.outline, [], b.top, 'concrete', 0xe6e2d8);
    { // stall lines on the top deck (illustrative), double rows along the longer side
      const xs = b.outline.map((p) => p[0]), ys = b.outline.map((p) => p[1]), x0 = Math.min(...xs) + 5, x1 = Math.max(...xs) - 5, y0 = Math.min(...ys) + 4, y1 = Math.max(...ys) - 4, long = x1 - x0 > y1 - y0, A = long ? x1 - x0 : y1 - y0, B = long ? y1 - y0 : x1 - x0, at = (u: number, v: number): P2 => (long ? [x0 + u, y0 + v] : [x0 + v, y0 + u]), rows = Math.max(1, Math.round(B / 17.5));
      fine(this.m, () => { for (let r = 0; r < rows; r++) { const v = ((r + 0.5) * B) / rows; for (let u = 3; u < A - 3; u += 2.7) { const q = [at(u, v - 5), at(u + 0.12, v - 5), at(u + 0.12, v + 5), at(u, v + 5)]; if (q.every((p) => pointInPoly(p[0], p[1], b.outline))) this.flat(q, [], b.top + 0.03, 'plain', 0xf4f4f0); } } });
    }
    b.outline.forEach((p, i) => {
      const q = b.outline[(i + 1) % b.outline.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]), f = Frame.edge(this.m, p, q), n = Math.max(1, Math.round(L / 8.5));
      for (let k = 0; k <= lv; k++) { const z = b.floor + k * h; f.box('stucco', 0, L, 0, 0.25, z - 0.35, z + (k ? 0.95 : 0.8), 0xf4ecdc, { bottom: true }); }
      for (let k = 0; k <= n; k++) { const x = (k * L) / n; f.box('stucco', x - 0.35, x + 0.35, -0.08, 0.5, b.floor - 0.6, P, 0xf4ecdc); }
      f.quad('plain', [0, 2.6, b.floor], [L, 2.6, b.floor], [L, 2.6, b.top], [0, 2.6, b.top], 0x35322e); this.box(f, 0, L, 0, 0.4, b.floor - 1, P);
    });
  }
  /** rows of photovoltaic modules laid inside an outline; `dir` is the direction the rows run */
  panels(area: P2[], z: number, dir: number, inset: number, len = 4.1, wid = 2, gap = 0.28) {
    const c = Math.cos(dir), s = Math.sin(dir), loc = area.map(([x, y]): P2 => [x * c + y * s, -x * s + y * c]), xs = loc.map((p) => p[0]), ys = loc.map((p) => p[1]), W = (x: number, y: number): P2 => [x * c - y * s, x * s + y * c];
    for (let y = Math.min(...ys) + inset; y + wid < Math.max(...ys) - inset + 0.01; y += wid + gap) for (let x = Math.min(...xs) + inset; x + len < Math.max(...xs) - inset + 0.01; x += len + 0.1) {
      const q = [W(x, y), W(x + len, y), W(x + len, y + wid), W(x, y + wid)]; if (!q.every((p) => pointInPoly(p[0], p[1], area))) continue; this.m.poly('panel', q.map((p, i): V3 => [p[0], z + (i > 1 ? 0.16 : 0), -p[1]]), 0xffffff);
    }
  }
  /** Part of a sphere (radius S, apex height `apex`) showing above a roof at height z: smooth, as in the aerial photo, with a low curb where it meets the roof. */
  dome(e: number, n: number, S: number, apex: number, z: number, col: number) {
    // t is the angle from the apex; the ring where the sphere meets the roof is at cos t = (z − centre) / S
    const A = 48, B = 10, cz = apex - S, base = Math.acos(Math.max(-1, Math.min(1, (z - cz) / S))), r0 = capRadius(S, apex, z);
    const pt = (i: number, j: number): V3 => { const q = (i / A) * Math.PI * 2, t = base * (1 - j / B); return [e + Math.cos(q) * Math.sin(t) * S, cz + Math.cos(t) * S, -(n + Math.sin(q) * Math.sin(t) * S)]; };
    // slightly lighter towards the crown where it faces the sky, as the photo shows
    const c = new THREE.Color(col), tint = (j: number) => c.clone().lerp(new THREE.Color(0xffffff), 0.12 * (j / B)).getHex();
    for (let i = 0; i < A; i++) for (let j = 0; j < B; j++) this.m.poly('plain', j === B - 1 ? [pt(i, j), pt(i + 1, j), pt(i, B)] : [pt(i, j), pt(i + 1, j), pt(i + 1, j + 1), pt(i, j + 1)], tint(j));
    const k = 1 + 0.3 / Math.max(1, r0), out = (p: V3, y: number): V3 => [e + (p[0] - e) * k, y, -n + (p[2] + n) * k];
    for (let i = 0; i < A; i++) { const a = pt(i, 0), b = pt(i + 1, 0); this.m.poly('concrete', [out(a, z - 0.2), out(b, z - 0.2), out(b, z + 0.3), out(a, z + 0.3)], 0xe9e4da); this.m.poly('concrete', [out(a, z + 0.3), out(b, z + 0.3), b, a], 0xd9d3c8); }
  }
  canopy(b: Building) {
    // dark roofs in the aerial are photovoltaic
    const z = b.top, w: P2[] = b.outline, ax = Math.max(...w.map((p) => p[0])), ix = Math.min(...w.map((p) => p[0])), ay = Math.max(...w.map((p) => p[1])), iy = Math.min(...w.map((p) => p[1]));
    const c = new THREE.Color(roofColour(b.id, 0xffffff)), solar = ax - ix > 5 && c.getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace).l < 0.62; this.flat(w, [], z, 'plain', solar ? 0xaeb4b8 : 0xb9bcbd); if (solar) this.panels(w, z + 0.06, b.id === 'way/916897952' ? 0 : Math.PI / 2, 0.4); const r = [...w].reverse(), tr = THREE.ShapeUtils.triangulateShape(V2(w), []); this.m.poly('plain', r.map((p) => [p[0], z - 0.15, -p[1]]), 0x8a8d90, undefined, undefined, tr.map((t) => t.map((i) => w.length - 1 - i)));
    w.forEach((p, i) => { const q = w[(i + 1) % w.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]); Frame.edge(this.m, p, q).quad('plain', [0, 0, z - 0.15], [L, 0, z - 0.15], [L, 0, z], [0, 0, z], 0xa4a7aa); });
    if (b.conf.height !== 'measured' && ax - ix < 8) return;
    for (let x = ix + 4; x < ax - 2; x += 9) for (let y = iy + 3; y < ay - 1; y += 11) { const f = new Frame(this.m, [x, y], 1, 0); fine(this.m, () => f.box('plain', -0.13, 0.13, -0.13, 0.13, b.floor - 1, z - 0.1, 0xb8bab8)); this.box(f, -0.13, 0.13, -0.13, 0.13, b.floor - 1, z); }
  }
  hip(b: Building) {
    let bi = 0, bl = 0; b.outline.forEach((p, i) => { const q = b.outline[(i + 1) % b.outline.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]); if (l > bl) { bl = l; bi = i; } });
    const f0 = Frame.edge(this.m, b.outline[bi], b.outline[(bi + 1) % b.outline.length]), loc = b.outline.map((p) => { const dx = p[0] - f0.o[0], dy = p[1] - f0.o[1]; return [dx * f0.ux + dy * f0.uy, -dx * f0.uy + dy * f0.ux]; });
    const x0 = Math.min(...loc.map((p) => p[0])), x1 = Math.max(...loc.map((p) => p[0])), y1 = Math.max(...loc.map((p) => p[1])), f = new Frame(this.m, f0.o, f0.ux, f0.uy), metal = b.name === 'Grounds & Custodial Warehouse', skin = metal ? 'plain' as const : 'tile' as const, rc = metal ? roofColour(b.id, 0xcecfcd) : 0xe2cfc0, E = b.eave!, R = b.ridge!, o = 0.5, D = y1, h = D / 2, uv = (a: number, c: number): [number, number] => [a / 2.4, c / 2.4], sl = Math.hypot(h + o, R - E);
    const A: V3 = [x0 - o, -o, E], B: V3 = [x1 + o, -o, E], C: V3 = [x1 + o, D + o, E], G: V3 = [x0 - o, D + o, E], r0: V3 = [x0 + h, h, R], r1: V3 = [x1 - h, h, R];
    f.quad(skin, A, B, r1, r0, rc, [uv(A[0], 0), uv(B[0], 0), uv(r1[0], sl), uv(r0[0], sl)]); f.quad(skin, C, G, r0, r1, rc, [uv(-C[0], 0), uv(-G[0], 0), uv(-r0[0], sl), uv(-r1[0], sl)]);
    this.m.poly(skin, [f.w(...B), f.w(...C), f.w(...r1)], rc, [uv(-o, 0), uv(D + o, 0), uv(h, sl)]); this.m.poly(skin, [f.w(...G), f.w(...A), f.w(...r0)], rc, [uv(-D - o, 0), uv(o, 0), uv(-h, sl)]); f.quad('plain', G, C, B, A, 0x6a4a38);
    const ring: P2[] = ([[x0, 0], [x1, 0], [x1, D], [x0, D]] as P2[]).map((p) => { const q = f.w(p[0], p[1], 0); return [q[0], -q[2]]; });
    ring.forEach((p, i) => { const q = ring[(i + 1) % 4], L = Math.hypot(q[0] - p[0], q[1] - p[1]), g = Frame.edge(this.m, p, q), n = Math.max(1, Math.round(L / 5)); g.quad('stucco', [0, 0, b.floor - 0.4], [L, 0, b.floor - 0.4], [L, 0, E + 0.1], [0, 0, E + 0.1], 0xfff6e8, undefined, [0.78, 0.78, 1, 1]); this.box(g, 0, L, 0, 0.4, b.floor - 1, E); for (let k = 0; k < n; k++) { const c = ((k + 0.5) * L) / n; if (k === Math.floor(n / 2)) this.glazing(g, c - 0.9, c + 0.9, 0, b.floor, b.floor + 2.5, { cols: 2, transom: b.floor + 2.1, door: true }); else this.glazing(g, c - 0.75, c + 0.75, 0, b.floor + 0.95, b.floor + 2.5, { cols: 2 }); } });
  }
  /** Solar field and curved east block of the Media & Learning Center, extents read from the aerial; the curve's rise is estimated. */
  mlcRoof(b: Building) {
    const z = b.top; this.panels([[-219, 45.5], [-143, 45.5], [-143, 68.5], [-219, 68.5]], z + 0.5, 0, 0, 4.1, 2);
    const o: P2[] = Array.from({ length: 13 }, (_, i): P2 => { const q = -Math.PI / 2 + (Math.PI * i) / 12; return [-141 + 9.5 * Math.cos(q), 58 + 14 * Math.sin(q)]; }), f = (p: P2, y: number): V3 => [p[0], y, -p[1]];
    o.forEach((p, i) => { const q = o[(i + 1) % o.length]; this.m.poly('plain', [f(p, z - 0.2), f(q, z - 0.2), f(q, z + 2.4), f(p, z + 2.4)], 0xa8402f); }); this.flat(o, [], z + 2.4, 'plain', 0xe4e6e8);
  }
  add(b: Building) {
    // a landmark with a model of its own is kept in separate meshes, so the model can replace exactly this building and nothing else
    const was = this.m.group; if (landmarkOverride(b)?.glb) this.m.group = b.id; try { this.addInner(b); } finally { this.m.group = was; }
  }
  private addInner(b: Building) {
    const r = rng(hash(b.id)); if (b.style === 'canopy') return this.canopy(b); this.slab(b); if (b.style === 'garage') return this.garage(b); if (b.roof === 'hip') return this.hip(b);
    const P = b.parapet ?? b.top + 0.35, white = b.landmark || /PE|LCW|RSS/.test(b.ref + (b.aliases[0] ?? '').toUpperCase()), wc = b.style === 'modern' ? [0xe9e4da, 0xd8d2c6][hash(b.id) % 2] : b.style === 'trianon' ? 0xffffff : stuccoTint(b.id);
    const mlc = b.ref === 'MLC'; const lm = landmarkOverride(b); this.core(b, P, b.name === 'Planetarium' ? 0xe4e3de : roofColour(b.id, white ? 0xd6d3cc : 0x8d8c86), 'stucco', mlc ? 0xe9eaea : b.ref === 'VPAC' ? 0xcf8f68 : wc, lm); if (lm?.dome) this.dome(lm.dome.e, lm.dome.n, lm.dome.sphere, lm.dome.apex, P - 0.1, lm.dome.colour); if (mlc) this.mlcRoof(b); for (const k of b.modules) this.arcade(b, k, r);
    // walls with no arcade in front
    const near = (p: P2) => b.modules.some((k) => { const L = Math.hypot(k.b[0] - k.a[0], k.b[1] - k.a[1]), ux = (k.b[0] - k.a[0]) / L, uy = (k.b[1] - k.a[1]) / L, x = (p[0] - k.a[0]) * ux + (p[1] - k.a[1]) * uy, y = -(p[0] - k.a[0]) * uy + (p[1] - k.a[1]) * ux; return x > -0.5 && x < L + 0.5 && y > -0.5 && y < k.d + 0.6; });
    for (const raw of b.cores) { const poly = THREE.ShapeUtils.area(V2(raw)) > 0 ? raw : [...raw].reverse(); poly.forEach((p, i) => {
      const q = poly[(i + 1) % poly.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]); if (L < 4.5 || near([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2])) return; const f = Frame.edge(this.m, p, q), n = Math.max(1, Math.round(L / (b.style === 'modern' ? 4.2 : 4.6))), bay = L / n, H = P - b.floor, lv = Math.max(1, Math.floor(H / 4));
      if (b.style === 'deanza' && H < 4.8) { f.box('plain', -0.35, L + 0.35, -0.45, 0, P - 0.45, P + 0.1, WOOD, { bottom: true }); }
      for (let k = 0; k < n; k++) for (let l = 0; l < lv; l++) {
        const c = (k + 0.5) * bay, z = b.floor + (l * H) / lv, door = !l && k === Math.floor(n / 2), t = Math.min(z + 2.6, P - 0.5);
        if (door) { this.glazing(f, c - 0.9, c + 0.9, 0, z, t, { cols: 2, transom: z + 2.12, door: true }); const o = f.w(c, -1.2, 0); this.doors.push({ id: b.id, pos: [o[0], -o[2]] }); }
        else if (b.style === 'modern') this.glazing(f, c - bay * 0.38, c + bay * 0.38, 0, z + 0.9, z + 2.9, {}); else if (r() < 0.6) this.glazing(f, c - 0.9, c + 0.9, 0, z + 1.05, t, {});
      }
      if (mlc) for (let k = 0; k < n; k++) { const c = (k + 0.5) * bay; for (let l = 0; l < lv; l++) { const z = b.floor + (l * H) / lv; f.quad('plain', [c - bay * 0.38, -0.04, z + 2.95], [c + bay * 0.38, -0.04, z + 2.95], [c + bay * 0.38, -0.04, Math.min(P - 0.25, z + H / lv + 0.85)], [c - bay * 0.38, -0.04, Math.min(P - 0.25, z + H / lv + 0.85)], k % 3 === 2 ? 0xd7d9da : 0xa8402f); } }
      if (b.style === 'modern') for (let k = 0; k <= n; k++) f.box('stucco', k * bay - 0.22, k * bay + 0.22, -0.22, 0, b.floor - 0.4, P - 0.2, mlc ? 0xf0f1f1 : wc);
    }); }
    // building code plaques (text from the college map; exact mounting position estimated)
    const ref = b.ref || b.aliases[0]?.toUpperCase(); if (ref && !b.landmark) for (const k of b.modules.slice(0, 4)) { const f = Frame.edge(this.m, k.a, k.b); this.signs.push({ text: /^F1$/.test(ref) && b.name === 'F6' ? 'F6' : ref, pos: f.w(0.19, -0.26, b.floor + 2.75), yaw: Math.atan2(f.uy, f.ux), h: 0.42, kind: 'plaque' }); }
  }
}
type V3 = [number, number, number];
export const ROOF_GREY = GREY;
