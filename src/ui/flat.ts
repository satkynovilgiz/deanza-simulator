import { Navigator, type Place } from '../nav';
import type { Manifest } from '../world/data';
import { Explorer } from './explorer';
import { CampusMap } from './map';
import { Trip } from '../trip';
import { TripPanel } from './trip';
const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;

/** The same search, place cards and routes on a flat canvas map, for devices that cannot draw the 3D campus. */
export function startFlat(m: Manifest, start: { e: number; n: number }, notice: string) {
  const nav = new Navigator(m), c = $<HTMLCanvasElement>('#flat'); $('#view').hidden = true; c.hidden = false; $('#labels').hidden = true; document.body.dataset.mode = 'flat';
  const map = new CampusMap(m, nav, () => ({ ...start, heading: Math.PI }), c, (p) => ui.choose(p, '', false)), home = () => { map.cx = 45; map.cy = -110; map.z = Math.max(0.5, Math.min(innerWidth / 830, innerHeight / 920)); map.draw(); };
  const trip = new Trip(nav);
  const ui: Explorer = new Explorer(nav, {
    select: (p, fly) => map.select(p, fly), matches: (ids) => map.light(ids), hover: () => undefined, walk: null, from: 'the Main Quad', trip, clearRoute: () => { map.route = null; map.dest = null; map.draw(); if (trip.stops.length > 1) tripUI.render(); },
    directions: (p: Place, ns) => { const to = nav.approach(p), r = nav.route([start.e, start.n], to, ns); map.dest = to; map.route = r; map.draw(); return r ? { metres: r.length, steps: r.steps, stepFreeKnown: r.stepFreeKnown, pts: r.pts } : ns ? 'No mapped route avoids steps.' : 'No connected path is mapped to this place.'; },
  });
  // multi-stop route: drawn as one line; the 2D map has no walking, and no camera flight to animate
  const tripUI = new TripPanel(trip, {
    show: (plan, stops) => { const ok = !!plan && plan.pts.length > 0; map.route = ok ? { pts: plan.pts, length: plan.metres, steps: plan.steps, stepFreeKnown: false, gap: 0 } : null; map.dest = ok ? nav.approach(stops.at(-1)!) : null; map.draw(); },
    preview: (plan) => { const xs = plan.pts.map((p) => p[0]), ys = plan.pts.map((p) => p[1]); map.cx = (Math.min(...xs) + Math.max(...xs)) / 2; map.cy = (Math.min(...ys) + Math.max(...ys)) / 2; map.z = Math.min(4, innerWidth / (Math.max(...xs) - Math.min(...xs) + 160), innerHeight / (Math.max(...ys) - Math.min(...ys) + 160)); map.draw(); },
    walk: null, select: (p) => ui.choose(p), reducedMotion: () => matchMedia('(prefers-reduced-motion: reduce)').matches,
  }, $('#find'));
  for (const id of ['#c-north', '#c-tilt', '#c-time']) $(id).hidden = true; $('#c-in').onclick = () => { map.zoom(1.4); map.draw(); }; $('#c-out').onclick = () => { map.zoom(1 / 1.4); map.draw(); }; $('#c-home').onclick = home;
  $('#explore').hidden = $('#credit').hidden = false; $('#load').hidden = true; $('#credits').onclick = () => $<HTMLDialogElement>('#dlg-credits').showModal(); $('#dlg-credits .close').onclick = () => $<HTMLDialogElement>('#dlg-credits').close();
  // Find My Class: the same panel and schedule as the 3D map, loaded on first use so the flat map's first download stays small.
  // Show and route use this map; there is no walking mode here.
  const cb = $<HTMLButtonElement>('#classbtn'); let classes: { toggle(on: boolean): void } | null = null;
  cb.onclick = async () => {
    if (classes) { classes.toggle(true); return; } cb.disabled = true; cb.classList.add('busy');
    try {
      const [{ ClassesPanel }, { Schedule }, { locate }] = await Promise.all([import('./classes'), import('../schedule'), import('../rooms')]);
      const draw = (a: Place, b: Place) => { const r = nav.route(nav.approach(a), nav.approach(b)); map.dest = nav.approach(b); map.route = r; map.draw(); return r; };
      classes = new ClassesPanel(new Schedule(), {
        buildings: nav.places.filter((p) => p.b), locate: (c, chosen) => locate(nav, c, chosen), show: (p) => ui.choose(p),
        route: (a, b) => { const r = draw(a, b); return r ? r.length : 'No connected path is mapped between these buildings.'; },
        measure: (a, b) => nav.route(nav.approach(a), nav.approach(b))?.length ?? null, toggled: () => map.draw(),
      });
      classes.toggle(true);
    } catch { showNotice('Find My Class could not be loaded. Check the connection and try again.'); } finally { cb.disabled = false; cb.classList.remove('busy'); }
  };
  showNotice(notice); home(); return { nav, map, ui, get classes() { return classes; } };
}

/** The fallback notice is announced once (role=status) and stays up to six seconds, or until the first tap, click or key press,
 *  whichever is sooner, so it never sits over the search results or a place card while someone is using them. */
export function showNotice(text: string, ms = 6000) {
  const h = $('#hint'), done = () => { h.classList.remove('on'); clearTimeout(t); for (const k of ['pointerdown', 'keydown'] as const) removeEventListener(k, done, true); };
  h.textContent = text; h.classList.add('on'); const t = setTimeout(done, ms); for (const k of ['pointerdown', 'keydown'] as const) addEventListener(k, done, { capture: true, passive: true });
}
