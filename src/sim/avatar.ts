import * as THREE from 'three';

export interface Look { skin: number; hair: number; hairStyle: number; shirt: number; pants: number; shoes: number; backpack: boolean; packColor: number; build: number }
export const SKINS = [0xf3cfb3, 0xe2ad85, 0xc68a5f, 0x9c6440, 0x6f452c, 0x4a2d1d];
export const HAIRS = [0x1b1512, 0x3a2518, 0x6a4125, 0xb98a4e, 0x7c7a78, 0x8c2f24];
export const HAIR_STYLES = ['Short', 'Swept', 'Long', 'Curly', 'Bun', 'Cap'];
export const CLOTHES = [0x7a1f2b, 0xc99a2e, 0x2f4a6d, 0x3d5a45, 0xd9d4c8, 0x33343a, 0xa65a3a, 0x6b5b8a];
export const PANTS = [0x2d3a52, 0x26272b, 0x8a7a5e, 0x5a5f55, 0xa9a59b];
export const SHOES = [0xe9e6df, 0x24252a, 0x7a2a2a, 0x35567a];
export const DEFAULT_LOOK: Look = { skin: 2, hair: 0, hairStyle: 1, shirt: 0, pants: 0, shoes: 0, backpack: true, packColor: 5, build: 0 };
const n = (v: unknown, max: number, d: number) => (Number.isInteger(v) && (v as number) >= 0 && (v as number) < max ? (v as number) : d);
export function sanitizeLook(v: unknown): Look {
  const a = (v && typeof v === 'object' ? v : {}) as Partial<Look>, D = DEFAULT_LOOK;
  return { skin: n(a.skin, SKINS.length, D.skin), hair: n(a.hair, HAIRS.length, D.hair), hairStyle: n(a.hairStyle, HAIR_STYLES.length, D.hairStyle), shirt: n(a.shirt, CLOTHES.length, D.shirt), pants: n(a.pants, PANTS.length, D.pants), shoes: n(a.shoes, SHOES.length, D.shoes), backpack: typeof a.backpack === 'boolean' ? a.backpack : D.backpack, packColor: n(a.packColor, CLOTHES.length, D.packColor), build: n(a.build, 3, 0) };
}

const THIGH = 0.43, SHIN = 0.42, ANKLE = 0.085, UARM = 0.285, FARM = 0.255, HIP_Y = THIGH + SHIN + ANKLE - 0.015;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** Two-bone IK. Bones hang along -Y; `pole` is the direction the joint bends towards, in the parent's space. */
export function solveLimb(upper: THREE.Object3D, lower: THREE.Object3D, target: THREE.Vector3, pole: THREE.Vector3, a: number, b: number) {
  const d = target.clone().sub(upper.position), L = THREE.MathUtils.clamp(d.length(), Math.abs(a - b) + 0.02, a + b - 0.004); d.normalize();
  const cosA = (a * a + L * L - b * b) / (2 * a * L), cosK = (a * a + b * b - L * L) / (2 * a * b), A = Math.acos(THREE.MathUtils.clamp(cosA, -1, 1)), K = Math.PI - Math.acos(THREE.MathUtils.clamp(cosK, -1, 1));
  const p = pole.clone().addScaledVector(d, -pole.dot(d)).normalize(), dir = d.clone().multiplyScalar(Math.cos(A)).addScaledVector(p, Math.sin(A)), y = dir.clone().negate(), x = y.clone().cross(p).normalize(), z = x.clone().cross(y);
  upper.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)); lower.rotation.set(K, 0, 0);
}

export interface Motion { speed: number; turn: number; grounded: boolean; vy: number; landing: number; riding: null | { crank: number; lean: number; steer: number; coast: boolean } ; gesture?: number }

