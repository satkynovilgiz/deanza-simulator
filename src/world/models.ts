import * as THREE from 'three';
import { centroid, type Building } from './data';
import { landmarkOverride, LazyModels, MODEL_VERSION, type LandmarkOverride } from './landmarks';
import type { Mat } from './mesher';

/** Distances (m) at which a loaded model shows its detailed LOD0 and at which the merged procedural building takes back over. */
export const LOD0_NEAR = 180;
interface Entry { o: LandmarkOverride; at: THREE.Vector3; procedural: THREE.Object3D[]; model: THREE.Object3D | null; lod: 'procedural' | 'LOD0' | 'LOD1' }

/**
 * Original landmark models (public/models/*.glb, made by tools/landmarks/export.ts) loaded only when the camera comes near.
 * A model replaces exactly its building's procedural meshes (the builder keeps those apart, see Mesher.group), so surfaces are never drawn twice.
 * Until a model arrives, or if it is missing, damaged or from an older export, the procedural building stays.
 */
export class LandmarkModels {
  private list: Entry[] = []; private lazy: LazyModels<THREE.Object3D>; private t = 0;
  constructor(private scene: THREE.Scene, buildings: Building[], procedural: THREE.Object3D, mats: Record<Mat, THREE.Material>, base: string, private changed: () => void) {
    for (const b of buildings) {
      const o = landmarkOverride(b); if (!o?.glb) continue; const c = centroid(b.outline);
      this.list.push({ o, at: new THREE.Vector3(c[0], b.floor, -c[1]), procedural: procedural.children.filter((x) => x.userData.group === b.id), model: null, lod: 'procedural' });
    }
    this.lazy = new LazyModels(async (url) => {
      const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js'), g = await new GLTFLoader().loadAsync(base + url), root = g.scene.children[0];
      const v = (root?.userData as { version?: number } | undefined)?.version; if (!root || v !== MODEL_VERSION) throw new Error(`model version ${v ?? 'missing'}, expected ${MODEL_VERSION}`);
      if (!root.getObjectByName('LOD0') || !root.getObjectByName('LOD1')) throw new Error('model has no LOD0/LOD1');
      root.traverse((x) => {
        const me = x as THREE.Mesh; if (!me.isMesh) return;
        if (x.name === 'collision') { x.visible = false; return; }
        const k = (me.material as THREE.Material).name as Mat; if (mats[k]) me.material = mats[k]; // the app's shared materials and textures
        me.castShadow = k !== 'glass' && k !== 'slats' && k !== 'panel'; me.receiveShadow = true;
      });
      root.visible = false; return root;
    });
  }
  /** call every frame; does real work at most four times a second */
  update(cam: THREE.Vector3, dt: number) {
    this.t -= dt; if (this.t > 0) return; this.t = 0.25;
    for (const e of this.list) {
      const d = cam.distanceTo(e.at), near = e.o.glb!.near;
      if (!e.model && d < near) void this.lazy.want(e.o, d).then((m) => { if (m && !e.model) { e.model = m; this.scene.add(m); this.t = 0; this.changed(); } });
      const want: Entry['lod'] = !e.model || d > near * 1.15 ? 'procedural' : d < LOD0_NEAR ? 'LOD0' : 'LOD1';
      if (want === e.lod) continue; e.lod = want;
      for (const p of e.procedural) p.visible = want === 'procedural';
      if (e.model) { e.model.visible = want !== 'procedural'; e.model.getObjectByName('LOD0')!.visible = want === 'LOD0'; e.model.getObjectByName('LOD1')!.visible = want === 'LOD1'; }
      this.changed();
    }
  }
  /** for tests and the inspector */
  state() { return this.list.map((e) => ({ id: e.o.id, name: e.o.name, status: this.lazy.status(e.o.id), lod: e.lod, procedural: e.procedural.length, proceduralShown: e.procedural.some((x) => x.visible), errors: this.lazy.errors })); }
}
