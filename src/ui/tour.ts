import type { Pose } from '../map3d/orbit';

/** One tour stop: a named building (framed by the landmark camera) or a fixed pose for an area. Text says only what the sources say. */
export interface Stop { title: string; find?: string; pose?: Pose; text: string; /** where the text comes from */ source: string; /** for area stops: the place to walk to from here */ walk?: string }

const DATA = 'Footprints: OpenStreetMap. Heights: USGS lidar 2020.';
/** Facts here are limited to the project's own data and reference photos; no history is added. Stops with empty text are described from the building's
 *  measured data and the college map at run time. deanza.edu refused automated reading (HTTP 403), so facts known only from search summaries are left out. */
export const STOPS: Stop[] = [
  { title: 'De Anza College', pose: { x: 40, z: 105, dist: 1000, az: 0.5, tilt: 0.86 }, text: 'The campus in Cupertino, with the Santa Cruz Mountains to the south-west. Buildings are modelled from mapped footprints and lidar heights.', source: DATA },
  { title: 'Main Quad', pose: { x: 6, z: -4, dist: 170, az: 0.35, tilt: 0.95 }, text: 'The central plaza between the Library, the Administration Building and the Campus Center, with the fountain and flagpole.', source: 'Plaza photo, 12 August 2018; OpenStreetMap', walk: 'Campus Center' },
  { title: 'Campus Center', find: 'Campus Center', text: '', source: DATA },
  { title: 'Library', find: 'Library', text: 'The A. Robert De Hart Learning Center, named on its front.', source: 'Library front photo; college campus map, May 2025' },
  { title: 'Fountain', pose: { x: 2, z: -4, dist: 60, az: 0.6, tilt: 1.05 }, text: 'A star-shaped pool on a raised square, with a single jet in the centre.', source: 'Plaza photo, 12 August 2018; lidar', walk: 'Library' },
  { title: 'Fujitsu Planetarium', find: 'Planetarium', text: 'Its blue dome, about 13 m across above the roof by lidar, stands among tall redwoods.', source: 'Lidar 2020; college aerial photo' },
  { title: 'Science Center', find: 'SC1', text: '', source: DATA },
  { title: 'Visual & Performing Arts Center', find: 'Visual & Performing Arts Center', text: '', source: DATA },
  { title: 'Kirsch Center', find: 'Kirsch Center', text: '', source: DATA },
  { title: 'Athletics', pose: { x: 150, z: 330, dist: 420, az: 0.17, tilt: 0.95 }, text: 'Stadium track and football field, soccer field, tennis courts and ball fields at the south of the campus.', source: 'NAIP aerial; OpenStreetMap' },
  { title: 'De Anza College', pose: { x: 40, z: 105, dist: 1000, az: 0.5, tilt: 0.86 }, text: 'End of the tour. Drag, scroll or search to keep exploring.', source: DATA },
];

export type TourEvent = { t: 'go'; i: number } | { t: 'end' };
/** Tour sequencing without any DOM: which stop, paused or not, and when to move on. Each stop waits `dwell` seconds after the camera arrives. */
export class TourState {
  i = -1; paused = false; private wait = 0; private arrived = false;
  constructor(public n: number, public dwell = 8) {}
  get on() { return this.i >= 0; }
  start(): TourEvent { this.i = 0; this.paused = false; return this.go(); }
  next(): TourEvent { if (!this.on) return { t: 'end' }; if (this.i >= this.n - 1) return this.stop(); this.i++; return this.go(); }
  prev(): TourEvent { if (!this.on) return { t: 'end' }; this.i = Math.max(0, this.i - 1); return this.go(); }
  stop(): TourEvent { this.i = -1; this.paused = false; return { t: 'end' }; }
  /** the user moved the map or pressed pause: hold this stop until they resume */
  pause(v = true) { if (this.on) this.paused = v; if (!v) this.wait = 0; }
  /** call when the camera reaches the stop */
  arrive() { this.arrived = true; this.wait = 0; }
  /** advances the dwell timer; returns the next stop when it is time to move on */
  tick(dt: number): TourEvent | null { if (!this.on || this.paused || !this.arrived) return null; this.wait += dt; if (this.wait < this.dwell) return null; return this.i >= this.n - 1 ? null : this.next(); }
  private go(): TourEvent { this.arrived = false; this.wait = 0; return { t: 'go', i: this.i }; }
}
