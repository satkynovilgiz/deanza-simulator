import * as THREE from 'three';
import { STEP, type Physics } from './physics';
import { WHEEL_R } from './avatar';

/** One tick of intent. x = right, y = forward, both -1..1 in camera space. */
export interface Intent { x: number; y: number; run: boolean; jump: boolean; yaw: number }
export const WALK = 1.5, RUN = 4.5, BIKE_MAX = 7.5;
export const IDLE: Intent = { x: 0, y: 0, run: false, jump: false, yaw: 0 };

/** Deterministic fixed-step player. Knows nothing about rendering. */
export class Player {
  pos = new THREE.Vector3(); prev = new THREE.Vector3(); vel = new THREE.Vector3(); heading = 0; prevHeading = 0; turn = 0; grounded = true; landing = 0; safe = new THREE.Vector3(); private safeT = 0; private airT = 0; private coyote = 0;
  bike: null | { speed: number; steer: number; lean: number; roll: number; crank: number; coast: boolean } = null; travelled = 0;
  /** `ph` may arrive later (physics loads after the map): until then only teleport works, which is all the map needs */
  constructor(private phys: Physics | null, private bounds: (x: number, z: number) => boolean, private ground: (x: number, z: number) => number = () => -24) {}
  get ready() { return !!this.phys; }
  attach(ph: Physics) { this.phys = ph; }
  private get ph(): Physics { if (!this.phys) throw new Error('Walking is still loading.'); return this.phys; }
  teleport(x: number, y: number, z: number, heading: number) { this.pos.set(x, y, z); this.prev.copy(this.pos); this.vel.set(0, 0, 0); this.heading = this.prevHeading = heading; this.safe.copy(this.pos); this.grounded = true; if (this.bike) this.bike.speed = 0; }
  /** places the player on the highest walkable surface below (x, z); returns false if the spot is inside something */
  place(x: number, z: number, heading: number) { const g = this.ph.ground(x, 30, z, 80); if (g === null) return false; const p = new THREE.Vector3(x, g + 0.03, z); if (!this.ph.free(p)) return false; this.teleport(p.x, p.y, p.z, heading); return true; }
  restore() { this.teleport(this.safe.x, this.safe.y + 0.05, this.safe.z, this.heading); }
  mount(): string | null {
    if (this.bike) return null; if (!this.grounded) return 'Land first, then get on the bike.';
    const f = new THREE.Vector3(Math.sin(this.heading), 0, Math.cos(this.heading)); for (const s of [0.75, -0.6]) if (!this.ph.free(this.pos.clone().addScaledVector(f, s).add(new THREE.Vector3(0, 0.12, 0)))) return 'Not enough room for the bike here. Step into the open.';
    this.bike = { speed: Math.min(2, Math.hypot(this.vel.x, this.vel.z)), steer: 0, lean: 0, roll: 0, crank: 0.6, coast: false }; return null;
  }
  dismount(): string | null {
    if (!this.bike) return null; if (this.bike.speed > 3.2) return 'Slow down before getting off.';
    const r = new THREE.Vector3(Math.cos(this.heading), 0, -Math.sin(this.heading)), spots = [0.75, -0.75, 0].map((s) => this.pos.clone().addScaledVector(r, s));
    for (const p of spots) { const g = this.ph.ground(p.x, p.y + 1.2, p.z, 3); if (g === null || Math.abs(g - this.pos.y) > 0.5) continue; p.y = g + 0.03; if (!this.ph.free(p) || this.ph.blocked(this.pos.clone().setY(this.pos.y + 0.9), p.clone().setY(p.y + 0.9))) continue; this.bike = null; this.teleport(p.x, p.y, p.z, this.heading); return null; }
    return 'No clear space to get off here.';
  }
  step(i: Intent) {
    this.prev.copy(this.pos); this.prevHeading = this.heading; this.landing = 0; const L = Math.hypot(i.x, i.y), k = L > 1 ? 1 / L : 1, ix = i.x * k, iy = i.y * k;
    if (this.bike) this.ride(ix, iy, i); else {
      const s = Math.sin(i.yaw), c = Math.cos(i.yaw), max = i.run ? RUN : WALK, tx = (ix * -c + iy * s) * max, tz = (ix * s + iy * c) * max, acc = (this.grounded ? (L > 0.01 ? 13 : 17) : 3.5) * STEP; const dx = tx - this.vel.x, dz = tz - this.vel.z, d = Math.hypot(dx, dz), q = d > acc ? acc / d : 1; this.vel.x += dx * q; this.vel.z += dz * q;
      const sp = Math.hypot(this.vel.x, this.vel.z); if (L > 0.05 && sp > 0.05) { const want = Math.atan2(tx, tz), e = Math.atan2(Math.sin(want - this.heading), Math.cos(want - this.heading)), r = THREE.MathUtils.clamp(e * 11, -9, 9); this.turn += (r - this.turn) * 0.25; this.heading += r * STEP; } else this.turn *= 0.8;
      if (i.jump && this.coyote > 0) { this.vel.y = 4.3; this.coyote = 0; this.grounded = false; this.airT = 0.1; }
    }
    this.vel.y = Math.max(-30, this.vel.y - 12.5 * STEP); if (this.grounded && this.vel.y < 0) this.vel.y = Math.max(this.vel.y, -2);
    const want = this.vel.clone().multiplyScalar(STEP), d = want.clone(), fall = this.vel.y; let g = this.ph.move(this.pos, d); if (this.vel.y > 0.5) g = false;
    this.pos.add(d); if (!this.bounds(this.pos.x, this.pos.z)) { this.pos.x = this.prev.x; this.pos.z = this.prev.z; this.vel.x = this.vel.z = 0; if (this.bike) this.bike.speed = 0; }
    if (g && !this.grounded && this.airT > 0.18) this.landing = THREE.MathUtils.clamp(-fall / 9, 0.15, 1); if (fall > 0 && d.y < want.y * 0.3) this.vel.y = 0; this.grounded = g; this.airT = g ? 0 : this.airT + STEP; this.coyote = g ? 0.12 : this.coyote - STEP; if (g && this.vel.y < 0) this.vel.y = 0;
    const mx = (this.pos.x - this.prev.x) / STEP, mz = (this.pos.z - this.prev.z) / STEP, hit = Math.hypot(mx, mz); this.travelled += hit * STEP;
    if (this.bike) { if (hit < this.bike.speed * 0.6) this.bike.speed = Math.max(0, hit * 0.8); } else if (Math.hypot(this.vel.x, this.vel.z) > hit + 0.05) { this.vel.x = mx; this.vel.z = mz; }
    this.safeT += STEP; if (g && this.safeT > 1.5 && this.ph.free(this.pos)) { this.safe.copy(this.pos); this.safeT = 0; }
    if (!Number.isFinite(this.pos.y) || this.pos.y < this.ground(this.pos.x, this.pos.z) - 1) this.restore();
  }
  private ride(ix: number, iy: number, i: Intent) {
    const b = this.bike!, pedal = iy > 0.1, brake = iy < -0.1 || i.jump, top = i.run ? BIKE_MAX : 5.2; b.coast = !pedal; let a = pedal ? Math.max(0, (top - b.speed) * 0.75) * iy + 0.25 : 0; if (brake) a = -6.5; a -= 0.12 + 0.012 * b.speed * b.speed; b.speed = THREE.MathUtils.clamp(b.speed + a * STEP, 0, BIKE_MAX); if (pedal && b.speed < 0.6) b.speed = 0.6;
    // steering angle shrinks with speed so lateral acceleration stays near 3.5 m/s2
    const lim = Math.min(0.62, Math.atan((3.5 * 1.04) / Math.max(0.5, b.speed * b.speed))); b.steer += (-ix * lim - b.steer) * 0.09; const yawRate = (b.speed * Math.tan(b.steer)) / 1.04; this.heading += yawRate * STEP; this.turn = yawRate; b.lean += (THREE.MathUtils.clamp(Math.atan((b.speed * yawRate) / 9.81), -0.45, 0.45) - b.lean) * 0.12;
    const dist = b.speed * STEP; b.roll += dist / WHEEL_R; if (pedal && !brake) b.crank += (dist / WHEEL_R) / 2.3; this.vel.x = Math.sin(this.heading) * b.speed; this.vel.z = Math.cos(this.heading) * b.speed;
  }
}
