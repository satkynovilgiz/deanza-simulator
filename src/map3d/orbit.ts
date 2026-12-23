import * as THREE from 'three';

export interface Pose { x: number; z: number; dist: number; az: number; tilt: number }
export interface OrbitOptions { ground(x: number, z: number): number; roof(x: number, z: number): number; bounds: { w: number; e: number; n: number; s: number }; reducedMotion(): boolean; onTap(x: number, y: number): void; /** double-click; return true when handled (focuses a building), otherwise the view zooms in there */ onDouble?(x: number, y: number): boolean; onHover(x: number, y: number): void; onStart(): void }

export const MIN_DIST = 28, MAX_DIST = 2000;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
export const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** Steepest look towards the horizon (radians from straight down). High views stay looking down so the model edge is never the subject. */
export const maxTilt = (dist: number) => { const k = clamp(Math.log(dist / 60) / Math.log(1500 / 60), 0, 1); return THREE.MathUtils.degToRad(84 - 22 * k); };
const smooth = (s: number) => s * s * s * (s * (s * 6 - 15) + 10);

/** Pose along a flight: pulls back while crossing long distances, always turns the short way round. */
export function flight(a: Pose, b: Pose, s: number): Pose {
  const k = smooth(clamp(s, 0, 1)), hump = clamp(Math.hypot(b.x - a.x, b.z - a.z) / (a.dist + b.dist) - 0.25, 0, 0.9);
  return { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k, dist: Math.exp(Math.log(a.dist) * (1 - k) + Math.log(b.dist) * k) * (1 + hump * Math.sin(Math.PI * k)), az: a.az + wrap(b.az - a.az) * k, tilt: a.tilt + (b.tilt - a.tilt) * k };
}
export const flightTime = (a: Pose, b: Pose) => clamp(0.9 + Math.hypot(b.x - a.x, b.z - a.z) / 420 + Math.abs(Math.log(b.dist / a.dist)) * 0.35 + Math.abs(wrap(b.az - a.az)) * 0.25, 0.9, 2.8);
/** Position and orientation of the camera for a pose. Azimuth 0 looks north, tilt 0 looks straight down. */
export function place(p: Pose, y: number, pos: THREE.Vector3, quat: THREE.Quaternion) {
  const s = Math.sin(p.tilt) * p.dist; pos.set(p.x - Math.sin(p.az) * s, y + Math.cos(p.tilt) * p.dist, p.z + Math.cos(p.az) * s);
  quat.setFromEuler(new THREE.Euler(p.tilt - Math.PI / 2, -p.az, 0, 'YXZ'));
}

/** Map camera: drag pans the ground under the pointer, wheel and pinch zoom to the pointer, right-drag rotates and tilts; two fingers
 *  twist to rotate or slide up and down together to tilt; double-click or double-tap focuses. */
export class OrbitCamera {
  cur: Pose; goal: Pose; pos = new THREE.Vector3(); quat = new THREE.Quaternion(); fov = 42; private y: number; private w = 1; private h = 1;
  private fly: { a: Pose; b: Pose; t: number; T: number; done?: () => void } | null = null; private keys = new Set<string>(); private ptr = new Map<number, { x: number; y: number; b: number }>(); private moved = 0; private downAt = 0; private many = false;
  private vel = { x: 0, z: 0, t: 0 }; private two: { d: number; a: number; y: number; x: number; d0: number; a0: number; s: Map<number, { x: number; y: number }>; mode: 'tilt' | 'pinch' | null } | null = null; private on = false; private jumped = false;
  /** last touch tap, for double-tap; `dblAt` stops the browser's own dblclick from repeating a double-tap */
  private lastTap = { t: 0, x: 0, y: 0 }; private dblAt = 0; private touch = false;
  constructor(private el: HTMLElement, private o: OrbitOptions, start: Pose) { this.cur = { ...start }; this.goal = { ...start }; this.y = o.ground(start.x, start.z); place(this.cur, this.y, this.pos, this.quat); this.bind(); }

  get enabled() { return this.on; }
  set enabled(v: boolean) { this.on = v; if (!v) { this.keys.clear(); this.ptr.clear(); this.two = null; this.vel = { x: 0, z: 0, t: 0 }; this.many = false; } }
  get flying() { return !!this.fly; }
  resize(w: number, h: number) { this.w = w; this.h = h; this.fov = w < h ? 56 : 42; }

