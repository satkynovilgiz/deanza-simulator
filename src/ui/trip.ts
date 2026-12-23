// The multi-stop route panel: numbered stops with reorder and remove, each leg's distance and time, the total, and the actions.
// Shared by the 3D map and the 2D fallback; the map side is reached only through TripHost.
import type { Place } from '../nav';
import { MAX_STOPS, type Plan, type Trip } from '../trip';
import { icon, type IconName } from './icons';

const el = <K extends keyof HTMLElementTagNameMap>(t: K, cls = '', text = '') => { const e = document.createElement(t); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
export const km = (m: number) => (m < 950 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`);

export interface TripHost {
  /** draw the planned route (or remove it with null) and light up the stops */
  show(plan: Plan | null, stops: Place[]): void;
  /** bring the whole route into view; `animate` flies stop to stop, and is never asked for with reduced motion on */
  preview(plan: Plan, stops: Place[], animate: boolean): void;
  /** walk the route from the first stop; null where walking is not available (2D map) */
  walk: ((stops: Place[], avoidSteps: boolean) => void) | null;
  select(p: Place): void;
  reducedMotion(): boolean;
}

export class TripPanel {
  readonly el = el('section'); private avoid = false; private open = false;
  constructor(private trip: Trip, private host: TripHost, parent: HTMLElement) {
    this.el.id = 'trip'; this.el.setAttribute('aria-labelledby', 'trip-h'); this.el.hidden = true; parent.append(this.el);
    trip.on(() => this.render());
  }
  private btn(cls: string, label: string, name: IconName | null, text: string, on: () => void) {
    const b = el('button', cls, name ? '' : text); b.type = 'button'; if (name) { b.append(icon(name)); b.classList.add('icon-btn'); b.setAttribute('aria-label', label); b.title = label; } else if (label !== text) b.setAttribute('aria-label', label); b.onclick = on; return b;
  }
  render() {
    const t = this.trip, s = t.stops; this.el.hidden = !s.length; document.body.classList.toggle('tripping', !!s.length);
    if (!s.length) { this.el.replaceChildren(); this.host.show(null, []); return; }
    const plan = s.length > 1 ? t.plan(this.avoid) : null, head = el('header'), h = el('h2', '', 'Route'); h.id = 'trip-h';
    // phones show a one-line summary and the actions; the stop list opens on request (wider screens always show it)
    const tog = el('button', 'toggle', this.open ? 'Hide stops' : 'Show stops'); tog.type = 'button'; tog.setAttribute('aria-expanded', String(this.open)); tog.setAttribute('aria-controls', 'trip-body'); tog.onclick = () => { this.open = !this.open; this.render(); };
    head.append(h, el('span', 'count', plan?.metres ? `${s.length} stops · ${km(plan.metres)} · ${plan.minutes} min` : `${s.length} of ${MAX_STOPS} stops`), tog); this.el.classList.toggle('open', this.open); const ol = el('ol', 'stops');
    s.forEach((p, i) => {
      const li = el('li'), n = el('span', 'n', String(i + 1)), name = this.btn('name', `Show ${p.name}`, null, p.name, () => this.host.select(p)), tools = el('span', 'tools');
      n.setAttribute('aria-hidden', 'true');
      const up = this.btn('', `Move ${p.name} earlier`, 'up', '', () => t.move(i, -1)), dn = this.btn('', `Move ${p.name} later`, 'down', '', () => t.move(i, 1)), rm = this.btn('', `Remove ${p.name}`, 'trash', '', () => t.remove(i));
      up.disabled = i === 0; dn.disabled = i === s.length - 1; tools.append(up, dn, rm); li.append(n, name, tools);
      const leg = plan?.legs[i]; if (leg) li.append(el('span', `leg${leg.route ? '' : ' none'}`, leg.route ? `${km(leg.metres)} · ${leg.minutes} min to ${leg.to.name}` : `No mapped path to ${leg.to.name}`));
      ol.append(li);
    });
    const sum = el('div', 'sum'); sum.setAttribute('role', 'status');
    if (!plan) sum.append(el('p', 'fine', 'Add another place to plan a walk between them.'));
    else {
      sum.append(el('strong', '', plan.metres ? `${km(plan.metres)} · about ${plan.minutes} min walking` : 'No mapped path between these stops'));
      if (plan.missing && plan.metres) sum.append(el('p', 'fine', `${plan.missing} leg${plan.missing > 1 ? 's have' : ' has'} no mapped path; the total leaves ${plan.missing > 1 ? 'them' : 'it'} out.`));
      if (plan.steps) sum.append(el('p', 'fine', 'This route uses mapped steps.'));
      // step-free claims stay conservative: the map knows where steps are mapped, not that the rest is step-free
      sum.append(el('p', 'fine', 'Walking times assume 1.3 m/s. Step-free access is not verified.'));
    }
    const label = el('label', 'check'), box = el('input'); box.type = 'checkbox'; box.checked = this.avoid; box.onchange = () => { this.avoid = box.checked; this.render(); }; label.append(box, 'Avoid mapped steps');
    const acts = el('div', 'acts'), go = this.btn('primary', 'Start walking', null, 'Start walking', () => plan && this.host.walk?.(t.stops, this.avoid)); go.id = 'trip-walk';
    const pv = this.btn('', 'Preview route', null, 'Preview', () => plan && this.host.preview(plan, t.stops, !this.host.reducedMotion())); pv.id = 'trip-preview';
    const rev = this.btn('', 'Reverse route', 'swap', '', () => t.reverse()), clr = this.btn('', 'Clear route', null, 'Clear', () => t.clear()); clr.id = 'trip-clear';
    for (const b of [go, pv, rev]) b.disabled = !plan || !plan.metres; if (!this.host.walk) go.hidden = true;
    acts.append(go, pv, rev, clr); const body = el('div', 'body'); body.id = 'trip-body'; body.append(ol, sum, ...(plan ? [label] : [])); this.el.replaceChildren(head, body, acts);
    this.host.show(plan, s);
  }
}
