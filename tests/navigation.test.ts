import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { compass, instructions, Navigator } from '../src/nav';
import { locate, parseQuery } from '../src/rooms';
import { parseManifest, pointInPoly } from '../src/world/data';

let nav: Navigator; beforeAll(() => { nav = new Navigator(parseManifest(JSON.parse(readFileSync('public/world/campus.json', 'utf8')))); });
const isB = (c: string) => nav.places.some((p) => p.keys.includes(c.toLowerCase()));

describe('room and building queries', () => {
  it('reads the common ways of writing a room', () => {
    for (const q of ['S35', 's35', 'S-35', 'S 35', 'S – 35', 'Room S35', 'room s-35', 'Rm. S35', 'RM S 35', 'Classroom S35', '  S35  '])
      expect(parseQuery(q, isB), q).toMatchObject({ kind: 'room', code: 'S35' });
    expect(parseQuery('PHYS S35', isB)).toMatchObject({ kind: 'room', code: 'S35', subject: 'PHYS' });
    expect(parseQuery('MATH ATC 120', isB)).toMatchObject({ kind: 'room', code: 'ATC120', subject: 'MATH' });
  });
  it('reads "Building S3" as a building, and keeps names as text', () => {
    for (const q of ['Building S3', 'bldg S3', 'Bldg. S3']) expect(parseQuery(q, isB), q).toMatchObject({ kind: 'building', code: 'S3' });
    expect(parseQuery('Library', isB).kind).toBe('text'); expect(parseQuery('Campus Center', isB).kind).toBe('text'); expect(parseQuery('Building', isB).kind).toBe('text');
  });
  it('does not take a building code for a course subject', () => {
    // "ATC 120" is the ATC building, room 120, not a subject "ATC"
    expect(parseQuery('ATC 120', isB)).toMatchObject({ kind: 'room', code: 'ATC120' }); expect(parseQuery('ATC 120', isB).subject).toBeUndefined();
  });
});

describe('search confidence', () => {
  it('finds the same probable building for every spelling of a room, and never claims the room', () => {
    for (const q of ['S35', 'S-35', 'S 35', 'Room S35', 'PHYS S35']) {
      const h = nav.search(q)[0]; expect(h?.place.b?.ref, q).toBe('S3'); expect(h.conf, q).toBe('inferred'); expect(h.note, q).toMatch(/not verified/); expect(h.note, q).not.toMatch(/\bis in\b|located in/);
    }
    expect(nav.search('PHYS S35')[0].note).toMatch(/PHYS is read as a course subject/);
  });
  it('treats an exact building code or name as a verified building', () => {
    for (const q of ['S3', 'Building S3', 'bldg s3']) { const h = nav.search(q)[0]; expect(h.place.b?.ref, q).toBe('S3'); expect(h.conf, q).toBe('building'); expect(h.note, q).toBe(''); }
    expect(nav.search('Library')[0].conf).toBe('building');
  });
  it('a building query does not fall back to rooms or services', () => {
    expect(nav.search('Building S35').some((h) => h.conf === 'inferred')).toBe(false); expect(nav.search('Building Restrooms')).toEqual([]);
  });
  it('lists services as services, and returns nothing for unknown codes', () => {
    const r = nav.search('Restrooms'); expect(r.length).toBeGreaterThan(3); expect(r.every((h) => h.conf === 'service')).toBe(true);
    // S999 is offered as "probably" S9 (tests/world.test.ts), never as a room; Find My Class reads it the same way (tests/schedule.test.ts)
    expect(nav.search('S999').every((h) => h.conf === 'inferred' && /not verified/.test(h.note))).toBe(true); expect(nav.search('Z12')).toEqual([]);
  });
  it('locate() accepts the same spellings as search', () => {
    for (const q of ['Room S35', 'S-35', 'PHYS S35']) { const r = locate(nav, q); expect(r.place?.b?.ref, q).toBe('S3'); expect(r.confidence, q).toBe('building'); expect(r.message, q).toMatch(/not verified/); }
  });
});

describe('turn-by-turn', () => {
  it('names compass directions in campus metres', () => { expect(compass(1, 0)).toBe('east'); expect(compass(0, 1)).toBe('north'); expect(compass(-1, -1)).toBe('south-west'); expect(compass(1, -0.2)).toBe('east'); });
  it('gives one step per real turn, with left and right as the walker sees them', () => {
    const st = instructions({ pts: [[0, 0], [40, 0], [40, 30], [60, 30], [61, 30.5], [62, 30]] }, 'Arrive');
    expect(st.map((s) => s.text)).toEqual(['Head east for 40 m', 'Turn left and walk 30 m', 'Turn right and walk 20 m', 'Arrive']);
  });
  it('merges gentle bends and short wiggles, and rounds long distances to 5 m', () => {
    const st = instructions({ pts: [[0, 0], [1, 1], [50, 0], [100, 8], [100, 60]] }, 'Arrive');
    expect(st[0].text).toBe('Head east for 100 m'); expect(st[1].text).toBe('Turn left and walk 50 m'); expect(st).toHaveLength(3);
    expect(instructions({ pts: [[0, 0], [0, 0.1]] }, 'Arrive').map((s) => s.text)).toEqual(['Arrive']);
  });
  it('ends at a documented entrance by name, otherwise says the entrance is not documented', () => {
    const docd = nav.places.find((p) => nav.verified(p))!, not = nav.places.find((p) => p.b && !nav.verified(p))!;
    expect(nav.arrival(docd)).toMatch(new RegExp(`^Arrive at ${docd.name}: `)); expect(nav.arrival(not)).toMatch(/nearest .* The entrance is not documented$/);
    const r = nav.route(nav.approach(not), nav.approach(docd))!, st = instructions(r, nav.arrival(docd));
    expect(st.at(-1)!.text).toBe(nav.arrival(docd)); expect(st.length).toBeGreaterThan(1); expect(st.reduce((a, s) => a + s.metres, 0)).toBeCloseTo(r.length, 0);
  });
});

describe('arrival points', () => {
  it('no approach point is inside a building or more than 30 m from its own building', () => {
    const solid = nav.places.filter((p) => p.b && p.b.style !== 'canopy'), bad: string[] = [];
    for (const p of solid) {
      const a = nav.approach(p), inside = solid.find((o) => o.b!.style !== 'canopy' && pointInPoly(a[0], a[1], o.b!.outline));
      const o = p.b!.outline, near = Math.min(...o.map((v, i) => { const w = o[(i + 1) % o.length], dx = w[0] - v[0], dy = w[1] - v[1], t = Math.max(0, Math.min(1, ((a[0] - v[0]) * dx + (a[1] - v[1]) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(v[0] + dx * t - a[0], v[1] + dy * t - a[1]); })); // distance to the nearest wall
      if (inside || near > 30) bad.push(`${p.name}${inside ? ` inside ${inside.name}` : ''} ${near.toFixed(0)} m`);
    }
    expect(bad).toEqual([]);
  });
});