  /** direction of the ray through a screen pixel */
  ray(px: number, py: number) { const t = Math.tan(THREE.MathUtils.degToRad(this.fov / 2)); return new THREE.Vector3(((px / this.w) * 2 - 1) * t * (this.w / this.h), (1 - (py / this.h) * 2) * t, -1).applyQuaternion(this.quat).normalize(); }
  /** ground point under a pixel, limited to a sensible distance when the ray runs to the horizon */
  private hit(px: number, py: number) { const d = this.ray(px, py), far = this.cur.dist * 3.5, t = d.y < -1e-3 ? Math.min(far, (this.y - this.pos.y) / d.y) : far; return { x: this.pos.x + d.x * t, z: this.pos.z + d.z * t }; }
  private limit(p: Pose) { const b = this.o.bounds; p.dist = clamp(p.dist, MIN_DIST, MAX_DIST); p.x = clamp(p.x, b.w, b.e); p.z = clamp(p.z, b.n, b.s); p.tilt = clamp(p.tilt, 0, maxTilt(p.dist)); return p; }

  zoomBy(k: number, px = this.w / 2, py = this.h / 2) { this.stop(); const g = this.goal, d = clamp(g.dist * k, MIN_DIST, MAX_DIST), q = d / g.dist, p = this.hit(px, py); g.x = p.x + (g.x - p.x) * q; g.z = p.z + (g.z - p.z) * q; g.dist = d; this.limit(g); }
  rotateBy(da: number, dt: number) { this.stop(); this.goal.az += da; this.goal.tilt += dt; this.limit(this.goal); }
  /** turn to a heading the short way round */
  face(az: number, tilt = this.goal.tilt) { this.flyTo({ ...this.goal, az, tilt }); }
  stop() { if (this.fly) { this.fly = null; this.goal = { ...this.cur }; } }
  flyTo(p: Partial<Pose>, done?: () => void) {
    const b = this.limit({ ...this.goal, ...p }), a = { ...this.cur };
    if (this.o.reducedMotion()) { this.fly = null; this.cur = { ...b }; this.goal = { ...b }; this.y = this.o.ground(b.x, b.z); done?.(); return; }
    this.fly = { a, b, t: 0, T: flightTime(a, b), done };
  }
  jump(p: Pose) { this.jumped = true; this.fly = null; this.cur = this.limit({ ...p }); this.goal = { ...this.cur }; this.y = this.o.ground(p.x, p.z); place(this.cur, this.y, this.pos, this.quat); }

  /** advances the camera; returns true while anything moved */
  update(dt: number) {
    const c = this.cur, g = this.goal, before = `${c.x.toFixed(3)},${c.z.toFixed(3)},${c.dist.toFixed(3)},${c.az.toFixed(5)},${c.tilt.toFixed(5)},${this.y.toFixed(3)}`;
    if (this.keys.size) {
      const k = (a: string, b = a) => (this.keys.has(a) || this.keys.has(b) ? 1 : 0), sh = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight'), x = k('ArrowRight', 'KeyD') - k('ArrowLeft', 'KeyA'), y = k('ArrowUp', 'KeyW') - k('ArrowDown', 'KeyS'), r = k('KeyE') - k('KeyQ'), z = k('Minus', 'NumpadSubtract') - k('Equal', 'NumpadAdd');
      if (x || y || r || z) { this.stop(); const G = this.goal; if (sh) { G.az += x * dt * 1.3; G.tilt += y * dt * 0.9; } else { const s = G.dist * dt * 0.75; G.x += (Math.cos(G.az) * x + Math.sin(G.az) * y) * s; G.z += (Math.sin(G.az) * x - Math.cos(G.az) * y) * s; } G.az += r * dt * 1.3; G.dist *= Math.exp(z * dt * 1.4); this.limit(G); }
    }
    if (this.fly) {
      const f = this.fly; f.t = Math.min(f.T, f.t + dt); this.cur = flight(f.a, f.b, f.t / f.T);
      if (f.t >= f.T) { this.cur = { ...f.b }; this.goal = { ...f.b }; this.fly = null; f.done?.(); }
    } else { const k = 1 - Math.exp(-dt * 14), q = this.goal; c.x += (q.x - c.x) * k; c.z += (q.z - c.z) * k; c.dist *= Math.exp(Math.log(q.dist / c.dist) * k); c.az += (q.az - c.az) * k; c.tilt += (q.tilt - c.tilt) * k; if (Math.abs(g.x - c.x) + Math.abs(g.z - c.z) < 0.01 && Math.abs(g.dist - c.dist) < 0.01 && Math.abs(g.az - c.az) < 1e-4) { c.x = g.x; c.z = g.z; c.dist = g.dist; } }
    const n = this.cur, gy = this.o.ground(n.x, n.z); this.y += (gy - this.y) * (1 - Math.exp(-dt * 8)); if (Math.abs(gy - this.y) < 0.005) this.y = gy;
    place(n, this.y, this.pos, this.quat);
    // never let the camera sink into the ground or a roof
    const floor = Math.max(this.o.ground(this.pos.x, this.pos.z) + 3, this.o.roof(this.pos.x, this.pos.z) + 2); if (this.pos.y < floor) this.pos.y = floor;
    const j = this.jumped; this.jumped = false; return j || before !== `${n.x.toFixed(3)},${n.z.toFixed(3)},${n.dist.toFixed(3)},${n.az.toFixed(5)},${n.tilt.toFixed(5)},${this.y.toFixed(3)}`;
  }

