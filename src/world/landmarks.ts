import type { Building, Confidence } from './data';

/**
 * Per-building overrides for landmarks. A landmark keeps its OSM id, footprint, floor and collision boxes; an override only changes what is drawn.
 *  - `procedural`: extra geometry made by CampusBuilder from measured values
 *  - `glb`: an original model loaded when the camera comes near; until it arrives, or if it fails, the generic or procedural building stays
 * Every override names its evidence, so the place card and docs can say how sure we are.
 */
export interface LandmarkOverride {
  id: string; name: string;
  /** what the geometry is based on, in words, and the confidence of the appearance */
  evidence: string; appearance: Confidence;
  /** lidar roof objects that are part of the landmark itself and must not be drawn as rooftop plant */
  absorbUnits?: (u: Building['units'][0]) => boolean;
  dome?: { e: number; n: number; sphere: number; apex: number; colour: number };
  glb?: { url: string; /** metres from the camera at which loading starts */ near: number };
}

/** Planetarium dome. Centre, extent and apex from the 2020 lidar roof object (14.5 × 13 m, apex 9.8 m above the floor, matching OSM height 9.8 m).
 *  Sphere radius 7.6 m: search summaries of the college's planetarium page describe a 50-foot (15.2 m) dome; the page itself refused automated reading (HTTP 403).
 *  Independently, a sphere that size with the lidar apex shows a cap about 13 m across above the roof, which is what lidar measured.
 *  Colour sampled from the college aerial photo campus-aerial.jpg (median #37B1D8, smooth, no visible ribs). The aerial is undated. */
function planetariumDome(b: Building): LandmarkOverride['dome'] {
  const u = b.units.find((x) => x[2] > 10 && x[3] > 10); if (!u) return undefined;
  return { e: u[0], n: u[1], sphere: 7.6, apex: b.top + u[4], colour: 0x37b1d8 };
}

/** bumped whenever tools/landmarks/export.ts changes what it writes; the loader checks it so an old file is never paired with new code */
export const MODEL_VERSION = 1;

export function landmarkOverride(b: Building): LandmarkOverride | null {
  if (b.official === 'Fujitsu Planetarium' || b.name === 'Planetarium') {
    const dome = planetariumDome(b);
    return { id: b.id, name: 'Fujitsu Planetarium', evidence: 'Dome from lidar and the college aerial photo; walls and arcades from the aerial', appearance: dome ? 'source-supported' : 'estimated', dome, absorbUnits: (u) => !!dome && Math.hypot(u[0] - dome.e, u[1] - dome.n) < 4 };
  }
  // Library: front from the reference photo (six bays, five risers, slat screens, barrel-tile lean-to, ribbed outer bays); footprint, floor and steps from OSM and lidar
  if (b.landmark === 'library') return { id: b.id, name: 'Library (A. Robert DeHart Learning Center)', evidence: 'Front colonnade, tile roof, slat screens, glazed bays and steps from the reference photo Dehartlearningcenter.jpg (undated); footprint, floor, parapet and steps from OSM and the 2020 lidar; sides and rear are generic', appearance: 'source-supported', glb: { url: 'models/library.glb', near: 420 } };
  // Campus Center: the south greenhouse front from the reference photo campuscenter_rainbow_20181128.jpg (2018-11-28). What the photo shows is
  // modelled as such (sloped glass with bars, battened fascia, clerestory, arched end windows, pier lamps, tile lean-to); the greenhouse extent
  // and bay spacing come from Phase 4 (photo and aerial, estimated); footprint, floor, eaves and parapet from OSM and the 2020 lidar
  if (b.landmark === 'campus-center') return { id: b.id, name: 'Campus Center', evidence: 'South greenhouse front (sloped glazing and bars, battened fascia, clerestory, arched end windows, pier lamps, tile lean-to roof) from the reference photo campuscenter_rainbow_20181128.jpg (2018-11-28); greenhouse extent and bay spacing estimated from that photo and the aerial; footprint, floor, eaves and parapet from OSM and the 2020 lidar; other sides generic', appearance: 'source-supported', glb: { url: 'models/campus-center.glb', near: 420 } };
  return null;
}

/** Height of a spherical cap's base ring above which a sphere of radius S with apex `apex` shows, and that ring's radius at height z */
export function capRadius(S: number, apex: number, z: number) { const d = apex - S; const h = z - d; return h >= S ? 0 : Math.sqrt(Math.max(0, S * S - h * h)); }

/** Loads an override's GLB once, when wanted; returns null and keeps the fallback on any failure. The loader is injected so this can be tested without a network. */
export class LazyModels<T> {
  private state = new Map<string, 'loading' | 'ready' | 'failed'>(); models = new Map<string, T>(); errors: string[] = [];
  constructor(private load: (url: string) => Promise<T>) {}
  status(id: string) { return this.state.get(id) ?? 'idle'; }
  /** asks for a model when the camera is within `near` metres; resolves to the model, or null to keep the fallback */
  async want(o: LandmarkOverride, distance: number): Promise<T | null> {
    if (!o.glb || distance > o.glb.near) return null; const s = this.state.get(o.id); if (s === 'ready') return this.models.get(o.id)!; if (s) return null;
    this.state.set(o.id, 'loading');
    try { const m = await this.load(o.glb.url); this.models.set(o.id, m); this.state.set(o.id, 'ready'); return m; }
    catch (e) { this.state.set(o.id, 'failed'); this.errors.push(`${o.name}: ${e instanceof Error ? e.message : String(e)}`); return null; }
  }
}
