import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { CampusBuilder } from '../src/world/buildings';
import { centroid, parseManifest } from '../src/world/data';
import { landmarkOverride, MODEL_VERSION } from '../src/world/landmarks';
import { Mesher } from '../src/world/mesher';

const m = parseManifest(JSON.parse(readFileSync('public/world/campus.json', 'utf8')));
const lib = m.buildings.find((b) => b.landmark === 'library')!, cc = m.buildings.find((b) => b.landmark === 'campus-center')!;
const load = (f: string) => new Promise<THREE.Group>((ok, no) => { const b = readFileSync(f); new GLTFLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '', (g) => ok(g.scene), no); });
const tris = (o: THREE.Object3D) => { let n = 0; o.traverse((c) => { const g = (c as THREE.Mesh).geometry; if (g) n += (g.index?.count ?? g.attributes.position.count) / 3; }); return n; };

describe('landmark model file (public/models/library.glb)', async () => {
  const root = (await load('public/models/library.glb')).children[0];
  it('is the current export version and names its evidence', () => { expect(root.userData.version).toBe(MODEL_VERSION); expect(root.userData.id).toBe(lib.id); expect(root.userData.evidence).toMatch(/Dehartlearningcenter\.jpg/); });
  it('has a detailed LOD0, a lighter LOD1 and a separate collision mesh', () => {
    const l0 = root.getObjectByName('LOD0')!, l1 = root.getObjectByName('LOD1')!, c = root.getObjectByName('collision')!;
    expect(l0 && l1 && c).toBeTruthy(); expect(tris(l0)).toBeGreaterThan(tris(l1) * 5); expect(tris(c)).toBeGreaterThan(0);
  });
  it('sits on the mapped footprint at the measured floor height, not anywhere else', () => {
    const c = centroid(lib.outline); expect(root.position.x).toBeCloseTo(c[0], 2); expect(root.position.z).toBeCloseTo(-c[1], 2); expect(root.position.y).toBeCloseTo(lib.floor, 2);
    const box = new THREE.Box3().setFromObject(root.getObjectByName('LOD0')!), xs = lib.outline.map((p) => p[0]), ns = lib.outline.map((p) => p[1]);
    // the porch, steps and roof overhang reach a few metres past the walls, never more
    expect(box.min.x).toBeGreaterThan(Math.min(...xs) - 6); expect(box.max.x).toBeLessThan(Math.max(...xs) + 6); expect(-box.max.z).toBeGreaterThan(Math.min(...ns) - 6); expect(-box.min.z).toBeLessThan(Math.max(...ns) + 6);
  });
  it('uses only material names the app can map to its shared materials', () => {
    const names = new Set<string>(); root.traverse((x) => { const me = x as THREE.Mesh; if (me.isMesh) names.add((me.material as THREE.Material).name); });
    for (const n of names) expect(['stucco', 'tile', 'plain', 'glass', 'slats', 'concrete', 'panel', 'collision']).toContain(n);
  });
});

describe('procedural fallback for a landmark with a model', () => {
  it('keeps the landmark in its own meshes so the model replaces only that building', () => {
    const k = new CampusBuilder(); for (const b of m.buildings) k.add(b); const g = k.m.build({ stucco: new THREE.MeshBasicMaterial(), tile: new THREE.MeshBasicMaterial(), plain: new THREE.MeshBasicMaterial(), glass: new THREE.MeshBasicMaterial(), slats: new THREE.MeshBasicMaterial(), concrete: new THREE.MeshBasicMaterial(), panel: new THREE.MeshBasicMaterial(), timber: new THREE.MeshBasicMaterial(), metal: new THREE.MeshBasicMaterial() });
    // each building with a model has meshes of its own; no other building does
    const own = g.children.filter((c) => c.userData.group === lib.id), mine = g.children.filter((c) => c.userData.group === cc.id), others = g.children.filter((c) => c.userData.group && c.userData.group !== lib.id && c.userData.group !== cc.id);
    expect(own.length).toBeGreaterThan(2); expect(mine.length).toBeGreaterThan(2); expect(others).toHaveLength(0);
    expect(m.buildings.filter((b) => landmarkOverride(b)?.glb).map((b) => b.id).sort()).toEqual([lib.id, cc.id].sort());
  });
  it('the kit adds detail without changing the collision shapes the walking physics uses', () => {
    for (const x of [lib, cc]) { const a = new CampusBuilder(new Mesher(false)), b = new CampusBuilder(new Mesher(false)); b.kit = true; a.add(x); b.add(x); expect(b.colliders).toEqual(a.colliders); expect(b.doors).toEqual(a.doors); }
  });
});

