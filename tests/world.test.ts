import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { toLocal, toLonLat } from '../src/geo';
import { len, Navigator, progress } from '../src/nav';
import { Physics, STEP } from '../src/sim/physics';
import { pavedLine } from '../src/sim/clear';
import { IDLE, Player } from '../src/sim/player';
import { CampusBuilder } from '../src/world/buildings';
import { parseManifest, pointInPoly, type Manifest } from '../src/world/data';
import { Terrain } from '../src/world/terrain';
let m: Manifest, ter: Terrain, nav: Navigator, ph: Physics; const read = (p: string) => JSON.parse(readFileSync(p, 'utf8'));
const LIB = 'way/221796549', SPAWN = { x: 15.4, z: -14.4 };
beforeAll(async () => { m = parseManifest(read('public/world/campus.json')); const b = readFileSync('public/world/height.bin'); ter = new Terrain(m, b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer); ter.surf1 = ter.surf2 = { width: 1, height: 1, data: new Uint8ClampedArray(4) } as unknown as ImageData; nav = new Navigator(m); const cb = new CampusBuilder(); for (const x of m.buildings) cb.add(x); ph = await Physics.create(ter, cb.colliders); }, 60000);
const make = () => new Player(ph, (x, z) => pointInPoly(x, -z, m.campus), (x, z) => ter.at(x, z));
const run = (p: Player, i: object, s: number) => { for (let k = 0; k < s / STEP; k++) p.step({ ...IDLE, ...i }); };

