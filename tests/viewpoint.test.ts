import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { place } from '../src/map3d/orbit';
import { candidates, crownOf, eye, fitDistance, hitsCrown, rank, samples, ViewCache, views, type Crown, type Solid } from '../src/map3d/viewpoint';

// a 24 m square, 10 m tall building centred on the origin (campus e, n)
const sq = (id: string, e: number, n: number, s: number, top: number): Solid => ({ id, outline: [[e - s, n - s], [e + s, n - s], [e + s, n + s], [e - s, n + s]], floor: 0, top });
const B = sq('b', 0, 0, 12, 10), base = { b: B, others: [] as Solid[], crowns: [] as Crown[], ground: 0, az: 0, fov: 42, aspect: 1.4 };
// camera direction from the target in world x/z for an orbit azimuth
const side = (az: number) => ({ x: -Math.sin(az), z: Math.cos(az) });

describe('landmark viewpoint', () => {
  it('places the eye exactly where the orbit camera puts it', () => {
    const p = { x: 3, z: -7, dist: 200, az: 0.7, tilt: 0.9 }, v = new THREE.Vector3(); place(p, 5, v, new THREE.Quaternion()); const e = eye(p, 5);
    expect(Math.hypot(e.x - v.x, e.y - v.y, e.z - v.z)).toBeLessThan(1e-9);
  });
  it('samples walls on every side and the roof', () => { const s = samples(B); expect(s.pts.length).toBeGreaterThanOrEqual(9); expect(s.pts.filter((p) => !p.nx && !p.nz)).toHaveLength(1); expect(new Set(s.pts.map((p) => `${Math.sign(p.nx)},${Math.sign(p.nz)}`)).size).toBe(5); });
  it('stays near the current direction when nothing is in the way, turning only to show two walls', () => { const v = views(base)[0]; expect(Math.abs(v.pose.az)).toBeLessThan(Math.PI / 4 + 0.01); expect(v.visible).toBe(1); expect(v.facade).toBeGreaterThanOrEqual(0.5); });
  it('goes round to the open side when trees hide the near side', () => {
    // a dense row of crowns south of the building, where an azimuth of 0 puts the camera
    const crowns: Crown[] = []; for (let x = -70; x <= 70; x += 7) for (const z of [18, 27, 36, 45]) crowns.push({ x, z, cy: 15, r: 5, hh: 11 }); // 26 m tall
    const v = views({ ...base, crowns })[0], s = side(v.pose.az); expect(s.z).toBeLessThan(0.3); expect(v.visible).toBeGreaterThan(0.8);
    const blocked = views({ ...base, crowns }).find((x) => Math.abs(x.pose.az) < 0.01 && x.pose.tilt < 0.8)!; expect(blocked.visible).toBeLessThan(v.visible);
  });
  it('avoids looking through a taller neighbour', () => {
    const tower = sq('t', 0, -45, 15, 40); // 40 m tall, south of the building (n is −z... south is −n, so world +z)
    const all = views({ ...base, others: [tower] }), v = all[0], through = all.filter((x) => Math.abs(x.pose.az) < 0.01 && x.pose.tilt > 0.6); expect(v.visible).toBeGreaterThan(0.8); expect(Math.max(...through.map((x) => x.visible))).toBeLessThan(v.visible); expect(Math.abs(side(v.pose.az).x)).toBeGreaterThan(0.3); // low views from the tower's side only: the steep fallback legitimately sees over it
  });
  it('prefers the side with a checked entrance when views are otherwise equal', () => {
    const v = views({ ...base, az: 1.2, entrance: { dx: 1, dz: 0, sure: true } })[0]; expect(side(v.pose.az).x).toBeGreaterThan(0.5);
  });
  it('fits the building in a narrow viewport by standing further back', () => { const wide = views(base)[0].pose.dist, narrow = views({ ...base, aspect: 0.5 })[0].pose.dist; expect(narrow).toBeGreaterThan(wide); });
  it('never chooses a camera inside a tree crown if another is free', () => {
    const crowns: Crown[] = [{ x: 0, z: 0, cy: 150, r: 400, hh: 60 }]; // a cloud of leaves at camera height over everything to the south
    for (const v of views({ ...base, crowns }).slice(0, 1)) expect(v.blockedCam && views({ ...base, crowns }).some((x) => !x.blockedCam)).toBe(false);
  });
  it('looks down over a ring of tall trees when every low view is hidden, as at the Planetarium', () => {
    // 30 m conifers all round at 25–40 m, foliage from near the ground (the campus redwoods)
    const crowns: Crown[] = []; for (let a = 0; a < 6.28; a += 0.2) for (const R of [26, 34, 42]) crowns.push(crownOf({ x: Math.cos(a) * R, y: 0, z: Math.sin(a) * R, h: 30, r: 5 }, true));
    const v = views({ ...base, crowns })[0], low = views({ ...base, crowns }).filter((x) => x.pose.tilt >= 0.9);
    expect(v.pose.tilt).toBeLessThan(0.8); expect(v.visible).toBeGreaterThan(Math.max(...low.map((x) => x.visible)));
  });
  it('models conifer foliage down to a few metres, broadleaf crowns higher', () => {
    const t = { x: 0, y: 0, z: 0, h: 30, r: 5 }, c = crownOf(t, true), b = crownOf(t, false);
    expect(c.cy - c.hh).toBeLessThan(3); expect(b.cy - b.hh).toBeGreaterThan(6);
    // a line at 4 m height passing through the trunk hits the conifer, passes under the broadleaf crown
    expect(hitsCrown(-20, 4, 0, 20, 4, 0, c)).toBe(true); expect(hitsCrown(-20, 4, 0, 20, 4, 0, b)).toBe(false);
  });
  it('scores the same whatever the current heading; only the ranking changes', () => {
    const c = candidates(base); expect(c).toHaveLength(64); const r0 = rank(c, B, 0), r1 = rank(c, B, Math.PI);
    expect(Math.cos(r0[0].pose.az)).toBeGreaterThan(0.6); expect(Math.cos(r1[0].pose.az)).toBeLessThan(-0.6);
  });
  it('caches evaluations per building and window shape', () => {
    const k = new ViewCache(), a = k.best({ ...base, az: 0 }), b = k.best({ ...base, az: 2 }); expect(k.misses).toBe(1); expect(k.hits).toBe(1); expect(a.pose.az).not.toBeCloseTo(b.pose.az, 3);
    k.best({ ...base, aspect: 0.5 }); expect(k.misses).toBe(2);
  });
  it('frames the whole building inside the usable viewport', () => {
    for (const aspect of [0.5, 1, 1.8]) {
      const d = fitDistance(B, 42, aspect), { radius, h } = samples(B), R = Math.hypot(radius, h / 2), halfV = (21 * Math.PI) / 180, halfH = Math.atan(Math.tan(halfV) * aspect);
      expect(Math.asin(R / d)).toBeLessThan(Math.min(halfV, halfH));
    }
  });
});
