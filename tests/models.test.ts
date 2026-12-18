import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { CampusBuilder } from '../src/world/buildings';
import { centroid, parseManifest } from '../src/world/data';
import { landmarkOverride, MODEL_VERSION } from '../src/world/landmarks';
import { Mesher } from '../src/world/mesher';

const m = parseManifest(JSON.parse(readFileSync('public/world/campus.json', 'utf8')));
const lib = m.buildings.find((b) => b.landmark === 'library')!;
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
    const own = g.children.filter((c) => c.userData.group === lib.id), others = g.children.filter((c) => c.userData.group && c.userData.group !== lib.id);
    expect(own.length).toBeGreaterThan(2); expect(others).toHaveLength(0);
    expect(m.buildings.filter((b) => landmarkOverride(b)?.glb).map((b) => b.id)).toEqual([lib.id]);
  });
  it('the kit adds detail without changing the collision shapes the walking physics uses', () => {
    const a = new CampusBuilder(new Mesher(false)), b = new CampusBuilder(new Mesher(false)); b.kit = true; a.add(lib); b.add(lib);
    expect(b.colliders).toEqual(a.colliders);
  });
});