/** Original procedural character with a jointed skeleton. Faces +Z. About 1.76 m tall. */
export class Avatar {
  root = new THREE.Group(); hips = new THREE.Group(); spine = new THREE.Group(); head = new THREE.Group(); private phase = 0; private w = { run: 0, move: 0, air: 0, ride: 0, land: 0 }; private t = 0;
  private arms: { u: THREE.Group; l: THREE.Group; h: THREE.Group }[] = []; private legs: { u: THREE.Group; l: THREE.Group; f: THREE.Group }[] = []; private mats: Record<string, THREE.MeshStandardMaterial> = {}; private hairG = new THREE.Group(); private pack = new THREE.Group(); private body!: THREE.Mesh; onStep: ((foot: number) => void) | null = null; private lastStance = [true, false];
  constructor(look: Look) {
    const mt = (k: string, r = 0.85) => (this.mats[k] = new THREE.MeshStandardMaterial({ roughness: r })), skin = mt('skin', 0.62), shirt = mt('shirt', 0.92), pants = mt('pants', 0.9), shoe = mt('shoe', 0.7), hair = mt('hair', 0.75), pk = mt('pack', 0.85), sole = new THREE.MeshStandardMaterial({ color: 0xf1efe9, roughness: 0.9 }), dark = new THREE.MeshStandardMaterial({ color: 0x17120f, roughness: 0.35 }), white = new THREE.MeshStandardMaterial({ color: 0xf4f1ec, roughness: 0.35 });
    const add = (p: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, s?: [number, number, number]) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); if (s) o.scale.set(...s); o.castShadow = true; p.add(o); return o; };
    const limb = (r0: number, r1: number, L: number, bulge = 1.06) => { const p: THREE.Vector2[] = []; for (let i = 0; i <= 4; i++) { const q = (i / 4) * (Math.PI / 2); p.push(new THREE.Vector2(Math.sin(q) * r1, -L - Math.cos(q) * r1 * 0.9)); } for (let i = 1; i < 6; i++) { const t = i / 6; p.push(new THREE.Vector2((r1 + (r0 - r1) * t) * (1 + (bulge - 1) * Math.sin(t * Math.PI) * 2), -L + L * t)); } for (let i = 0; i <= 4; i++) { const q = (i / 4) * (Math.PI / 2); p.push(new THREE.Vector2(Math.max(0.0005, Math.cos(q) * r0), Math.sin(q) * r0 * 0.9)); } return new THREE.LatheGeometry(p, 14); };
    const lathe = (pts: [number, number][], k = 22) => new THREE.LatheGeometry(pts.map((q) => new THREE.Vector2(...q)), k);
    this.root.add(this.hips); this.hips.position.y = HIP_Y;
    add(this.hips, lathe([[0.001, -0.1], [0.1, -0.085], [0.158, -0.02], [0.163, 0.05], [0.148, 0.12], [0.001, 0.125]]), pants, 0, 0, 0, [1, 1, 0.74]);
    this.spine.position.y = 0.08; this.hips.add(this.spine);
    this.body = add(this.spine, lathe([[0.001, -0.07], [0.158, -0.07], [0.162, -0.02], [0.15, 0.08], [0.158, 0.2], [0.178, 0.32], [0.176, 0.39], [0.142, 0.445], [0.075, 0.475], [0.001, 0.48]]), shirt, 0, 0, 0, [1, 1, 0.66]);
    add(this.spine, lathe([[0.06, 0.44], [0.07, 0.468], [0.062, 0.482]]), shirt); add(this.spine, limb(0.052, 0.058, 0.1, 1), skin, 0, 0.535, 0.002);
    this.head.position.set(0, 0.532, 0.01); this.spine.add(this.head);
    const sk = new THREE.SphereGeometry(0.1, 24, 18), sp = sk.attributes.position; for (let i = 0; i < sp.count; i++) { let x = sp.getX(i), y = sp.getY(i), z = sp.getZ(i); y *= 1.22; if (y < 0) { const k = 1 + y * 2.6; x *= 0.72 + 0.28 * k; if (z > 0) z *= 0.9 + 0.1 * k; } z *= 1.06; sp.setXYZ(i, x * 0.88, y, z); } sk.computeVertexNormals(); add(this.head, sk, skin, 0, 0.105, 0);
    const nose = new THREE.ConeGeometry(0.0135, 0.042, 8); nose.rotateX(-0.42); add(this.head, nose, skin, 0, 0.097, 0.107);
    for (const s of [-1, 1]) { add(this.head, new THREE.SphereGeometry(0.0125, 10, 8), white, s * 0.034, 0.121, 0.0885, [1.15, 0.72, 0.6]); add(this.head, new THREE.SphereGeometry(0.0068, 8, 8), dark, s * 0.034, 0.121, 0.0965, [1, 1, 0.5]); const bw = add(this.head, new THREE.CapsuleGeometry(0.0035, 0.024, 3, 6), hair, s * 0.035, 0.143, 0.094); bw.rotation.z = Math.PI / 2 + s * 0.08; add(this.head, new THREE.SphereGeometry(0.02, 10, 8), skin, s * 0.09, 0.105, 0.0, [0.4, 1.15, 0.75]); }
    const lip = new THREE.MeshStandardMaterial({ color: 0x9a5a50, roughness: 0.6 }), mouth = add(this.head, new THREE.CapsuleGeometry(0.0042, 0.026, 3, 6), lip, 0, 0.055, 0.0885); mouth.rotation.z = Math.PI / 2;
    this.head.add(this.hairG); void hair;
    for (const s of [1, -1]) { // index 0 = avatar's left (+X when facing +Z)
      const u = new THREE.Group(), l = new THREE.Group(), h = new THREE.Group(); u.position.set(s * 0.176, 0.39, 0); l.position.y = -UARM; h.position.y = -FARM; add(u, limb(0.056, 0.043, UARM * 0.72), shirt); add(u, limb(0.041, 0.036, UARM), skin); add(l, limb(0.037, 0.026, FARM), skin); add(h, new THREE.SphereGeometry(0.034, 12, 10), skin, 0, -0.045, 0.004, [0.62, 1.2, 0.95]); const th = add(h, new THREE.CapsuleGeometry(0.0105, 0.03, 3, 6), skin, 0, -0.035, 0.032); th.rotation.x = -0.5; add(h, new THREE.CapsuleGeometry(0.022, 0.03, 4, 8), skin, 0, -0.085, 0.004, [0.55, 1, 1.15]); l.add(h); u.add(l); this.spine.add(u); this.arms.push({ u, l, h });
      const U = new THREE.Group(), L = new THREE.Group(), F = new THREE.Group(); U.position.set(s * 0.088, -0.015, 0); L.position.y = -THIGH; F.position.y = -SHIN; add(U, limb(0.088, 0.061, THIGH), pants); add(L, limb(0.062, 0.05, SHIN - 0.03, 1.08), pants);
      const sh = new THREE.CapsuleGeometry(0.046, 0.15, 6, 14); sh.rotateX(Math.PI / 2); add(F, sh, shoe, 0, -0.042, 0.052, [0.98, 0.9, 1]); add(F, limb(0.046, 0.046, 0.04, 1), shoe, 0, 0.0, -0.005); const so = new THREE.CapsuleGeometry(0.048, 0.152, 4, 14); so.rotateX(Math.PI / 2); add(F, so, sole, 0, -0.07, 0.052, [1, 0.32, 1.02]); L.add(F); U.add(L); this.hips.add(U); this.legs.push({ u: U, l: L, f: F });
    }
    const bp = new THREE.CapsuleGeometry(0.115, 0.2, 8, 16); add(this.pack, bp, pk, 0, 0.23, -0.185, [1.12, 1, 0.68]); add(this.pack, new THREE.CapsuleGeometry(0.075, 0.07, 6, 12), pk, 0, 0.15, -0.262, [1.15, 1, 0.5]);
    for (const s of [-1, 1]) { const st = new THREE.TorusGeometry(0.135, 0.0125, 6, 20, Math.PI * 1.1); st.rotateY(Math.PI / 2); add(this.pack, st, pk, s * 0.105, 0.31, -0.012, [1.6, 1.08, 1]).rotation.x = -0.15; } this.spine.add(this.pack); this.setLook(look);
  }
  setLook(k: Look) {
    const M = this.mats; M.skin.color.set(SKINS[k.skin]); M.hair.color.set(HAIRS[k.hair]); M.shirt.color.set(CLOTHES[k.shirt]); M.pants.color.set(PANTS[k.pants]); M.shoe.color.set(SHOES[k.shoes]); M.pack.color.set(CLOTHES[k.packColor]); this.pack.visible = k.backpack;
    const b = [1, 0.92, 1.1][k.build]; this.body.scale.set(b, 1, 0.66 * (b * 0.6 + 0.4)); this.hairG.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); }); this.hairG.clear();
    const add = (g: THREE.BufferGeometry, x: number, y: number, z: number, s: [number, number, number] = [1, 1, 1], m = M.hair) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.scale.set(...s); o.castShadow = true; this.hairG.add(o); return o; };
    const cap = (th: number, r = 0.106) => new THREE.SphereGeometry(r, 22, 14, 0, Math.PI * 2, 0, th), st = k.hairStyle;
    if (st === 5) { add(cap(1.62, 0.109), 0, 0.128, -0.004, [0.93, 1.05, 1.08], M.shirt); const v = new THREE.CylinderGeometry(0.085, 0.09, 0.008, 20, 1, false, -1.1, 2.2); add(v, 0, 0.128, 0.052, [1, 1, 1.25], M.shirt); add(cap(2.0, 0.103), 0, 0.118, -0.012, [0.92, 1.1, 1.0]).rotation.x = -0.55; return; }
    add(cap(2.12), 0, 0.122, -0.008, [0.925, 1.17, 1.06]).rotation.x = -0.42;
    if (st === 1) { const q = add(new THREE.SphereGeometry(0.07, 16, 10), 0.018, 0.212, 0.05, [1.1, 0.5, 0.75]); q.rotation.z = -0.25; add(new THREE.SphereGeometry(0.07, 14, 10), -0.01, 0.215, -0.005, [1.15, 0.5, 1.0]); }
    if (st === 2) { const p = new THREE.CapsuleGeometry(0.075, 0.15, 6, 16); add(p, 0, 0.03, -0.058, [1.18, 1, 0.55]); for (const s of [-1, 1]) add(new THREE.CapsuleGeometry(0.024, 0.14, 5, 8), s * 0.086, 0.05, 0.005, [0.8, 1, 1.4]); }
    if (st === 3) for (let i = 0; i < 46; i++) { const q = i * 2.4, y = 1 - (i / 46) * 1.25, r = Math.sqrt(1 - y * y * 0.98), z = Math.sin(q) * r; if (z > 0.55 && y < 0.55) continue; add(new THREE.IcosahedronGeometry(0.03, 1), Math.cos(q) * r * 0.1, 0.125 + y * 0.115, z * 0.104 - 0.008); }
    if (st === 4) { add(new THREE.SphereGeometry(0.048, 14, 12), 0, 0.225, -0.062, [1, 0.9, 1]); }
  }
  setFirstPerson(on: boolean) { this.head.visible = !on; this.pack.scale.setScalar(on ? 0.0001 : 1); }
  update(dt: number, m: Motion) {
    this.t += dt; const w = this.w, k = (r: number) => 1 - Math.exp(-dt * r), moving = m.speed > 0.08; w.move += ((moving ? Math.min(1, m.speed / 0.9) : 0) - w.move) * k(11); w.run += (THREE.MathUtils.smoothstep(m.speed, 2.1, 3.6) - w.run) * k(9); w.air += ((m.grounded ? 0 : 1) - w.air) * k(m.grounded ? 16 : 10); w.ride += ((m.riding ? 1 : 0) - w.ride) * k(9); w.land = Math.max(w.land * Math.exp(-dt * 8), m.landing);
    const run = w.run, v = m.speed, Lc = 0.55 + v * (0.62 - 0.12 * run) + 0.0, duty = 0.62 - 0.26 * run; if (moving && m.grounded && !m.riding) this.phase = (this.phase + (v * dt) / Lc) % 1; const ph = this.phase, sw = Math.sin(ph * Math.PI * 2), br = Math.sin(this.t * 1.7), mv = w.move * (1 - w.ride);
    const bob = (Math.cos(ph * Math.PI * 4 + (run > 0.5 ? 2.4 : 0.35)) * (0.014 + 0.03 * run) - 0.012 - 0.035 * run) * mv; this.hips.position.set(0, HIP_Y + 0.02 - 0.03 * mv + bob - 0.16 * w.land - 0.02 * w.air, 0); this.hips.rotation.set(0, sw * 0.1 * mv, sw * 0.025 * mv);
    this.spine.rotation.set(0.035 * mv + 0.13 * run * mv + 0.16 * w.land + br * 0.006, -sw * (0.17 + 0.12 * run) * mv, -sw * 0.02 * mv - THREE.MathUtils.clamp(m.turn * 0.04, -0.12, 0.12) * mv); this.head.rotation.set(-0.02 - 0.09 * run * mv + br * 0.008, sw * 0.1 * mv + THREE.MathUtils.clamp(m.turn * 0.12, -0.35, 0.35), 0);
    const half = (Lc * duty) / 2;
    if (m.riding) { const r = m.riding; this.hips.position.set(0, 0.965, -0.23); this.hips.rotation.set(0.28, 0, 0); this.spine.rotation.set(0.3, 0, 0); this.head.rotation.set(-0.48, r.steer * 0.5, 0); }
    this.root.updateMatrixWorld(true); const hinv = this.hips.matrix.clone().invert(), sinv = this.hips.matrix.clone().multiply(this.spine.matrix).invert();
    this.legs.forEach((L, i) => {
      const s = i ? -1 : 1, T = V(), u = (ph + (i ? 0.5 : 0)) % 1; let pitch = 0;
      if (m.riding) { const q = m.riding.crank + (i ? Math.PI : 0); T.set(s * 0.105, 0.285 + Math.cos(q) * 0.17 + ANKLE + 0.015, 0.0 + Math.sin(q) * 0.17 - 0.06); pitch = 0.12 + 0.12 * Math.sin(q); }
      else {
        const st = u < duty, a = st ? u / duty : (u - duty) / (1 - duty), e = a * a * (3 - 2 * a), z = st ? half - 2 * half * a : -half + 2 * half * e, up = st ? 0 : Math.sin(a * Math.PI) * (0.055 + 0.19 * run) + (1 - a) * Math.sin(a * Math.PI) * 0.1 * (0.5 + run);
        if (moving && m.grounded && st !== this.lastStance[i]) { if (st) this.onStep?.(i); this.lastStance[i] = st; }
        pitch = st ? (a < 0.18 ? -(0.18 - a) * 1.5 * (1 - run * 0.7) : a > 0.68 ? (a - 0.68) * 1.9 : 0) : 0.62 * (1 - a) * (1 - a) - 0.27 * a * a; const heel = st && a > 0.68 ? (a - 0.68) * 0.24 : !st ? (1 - a) * (1 - a) * 0.078 : 0;
        T.set(s * (0.088 - 0.025 * run), ANKLE + (up + heel) * mv, z * mv - 0.01); pitch *= mv; const A = w.air; if (A > 0.01) { T.lerp(V(s * 0.1, HIP_Y - (i ? 0.62 : 0.74), i ? -0.16 : 0.14), A); pitch = pitch * (1 - A) + 0.45 * A; } if (!moving) T.x += s * 0.012;
      }
      const tl = T.clone().applyMatrix4(hinv); solveLimb(L.u, L.l, tl, V(s * 0.1, 0, 1), THIGH, SHIN); const q = new THREE.Quaternion(); L.u.updateMatrix(); L.l.updateMatrix(); q.copy(this.hips.quaternion).multiply(L.u.quaternion).multiply(L.l.quaternion).invert(); L.f.quaternion.copy(q.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, s * 0.08, 0))));
    });
    this.arms.forEach((A, i) => {
      const s = i ? -1 : 1; if (m.riding) { const q = m.riding.steer, g = V(s * 0.265, 1.045, 0.4); g.sub(V(0, 0, 0.36)).applyAxisAngle(V(0, 1, 0), q).add(V(0, 0, 0.36)); solveLimb(A.u, A.l, g.applyMatrix4(sinv), V(s * 0.8, -0.5, -0.6), UARM, FARM + 0.06); A.h.rotation.set(-0.35, 0, 0); return; }
      const c = -s * sw, sg = (0.42 + 0.42 * run) * mv; A.u.rotation.set(-c * sg + 0.04 - 0.35 * w.air, 0, s * (0.09 + 0.05 * run + 0.5 * w.air + br * 0.006)); A.l.rotation.set(-(0.16 + 0.12 * mv + 1.32 * run * mv + 0.12 * Math.max(0, c) * mv + 0.5 * w.air), 0, -s * 0.12 * run); A.h.rotation.set(0, 0, 0);
      if (m.gesture && i === 1) { A.u.rotation.set(-0.3, 0, -2.5); A.l.rotation.set(-0.5, 0, -0.35 + Math.sin(this.t * 9) * 0.4); }
    });
  }
  dispose() { this.root.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } }); this.root.removeFromParent(); }
}

