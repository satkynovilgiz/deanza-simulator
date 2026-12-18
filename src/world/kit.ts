import { fine, type Frame } from './mesher';

/**
 * Modular architectural components for landmark models. Each works in a wall Frame (x along the wall, y inwards, z up, metres)
 * and writes into the frame's Mesher, so the same parts serve the GLB export (tools/landmarks) and, if wanted, the live builder.
 * Sizes are ordinary construction dimensions; anything read from a photo is said so where the part is used, not here.
 */
const DARK = 0x2b211c, METAL = 0x1c1c1e, MULLION = 0x2a2725;

/** Mission (two-piece barrel) tile roof between x0..x1 and eave y0 to ridge y1, height zt(y).
 *  Pans (concave) and caps (convex) alternate every `pitch` metres. Each course is one strip from eave to ridge, with a small step
 *  every `lap` metres where one tile overlaps the next. A course is 2 × `seg` faces wide, so a 70 m roof is a few thousand triangles. */
export function barrelRoof(f: Frame, x0: number, x1: number, y0: number, y1: number, zt: (y: number) => number, o: { pitch?: number; lap?: number; seg?: number; col?: number } = {}) {
  const pitch = o.pitch ?? 0.3, lap = o.lap ?? 0.42, seg = o.seg ?? 3, R = pitch * 0.36, col = o.col ?? 0xffffff;
  // an underlay first, so the gaps between courses never show the sky
  f.quad('plain', [x0, y0, zt(y0) - 0.01], [x1, y0, zt(y0) - 0.01], [x1, y1, zt(y1) - 0.01], [x0, y1, zt(y1) - 0.01], 0x5a3a2c);
  const steps: number[] = []; for (let y = y0; y < y1 - 1e-3; y += lap) steps.push(y); steps.push(y1);
  for (let x = x0 + pitch / 2, k = 0; x < x1 - pitch / 4; x += pitch / 2, k++) {
    const cap = k % 2 === 1, r = cap ? R : R * 1.15, lift = cap ? R * 0.55 : 0, tint = cap ? 0xffffff : 0xd9c9bf;
    for (let s = 0; s < steps.length - 1; s++) {
      const a = steps[s], b = steps[s + 1], za = zt(a) + lift, zb = zt(b) + lift, rise = 0.018; // each tile sits slightly proud of the one below at its lower end
      for (let i = 0; i < seg; i++) {
        const q0 = Math.PI * (i / seg), q1 = Math.PI * ((i + 1) / seg), c0 = Math.cos(q0), c1 = Math.cos(q1), h0 = Math.sin(q0) * r * (cap ? 1 : -0.6), h1 = Math.sin(q1) * r * (cap ? 1 : -0.6);
        const u0 = (x / 2.4) % 1, uv: [number, number][] = [[u0, a / 2.4], [u0 + 0.04, a / 2.4], [u0 + 0.04, b / 2.4], [u0, b / 2.4]];
        f.quad('tile', [x + c1 * r, a, za + h1 + rise], [x + c0 * r, a, za + h0 + rise], [x + c0 * r, b, zb + h0], [x + c1 * r, b, zb + h1], cap ? col : tint, uv, [0.86, 0.86, 1, 1]);
      }
      // the lower lip of the eave tiles gives the scalloped edge; further up the steps between courses are enough
      if (cap && s === 0) for (let i = 0; i < seg; i++) { const q0 = Math.PI * (i / seg), q1 = Math.PI * ((i + 1) / seg); f.quad('plain', [x + Math.cos(q0) * r, a, za + Math.sin(q0) * r + rise], [x + Math.cos(q1) * r, a, za + Math.sin(q1) * r + rise], [x + Math.cos(q1) * r, a, za + Math.sin(q1) * r * 0.2], [x + Math.cos(q0) * r, a, za + Math.sin(q0) * r * 0.2], 0x6b3426); }
    }
  }
}

/** Square stucco pier with a plinth and a projecting band below the beam, the way the Library's front piers meet the paving and the slat beam. */
export function pier(f: Frame, x: number, half: number, y0: number, y1: number, z0: number, z1: number) {
  f.box('stucco', x - half, x + half, y0, y1, z0, z1, 0xffffff, { ao: 0.8 });
  f.box('concrete', x - half - 0.04, x + half + 0.04, y0 - 0.04, y1 + 0.04, z0 - 0.05, z0 + 0.32, 0xe4ddd0);
  fine(f.m, () => f.box('stucco', x - half - 0.05, x + half + 0.05, y0 - 0.05, y1 + 0.05, z1 - 0.32, z1 - 0.18, 0xf6f1e8, { bottom: true }));
}

