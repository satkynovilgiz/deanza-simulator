import type RAPIER_NS from '@dimforge/rapier3d-compat';
type RAPIER = typeof RAPIER_NS;
/** Rapier (about 4.3 MB minified, mostly its WebAssembly inlined as base64) is fetched on first use, not with the map */
let RAPIER: RAPIER;
let loading: Promise<RAPIER> | null = null;
/** starts the download without waiting for it; safe to call many times */
export const loadRapier = () => (loading ??= import('@dimforge/rapier3d-compat').then(async (m) => { await m.default.init(); return (RAPIER = m.default); }));
import * as THREE from 'three';
import type { Collider } from '../world/buildings';

export const STEP = 1 / 60;
export interface GroundGrid { cols: number; rows: number; w: number; n: number; h: Float32Array }
const G_WORLD = 0x0001, G_BODY = 0x0002;
/** membership << 16 | filter */
const groups = (m: number, f: number) => (m << 16) | f;

export class Physics {
  world!: RAPIER_NS.World; body!: RAPIER_NS.RigidBody; capsule!: RAPIER_NS.Collider; kcc!: RAPIER_NS.KinematicCharacterController; private ball!: RAPIER_NS.Ball; private probe!: RAPIER_NS.Capsule;
  static readonly R = 0.3; static readonly HALF = 0.56; static readonly FOOT = Physics.R + Physics.HALF;
  static async create(g: GroundGrid, cols: Collider[]) {
    await loadRapier(); const p = new Physics(); p.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 }); p.world.timestep = STEP;
    // heightfield is column-major: rows run along +Z, columns along +X, centred on its origin
    const nr = g.rows - 1, nc = g.cols - 1, h = new Float32Array(g.rows * g.cols); for (let c = 0; c < g.cols; c++) for (let r = 0; r < g.rows; r++) h[c * g.rows + r] = g.h[r * g.cols + c];
    const q = groups(G_WORLD, 0xffff);
    p.world.createCollider(RAPIER.ColliderDesc.heightfield(nr, nc, h, { x: nc, y: 1, z: nr }).setTranslation(g.w + nc / 2, 0, -g.n + nr / 2).setCollisionGroups(q));
    for (const c of cols) {
      if (c.t === 'box') { if (c.hx < 0.01 || c.hy < 0.01 || c.hz < 0.01) continue; p.world.createCollider(RAPIER.ColliderDesc.cuboid(c.hx, c.hy, c.hz).setTranslation(c.x, c.y, c.z).setRotation({ x: 0, y: Math.sin(c.yaw / 2), z: 0, w: Math.cos(c.yaw / 2) }).setCollisionGroups(q)); }
      else p.world.createCollider(RAPIER.ColliderDesc.trimesh(new Float32Array(c.v), new Uint32Array(c.i)).setCollisionGroups(q));
    }
    p.body = p.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased()); p.capsule = p.world.createCollider(RAPIER.ColliderDesc.capsule(Physics.HALF, Physics.R).setCollisionGroups(groups(G_BODY, G_WORLD)), p.body);
    const k = (p.kcc = p.world.createCharacterController(0.02)); k.enableAutostep(0.34, 0.18, false); k.enableSnapToGround(0.32); k.setMaxSlopeClimbAngle((48 * Math.PI) / 180); k.setMinSlopeSlideAngle((52 * Math.PI) / 180); k.setSlideEnabled(true);
    p.ball = new RAPIER.Ball(0.22); p.probe = new RAPIER.Capsule(Physics.HALF - 0.1, Physics.R - 0.03); p.world.step(); return p;
  }
  /** moves the capsule from a foot position; returns the corrected displacement and whether it stands on ground */
  move(foot: THREE.Vector3, d: THREE.Vector3) {
    this.body.setTranslation({ x: foot.x, y: foot.y + Physics.FOOT, z: foot.z }, false); this.capsule.setTranslation({ x: foot.x, y: foot.y + Physics.FOOT, z: foot.z });
    this.kcc.computeColliderMovement(this.capsule, d, RAPIER.QueryFilterFlags.EXCLUDE_KINEMATIC, groups(G_BODY, G_WORLD)); const m = this.kcc.computedMovement(); d.set(m.x, m.y, m.z); return this.kcc.computedGrounded();
  }
  /** distance a small camera sphere can travel along dir before touching the world */
  cameraCast(o: THREE.Vector3, dir: THREE.Vector3, max: number) { const h = this.world.castShape(o, { x: 0, y: 0, z: 0, w: 1 }, dir, this.ball, 0.02, max, true, undefined, groups(G_BODY, G_WORLD)); return h ? Math.max(0, h.time_of_impact) : max; }
  free(foot: THREE.Vector3) { return !this.world.intersectionWithShape({ x: foot.x, y: foot.y + Physics.FOOT + 0.12, z: foot.z }, { x: 0, y: 0, z: 0, w: 1 }, this.probe, undefined, groups(G_BODY, G_WORLD)); }
  /** height of the first surface below (x, z) starting at y */
  /** A vertical ray at exactly whole-metre x or z can pass between the 1 m heightfield cells and hit nothing (seen along whole lines
   *  beside the Library), so a miss is retried a few millimetres off the cell edge. */
  ground(x: number, y: number, z: number, max = 60) {
    for (const [dx, dz] of [[0, 0], [0.0031, 0.0017]]) { const h = this.world.castRay(new RAPIER.Ray({ x: x + dx, y, z: z + dz }, { x: 0, y: -1, z: 0 }), max, true, undefined, groups(G_BODY, G_WORLD)); if (h) return y - h.timeOfImpact; }
    return null;
  }
  blocked(a: THREE.Vector3, b: THREE.Vector3) { const d = b.clone().sub(a), L = d.length(); if (L < 1e-3) return false; d.divideScalar(L); return !!this.world.castRay(new RAPIER.Ray(a, d), L, true, undefined, groups(G_BODY, G_WORLD)); }
  free_() { this.world.free(); }
}