export const WHEEL_R = 0.34;
/** Original upright city bicycle, +Z forward, origin on the ground under the bottom bracket. */
export class Bicycle {
  root = new THREE.Group(); private wheels: THREE.Group[] = []; private steer = new THREE.Group(); private crank = new THREE.Group(); private pedals: THREE.Object3D[] = [];
  constructor(color = 0x7a1f2b) {
    const fr = new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.3 }), bk = new THREE.MeshStandardMaterial({ color: 0x17181a, roughness: 0.8 }), mt = new THREE.MeshStandardMaterial({ color: 0xb9bcc0, roughness: 0.3, metalness: 0.8 }), tan = new THREE.MeshStandardMaterial({ color: 0x6a4226, roughness: 0.7 });
    const tube = (p: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3, r: number, m: THREE.Material) => { const d = b.clone().sub(a), g = new THREE.CylinderGeometry(r, r, d.length(), 10), o = new THREE.Mesh(g, m); o.position.copy(a).addScaledVector(d, 0.5); o.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize()); o.castShadow = true; p.add(o); return o; };
    const wheel = (z: number, p: THREE.Object3D, y = WHEEL_R) => { const g = new THREE.Group(); g.position.set(0, y, z); const ty = new THREE.Mesh(new THREE.TorusGeometry(WHEEL_R - 0.018, 0.018, 8, 40), bk); ty.rotation.y = Math.PI / 2; ty.castShadow = true; const rm = new THREE.Mesh(new THREE.TorusGeometry(WHEEL_R - 0.04, 0.008, 6, 40), mt); rm.rotation.y = Math.PI / 2; g.add(ty, rm); for (let i = 0; i < 14; i++) { const q = (i / 14) * Math.PI * 2; tube(g, V(i % 2 ? 0.025 : -0.025, 0, 0), V(0, Math.cos(q) * 0.3, Math.sin(q) * 0.3), 0.0016, mt); } tube(g, V(-0.04, 0, 0), V(0.04, 0, 0), 0.018, mt); p.add(g); this.wheels.push(g); };
    const BB = V(0, 0.285, 0), ST = V(0, 0.8, -0.19), HT = V(0, 0.82, 0.4), HB = V(0, 0.68, 0.435), RA = V(0, WHEEL_R, -0.45); tube(this.root, BB, ST, 0.016, fr); tube(this.root, V(0, 0.74, -0.17), HT, 0.016, fr); tube(this.root, BB, HB, 0.019, fr); tube(this.root, HT, HB, 0.02, fr); for (const s of [-1, 1]) { tube(this.root, V(s * 0.03, 0.285, -0.02), V(s * 0.055, RA.y, RA.z), 0.009, fr); tube(this.root, V(s * 0.02, 0.72, -0.165), V(s * 0.055, RA.y, RA.z), 0.008, fr); }
    tube(this.root, ST, V(0, 0.9, -0.225), 0.012, mt); const sd = new THREE.Mesh(new THREE.CapsuleGeometry(0.062, 0.15, 6, 14), tan); sd.rotation.x = Math.PI / 2; sd.scale.set(1, 1, 0.42); sd.position.set(0, 0.925, -0.215); sd.castShadow = true; this.root.add(sd); wheel(-0.45, this.root);
    // fork and bars rotate about the steering axis
    this.steer.position.copy(HB); this.root.add(this.steer); const L = (x: number, y: number, z: number) => V(x, y - HB.y, z - HB.z); for (const s of [-1, 1]) { tube(this.steer, L(s * 0.045, 0.665, 0.437), L(s * 0.05, WHEEL_R, 0.59), 0.011, fr); tube(this.steer, L(0, 0.98, 0.365), L(s * 0.16, 1.03, 0.37), 0.011, mt); tube(this.steer, L(s * 0.16, 1.03, 0.37), L(s * 0.3, 1.03, 0.3), 0.011, mt); tube(this.steer, L(s * 0.2, 1.03, 0.35), L(s * 0.305, 1.03, 0.297), 0.017, bk); } tube(this.steer, L(-0.045, 0.665, 0.437), L(0.045, 0.665, 0.437), 0.014, fr); tube(this.steer, L(0, 0.66, 0.437), L(0, 0.99, 0.365), 0.014, mt);
    const fw = new THREE.Group(); fw.position.copy(L(0, 0, 0)); this.steer.add(fw); wheel(0.59, fw); fw.position.set(0, -HB.y, -HB.z);
    this.crank.position.copy(BB); this.root.add(this.crank); const ring = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.006, 6, 30), mt); ring.rotation.y = Math.PI / 2; ring.position.x = -0.06; this.crank.add(ring); for (const s of [1, -1]) { tube(this.crank, V(s * 0.07, 0, 0), V(s * 0.07, s * 0.17, 0), 0.009, mt); const p = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.02, 0.07), bk); p.position.set(s * 0.12, s * 0.17, 0); this.crank.add(p); this.pedals.push(p); }
  }
  /** roll: wheel angle in radians (distance / radius) */
  pose(roll: number, crank: number, steer: number) { for (const w of this.wheels) w.rotation.x = roll; this.steer.rotation.y = steer; this.crank.rotation.x = crank; for (const p of this.pedals) p.rotation.x = -crank; }
}
