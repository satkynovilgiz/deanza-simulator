import { Navigator, type Place } from '../nav';
import type { Manifest } from '../world/data';
import { Explorer } from './explorer';
import { CampusMap } from './map';
const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;

/** The same search, place cards and routes on a flat canvas map, for devices that cannot draw the 3D campus. */
export function startFlat(m: Manifest, start: { e: number; n: number }, notice: string) {
  const nav = new Navigator(m), c = $<HTMLCanvasElement>('#flat'); $('#view').hidden = true; c.hidden = false; $('#labels').hidden = true; document.body.dataset.mode = 'flat';
  const map = new CampusMap(m, nav, () => ({ ...start, heading: Math.PI }), c, (p) => ui.choose(p, '', false)), home = () => { map.cx = 45; map.cy = -110; map.z = Math.max(0.5, Math.min(innerWidth / 830, innerHeight / 920)); map.draw(); };
  const ui: Explorer = new Explorer(nav, {
    select: (p, fly) => map.select(p, fly), matches: (ids) => map.light(ids), hover: () => undefined, walk: null, from: 'the Main Quad', clearRoute: () => { map.route = null; map.dest = null; map.draw(); },
    directions: (p: Place, ns) => { const to = nav.approach(p), r = nav.route([start.e, start.n], to, ns); map.dest = to; map.route = r; map.draw(); return r ? { metres: r.length, steps: r.steps, stepFreeKnown: r.stepFreeKnown } : ns ? 'No mapped route avoids steps.' : 'No connected path is mapped to this place.'; },
  });
  for (const id of ['#c-north', '#c-tilt', '#c-time']) $(id).hidden = true; $('#c-in').onclick = () => { map.zoom(1.4); map.draw(); }; $('#c-out').onclick = () => { map.zoom(1 / 1.4); map.draw(); }; $('#c-home').onclick = home;
  $('#explore').hidden = $('#credit').hidden = false; $('#load').hidden = true; $('#credits').onclick = () => $<HTMLDialogElement>('#dlg-credits').showModal(); $('#dlg-credits .close').onclick = () => $<HTMLDialogElement>('#dlg-credits').close();
  const h = $('#hint'); h.textContent = notice; h.classList.add('on'); setTimeout(() => h.classList.remove('on'), 9000); home(); return { nav, map, ui };
}
