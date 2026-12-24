// Multi-stop walking routes: an ordered list of places, planned leg by leg on the existing path network.
// Pure apart from the Navigator, so it works the same in the 3D map, the 2D map and the tests.
import { instructions, type Navigator, type Place, type Route, type Step } from './nav';
import { walkMinutes } from './schedule';
import type { P2 } from './world/data';

export const MAX_STOPS = 8;
export interface Leg { from: Place; to: Place; route: Route | null; metres: number; minutes: number; steps: Step[] }
export interface Plan { legs: Leg[]; metres: number; minutes: number; /** legs with no mapped connection */ missing: number; /** some leg uses mapped steps */ steps: boolean; pts: P2[] }

export class Trip {
  stops: Place[] = []; private listeners = new Set<() => void>();
  constructor(private nav: Navigator) {}
  on(f: () => void) { this.listeners.add(f); return () => this.listeners.delete(f); }
  private changed() { for (const f of this.listeners) f(); }
  has(p: Place) { return this.stops.includes(p); }
  /** adds a stop at the end; the same place twice in a row is ignored, and the list is capped at MAX_STOPS */
  add(p: Place) { if (this.stops.at(-1) === p || this.stops.length >= MAX_STOPS) return false; this.stops.push(p); this.changed(); return true; }
  remove(i: number) { if (i < 0 || i >= this.stops.length) return; this.stops.splice(i, 1); this.dedupe(); this.changed(); }
  /** moves stop `i` by `d` places (-1 up, +1 down) */
  move(i: number, d: number) { const j = i + d; if (i < 0 || j < 0 || i >= this.stops.length || j >= this.stops.length) return; [this.stops[i], this.stops[j]] = [this.stops[j], this.stops[i]]; this.dedupe(); this.changed(); }
  reverse() { this.stops.reverse(); this.changed(); }
  clear() { if (!this.stops.length) return; this.stops = []; this.changed(); }
  /** removing or moving a stop can put one place next to itself: walking from a place to itself is not a leg */
  private dedupe() { this.stops = this.stops.filter((p, i, a) => !i || a[i - 1] !== p); }

  /** plans every leg from stop to stop; `avoidSteps` skips edges mapped as steps */
  plan(avoidSteps = false): Plan {
    const legs: Leg[] = [], pts: P2[] = []; let metres = 0, missing = 0, steps = false;
    for (let i = 1; i < this.stops.length; i++) {
      const from = this.stops[i - 1], to = this.stops[i], route = this.nav.route(this.nav.approach(from), this.nav.approach(to), avoidSteps);
      if (!route) { missing++; legs.push({ from, to, route: null, metres: 0, minutes: 0, steps: [] }); continue; }
      metres += route.length; steps ||= route.steps; pts.push(...(pts.length ? route.pts.slice(1) : route.pts));
      legs.push({ from, to, route, metres: route.length, minutes: walkMinutes(route.length), steps: instructions(route, this.nav.arrival(to)) });
    }
    // total time from total distance, not the sum of rounded-up legs
    return { legs, metres, minutes: metres ? walkMinutes(metres) : 0, missing, steps, pts };
  }
}
