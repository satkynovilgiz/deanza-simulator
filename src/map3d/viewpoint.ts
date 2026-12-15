import type { Pose } from './orbit';

/** Footprint in campus coordinates (e, n); world x = e, world z = −n. */
export interface Solid { id: string; outline: [number, number][]; floor: number; top: number }
/** A tree crown as an ellipsoid: centre (x, cy, z), horizontal radius r, vertical half-height hh. World coordinates. */
export interface Crown { x: number; z: number; cy: number; r: number; hh: number }
export interface ViewInput {
  b: Solid; others: Solid[]; crowns: Crown[];
  /** ground height under the target */
  ground: number;
  /** current orbit azimuth; staying near it keeps the flight short */
  az: number;
  /** direction from the building towards its entrance, in world x/z, if known; `sure` when the entrance is checked against references */
  entrance?: { dx: number; dz: number; sure: boolean };
  /** vertical field of view in degrees and the aspect of the part of the window the panel leaves free */
  fov: number; aspect: number;
}
export interface View { pose: Pose; score: number; /** share of camera-facing sample points not hidden */ visible: number; /** share of all wall sample points seen */ facade: number; blockedCam: boolean }
/** what a candidate sees; independent of where the camera is now, so it can be cached per building */
export interface Candidate { az: number; tilt: number; dist: number; visible: number; facade: number; blockedCam: boolean }

/** 16 directions; tilt is measured from straight down, so 0.5 looks down over the trees and 1.1 is a low, oblique view */
export const AZ = 16, TILTS = [0.5, 0.72, 0.92, 1.1];
const PREFER_TILT = 0.92;

/** Crown shape for a surveyed tree. Conifers (the campus redwoods) carry foliage almost to the ground; broadleaf crowns start higher. */
export function crownOf(t: { x: number; y: number; z: number; h: number; r: number }, conifer: boolean): Crown {
  return conifer ? { x: t.x, z: t.z, cy: t.y + t.h * 0.55, r: t.r * 0.95, hh: t.h * 0.47 } : { x: t.x, z: t.z, cy: t.y + t.h * 0.62, r: t.r * 0.92, hh: t.h * 0.4 };
}

/** points on the building to look for: wall midpoints and corners at two heights, plus the roof */
export function samples(b: Solid) {
  const o = b.outline, h = Math.max(3, b.top - b.floor), pts: { x: number; y: number; z: number; nx: number; nz: number }[] = [];
  let area = 0; for (let i = 0, j = o.length - 1; i < o.length; j = i++) area += o[j][0] * o[i][1] - o[i][0] * o[j][1]; const ccw = area > 0;
  const step = Math.max(1, Math.floor(o.length / 10));
  for (let i = 0; i < o.length; i += step) {
    const a = o[i], c = o[(i + 1) % o.length], L = Math.hypot(c[0] - a[0], c[1] - a[1]); if (L < 2) continue;
    // outward normal in (e, n), then in world x/z
    let ne = (c[1] - a[1]) / L, nn = -(c[0] - a[0]) / L; if (!ccw) { ne = -ne; nn = -nn; }
    const me = (a[0] + c[0]) / 2 + ne * 0.3, mn = (a[1] + c[1]) / 2 + nn * 0.3;
    for (const k of [0.3, 0.75]) pts.push({ x: me, y: b.floor + h * k, z: -mn, nx: ne, nz: -nn });
  }
  let ce = 0, cn = 0; for (const p of o) { ce += p[0]; cn += p[1]; } ce /= o.length; cn /= o.length;
  pts.push({ x: ce, y: b.top + 0.3, z: -cn, nx: 0, nz: 0 });
  return { pts, centre: { x: ce, z: -cn }, radius: Math.max(...o.map((p) => Math.hypot(p[0] - ce, p[1] - cn))), h };
}

/** does the segment from p to q pass through the crown? */
export function hitsCrown(px: number, py: number, pz: number, qx: number, qy: number, qz: number, c: Crown) {
  // scale to a unit sphere, then segment–sphere
  const ax = (px - c.x) / c.r, ay = (py - c.cy) / c.hh, az = (pz - c.z) / c.r, dx = (qx - px) / c.r, dy = (qy - py) / c.hh, dz = (qz - pz) / c.r;
  const A = dx * dx + dy * dy + dz * dz, B = 2 * (ax * dx + ay * dy + az * dz), C = ax * ax + ay * ay + az * az - 1; if (C < 0) return true;
  const D = B * B - 4 * A * C; if (D < 0) return false; const t = (-B - Math.sqrt(D)) / (2 * A); return t > 0 && t < 1;
}
/** does the segment pass through another building below its roof? Tests where it crosses the footprint edges. */
function hitsSolid(px: number, py: number, pz: number, qx: number, qy: number, qz: number, s: Solid) {
  const o = s.outline, pe = px, pn = -pz, de = qx - px, dn = -(qz - pz);
  for (let i = 0, j = o.length - 1; i < o.length; j = i++) {
    const ae = o[j][0], an = o[j][1], be = o[i][0] - ae, bn = o[i][1] - an, den = de * bn - dn * be; if (Math.abs(den) < 1e-9) continue;
    const t = ((ae - pe) * bn - (an - pn) * be) / den, u = ((ae - pe) * dn - (an - pn) * de) / den;
    if (t > 0.001 && t < 0.999 && u >= 0 && u <= 1 && py + (qy - py) * t < s.top) return true;
  }
  return false;
}
/** 2D distance from point (x, z) to the segment a–b */
function segDist(x: number, z: number, ax: number, az: number, bx: number, bz: number) {
  const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(ax + dx * t - x, az + dz * t - z);
}

