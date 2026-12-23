/** Phone bottom sheet with three heights: `peek` (title and actions), `half` and `full`. Drag or flick the handle or header, tap the
 *  handle (or press Enter, Space, arrow keys on it) to change height. Only the handle and header take the drag, so lists inside the
 *  sheet scroll normally. Wider screens, and phones held sideways, keep the side panel: the sheet then does nothing. */
export type SheetState = 'peek' | 'half' | 'full';
const ORDER: SheetState[] = ['peek', 'half', 'full'];
const LABEL: Record<SheetState, string> = { peek: 'Show more', half: 'Show all details', full: 'Show less' };
/** phones held upright; short landscape screens get the side panel instead */
export const PHONE = '(max-width: 720px) and (min-height: 501px)';

/** the visible viewport height, smaller while the on-screen keyboard is open */
const viewH = () => window.visualViewport?.height ?? innerHeight;
/** --vvh: the visible height in px, which shrinks while the on-screen keyboard is open, so lists can stay above it */
const vvh = () => document.documentElement.style.setProperty('--vvh', `${Math.round(viewH())}px`);
/** started by the first sheet, not on import, so modules that import this one (Find My Class) still load where there is no DOM, e.g. unit tests */
let tracking = false;
const track = () => { if (tracking) return; tracking = true; vvh(); window.visualViewport?.addEventListener('resize', vvh); addEventListener('resize', vvh); };

export class Sheet {
  state: SheetState = 'half'; px = 0; private handle: HTMLButtonElement; private mq = matchMedia(PHONE); private drag: { y: number; h: number; t: number; moved: boolean; id: number } | null = null;
  /** `changed` runs after the sheet settles at a new height (not during a drag) */
  constructor(private el: HTMLElement, private cssVar: string, private changed: (px: number, state: SheetState) => void = () => {}) { track();
    const h = (this.handle = document.createElement('button')); h.type = 'button'; h.className = 'sheet-handle';
    h.onclick = () => { if (this.drag?.moved) return; this.set(this.state === 'full' ? 'half' : ORDER[ORDER.indexOf(this.state) + 1]); };
    h.onkeydown = (e) => { const i = ORDER.indexOf(this.state); if (e.key === 'ArrowUp' && i < 2) this.set(ORDER[i + 1]); else if (e.key === 'ArrowDown' && i > 0) this.set(ORDER[i - 1]); else return; e.preventDefault(); };
    el.addEventListener('pointerdown', (e) => this.down(e)); el.addEventListener('pointermove', (e) => this.move(e)); el.addEventListener('pointerup', (e) => this.up(e)); el.addEventListener('pointercancel', (e) => this.up(e, true));
    const re = () => { if (!this.el.hidden) this.set(this.state, false); else this.publish(0); };
    this.mq.addEventListener('change', re); addEventListener('resize', re); window.visualViewport?.addEventListener('resize', re);
  }
  get active() { return this.mq.matches; }
  /** puts the handle back after the panel's content is replaced, and opens at `state` */
  attach(state: SheetState = this.state) { if (!this.el.contains(this.handle)) this.el.prepend(this.handle); this.set(state, false); }
  /** height in px for a state: peek shows down to the end of the first `.acts` row (or the header) */
  height(s: SheetState) {
    const H = viewH(); if (s === 'full') return Math.round(H * 0.88); if (s === 'half') return Math.round(Math.min(H * 0.46, H - 160));
    const a = this.el.querySelector<HTMLElement>('.acts') ?? this.el.querySelector<HTMLElement>('header'), pad = parseFloat(getComputedStyle(this.el).paddingBottom) || 16;
    return Math.round(Math.min(H * 0.46, Math.max(112, (a ? a.offsetTop + a.offsetHeight : 96) + pad)));
  }
  set(s: SheetState, animate = true) {
    if (!this.active || this.el.hidden) { this.el.style.height = ''; delete this.el.dataset.sheet; this.handle.hidden = true; this.publish(0); return; }
    this.state = s; this.handle.hidden = false; this.el.dataset.sheet = s; this.el.classList.toggle('sheet-instant', !animate); const px = this.height(s); this.el.style.height = `${px}px`;
    this.handle.setAttribute('aria-label', LABEL[s]); this.handle.setAttribute('aria-expanded', String(s === 'full'));
    if (s !== 'full') this.el.scrollTop = 0; this.publish(px); this.changed(px, s);
  }
  private publish(px: number) { this.px = px; document.documentElement.style.setProperty(this.cssVar, `${px}px`); }
  private grabbable(t: EventTarget | null) { const e = t as HTMLElement | null; return !!e && (e === this.handle || (!!e.closest('header') && !e.closest('button, a, input, select, textarea'))); }
  private down(e: PointerEvent) {
    if (!this.active || !this.grabbable(e.target) || (e.pointerType === 'mouse' && e.button !== 0)) return;
    this.drag = { y: e.clientY, h: this.el.offsetHeight, t: performance.now(), moved: false, id: e.pointerId }; this.el.setPointerCapture?.(e.pointerId);
  }
  private move(e: PointerEvent) {
    const d = this.drag; if (!d || e.pointerId !== d.id) return; const dy = d.y - e.clientY; if (!d.moved && Math.abs(dy) < 6) return;
    d.moved = true; this.el.classList.add('sheet-drag'); const px = Math.max(this.height('peek') * 0.7, Math.min(this.height('full'), d.h + dy)); this.el.style.height = `${px}px`; this.publish(px); e.preventDefault();
  }
  private up(e: PointerEvent, cancel = false) {
    const d = this.drag; if (!d || e.pointerId !== d.id) return; this.el.classList.remove('sheet-drag'); this.el.releasePointerCapture?.(e.pointerId);
    if (!d.moved) { this.drag = null; return; }
    // a flick (faster than 0.5 px/ms) moves one step that way; otherwise the nearest height wins. A cancelled gesture goes back.
    const h = this.el.offsetHeight, v = (h - d.h) / Math.max(1, performance.now() - d.t), i = ORDER.indexOf(this.state);
    const next = cancel ? this.state : Math.abs(v) > 0.5 ? ORDER[Math.max(0, Math.min(2, i + Math.sign(v)))] : ORDER.reduce((a, b) => (Math.abs(this.height(b) - h) < Math.abs(this.height(a) - h) ? b : a));
    this.set(next); setTimeout(() => (this.drag = null), 0);
  }
}
