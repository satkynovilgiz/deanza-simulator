// Builds the original landmark models from the campus data and the component kit, and writes them as GLB files to public/models/.
// Reproducible: the same campus.json and code always give the same files.  npm run models
//
// Each file holds three nodes under one root placed at the building's centroid and floor height:
//   LOD0       the detailed model (kit parts: barrel tiles, piers, recessed curtain walls, slats, rails, rooftop units)
//   LOD1       the lighter procedural model, without the fine detail meshes
//   collision  box hulls for walls, piers and steps; not drawn, for physics and tests
// Materials are named after the app's material library (stucco, tile, glass…). The app swaps them for its own shared materials on load,
// so the models carry geometry, vertex colours and UVs, and no textures of their own.
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseManifest } from '../../src/world/data';
import { CampusBuilder } from '../../src/world/buildings';
import { Mesher, type Mat } from '../../src/world/mesher';
import { centroid } from '../../src/world/data';
import { landmarkOverride, MODEL_VERSION } from '../../src/world/landmarks';

// GLTFExporter reads blobs through FileReader, which Node does not have
(globalThis as unknown as { FileReader: unknown }).FileReader = class { result: ArrayBuffer | string | null = null; onloadend: (() => void) | null = null; readAsArrayBuffer(b: Blob) { void b.arrayBuffer().then((r) => { this.result = r; this.onloadend?.(); }); } readAsDataURL(b: Blob) { void b.arrayBuffer().then((r) => { this.result = `data:${b.type};base64,${Buffer.from(r).toString('base64')}`; this.onloadend?.(); }); } };

const MATS: Mat[] = ['stucco', 'tile', 'plain', 'glass', 'slats', 'concrete', 'panel', 'timber', 'metal'];
const named = () => Object.fromEntries(MATS.map((k) => { const m = new THREE.MeshStandardMaterial({ name: k, vertexColors: true, roughness: 0.85 }); return [k, m]; })) as Record<Mat, THREE.Material>;
const tris = (o: THREE.Object3D) => { let n = 0; o.traverse((c) => { const g = (c as THREE.Mesh).geometry; if (g) n += (g.index?.count ?? g.attributes.position.count) / 3; }); return Math.round(n); };

const m = parseManifest(JSON.parse(readFileSync('public/world/campus.json', 'utf8')));
mkdirSync('public/models', { recursive: true });
const report: string[] = [];
for (const b of m.buildings) {
  const o = landmarkOverride(b); if (!o?.glb) continue;
  const c = centroid(b.outline), origin = new THREE.Vector3(c[0], b.floor, -c[1]), root = new THREE.Group(); root.name = o.name; root.position.copy(origin);
  const lod = (kit: boolean, name: string) => {
    const k = new CampusBuilder(new Mesher(false)); k.kit = kit; k.add(b); const g = k.m.build(named()); g.name = name;
    // LOD1 leaves out the fine-detail meshes (mullions, tile ends, rails)
    for (const ch of g.children.slice()) { const me = ch as THREE.Mesh; if (!kit && me.userData.detail) { g.remove(me); continue; } me.geometry.translate(-origin.x, -origin.y, -origin.z); me.geometry.computeBoundingSphere(); me.name = `${name}-${me.name.split('|')[0]}${me.userData.detail ? '-detail' : ''}`; me.userData = { detail: !!me.userData.detail };
      // vertex colours as normalised bytes: a quarter of the size, and colour precision is not needed beyond 8 bits
      const cl = me.geometry.getAttribute('color'); if (cl) { const u = new Uint8Array(cl.count * 3); for (let i = 0; i < u.length; i++) u[i] = Math.round(Math.min(1, Math.max(0, (cl.array as Float32Array)[i])) * 255); me.geometry.setAttribute('color', new THREE.BufferAttribute(u, 3, true)); } }
    return { g, colliders: k.colliders };
  };
  const l0 = lod(true, 'LOD0'), l1 = lod(false, 'LOD1');
  // collision: the builder's own box colliders, as closed boxes in one mesh
  const box = new THREE.BoxGeometry(2, 2, 2), parts: THREE.BufferGeometry[] = [];
  for (const k of l0.colliders) if (k.t === 'box') { const g = box.clone(); g.scale(k.hx, k.hy, k.hz); g.rotateY(k.yaw); g.translate(k.x - origin.x, k.y - origin.y, k.z - origin.z); parts.push(g.toNonIndexed()); }
  const pos = new Float32Array(parts.reduce((a, g) => a + g.attributes.position.array.length, 0)); let at = 0; for (const g of parts) { pos.set(g.attributes.position.array as Float32Array, at); at += g.attributes.position.array.length; }
  const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); const col = new THREE.Mesh(cg, new THREE.MeshBasicMaterial({ name: 'collision', visible: false })); col.name = 'collision';
  root.add(l0.g, l1.g, col);
  root.userData = { id: b.id, name: o.name, evidence: o.evidence, appearance: o.appearance, version: MODEL_VERSION, generator: 'tools/landmarks/export.ts (procedural, original)', lods: { LOD0: tris(l0.g), LOD1: tris(l1.g) }, colliders: parts.length };
  const glb = (await new GLTFExporter().parseAsync(root, { binary: true })) as ArrayBuffer, file = o.glb.url;
  writeFileSync(`public/${file}`, Buffer.from(glb));
  report.push(`${file}: ${(glb.byteLength / 1024).toFixed(0)} KB, LOD0 ${tris(l0.g)} triangles, LOD1 ${tris(l1.g)}, ${parts.length} collision boxes`);
}
console.log(report.join('\n') || 'no landmark has a model');
