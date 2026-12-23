import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseManifest } from '../src/world/data';
import { capRadius, landmarkOverride, LazyModels, type LandmarkOverride } from '../src/world/landmarks';

const m = parseManifest(JSON.parse(readFileSync('public/world/campus.json', 'utf8')));
const planet = m.buildings.find((b) => b.name === 'Planetarium')!;

describe('landmark overrides', () => {
  it('keeps every building id and gives an override only to known landmarks', () => {
    const o = m.buildings.map(landmarkOverride).filter(Boolean) as LandmarkOverride[];
    const lib = m.buildings.find((b) => b.landmark === 'library')!, cc = m.buildings.find((b) => b.landmark === 'campus-center')!; expect(o.map((x) => x.id).sort()).toEqual([planet.id, lib.id, cc.id].sort()); for (const x of o) expect(m.buildings.some((b) => b.id === x.id)).toBe(true);
    // only buildings with a reference photo get a model; the rest stay procedural until photos exist
    expect(o.filter((x) => x.glb).map((x) => x.id).sort()).toEqual([lib.id, cc.id].sort());
  });
  it('places the Planetarium dome on the lidar roof object and absorbs it', () => {
    const o = landmarkOverride(planet)!, d = o.dome!, u = planet.units[0];
    expect(d.e).toBeCloseTo(u[0]); expect(d.n).toBeCloseTo(u[1]); expect(o.absorbUnits!(u)).toBe(true);
    // the dome must sit inside the footprint's bounding box
    const xs = planet.outline.map((p) => p[0]), ys = planet.outline.map((p) => p[1]);
    expect(d.e).toBeGreaterThan(Math.min(...xs)); expect(d.e).toBeLessThan(Math.max(...xs)); expect(d.n).toBeGreaterThan(Math.min(...ys)); expect(d.n).toBeLessThan(Math.max(...ys));
  });
  it('shows a cap about as wide as lidar measured above the parapet', () => {
    const d = landmarkOverride(planet)!.dome!, w = 2 * capRadius(d.sphere, d.apex, planet.parapet! - 0.1), u = planet.units[0];
    expect(w).toBeGreaterThan(Math.min(u[2], u[3]) - 1.5); expect(w).toBeLessThan(Math.max(u[2], u[3]) + 1.5);
  });
  it('cap radius is the full sphere at the equator and zero at the apex', () => { expect(capRadius(5, 10, 5)).toBeCloseTo(5); expect(capRadius(5, 10, 10)).toBeCloseTo(0); expect(capRadius(5, 10, 11)).toBe(0); });
});

describe('lazy landmark models', () => {
  const o: LandmarkOverride = { id: 'x', name: 'Test', evidence: '', appearance: 'estimated', glb: { url: 'models/x.glb', near: 300 } };
  it('does not load while the camera is far away', async () => { let n = 0; const l = new LazyModels(async () => { n++; return 1; }); expect(await l.want(o, 900)).toBeNull(); expect(n).toBe(0); expect(l.status('x')).toBe('idle'); });
  it('loads once when near and reuses the model', async () => { let n = 0; const l = new LazyModels(async () => { n++; return { mesh: true }; }); expect(await l.want(o, 100)).toEqual({ mesh: true }); await l.want(o, 50); expect(n).toBe(1); expect(l.status('x')).toBe('ready'); });
  it('keeps the fallback building when a model is missing, and does not retry every frame', async () => {
    let n = 0; const l = new LazyModels<unknown>(async (u) => { n++; throw new Error(`404 ${u}`); });
    expect(await l.want(o, 100)).toBeNull(); expect(await l.want(o, 100)).toBeNull(); expect(n).toBe(1); expect(l.status('x')).toBe('failed'); expect(l.errors[0]).toContain('404 models/x.glb');
  });
  it('ignores overrides without a model', async () => { const l = new LazyModels(async () => 1); expect(await l.want({ ...o, glb: undefined }, 0)).toBeNull(); });
});
