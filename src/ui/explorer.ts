import { instructions, type Confidence, type Navigator, type Place } from '../nav';
import type { Trip } from '../trip';
import type { P2 } from '../world/data';
import { BROWSE, infoFor, KINDS, kindOf, ofKind, SOURCE, type Kind } from '../places';
import { Sheet, type SheetState } from './sheet';
import { icon } from './icons';

const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;
const el = <K extends keyof HTMLElementTagNameMap>(t: K, cls = '', text = '') => { const e = document.createElement(t); if (cls) e.className = cls; if (text) e.textContent = text; return e; };

export interface RouteInfo { metres: number; steps: boolean; stepFreeKnown: boolean; pts: P2[] }
/** What the panel needs from whichever map is on screen. The 3D map and the 2D fallback both provide it. */
export interface MapHost {
  select(p: Place | null, fly: boolean): void;
  /** lights up results; `frame` also brings all of them into view */
  matches(ids: string[], frame: boolean): void;
  hover(id: string | null): void;
  directions(p: Place, avoidSteps: boolean): RouteInfo | string;
  clearRoute(): void;
  walk: ((p: Place | null) => void) | null;
  /** where routes start, in words */
  from: string;
  /** the multi-stop route, where this map offers one */
  trip?: Trip;
  /** the phone sheet settled at a new height */
  sheet?: (px: number, state: SheetState) => void;
}

