import * as THREE from 'three';
export interface LabelItem { id: string; text: string; at: [number, number, number]; rank: number; kind: string; maxDist: number }
interface Slot extends LabelItem { el: HTMLElement; w: number; h: number; on: boolean; sel: boolean; x: number; y: number; base: number }

/** Keeps the highest-priority labels and drops any that would touch one already placed. Boxes are centred on x and sit above y. */
export function layout<T extends { x: number; y: number; w: number; h: number; rank: number }>(items: T[], gap = 4): T[] {
  const kept: T[] = []; for (const a of [...items].sort((p, q) => p.rank - q.rank)) if (!kept.some((b) => Math.abs(a.x - b.x) < (a.w + b.w) / 2 + gap && a.y - a.h < b.y + gap && b.y - b.h < a.y + gap)) kept.push(a); return kept;
}

/** keeps only the best-ranked of labels with the same text that are within `r` pixels of each other */
export function dedupe<T extends { text: string; x: number; y: number; rank: number }>(c: T[], r = 260): T[] {
  c.sort((a, b) => a.rank - b.rank); for (let i = c.length - 1; i > 0; i--) if (c.slice(0, i).some((o) => o.text === c[i].text && Math.hypot(o.x - c[i].x, o.y - c[i].y) < r)) c.splice(i, 1); return c;
}
/** HTML labels projected from the 3D map, so text stays sharp at any zoom. */
export class Labels {
  private slots: Slot[]; private v = new THREE.Vector3(); private cand: Slot[] = []; visible = true;
  constructor(private root: HTMLElement, items: LabelItem[]) {
    this.slots = items.map((i) => { const el = document.createElement('div'); el.className = `lb r${i.rank} k-${i.kind}`; const s = document.createElement('span'); s.textContent = i.text; el.append(document.createElement('i'), s); root.append(el); return { ...i, el, w: 0, h: 0, on: false, sel: false, x: 0, y: 0, base: i.rank }; });
    this.measure(); void document.fonts?.ready.then(() => this.measure());
  }
  private measure() { for (const s of this.slots) { s.el.style.display = 'block'; s.w = s.el.offsetWidth; s.h = s.el.offsetHeight; s.el.style.display = ''; } }
  /** `force` always shows these ids first (selection, search matches); when `only` is set, other buildings are hidden */
  update(cam: THREE.PerspectiveCamera, w: number, h: number, dist: number, force: Set<string>, only: boolean) {
    // slots are reused as layout candidates, so a frame allocates nothing; `rank` is the effective rank for this frame, `base` the item's own
    const c = this.cand; c.length = 0;
    if (this.visible) for (const s of this.slots) {
      const f = force.has(s.id); if (!f && (only || dist > s.maxDist)) continue; const p = this.v.set(...s.at).applyMatrix4(cam.matrixWorldInverse); if (p.z > -1) continue; p.applyMatrix4(cam.projectionMatrix);
      const x = ((p.x + 1) / 2) * w, y = ((1 - p.y) / 2) * h; if (x < -40 || x > w + 40 || y < 0 || y > h + 20) continue; s.x = x; s.y = y; s.rank = f ? -1 : s.base + (s.kind === 'area' ? 0.5 : 0); c.push(s);
    }
    // two mapped buildings can share a name (the Child Development Center is two buildings): one label is enough when they are close on screen
    dedupe(c);
    const keep = new Set(layout(c));
    for (const s of this.slots) {
      const on = keep.has(s), sel = force.has(s.id); s.rank = s.base;
      if (on) { const t = `translate(${(s.x - s.w / 2).toFixed(1)}px, ${(s.y - s.h).toFixed(1)}px)`; if (s.el.style.transform !== t) s.el.style.transform = t; }
      if (on !== s.on) { s.on = on; s.el.classList.toggle('on', on); } if (sel !== s.sel) { s.sel = sel; s.el.classList.toggle('sel', sel); }
    }
  }
  /** building label under a screen point, if any */
  at(x: number, y: number) { return this.slots.find((s) => s.on && s.kind !== 'area' && Math.abs(x - s.x) < s.w / 2 + 3 && y < s.y + 3 && y > s.y - s.h - 3)?.id ?? null; }
  move(id: string, at: [number, number, number]) { const s = this.slots.find((k) => k.id === id); if (s) s.at = at; }
  show(v: boolean) { this.visible = v; this.root.hidden = !v; }
}
