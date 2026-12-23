import * as THREE from 'three';
export interface LabelItem { id: string; text: string; at: [number, number, number]; rank: number; kind: string; maxDist: number }
interface Slot extends LabelItem { el: HTMLElement; w: number; h: number; on: boolean; sel: boolean; x: number; y: number; base: number; pad: number }

/** Keeps the highest-priority labels and drops any that would touch one already placed. Boxes are centred on x and sit above y.
 *  `pad` is extra clearance an item needs: labels that were not shown last frame need a little more room than ones already on
 *  screen, so two labels at the edge of touching do not take turns appearing while the camera turns. */
export function layout<T extends { x: number; y: number; w: number; h: number; rank: number; pad?: number }>(items: T[], gap = 4): T[] {
  const kept: T[] = []; for (const a of [...items].sort((p, q) => p.rank - q.rank)) { const g = gap + (a.pad ?? 0); if (!kept.some((b) => Math.abs(a.x - b.x) < (a.w + b.w) / 2 + g && a.y - a.h < b.y + g && b.y - b.h < a.y + g)) kept.push(a); } return kept;
}

/** Order in which labels claim space (lower first). Selection, then the route destination, then search matches; then landmarks,
 *  named buildings, numbered buildings. Within a tier academic buildings come before services, then everything else, and a label
 *  already on screen wins a tie with one that is not, which keeps labels steady while the camera rotates. */
export function priority(base: number, kind: string, pinned: number, shown: boolean) {
  if (pinned >= 0) return -3 + pinned * 0.5 - (shown ? 0.05 : 0);
  const k = kind === 'area' ? 0.5 : kind === 'class' || kind === 'study' || kind === 'arts' ? 0 : kind === 'service' ? 0.1 : 0.2;
  return base + k - (shown ? 0.25 : 0);
}
/** true when a label's box is fully inside the screen and outside every blocked rectangle (an open card or sheet) */
export function clear(x: number, y: number, w: number, h: number, W: number, H: number, block: readonly { l: number; t: number; r: number; b: number }[]) {
  const l = x - w / 2, r = x + w / 2, t = y - h; if (l < 2 || r > W - 2 || t < 2 || y > H - 2) return false;
  return !block.some((k) => l < k.r && r > k.l && t < k.b && y > k.t);
}

/** keeps only the best-ranked of labels with the same text that are within `r` pixels of each other */
export function dedupe<T extends { text: string; x: number; y: number; rank: number }>(c: T[], r = 260): T[] {
  c.sort((a, b) => a.rank - b.rank); for (let i = c.length - 1; i > 0; i--) if (c.slice(0, i).some((o) => o.text === c[i].text && Math.hypot(o.x - c[i].x, o.y - c[i].y) < r)) c.splice(i, 1); return c;
}
/** HTML labels projected from the 3D map, so text stays sharp at any zoom. */
export class Labels {
  private slots: Slot[]; private v = new THREE.Vector3(); private cand: Slot[] = []; visible = true;
  constructor(private root: HTMLElement, items: LabelItem[]) {
    this.slots = items.map((i) => { const el = document.createElement('div'); el.className = `lb r${i.rank} k-${i.kind}`; const s = document.createElement('span'); s.textContent = i.text; el.append(document.createElement('i'), s); root.append(el); return { ...i, el, w: 0, h: 0, on: false, sel: false, x: 0, y: 0, base: i.rank, pad: 0 }; });
    this.measure(); void document.fonts?.ready.then(() => this.measure());
  }
  private measure() { for (const s of this.slots) { s.el.style.display = 'block'; s.w = s.el.offsetWidth; s.h = s.el.offsetHeight; s.el.style.display = ''; } }
  /** `force` always shows these ids first (selection, search matches); when `only` is set, other buildings are hidden.
   *  `pin` orders the most important of them (selection first, then the route destination). `block` holds screen rectangles
   *  covered by panels: labels there are skipped instead of taking room under the card. */
  update(cam: THREE.PerspectiveCamera, w: number, h: number, dist: number, force: Set<string>, only: boolean, pin: readonly string[] = [], block: readonly { l: number; t: number; r: number; b: number }[] = []) {
    // slots are reused as layout candidates, so a frame allocates nothing; `rank` is the effective rank for this frame, `base` the item's own
    const c = this.cand; c.length = 0;
    if (this.visible) for (const s of this.slots) {
      const f = force.has(s.id); if (!f && (only || dist > s.maxDist)) continue; const p = this.v.set(...s.at).applyMatrix4(cam.matrixWorldInverse); if (p.z > -1) continue; p.applyMatrix4(cam.projectionMatrix);
      const x = ((p.x + 1) / 2) * w, y = ((1 - p.y) / 2) * h;
      // a forced label may be cut by the screen edge (it is what the user asked for); others must fit fully and not sit under a panel
      if (f ? x < -40 || x > w + 40 || y < 0 || y > h + 20 : !clear(x, y, s.w, s.h, w, h, block)) continue;
      s.x = x; s.y = y; s.rank = priority(s.base, s.kind, f ? Math.max(0, pin.indexOf(s.id)) + (pin.includes(s.id) ? 0 : 2) : -1, s.on); s.pad = s.on ? 0 : 6; c.push(s);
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