describe('geography', () => {
  it('projects the origin to 0,0 and round-trips', () => { const o = toLocal(-122.046, 37.3203); expect(Math.hypot(...o)).toBeLessThan(1e-6); for (const [lon, lat] of [[-122.05, 37.318], [-122.042, 37.3225]]) { const [e, n] = toLocal(lon, lat), b = toLonLat(e, n); expect(b[0]).toBeCloseTo(lon, 7); expect(b[1]).toBeCloseTo(lat, 7); } });
  it('has east +X, north −Z and metre scale', () => { const n = toLocal(-122.046, 37.3213), e = toLocal(-122.045, 37.3203); expect(n[1]).toBeGreaterThan(110.5); expect(n[1]).toBeLessThan(111.5); expect(Math.abs(n[0])).toBeLessThan(0.01); expect(e[0]).toBeGreaterThan(88); expect(e[0]).toBeLessThan(89); });
  it('places footprints where raw OpenStreetMap puts them', () => { const osm = read('data/raw/osm_campus.json').elements as { type: string; id: number; geometry?: { lat: number; lon: number }[] }[]; for (const id of [LIB, 'way/221964540', 'way/221796552']) { const w = osm.find((x) => `way/${x.id}` === id && x.type === 'way')!, b = m.buildings.find((x) => x.id === id)!; for (const g of w.geometry!) { const p = toLocal(g.lon, g.lat), d = Math.min(...b.outline.map((q) => Math.hypot(q[0] - p[0], q[1] - p[1]))); expect(d).toBeLessThan(1.6); } } });
  it('keeps the relative layout of the quad: Library west, Campus Center north-east, Administration south', () => { const c = (id: string) => nav.places.find((p) => p.id === id)!.at; expect(c(LIB)[0]).toBeLessThan(-25); expect(c('way/221964540')[1]).toBeGreaterThan(20); expect(c('way/221796552')[1]).toBeLessThan(-15); });
  it('treats courtyards as outside and roof cores as inside', () => { expect(m.buildings.length).toBeGreaterThan(80); const r: [number, number][] = [[0, 0], [10, 0], [10, 10], [0, 10]], hole: [number, number][] = [[3, 3], [7, 3], [7, 7], [3, 7]]; expect(pointInPoly(5, 5, r) && !pointInPoly(5, 5, hole)).toBe(false); expect(pointInPoly(1, 1, r) && !pointInPoly(1, 1, hole)).toBe(true); });
  it('preserves hand-authored overrides after import', () => { const o = read('data/overrides/overrides.json'), list = o.features; let n = 0; for (const [id, v] of Object.entries(list) as [string, { name?: string }][]) if (id.startsWith('way/') && v.name) { const b = m.buildings.find((x) => x.id === id); if (b) { expect(b.name).toBe(v.name); n++; } } expect(n).toBeGreaterThan(5); });
});
it('puts every outer-wall door on the outside of its building', () => { const cb = new CampusBuilder(); for (const b of m.buildings) if (b.style === 'modern') cb.add(b); expect(cb.doors.length).toBeGreaterThan(8); for (const d of cb.doors) { const b = m.buildings.find((x) => x.id === d.id)!; expect(b.cores.some((c) => pointInPoly(d.pos[0], d.pos[1], c)), b.name).toBe(false); } });
describe('wayfinding', () => {
  it('finds the Library under its common names', () => { for (const q of ['Library', 'learning center', 'LC', 'lib']) expect(nav.search(q)[0]?.place.id, q).toBe(LIB); expect(nav.search('vpac')[0]?.place.name).toMatch(/Visual|VPAC/); expect(nav.search('zzqq')).toEqual([]); });
  it('offers only the building for a room code and says the room is not verified', () => { for (const q of ['S35', 'S999']) { const r = nav.search(q)[0]; expect(r?.note, q).toMatch(/not verified/i); expect(r?.note, q).toMatch(/probably in/i); } });
  it('gives every place a unique, stable share-link name', () => {
    const s = nav.places.map((p) => nav.slugOf(p)); expect(new Set(s).size).toBe(s.length); expect(s.every((x) => /^[a-z0-9-]+$/.test(x))).toBe(true);
    expect(nav.bySlug('library')?.name).toBe('Library'); expect(nav.bySlug('campus-center')?.name).toBe('Campus Center'); expect(nav.bySlug('Campus Center')?.name).toBe('Campus Center');
    expect(nav.bySlug('no-such-place')).toBeNull(); expect(nav.bySlug('')).toBeNull(); expect(nav.bySlug('<script>')).toBeNull();
  });
  it('finds services printed on the college campus map, and admits the ones it cannot place', () => {
    expect(nav.search('Health Services')[0]?.place.name).toBe('Campus Center'); expect(nav.search('Financial Aid')[0]?.place.name).toMatch(/Baldwin/);
    expect(nav.search('Restrooms').length).toBeGreaterThan(3); expect(nav.search('Restrooms')[0]?.note).toMatch(/campus map/);
    for (const q of ['ISP', 'International Student Programs', 'Counseling', 'Coffee', 'Accessible parking', 'Bicycle parking']) { expect(nav.search(q), q).toHaveLength(0); expect(nav.unplaced(q), q).toMatch(/not verified/); }
    expect(nav.unplaced('Library')).toBeNull();
  });
  it('routes from spawn to the Library and back at the same length', () => { const a: [number, number] = [SPAWN.x, -SPAWN.z], t = nav.approach(nav.places.find((p) => p.id === LIB)!), r = nav.route(a, t)!, s = nav.route(t, a)!; expect(r).toBeTruthy(); expect(r.length).toBeGreaterThan(Math.hypot(a[0] - t[0], a[1] - t[1]) - 1); expect(r.length).toBeLessThan(90); expect(Math.abs(r.length - s.length)).toBeLessThan(0.5); expect(len(r.pts)).toBeCloseTo(r.length, 5); expect(progress(r, a).remaining).toBeCloseTo(r.length, 1); });
  it('crosses the open quad but keeps off the fountain platform', () => { const a: [number, number] = [SPAWN.x, -SPAWN.z], t = nav.approach(nav.places.find((p) => p.id === LIB)!), r = nav.straighten(nav.route(a, t)!, pavedLine(() => ph, ter)); expect(r.length).toBeLessThan(45); for (let i = 1; i < r.pts.length; i++) for (let k = 0; k <= 20; k++) { const e = r.pts[i - 1][0] + ((r.pts[i][0] - r.pts[i - 1][0]) * k) / 20, n = r.pts[i - 1][1] + ((r.pts[i][1] - r.pts[i - 1][1]) * k) / 20; expect(e > -4 && e < 8 && n > -2 && n < 10).toBe(false); } });
  it('connects most named buildings to one path network', () => { const a: [number, number] = [SPAWN.x, -SPAWN.z], ok = nav.places.filter((p) => nav.route(a, nav.approach(p))); expect(ok.length / nav.places.length).toBeGreaterThan(0.9); });
  it('never merges nodes on different levels without a mapped edge', () => { for (const [a, b, l] of m.nav.edges) { const d = Math.hypot(m.nav.nodes[a][0] - m.nav.nodes[b][0], m.nav.nodes[a][1] - m.nav.nodes[b][1]); expect(Math.abs(d - l)).toBeLessThan(0.6); } });
});
describe('movement', () => {
  it('finds the ground at whole-metre coordinates, where rays used to slip between heightfield cells', () => {
    const miss: string[] = []; for (let z = -2; z <= 16; z++) for (let x = -24; x <= -4; x++) if (ph.ground(x, 30, z, 80) === null) miss.push(`${x},${z}`);
    expect(miss).toEqual([]); const p = make(); expect(p.place(-14, 8, Math.PI)).toBe(true);
  });
  it('recovers when the player ends up below ground', () => { const p = make(); p.place(SPAWN.x, SPAWN.z, 0); p.pos.y -= 5; run(p, {}, 0.2); expect(p.pos.y).toBeGreaterThan(0); });
  it('spawns on clear ground', () => { const p = make(); expect(p.place(SPAWN.x, SPAWN.z, 0)).toBe(true); run(p, {}, 0.5); expect(Math.abs(p.pos.y - ter.at(p.pos.x, p.pos.z))).toBeLessThan(0.15); });
  it('walks at 1.5 m/s and runs at 4.5 m/s', () => { for (const [r, v] of [[false, 1.5], [true, 4.5]] as const) { const p = make(); p.place(SPAWN.x, SPAWN.z, 0); run(p, { y: 1, yaw: -1.9, run: r }, 1.2); expect(Math.hypot(p.vel.x, p.vel.z)).toBeCloseTo(v, 1); } });
  it('holds walking speed on every step of the browser test path and reaches it in seven steps', () => {
    // the browser test once read 1.30 m/s: exactly six steps of acceleration from standing (6 × 13 m/s² / 60), i.e. one capped frame after a stall, not a slowdown
    const p = make(); expect(p.place(SPAWN.x, SPAWN.z, -1.28)).toBe(true); run(p, {}, 0.3); const v: number[] = [];
    for (let i = 0; i < 180; i++) { p.step({ ...IDLE, y: 1, yaw: -1.28 }); v.push(Math.hypot(p.vel.x, p.vel.z)); }
    expect(v[5]).toBeCloseTo(1.3, 2); expect(Math.min(...v.slice(6))).toBeGreaterThan(1.49); expect(Math.max(...v)).toBeLessThan(1.501);
  });
  // a sweep of about 400 spots: several seconds alone, more when every test file runs at once, so it gets its own time limit
  it('jumps from any spot on the quad, standing or just after walking', () => { const bad: string[] = []; let n = 0; for (let x = -15; x <= 22; x += 1.3) for (let z = -17; z <= 8; z += 1.7) { const p = make(); if (!p.place(x, z, 0)) continue; run(p, { y: 1, yaw: x }, 0.4); run(p, {}, 0.6); const y = p.pos.y; let hi = y; p.step({ ...IDLE, jump: true }); for (let i = 0; i < 40; i++) { p.step(IDLE); hi = Math.max(hi, p.pos.y); } n++; if (hi < y + 0.4) bad.push(`${x.toFixed(1)},${z.toFixed(1)}:${(hi - y).toFixed(2)}`); } expect(n).toBeGreaterThan(250); expect(bad).toEqual([]); }, 30_000);
  it('cannot walk through the Campus Center wall', () => { const p = make(); expect(p.place(30, -18, 0)).toBe(true); run(p, { y: 1, yaw: Math.PI, run: true }, 8); expect(nav.buildingAt(p.pos.x, -p.pos.z)?.cores.some((c) => pointInPoly(p.pos.x, -p.pos.z, c)) ?? false).toBe(false); });
  it('climbs the Library steps to the landing', () => { const p = make(); expect(p.place(-16, -4.5, 0)).toBe(true); run(p, { y: 1, yaw: -Math.PI / 2 }, 5.2); expect(p.pos.x).toBeLessThan(-21); expect(p.pos.y).toBeGreaterThan(1.45); });
  it('mounts, rides and dismounts to clear ground', () => { const p = make(); p.place(5, 14, 0); run(p, {}, 0.3); expect(p.mount()).toBeNull(); run(p, { y: 1, yaw: 1.57 }, 1.5); expect(p.bike!.speed).toBeGreaterThan(1.5); for (let i = 0; i < 600 && p.bike!.speed > 0.05; i++) p.step({ ...IDLE, y: -1 }); let e = p.dismount(); for (let i = 0; e && i < 5; i++) { run(p, {}, 1); e = p.dismount(); } expect(e).toBeNull(); expect(p.bike).toBeNull(); run(p, {}, 0.5); expect(p.grounded).toBe(true); expect(ph.free(p.pos)).toBe(true); expect(Math.abs(p.pos.y - ph.ground(p.pos.x, p.pos.y + 1, p.pos.z)!)).toBeLessThan(0.1); });
});