describe('model validation (tools/landmarks/checks.ts)', async () => {
  const { checkModel } = await import('../tools/landmarks/checks');
  const fresh = async () => (await load('public/models/library.glb')).children[0];
  const fails = (r: ReturnType<typeof checkModel>) => r.issues.filter((i) => i.level === 'error').map((i) => i.check);
  it('passes the exported Library model', async () => { const r = checkModel(await fresh(), lib, { version: MODEL_VERSION }); expect(fails(r)).toEqual([]); expect(r.stats.duplicates).toBe(0); expect(r.stats.flipped).toBe(0); });
  // each broken copy must be caught by the check named for it
  const cases: [string, string, (r: THREE.Object3D) => void][] = [
    ['a missing LOD1', 'structure', (r) => r.remove(r.getObjectByName('LOD1')!)],
    ['an old export version', 'structure', (r) => { r.userData.version = MODEL_VERSION - 1; }],
    ['a model placed 3 m off its footprint', 'alignment', (r) => { r.position.x += 3; }],
    ['a model at the wrong floor height', 'alignment', (r) => { r.position.y += 0.5; }],
    ['a model exported at twice the scale', 'dimensions', (r) => r.getObjectByName('LOD0')!.scale.setScalar(2)],
    ['a model exported lying on its side', 'orientation', (r) => { r.getObjectByName('LOD0')!.rotation.x = Math.PI / 2; }],
    ['a model turned on its footprint', 'orientation', (r) => { r.getObjectByName('LOD0')!.rotation.y = Math.PI / 2; }],
    ['a model floating 3 m above the floor', 'ground', (r) => { r.getObjectByName('LOD0')!.position.y = 3; }],
    ['a model sunk 4 m into the ground', 'ground', (r) => { r.getObjectByName('LOD0')!.position.y = -4; }],
    ['an unknown material', 'materials', (r) => { (r.getObjectByName('LOD0')!.children[0] as THREE.Mesh).material = new THREE.MeshStandardMaterial({ name: 'brick' }); }],
    ['a texture with no image', 'materials', (r) => { const me = r.getObjectByName('LOD0')!.children[0] as THREE.Mesh; me.material = new THREE.MeshStandardMaterial({ name: 'stucco', map: new THREE.Texture() }); }],
    ['a duplicated mesh (z-fighting)', 'surfaces', (r) => { const l = r.getObjectByName('LOD0')!; for (const c of l.children.slice()) l.add(c.clone()); }],
    ['faces wound inside out', 'surfaces', (r) => r.getObjectByName('LOD0')!.traverse((x) => { const g = (x as THREE.Mesh).geometry; if (!g) return; const ix = g.index!; for (let i = 0; i < ix.count; i += 3) { const t = ix.getX(i); ix.setX(i, ix.getX(i + 1)); ix.setX(i + 1, t); } })],
    ['collision boxes larger than the building', 'colliders', (r) => r.getObjectByName('collision')!.scale.set(1.4, 1, 1.4)],
    ['collision covering only part of the building', 'colliders', (r) => r.getObjectByName('collision')!.scale.set(0.5, 1, 0.5)],
  ];
  for (const [what, check, breakIt] of cases) it(`catches ${what}`, async () => { const r = await fresh(); breakIt(r); expect(fails(checkModel(r, lib, { version: MODEL_VERSION }))).toContain(check); });
});

describe('Campus Center model file (public/models/campus-center.glb)', async () => {
  const { checkModel } = await import('../tools/landmarks/checks');
  const root = (await load('public/models/campus-center.glb')).children[0];
  it('passes every model check and names the photo it is based on, with its date', () => {
    const r = checkModel(root, cc, { version: MODEL_VERSION }); expect(r.issues.filter((i) => i.level === 'error')).toEqual([]);
    expect(root.userData.id).toBe(cc.id); expect(root.userData.evidence).toMatch(/campuscenter_rainbow_20181128\.jpg \(2018-11-28\)/); expect(root.userData.evidence).toMatch(/estimated/);
  });
  it('draws the photographed greenhouse as glass with bars, not flat dark panels', () => {
    let glass = 0, bars = 0; root.getObjectByName('LOD0')!.traverse((x) => { const me = x as THREE.Mesh; if (!me.isMesh) return; const n = (me.material as THREE.Material).name; if (n === 'glass') glass += tris(me); if (n === 'plain' && me.name.includes('detail')) bars += tris(me); });
    expect(glass).toBeGreaterThan(20); expect(bars).toBeGreaterThan(glass * 10);
  });
  it('only the photographed front gets the heavy detail: LOD1 stays light', () => { expect(tris(root.getObjectByName('LOD1')!)).toBeLessThan(4000); expect(tris(root.getObjectByName('LOD0')!)).toBeLessThan(45000); });
});
