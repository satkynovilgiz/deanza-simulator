import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { archedArcade, corridorCanopy, entranceDoors, parapetCap, piercedWall, punchedWindow, ramp, roundColumn, signPanel, slopedGlazing, stairFlight, timberFascia, wallLight } from '../src/world/kit';
import { Frame, Mesher, type Mat } from '../src/world/mesher';

const mats = () => Object.fromEntries(['stucco', 'tile', 'plain', 'glass', 'slats', 'concrete', 'panel', 'timber', 'metal'].map((k) => [k, new THREE.MeshBasicMaterial({ name: k })])) as unknown as Record<Mat, THREE.Material>;
/** builds what `draw` writes into a frame running east from the origin (outside is south, -y in the frame, +z in three's space) */
const build = (draw: (f: Frame) => void) => { const m = new Mesher(false), f = new Frame(m, [0, 0], 1, 0); draw(f); return m.build(mats()); };
const faces = (g: THREE.Object3D) => { const out: { c: THREE.Vector3; n: THREE.Vector3; mat: string }[] = []; g.traverse((x) => { const me = x as THREE.Mesh; if (!me.isMesh) return; const p = me.geometry.attributes.position, ix = me.geometry.index; const cnt = ix ? ix.count : p.count; for (let i = 0; i < cnt; i += 3) { const v = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(p, ix ? ix.getX(i + k) : i + k)); const n = new THREE.Vector3().crossVectors(v[1].clone().sub(v[0]), v[2].clone().sub(v[0])); if (n.lengthSq() < 1e-12) continue; out.push({ c: v[0].add(v[1]).add(v[2]).divideScalar(3), n: n.normalize(), mat: (me.material as THREE.Material).name }); } }); return out; };

describe('architecture kit (Phase 6 parts)', () => {
  it('a pierced wall faces outwards on both sides and has reveals round the opening', () => {
    const fs = faces(build((f) => piercedWall(f, 'stucco', [[0, 0], [4, 0], [4, 3], [0, 3]], [[[1, 0.5], [3, 0.5], [3, 2.5], [1, 2.5]]], -0.3, 0)));
    const outer = fs.filter((x) => Math.abs(x.c.z - 0.3) < 1e-6), inner = fs.filter((x) => Math.abs(x.c.z) < 1e-6 && Math.abs(x.n.z) > 0.9);
    expect(outer.length).toBeGreaterThan(0); expect(outer.every((x) => x.n.z > 0.99)).toBe(true); expect(inner.every((x) => x.n.z < -0.99)).toBe(true);
    // reveals: faces inside the opening, pointing into it
    const rev = fs.filter((x) => x.c.x > 0.99 && x.c.x < 3.01 && -x.c.z < 0.01 && -x.c.z > -0.31 && x.c.y > 0.49 && x.c.y < 2.51 && Math.abs(x.n.z) < 0.01);
    expect(rev.length).toBe(8); for (const r of rev) expect(new THREE.Vector3(2 - r.c.x, 1.5 - r.c.y, 0).dot(r.n)).toBeGreaterThan(0);
    // the wall's own edges face away from it
    const edge = fs.filter((x) => Math.abs(x.n.z) < 0.01 && (x.c.x < 0.01 || x.c.x > 3.99 || x.c.y < 0.01 || x.c.y > 2.99)); expect(edge.length).toBe(8); for (const e of edge) expect(new THREE.Vector3(e.c.x - 2, e.c.y - 1.5, 0).dot(e.n)).toBeGreaterThan(0);
    // and nothing is drawn across the opening itself
    expect(fs.some((x) => Math.abs(x.n.z) > 0.9 && x.c.x > 1.05 && x.c.x < 2.95 && x.c.y > 0.55 && x.c.y < 2.45)).toBe(false);
  });
  it('an arcade has one open arch per bay', () => {
    const fs = faces(build((f) => archedArcade(f, 0, 12, -0.4, 0, 0, 4, 3, 1.1, 2.2)));
    for (const cx of [2, 6, 10]) expect(fs.some((x) => Math.abs(x.n.z) > 0.9 && Math.abs(x.c.x - cx) < 0.6 && x.c.y > 0.3 && x.c.y < 2.6)).toBe(false);
    expect(fs.some((x) => Math.abs(x.n.z) > 0.9 && Math.abs(x.c.x - 4) < 0.6 && x.c.y < 2)).toBe(true); // the pier between arches is solid
  });
  it('stairs and ramps return a walking slope that matches what is drawn', () => {
    let c: ReturnType<typeof stairFlight> | undefined; build((f) => { c = stairFlight(f, 0, 3, 0, 1, 5, 0.36, 0.15); });
    const v = c!.v, zs = [v[1], v[4], v[7], v[10]]; expect(Math.max(...zs) - Math.min(...zs)).toBeCloseTo(0.75, 5); expect(Math.hypot(v[0] - v[9], v[2] - v[11])).toBeCloseTo(1.8, 5);
    let r: ReturnType<typeof ramp> | undefined; build((f) => { r = ramp(f, 0, 1.5, 0, 0.5, -6, 0); }); const rz = [r!.v[1], r!.v[4], r!.v[7], r!.v[10]]; expect(Math.max(...rz) - Math.min(...rz)).toBeCloseTo(0.5, 5);
    // the ramp's walking surface faces up
    const t = r!.v, a = new THREE.Vector3(t[0], t[1], t[2]), b = new THREE.Vector3(t[3], t[4], t[5]), cc = new THREE.Vector3(t[6], t[7], t[8]), n = new THREE.Vector3().crossVectors(cc.clone().sub(a), b.clone().sub(a)); expect(n.y).toBeGreaterThan(0);
  });
  it('sloped glazing is glass with raised bars, not one dark slab', () => {
    const g = build((f) => slopedGlazing(f, 0, 3.6, -4, 2.4, 0, 4.2, 4)), fs = faces(g);
    expect(fs.filter((x) => x.mat === 'glass').length).toBe(2); expect(fs.filter((x) => x.mat === 'plain').length).toBeGreaterThan(20);
    expect(fs.filter((x) => x.mat === 'glass').every((x) => x.n.y > 0.5 && x.n.z > 0)).toBe(true); // glass faces up and out
  });
  it('every part draws something and stays where it was put', () => {
    const parts: [string, (f: Frame) => void][] = [
      ['column', (f) => roundColumn(f, 1, -1, 0.2, 0, 3)], ['window', (f) => punchedWindow(f, 0, 2, 0, 1, 2.2)], ['entrance', (f) => entranceDoors(f, 0, 2, 0, 0, 3)],
      ['canopy', (f) => corridorCanopy(f, 0, 10, -3, 0, 0, 3)], ['fascia', (f) => timberFascia(f, 0, 4, -0.2, 2, 2.6)], ['parapet', (f) => parapetCap(f, 0, 10, 0, 6)],
      ['sign', (f) => signPanel(f, 1, 0, 2, 1.2, 0.4)], ['light', (f) => wallLight(f, 1, 0, 2)],
    ];
    for (const [name, draw] of parts) { const box = new THREE.Box3().setFromObject(build(draw)); expect(box.isEmpty(), name).toBe(false); expect(box.min.x, name).toBeGreaterThan(-1); expect(box.max.x, name).toBeLessThan(11); expect(box.min.y, name).toBeGreaterThan(-0.5); }
  });
});
