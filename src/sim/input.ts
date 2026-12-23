import type { Intent } from './player';
export interface Settings { sensitivity: number; invertY: boolean; toggleRun: boolean; reducedMotion: boolean; pointerLock: boolean; volume: number; muted: boolean; quality: 'low' | 'medium' | 'high' | 'ultra'; minimap: boolean; /** leaves and branches sway; off by default with reduced motion */ treeMotion: boolean;
  /** lighting from a preset, or from the clock (computed sun); clock in Pacific hours; realSun uses today's date */ lightMode: 'preset' | 'clock'; clock: number; realSun: boolean; weather: 'clear' | 'partly' | 'overcast' | 'rain' | 'fog' }
type Act = 'bike' | 'interact' | 'map' | 'view' | 'reset' | 'pause' | 'wave' | 'dev';
const KEYS: Record<string, Act> = { KeyB: 'bike', KeyE: 'interact', KeyM: 'map', KeyV: 'view', KeyR: 'reset', Escape: 'pause', KeyG: 'wave', F8: 'dev' };
const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

export class Input {
  yaw = 0; pitch = 0.12; zoom = 4.3; lastInput = 0; enabled = false; private down = new Set<string>(); private jumpQ = false; private runT = false; private pad = { x: 0, y: 0, id: -1, run: false }; private look = new Map<number, { x: number; y: number }>(); private off = new AbortController();
  constructor(el: HTMLElement, private s: Settings, private act: (a: Act) => void, pad: HTMLElement, private knob: HTMLElement, jump: HTMLElement) {
    const o = { signal: this.off.signal }, on = <K extends keyof WindowEventMap>(k: K, f: (e: WindowEventMap[K]) => void) => window.addEventListener(k, f, o);
    on('keydown', (e) => {
      if (typing(e.target) && e.code !== 'Escape') return; if (e.ctrlKey || e.metaKey || e.altKey) return; const a = KEYS[e.code]; if (a) { if (a === 'pause' && document.querySelector('dialog[open]')) return; if (!e.repeat) this.act(a); e.preventDefault(); return; } if (!this.enabled) return;
      if (/^(Key[WASD]|Arrow|Shift|Space)/.test(e.code)) { if (!(e.target instanceof HTMLButtonElement && e.code === 'Space')) e.preventDefault(); if (!e.repeat) { this.down.add(e.code); if (e.code === 'Space') this.jumpQ = true; if (e.code.startsWith('Shift') && this.s.toggleRun) this.runT = !this.runT; } this.lastInput = performance.now(); }
    });
    on('keyup', (e) => { this.down.delete(e.code); }); on('blur', () => this.reset()); document.addEventListener('visibilitychange', () => { if (document.hidden) this.reset(); }, o);
    el.addEventListener('pointerdown', (e) => { if (!this.enabled) return; this.look.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (document.pointerLockElement !== el) try { el.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ } if (this.s.pointerLock && e.pointerType === 'mouse' && !document.pointerLockElement) void Promise.resolve(el.requestPointerLock()).catch(() => undefined); }, o);
    el.addEventListener('pointermove', (e) => {
      if (!this.enabled) return; if (document.pointerLockElement === el) return this.turn(e.movementX, e.movementY); const p = this.look.get(e.pointerId); if (!p) return;
      // two fingers on the view pinch the camera nearer or farther instead of both turning it
      if (this.look.size === 2) { const [a, b] = [...this.look.values()], d0 = Math.hypot(a.x - b.x, a.y - b.y); p.x = e.clientX; p.y = e.clientY; const d1 = Math.hypot(a.x - b.x, a.y - b.y); if (d0 > 20) this.zoom = Math.min(8, Math.max(2, this.zoom * (d0 / Math.max(20, d1)))); this.lastInput = performance.now(); return; }
      this.turn(e.clientX - p.x, e.clientY - p.y, e.pointerType === 'touch' ? 1.5 : 1); p.x = e.clientX; p.y = e.clientY;
    }, o);
    for (const k of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) el.addEventListener(k, (e) => this.look.delete(e.pointerId), o);
    el.addEventListener('wheel', (e) => { if (this.enabled) { e.preventDefault(); this.zoom = Math.min(8, Math.max(2, this.zoom + e.deltaY * 0.003)); } }, { ...o, passive: false }); el.addEventListener('contextmenu', (e) => e.preventDefault(), o);
    const mv = (e: PointerEvent) => { const r = pad.getBoundingClientRect(), R = r.width / 2; let x = (e.clientX - r.left - R) / R, y = (e.clientY - r.top - R) / R; const L = Math.hypot(x, y); if (L > 1) { x /= L; y /= L; } this.pad.x = Math.abs(x) < 0.12 ? 0 : x; this.pad.y = Math.abs(y) < 0.12 ? 0 : -y; this.pad.run = L > 0.92; knob.style.transform = `translate(${x * R * 0.6}px, ${y * R * 0.6}px)`; this.lastInput = performance.now(); };
    pad.addEventListener('pointerdown', (e) => { if (this.pad.id !== -1) return; e.preventDefault(); this.pad.id = e.pointerId; pad.setPointerCapture(e.pointerId); mv(e); }, o); pad.addEventListener('pointermove', (e) => { if (e.pointerId === this.pad.id) mv(e); }, o);
    for (const k of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) pad.addEventListener(k, (e) => { if (e.pointerId !== this.pad.id) return; this.pad = { x: 0, y: 0, id: -1, run: false }; knob.style.transform = ''; }, o); jump.addEventListener('pointerdown', (e) => { e.preventDefault(); this.jumpQ = true; }, o);
  }
  private turn(dx: number, dy: number, k = 1) { const s = 0.0042 * this.s.sensitivity * k; this.yaw -= dx * s; this.pitch = Math.min(1.25, Math.max(-0.75, this.pitch + dy * s * (this.s.invertY ? -1 : 1))); this.lastInput = performance.now(); }
  /** also forgets the stick's finger: a blur or a switch to the map can swallow its pointerup, which left the stick unresponsive */
  reset() { this.down.clear(); this.look.clear(); this.jumpQ = false; this.pad = { x: 0, y: 0, id: -1, run: false }; this.knob.style.transform = ''; }
  setEnabled(v: boolean) { this.enabled = v; if (!v) { this.reset(); if (document.pointerLockElement) document.exitPointerLock(); } }
  get moving() { return this.down.size > 0 || this.pad.x !== 0 || this.pad.y !== 0; }
  /** yaw is the direction the camera looks: 0 = +Z */
  intent(): Intent { const d = (a: string, b: string) => (this.down.has(a) || this.down.has(b) ? 1 : 0), j = this.jumpQ; this.jumpQ = false; const sh = this.down.has('ShiftLeft') || this.down.has('ShiftRight'); return { x: d('KeyD', 'ArrowRight') - d('KeyA', 'ArrowLeft') + this.pad.x, y: d('KeyW', 'ArrowUp') - d('KeyS', 'ArrowDown') + this.pad.y, run: (this.s.toggleRun ? this.runT : sh) || this.pad.run, jump: j, yaw: this.yaw }; }
  dispose() { this.off.abort(); }
}