const RECENT = 'deanza.recent.v1', SAVED = 'deanza.saved.v1';
/** Search box, results and place card: one set of controls shared by the 3D map and the 2D fallback. */
export class Explorer {
  private q = $<HTMLInputElement>('#q'); private list = $<HTMLUListElement>('#results'); private card = $('#place'); private clearB = $<HTMLButtonElement>('#qclear'); private items: { p: Place; note: string; conf?: Confidence }[] = []; private i = -1; private kind: Kind | null = null; private chips = new Map<Kind, HTMLButtonElement>(); private avoid = false; selected: Place | null = null;
  /** the place card as a phone bottom sheet; inactive on wider screens */
  readonly sheet: Sheet;
  constructor(private nav: Navigator, private host: MapHost) {
    this.sheet = new Sheet(this.card, '--sheet-h', (px, st) => this.host.sheet?.(px, st));
    const row = $('#chips'); for (const b of BROWSE) { const c = el('button', `chip k-${b.kind}`, b.label); c.type = 'button'; c.setAttribute('aria-pressed', 'false'); c.onclick = () => this.browse(this.kind === b.kind ? null : b.kind); row.append(c); this.chips.set(b.kind, c); }
    this.q.addEventListener('input', () => { this.setKind(null); this.run(); }); this.q.addEventListener('focus', () => { if (this.q.value.trim()) this.run(); else if (!this.kind) this.showRecent(); });
    this.q.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (!this.items.length) return; this.mark((this.i + (e.key === 'ArrowDown' ? 1 : -1) + this.items.length) % this.items.length); }
      else if (e.key === 'Enter') { e.preventDefault(); const r = this.items[Math.max(0, this.i)]; if (r) { this.remember(r.p); this.choose(r.p, r.note); } }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.reset(); this.q.blur(); }
    });
    this.clearB.onclick = () => { this.reset(); this.q.focus(); }; this.show(null);
  }
  focus() { this.q.focus(); this.q.select(); }
  private setKind(k: Kind | null) { this.kind = k; this.chips.forEach((c, x) => c.setAttribute('aria-pressed', String(x === k))); }
  private browse(k: Kind | null) { this.q.value = ''; this.choose(null); this.setKind(k); this.render(k ? ofKind(this.nav, k).map((p) => ({ p, note: '' })) : [], true); }
  private run() { const t = this.q.value.trim(); this.render(t ? this.nav.search(t).map((r) => ({ p: r.place, note: r.note, conf: r.conf })) : []); if (t && !this.items.length) { this.list.append(el('li', 'none', this.nav.unplaced(t) ?? 'No mapped place matches that. Try a building name or code.')); this.list.hidden = false; } }
  /** the last few places chosen from search, kept only in this browser */
  private recent(): Place[] { try { const s: unknown = JSON.parse(localStorage.getItem(RECENT) ?? '[]'); return Array.isArray(s) ? s.map((x) => (typeof x === 'string' ? this.nav.bySlug(x) : null)).filter((p): p is Place => !!p).slice(0, 5) : []; } catch { return []; } }
  private remember(p: Place) { try { const k = this.nav.slugOf(p); localStorage.setItem(RECENT, JSON.stringify([k, ...this.recent().map((x) => this.nav.slugOf(x)).filter((x) => x !== k)].slice(0, 5))); } catch { /* storage unavailable */ } }
  /** places the student saved, kept in this browser only */
  saved(): Place[] { try { const s: unknown = JSON.parse(localStorage.getItem(SAVED) ?? '[]'); return Array.isArray(s) ? s.map((x) => (typeof x === 'string' ? this.nav.bySlug(x) : null)).filter((p): p is Place => !!p) : []; } catch { return []; } }
  isSaved(p: Place) { const k = this.nav.slugOf(p); return this.saved().some((x) => this.nav.slugOf(x) === k); }
  toggleSaved(p: Place) { const k = this.nav.slugOf(p), cur = this.saved().map((x) => this.nav.slugOf(x)), next = cur.includes(k) ? cur.filter((x) => x !== k) : [k, ...cur].slice(0, 20); try { localStorage.setItem(SAVED, JSON.stringify(next)); } catch { /* storage unavailable: nothing to keep */ } return next.includes(k); }
  private showRecent() {
    const sv = this.saved(), r = this.recent().filter((p) => !sv.includes(p)); if (!r.length && !sv.length) return; this.render([...sv.map((p) => ({ p, note: 'Saved' })), ...r.map((p) => ({ p, note: 'Recent' }))], false, false); if (!r.length) return;
    const li = el('li', 'none'), c = el('button', 'clear-recent', 'Clear recent searches'); c.type = 'button'; c.onclick = () => { try { localStorage.removeItem(RECENT); } catch { /* ignore */ } this.render([]); this.q.focus(); }; li.append(c); this.list.append(li);
  }
  private render(items: { p: Place; note: string; conf?: Confidence }[], frame = false, light = true) {
    this.items = items; this.i = -1; this.q.removeAttribute('aria-activedescendant'); this.list.replaceChildren(...items.map(({ p, note, conf }, i) => {
      const li = el('li'), b = el('button', `k-${p.b ? kindOf(p.b) : 'other'}`), t = el('span', 't', p.name); if (conf === 'inferred' || conf === 'room') t.append(' ', el('em', `tag ${conf}`, conf === 'room' ? 'Room placed' : 'Probable building')); li.id = `r${i}`; li.role = 'option'; li.setAttribute('aria-selected', 'false'); b.type = 'button'; b.tabIndex = -1; b.append(el('i'), t, el('small', '', note || (p.b ? KINDS[kindOf(p.b)] : p.sub))); b.onclick = () => { this.remember(p); this.choose(p, note); }; b.onpointerenter = () => this.host.hover(p.id); b.onpointerleave = () => this.host.hover(null); li.append(b); return li;
    })); this.list.hidden = !items.length; this.q.setAttribute('aria-expanded', String(!!items.length)); this.clearB.hidden = !this.q.value && !this.kind && !this.selected; document.body.classList.toggle('listing', !!items.length); this.host.matches(light ? items.map((x) => x.p.id) : [], frame);
  }
  private mark(i: number) { this.i = i; [...this.list.children].forEach((c, k) => { c.setAttribute('aria-selected', String(k === i)); if (k === i) c.scrollIntoView({ block: 'nearest' }); }); this.q.setAttribute('aria-activedescendant', `r${i}`); this.host.hover(this.items[i].p.id); }
  reset() { this.q.value = ''; this.setKind(null); this.render([]); this.choose(null); this.clearB.hidden = true; }
  /** selects a place from a search, a click in the map, or a link */
  choose(p: Place | null, note = '', fly = true) {
    const was = this.selected; this.selected = p; if (p) { this.q.value = p.name; this.setKind(null); this.render([]); this.q.blur(); } else if (was && this.q.value === was.name) this.q.value = '';
    if (!p && !was) return; this.host.hover(null); this.host.clearRoute(); this.show(p, note); this.clearB.hidden = !this.q.value; this.host.select(p, fly);
  }
  private show(p: Place | null, note = '') {
    const c = this.card; document.body.classList.toggle('placed', !!p); c.hidden = !p; if (!p) { c.replaceChildren(); this.sheet.set(this.sheet.state); return; } const b = p.b!, f = infoFor(b), head = el('header'), x = el('button', 'x icon-btn'); x.type = 'button'; x.setAttribute('aria-label', 'Close place'); x.append(icon('close')); x.onclick = () => this.choose(null);
    const h = el('h2', '', p.name), sub = el('p', `sub k-${f.kind}`); sub.append(el('i'), KINDS[f.kind] + (b.ref && !p.name.includes(b.ref) ? ` · ${b.ref}` : '')); head.append(h, x); c.replaceChildren(head, sub); if (note) c.append(el('p', 'note', note));
    // the map has no live data about parking, and must not look as if it had
    if (f.kind === 'parking') c.append(el('p', 'note parking-note', 'This map does not show free spaces, permits or rates. Check the college parking page before you come.'));
    const acts = el('div', 'acts'), dir = el('button', 'primary', 'Directions'); dir.type = 'button'; const out = el('div', 'route'); out.setAttribute('role', 'status'); acts.append(dir);
    // share link: ?place=<stable name>, through the system share sheet where there is one
    const sh = el('button', '', 'Share'); sh.type = 'button'; sh.id = 'share'; sh.onclick = async () => {
      const url = `${location.origin}${location.pathname}?place=${this.nav.slugOf(p)}`;
      try { if (navigator.share && matchMedia('(pointer: coarse)').matches) { await navigator.share({ title: `${p.name} · De Anza campus map`, url }); return; } await navigator.clipboard.writeText(url); sh.textContent = 'Link copied'; setTimeout(() => (sh.textContent = 'Share'), 2000); }
      catch { out.replaceChildren(el('p', 'fine', url)); }
    }; acts.append(sh);
    // save: a local favourite, listed above recent searches
    const sv = el('button', 'save'); sv.type = 'button'; const paint = (on: boolean) => { sv.textContent = on ? 'Saved' : 'Save'; sv.setAttribute('aria-pressed', String(on)); }; paint(this.isSaved(p)); sv.onclick = () => paint(this.toggleSaved(p)); acts.append(sv);
    if (this.host.walk) { const w = el('button', '', 'Walk here'); w.type = 'button'; w.id = 'walkhere'; w.onclick = () => this.host.walk!(p); acts.append(w); }
    const route = () => {
      const r = this.host.directions(p, this.avoid), label = el('label', 'check'), box = el('input'); box.type = 'checkbox'; box.checked = this.avoid; box.onchange = () => { this.avoid = box.checked; route(); }; label.append(box, 'Avoid mapped steps'); out.replaceChildren();
      if (typeof r === 'string') out.append(el('p', '', r)); else { out.append(el('strong', '', `${Math.max(1, Math.round(r.metres / 84))} min walk · ${Math.round(r.metres)} m`)); out.append(el('p', '', this.nav.verified(p) ? `From ${this.host.from} to a documented entrance.` : `From ${this.host.from} to the nearest mapped path. The entrance is not verified.`)); if (r.steps) out.append(el('p', '', 'This route uses mapped steps.'));
        // turn-by-turn, folded so the summary and Start walking stay in view
        const st = instructions(r, this.nav.arrival(p)), d = el('details', 'steps'), ol = el('ol'); st.forEach((x) => ol.append(el('li', '', x.text))); d.append(el('summary', '', `${st.length} steps`), ol); out.append(d); }
      out.append(label, el('p', 'fine', 'Step-free access is not verified.')); if (this.host.walk) { const s = el('button', 'primary', 'Start walking'); s.type = 'button'; s.id = 'startroute'; s.onclick = () => this.host.walk!(null); out.append(s); }
    }; dir.onclick = route; c.append(acts, out);
    // multi-stop: adds this place to the route panel; says which stop it became
    const tr = this.host.trip; if (tr) { const add = el('button', 'add-stop'), paintAdd = () => { const i = tr.stops.lastIndexOf(p); add.replaceChildren(icon('plus'), i >= 0 ? `Stop ${i + 1} on your route` : 'Add stop to route'); add.setAttribute('aria-pressed', String(i >= 0)); }; add.type = 'button'; add.id = 'addstop'; paintAdd(); add.onclick = () => { if (!tr.add(p) && tr.stops.at(-1) !== p) out.replaceChildren(el('p', 'fine', 'A route can have up to 8 stops.')); paintAdd(); }; c.append(add); }
    // what a student needs comes first: how to get in, and what is inside. Measurements and modelling notes are in "Map data".
    const doc = this.nav.verified(p), entry = el('p', `entry ${doc ? 'ok' : 'unknown'}`); entry.append(icon('info'), el('span', '', doc ? 'Entrance documented. Directions end there.' : 'Entrance not documented. Directions end at the nearest mapped path.')); c.append(entry);
    if (f.services.length) { const ul = el('ul', 'svc'); f.services.forEach((s) => ul.append(el('li', '', s))); c.append(el('h3', '', 'On the college map'), ul); }
    c.append(el('p', 'fine', 'Hours and room locations are not included.'));
    const more = el('details', 'meta'), sum = el('summary', '', 'Map data and sources'), dl = el('dl'), row = (a: string, v: string) => { dl.append(el('dt', '', a), el('dd', '', v)); };
    row('Height', f.heightMeasured ? `${f.heightM.toFixed(1)} m, measured by lidar in 2020` : `About ${f.heightM.toFixed(0)} m, estimated`); row('Footprint', `${Math.round(f.areaM2 / 10) * 10} m²`); row('Exterior', f.exterior); if (b.ref) row('Map code', b.ref);
    const src = el('p', 'fine', f.services.length ? `Services: ${SOURCE}. ` : ''), link = el('a', '', 'College maps and tours'); link.href = 'https://www.deanza.edu/maps-and-tours/'; link.target = '_blank'; link.rel = 'noopener'; src.append(link);
    more.append(sum, dl, src); c.append(more); c.scrollTop = 0;
    // short phones open at the title and actions, so most of the map stays visible
    this.sheet.attach(innerHeight < 700 ? 'peek' : 'half');
  }
  /** screen space the open card takes: a bottom sheet on phones, a left panel elsewhere */
  panelInset() { if (this.card.hidden) return { left: 0, bottom: 0 }; return this.sheet.active ? { left: 0, bottom: this.sheet.px } : { left: this.card.getBoundingClientRect().right, bottom: 0 }; }
}