  private bind() {
    const el = this.el, xy = (e: MouseEvent) => { const r = el.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('pointerdown', (e) => {
      if (!this.on) return; this.o.onStart(); this.stop(); const p = xy(e); this.ptr.set(e.pointerId, { ...p, b: e.button === 2 || e.button === 1 || e.ctrlKey || e.shiftKey ? 2 : 0 }); try { el.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
      this.touch = e.pointerType === 'touch'; if (this.ptr.size === 1) { this.moved = 0; this.many = false; this.downAt = performance.now(); } else this.many = true; this.two = null; this.vel = { x: 0, z: 0, t: 0 };
    });
    el.addEventListener('pointermove', (e) => {
      if (!this.on) return; const p = this.ptr.get(e.pointerId), q = xy(e); if (!p) { if (e.pointerType !== 'touch') this.o.onHover(q.x, q.y); return; }
      const dx = q.x - p.x, dy = q.y - p.y; this.moved += Math.hypot(dx, dy); const pb = p.b;
      if (this.ptr.size === 1 && !this.many) {
        if (this.moved < (this.touch ? 8 : 4)) return; // a click or a tap should not nudge the map; fingers wobble more than a mouse
        if (pb === 2) this.rotateBy(dx * 0.006, -dy * 0.005);
        else { const a = this.hit(p.x, p.y), b = this.hit(q.x, q.y), x = a.x - b.x, z = a.z - b.z, n = performance.now(), dt = Math.max(8, n - this.vel.t) / 1000; this.goal.x += x; this.goal.z += z; this.limit(this.goal); this.vel = { x: this.vel.x * 0.5 + (x / dt) * 0.5, z: this.vel.z * 0.5 + (z / dt) * 0.5, t: n }; }
      }
      p.x = q.x; p.y = q.y;
      if (this.ptr.size === 2) {
        const [a, b] = [...this.ptr.values()], d = Math.hypot(a.x - b.x, a.y - b.y), an = Math.atan2(b.y - a.y, b.x - a.x), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        // Two fingers: the gesture is classified once, after a little travel, and keeps that meaning until a finger lifts.
        // Both fingers sliding the same way up or down tilts; anything else pinches (zoom to the midpoint), twists and pans.
        if (!this.two) this.two = { d, a: an, x: mx, y: my, d0: d, a0: an, s: new Map([...this.ptr].map(([id, v]) => [id, { x: v.x, y: v.y }])), mode: null };
        const o = this.two;
        if (!o.mode) {
          const mv = [...this.ptr].map(([id, v]) => { const s0 = o.s.get(id) ?? v; return { dx: v.x - s0.x, dy: v.y - s0.y }; }), len = mv.map((m) => Math.hypot(m.dx, m.dy));
          // each finger reports its own move event, so wait until both have moved (or one has clearly moved alone) before deciding
          if ((Math.min(...len) > 6 && Math.max(...len) > 10) || Math.max(...len) > 32) { const vert = mv.every((m) => Math.abs(m.dy) > Math.abs(m.dx) * 1.4) && Math.sign(mv[0].dy) === Math.sign(mv[1].dy), steady = Math.abs(d - o.d0) < Math.max(14, o.d0 * 0.12) && Math.abs(wrap(an - o.a0)) < 0.14; o.mode = vert && steady ? 'tilt' : 'pinch'; }
        }
        if (o.mode === 'tilt') this.rotateBy(0, -(my - o.y) * 0.006);
        else if (o.mode === 'pinch') {
          const twist = wrap(an - o.a), k = o.d / Math.max(20, d); this.zoomBy(k, mx, my); this.rotateBy(-twist, 0);
          const g0 = this.hit(o.x, o.y), g1 = this.hit(mx, my); this.goal.x += g0.x - g1.x; this.goal.z += g0.z - g1.z; this.limit(this.goal);
        }
        o.d = d; o.a = an; o.x = mx; o.y = my;
      }
    });
    const up = (e: PointerEvent) => {
      const p = this.ptr.get(e.pointerId); if (!p) return; this.ptr.delete(e.pointerId); this.two = null;
      // lifting one finger of a pinch hands the map to the other finger, which carries on panning from where it is
      if (this.ptr.size === 1 && this.many) { this.many = false; this.moved = 99; this.vel = { x: 0, z: 0, t: 0 }; return; }
      if (!this.on || e.type !== 'pointerup') return; // a cancelled touch never selects or flings
      if (!this.many && p.b === 0 && this.moved < (this.touch ? 10 : 6) && performance.now() - this.downAt < 600) {
        const q = xy(e), n = performance.now(), L = this.lastTap;
        // a second tap close by within 320 ms is a double-tap: focus the building (or zoom in), as a double-click does
        if (this.touch && n - L.t < 320 && Math.hypot(q.x - L.x, q.y - L.y) < 36) { this.lastTap.t = 0; this.dblAt = n; if (!this.o.onDouble?.(q.x, q.y)) { const h = this.hit(q.x, q.y); this.flyTo({ x: h.x, z: h.z, dist: this.goal.dist * 0.5 }); } return; }
        this.lastTap = { t: n, x: q.x, y: q.y }; this.o.onTap(q.x, q.y);
      }
      else if (!this.many && p.b === 0 && performance.now() - this.vel.t < 60 && !this.o.reducedMotion()) { const cap = this.goal.dist * 0.5, k = 0.16, L = Math.hypot(this.vel.x, this.vel.z) * k, s = L > cap ? cap / L : 1; this.goal.x += this.vel.x * k * s; this.goal.z += this.vel.z * k * s; this.limit(this.goal); }
    };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('pointerleave', () => this.on && !this.ptr.size && this.o.onHover(-1, -1));
    el.addEventListener('wheel', (e) => { if (!this.on) return; e.preventDefault(); this.o.onStart(); const p = xy(e), d = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY; if (e.shiftKey) this.rotateBy((d || e.deltaX) * 0.002, 0); else this.zoomBy(Math.exp(clamp(d, -240, 240) * (e.ctrlKey ? 0.008 : 0.0016)), p.x, p.y); }, { passive: false });
    el.addEventListener('dblclick', (e) => { if (!this.on || performance.now() - this.dblAt < 600) return; const p = xy(e); if (this.o.onDouble?.(p.x, p.y)) return; const h = this.hit(p.x, p.y); this.flyTo({ x: h.x, z: h.z, dist: this.goal.dist * 0.5 }); });
    window.addEventListener('keydown', (e) => { if (!this.on || e.ctrlKey || e.metaKey || e.altKey || (e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) || document.querySelector('dialog[open]')) return; if (/^(Arrow|Key[WASDQE]$|Shift|Equal|Minus|Numpad(Add|Subtract))/.test(e.code)) { this.keys.add(e.code); if (e.code.startsWith('Arrow')) e.preventDefault(); } });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code)); window.addEventListener('blur', () => { this.keys.clear(); this.ptr.clear(); });
  }
}