/** camera position for a pose, matching OrbitCamera's placement */
export function eye(p: Pose, y: number) { const s = Math.sin(p.tilt) * p.dist; return { x: p.x - Math.sin(p.az) * s, y: y + Math.cos(p.tilt) * p.dist, z: p.z + Math.cos(p.az) * s }; }

/** distance at which the building's bounding sphere fills the usable part of the window with some margin */
export function fitDistance(b: Solid, fov: number, aspect: number) {
  const { radius, h } = samples(b), R = Math.hypot(radius, h / 2) + 4, half = (Math.min(fov, 2 * (Math.atan(Math.tan((fov * Math.PI) / 360) * aspect) * 180) / Math.PI) * Math.PI) / 360;
  return Math.min(520, Math.max(110, (R / Math.sin(half)) * 1.25));
}

/** Visibility of the building from every candidate direction and tilt. Independent of the current camera, so callers may cache it per building and window shape. */
export function candidates(v: Omit<ViewInput, 'az' | 'entrance'>): Candidate[] {
  const { pts, centre, radius, h } = samples(v.b), R = Math.hypot(radius, h / 2) + 4, dist = fitDistance(v.b, v.fov, v.aspect), reach = dist + R;
  const crowns = v.crowns.filter((c) => Math.hypot(c.x - centre.x, c.z - centre.z) < reach + c.r);
  const others = v.others.filter((s) => s.id !== v.b.id && s.outline.some((p) => Math.hypot(p[0] - centre.x, -p[1] - centre.z) < reach));
  const walls = pts.filter((p) => p.nx || p.nz).length, out: Candidate[] = [];
  for (let i = 0; i < AZ; i++) for (const tilt of TILTS) {
    const az = (i / AZ) * Math.PI * 2, e = eye({ x: centre.x, z: centre.z, dist, az, tilt }, v.ground);
    // only crowns and buildings near the line of sight can hide anything
    const cs = crowns.filter((c) => segDist(c.x, c.z, e.x, e.z, centre.x, centre.z) < c.r + radius + 1), os = others.filter((s) => s.outline.some((p) => segDist(p[0], -p[1], e.x, e.z, centre.x, centre.z) < radius + 30));
    let seen = 0, facing = 0, wallSeen = 0;
    for (const p of pts) {
      const faces = p.nx === 0 && p.nz === 0 ? e.y > p.y : (e.x - p.x) * p.nx + (e.z - p.z) * p.nz > 0; if (!faces) continue; facing++;
      if (!cs.some((c) => hitsCrown(e.x, e.y, e.z, p.x, p.y, p.z, c)) && !os.some((s) => hitsSolid(e.x, e.y, e.z, p.x, p.y, p.z, s))) { seen++; if (p.nx || p.nz) wallSeen++; }
    }
    out.push({ az, tilt, dist, visible: facing ? seen / facing : 0, facade: walls ? wallSeen / walls : 0, blockedCam: cs.some((c) => hitsCrown(e.x, e.y, e.z, e.x, e.y + 0.01, e.z, c)) });
  }
  return out;
}

/** Ranks candidates for the current camera: least hidden first, then showing two walls, the entrance side, a short turn and a familiar tilt. */
export function rank(cands: Candidate[], b: Solid, az: number, entrance?: ViewInput['entrance']): View[] {
  const { centre } = samples(b);
  return cands.map((c) => {
    const turn = Math.abs(Math.atan2(Math.sin(c.az - az), Math.cos(c.az - az))) / Math.PI;
    // camera on the entrance side: camera direction from the target is (−sin az, cos az)
    const ent = entrance ? Math.max(0, (-Math.sin(c.az) * entrance.dx + Math.cos(c.az) * entrance.dz) / (Math.hypot(entrance.dx, entrance.dz) || 1)) * (entrance.sure ? 0.6 : 0.25) : 0;
    // looking almost straight down is a fallback for buildings ringed by trees: it costs more than a low view would, but less than a hidden building
    const score = c.visible * 3 + c.facade * 1.5 + ent - turn * 0.35 - Math.abs(c.tilt - PREFER_TILT) * 0.55 - (c.blockedCam ? 2 : 0);
    return { pose: { x: centre.x, z: centre.z, dist: c.dist, az: Math.atan2(Math.sin(c.az), Math.cos(c.az)), tilt: c.tilt }, score, visible: c.visible, facade: c.facade, blockedCam: c.blockedCam };
  }).sort((a, b) => b.score - a.score);
}

/** Scores candidate viewpoints round a building and returns them best first. */
export function views(v: ViewInput): View[] { return rank(candidates(v), v.b, v.az, v.entrance); }

/** Keeps candidate evaluations per building and window shape; turning the map only re-ranks them. */
export class ViewCache {
  private m = new Map<string, Candidate[]>(); hits = 0; misses = 0;
  best(v: ViewInput): View {
    const k = `${v.b.id}|${v.fov}|${v.aspect.toFixed(2)}`; let c = this.m.get(k);
    if (c) this.hits++; else { this.misses++; c = candidates(v); this.m.set(k, c); if (this.m.size > 64) this.m.delete(this.m.keys().next().value!); }
    return rank(c, v.b, v.az, v.entrance)[0];
  }
}