/** A row of separate timber slats (a brise-soleil) between x0..x1 at depth y, from z0 to z1. */
export function slatScreen(f: Frame, x0: number, x1: number, y: number, z0: number, z1: number, o: { pitch?: number; col?: number } = {}) {
  const p = o.pitch ?? 0.15, c = o.col ?? 0x5b3324;
  f.box('plain', x0, x1, y - 0.06, y + 0.16, z1 - 0.12, z1, DARK, { bottom: true }); f.box('plain', x0, x1, y - 0.06, y + 0.16, z0, z0 + 0.08, DARK, { bottom: true });
  fine(f.m, () => { for (let x = x0 + p / 2; x < x1 - p / 4; x += p) f.box('plain', x - 0.022, x + 0.022, y - 0.04, y + 0.12, z0 + 0.08, z1 - 0.12, c, { top: false }); });
  // behind the slats: the dark soffit, so the screen reads as open
  f.quad('plain', [x1, y + 0.4, z0], [x0, y + 0.4, z0], [x0, y + 0.4, z1], [x1, y + 0.4, z1], 0x2a1f19);
}

/** Glass wall in a deep reveal at wall plane y: stucco jambs, head and sill stand `depth` proud of the wall (towards -y), so the glass reads as
 *  set back and the surround casts a shadow line; mullions with depth, an optional transom bar, and door leaves with rails and push bars
 *  in the bays listed in `doors`. The glass uses the app's interior-mapped window material, so no room geometry is needed behind it. */
export function curtainWall(f: Frame, x0: number, x1: number, y: number, z0: number, z1: number, o: { cols: number; transom?: number; doors?: number[]; depth?: number }) {
  const d = o.depth ?? 0.3, n = o.cols, w = (x1 - x0) / n, gy = y - 0.03, fy = y - d, jw = 0.14;
  f.quad('glass', [x0, gy, z0], [x1, gy, z0], [x1, gy, z1], [x0, gy, z1]);
  // the surround: jambs and head as boxes from the wall plane out to fy
  f.box('stucco', x0 - jw, x0, fy, y, z0 - 0.02, z1 + jw, 0xf1ebe1, { ao: 0.85 }); f.box('stucco', x1, x1 + jw, fy, y, z0 - 0.02, z1 + jw, 0xf1ebe1, { ao: 0.85 }); f.box('stucco', x0, x1, fy, y, z1, z1 + jw, 0xebe4d9, { bottom: true });
  fine(f.m, () => {
    for (let i = 0; i <= n; i++) { const x = x0 + i * w; f.box('plain', x - 0.045, x + 0.045, gy - 0.15, gy, z0, z1, MULLION); }
    f.box('plain', x0, x1, gy - 0.15, gy, z1 - 0.09, z1, MULLION, { bottom: true }); f.box('plain', x0, x1, gy - 0.17, gy, z0, z0 + 0.1, MULLION);
    if (o.transom) f.box('plain', x0, x1, gy - 0.15, gy, o.transom, o.transom + 0.1, MULLION, { bottom: true });
    for (const i of o.doors ?? []) {
      const a = x0 + i * w, b = a + w, top = (o.transom ?? z0 + 2.2) - 0.02, m = (a + b) / 2;
      for (const [l, r] of [[a + 0.05, m - 0.01], [m + 0.01, b - 0.05]]) {
        f.box('plain', l, r, gy - 0.12, gy - 0.04, z0 + 0.02, z0 + 0.28, MULLION); f.box('plain', l, l + 0.07, gy - 0.12, gy - 0.04, z0, top, MULLION); f.box('plain', r - 0.07, r, gy - 0.12, gy - 0.04, z0, top, MULLION);
        f.box('plain', l, r, gy - 0.12, gy - 0.04, top - 0.08, top, MULLION, { bottom: true });
        const px = l < m ? r - 0.16 : l + 0.16; f.box('plain', Math.min(px, px + (l < m ? -0.5 : 0.5)), Math.max(px, px + (l < m ? -0.5 : 0.5)), gy - 0.2, gy - 0.14, z0 + 0.98, z0 + 1.03, 0xb9b4a8); // push bar
      }
    }
  });
}

/** Metal handrail: a round-ish rail along a polyline (x, y, z in frame space) on posts every `post` metres. */
export function handrail(f: Frame, pts: [number, number, number][], o: { post?: number; h?: number } = {}) {
  const h = o.h ?? 0.92, step = o.post ?? 1.4, r = 0.022;
  fine(f.m, () => {
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay, az] = pts[i], [bx, by, bz] = pts[i + 1], L = Math.hypot(bx - ax, by - ay); if (L < 1e-3) continue;
      // rail: a thin box section along the segment
      for (const [dz, dy] of [[r, 0], [-r, 0]]) f.quad('plain', [ax, ay + dy - r, az + h + dz], [bx, by + dy - r, bz + h + dz], [bx, by + dy + r, bz + h + dz], [ax, ay + dy + r, az + h + dz], METAL);
      f.quad('plain', [ax, ay - r, az + h - r], [bx, by - r, bz + h - r], [bx, by - r, bz + h + r], [ax, ay - r, az + h + r], METAL); f.quad('plain', [bx, by + r, bz + h - r], [ax, ay + r, az + h - r], [ax, ay + r, az + h + r], [bx, by + r, bz + h + r], METAL);
      const n = Math.max(1, Math.round(L / step)); for (let k = 0; k <= n; k++) { const t = k / n, x = ax + (bx - ax) * t, y = ay + (by - ay) * t, z = az + (bz - az) * t; f.box('plain', x - 0.022, x + 0.022, y - 0.022, y + 0.022, z, z + h, METAL); }
    }
  });
}

/** Lamp standard with a cluster of white globes on short arms. */
export function globeLamp(f: Frame, x: number, y: number, z: number, o: { h?: number; globes?: number } = {}) {
  const h = o.h ?? 3.6, g = o.globes ?? 4, R = 0.17;
  f.box('plain', x - 0.06, x + 0.06, y - 0.06, y + 0.06, z, z + h, METAL); f.box('plain', x - 0.12, x + 0.12, y - 0.12, y + 0.12, z, z + 0.4, METAL);
  const ball = (cx: number, cy: number, cz: number) => { // eight-sided ball: enough at the distance anyone sees it
    const ring = (k: number) => Array.from({ length: 8 }, (_, i) => { const q = (i / 8) * Math.PI * 2, e = (k / 4) * Math.PI - Math.PI / 2; return [cx + Math.cos(q) * Math.cos(e) * R, cy + Math.sin(q) * Math.cos(e) * R, cz + Math.sin(e) * R] as [number, number, number]; });
    for (let k = 0; k < 4; k++) { const a = ring(k), b = ring(k + 1); for (let i = 0; i < 8; i++) { const j = (i + 1) % 8; f.quad('plain', a[i], a[j], b[j], b[i], 0xf4f1e8); } }
  };
  for (let i = 0; i < g - 1; i++) { const q = (i / (g - 1)) * Math.PI * 2, ax = x + Math.cos(q) * 0.26, ay = y + Math.sin(q) * 0.26; f.box('plain', Math.min(x, ax) - 0.02, Math.max(x, ax) + 0.02, Math.min(y, ay) - 0.02, Math.max(y, ay) + 0.02, z + h - 0.06, z + h - 0.02, METAL); ball(ax, ay, z + h + 0.12); }
  ball(x, y, z + h + 0.32);
}

/** Packaged rooftop unit: casing, a darker base rail, louvred side and a fan ring on top (sizes from lidar roof objects). */
export function rooftopUnit(f: Frame, w: number, d: number, z: number, h: number) {
  f.box('plain', -w / 2, w / 2, -d / 2, d / 2, z, z + 0.12, 0x6e706f); f.box('plain', -w / 2 + 0.05, w / 2 - 0.05, -d / 2 + 0.05, d / 2 - 0.05, z + 0.12, z + h, 0xbfc1bf);
  fine(f.m, () => {
    for (let k = z + 0.35; k < z + h - 0.2; k += 0.12) f.box('plain', -w / 2 + 0.2, w / 2 - 0.2, -d / 2 + 0.02, -d / 2 + 0.05, k, k + 0.04, 0x8f9190);
    if (w > 1.2 && d > 1.2) { const r = Math.min(w, d) * 0.3; for (let i = 0; i < 12; i++) { const q0 = (i / 12) * Math.PI * 2, q1 = ((i + 1) / 12) * Math.PI * 2; f.quad('plain', [Math.cos(q0) * r, Math.sin(q0) * r, z + h + 0.01], [Math.cos(q1) * r, Math.sin(q1) * r, z + h + 0.01], [Math.cos(q1) * r, Math.sin(q1) * r, z + h + 0.12], [Math.cos(q0) * r, Math.sin(q0) * r, z + h + 0.12], 0x4a4c4b); } }
  });
}
