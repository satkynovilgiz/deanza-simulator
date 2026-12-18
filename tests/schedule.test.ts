import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { Navigator } from '../src/nav';
import { buildingFromCode, locate, type RoomRecord } from '../src/rooms';
import { clock12, fit, legs, minutes, nextClass, Schedule, validate, walkMinutes, whenText } from '../src/schedule';
import { parseManifest } from '../src/world/data';

class Mem { m = new Map<string, string>(); getItem(k: string) { return this.m.get(k) ?? null; } setItem(k: string, v: string) { this.m.set(k, v); } }
const PHYS = { course: 'PHYS 4B', room: 'S35', days: [1], start: '17:30', end: '18:45' }, LAB = { course: 'PHYS 4B Lab', room: 'S17', days: [3], start: '20:00' };

describe('schedule', () => {
  it('adds, edits and deletes classes', () => {
    const s = new Schedule(new Mem()), a = s.put(PHYS); expect(s.items).toHaveLength(1); expect(a.id).toBeTruthy();
    s.put({ ...a, room: 's36', notes: '  bring calculator ' }); expect(s.items).toHaveLength(1); expect(s.items[0].room).toBe('S36'); expect(s.items[0].notes).toBe('bring calculator');
    expect(s.remove(a.id)).toBe(true); expect(s.items).toHaveLength(0); expect(s.remove('nope')).toBe(false);
  });
  it('keeps classes in this browser between visits and ignores damaged storage', () => {
    const mem = new Mem(), s = new Schedule(mem); s.put(PHYS); s.put(LAB); expect(new Schedule(mem).items.map((x) => x.course)).toEqual(['PHYS 4B', 'PHYS 4B Lab']);
    mem.setItem('deanza.schedule.v1', '{not json'); expect(new Schedule(mem).items).toEqual([]);
    mem.setItem('deanza.schedule.v1', JSON.stringify([{ id: 'x', course: 'A', days: [1, 9, -1], start: '9:00' }, { nope: 1 }])); expect(new Schedule(mem).items).toEqual([{ id: 'x', course: 'A', days: [1], start: '9:00' }]);
  });
  it('rejects incomplete classes with plain messages', () => {
    expect(validate({})).toHaveLength(4); expect(validate({ ...PHYS, end: '17:00' })).toEqual(['The end time must be after the start time.']);
    expect(() => new Schedule(new Mem()).put({ ...PHYS, days: [] })).toThrow(/at least one day/);
  });
  it('lists a day in time order and the week by day', () => {
    const s = new Schedule(new Mem()); s.put({ ...PHYS, days: [1, 3] }); s.put(LAB); s.put({ course: 'MATH 1A', room: 'S43', days: [1], start: '09:30', end: '10:20' });
    expect(s.day(1).map((x) => x.course)).toEqual(['MATH 1A', 'PHYS 4B']); expect(s.day(3).map((x) => x.course)).toEqual(['PHYS 4B', 'PHYS 4B Lab']); expect(s.week().map((w) => w.name)).toEqual(['Monday', 'Wednesday']);
  });
  it('works out passing periods and walking time', () => {
    expect(minutes('17:30')).toBe(1050); expect(Number.isNaN(minutes('25:00'))).toBe(true); expect(clock12('17:30')).toBe('5:30 PM'); expect(clock12('00:05')).toBe('12:05 AM');
    const s = new Schedule(new Mem()); s.put({ ...PHYS, days: [3] }); s.put(LAB); const [l] = legs(s.day(3)); expect(l.gap).toBe(75);
    expect(walkMinutes(390)).toBe(5); expect(walkMinutes(390, 1)).toBe(7); expect(walkMinutes(10)).toBe(1);
    expect(fit(10, 4)).toBe('ok'); expect(fit(10, 7)).toBe('tight'); expect(fit(10, 12)).toBe('late'); expect(fit(null, 4)).toBe('unknown'); expect(fit(-45, 4)).toBe('overlap');
  });
});

describe('schedule files', () => {
  it('exports and imports without duplicates or broken entries', () => {
    const a = new Schedule(new Mem()); a.put(PHYS); a.put(LAB); const text = a.exportText(); expect(text).not.toMatch(/"id"/);
    const b = new Schedule(new Mem()); expect(b.importText(text)).toEqual({ added: 2, skipped: 0 }); expect(b.items.map((x) => x.course)).toEqual(['PHYS 4B', 'PHYS 4B Lab']);
    expect(b.importText(text)).toEqual({ added: 0, skipped: 2 });
    expect(b.importText(JSON.stringify({ format: 'deanza-schedule', version: 1, classes: [{ course: '', days: [1], start: '9:00' }, { course: 'X', room: 'L74', days: [9, 2], start: '09:00' }] }))).toEqual({ added: 1, skipped: 1 });
    expect(() => b.importText('nope')).toThrow(/not a schedule/); expect(() => b.importText('{"classes": []}')).toThrow(/not a schedule/);
  });
});

describe('next class', () => {
  const s = new Schedule(new Mem()); s.put(PHYS); s.put(LAB); // Monday 17:30, Wednesday 20:00
  const at = (iso: string) => { const n = nextClass(s, new Date(iso)); return n ? `${n.entry.course} ${whenText(n)}` : 'none'; };
  it('finds the next class and says when in plain words', () => {
    expect(at('2026-12-14T16:45:00')).toBe('PHYS 4B in 45 min'); // Monday
    expect(at('2026-12-14T17:35:00')).toBe('PHYS 4B now');
    expect(at('2026-12-14T09:00:00')).toBe('PHYS 4B today at 5:30 PM');
    expect(at('2026-12-14T19:00:00')).toBe('PHYS 4B Lab Wednesday at 8:00 PM');
    expect(at('2026-12-16T21:00:00')).toBe('PHYS 4B Monday at 5:30 PM');
    const one = new Schedule(new Mem()); one.put(PHYS); const n = nextClass(one, new Date('2026-12-14T18:00:00'))!; expect(whenText(n)).toBe('next Monday at 5:30 PM');
    expect(at('2026-12-13T10:00:00')).toBe('PHYS 4B tomorrow at 5:30 PM'); // Sunday
    expect(nextClass(new Schedule(new Mem()), new Date())).toBeNull();
  });
});

describe('rooms', () => {
  let nav: Navigator; beforeAll(() => { nav = new Navigator(parseManifest(JSON.parse(readFileSync('public/world/campus.json', 'utf8')))); });
  it('reads the building from a room code but never claims the room', () => {
    const r = locate(nav, 'S35'); expect(r.confidence).toBe('building'); expect(r.how).toBe('code'); expect(r.place?.b?.ref).toBe('S3'); expect(r.message).toMatch(/not verified/);
    expect(buildingFromCode(nav, 'ATC 120')?.ref).toBe('ATC'); expect(buildingFromCode(nav, 'L74')?.ref).toBe('L7');
  });
  it('leaves codes that fit no mapped building unknown', () => {
    for (const c of ['S999', 'Z12', 'S3', '']) { const r = locate(nav, c); expect(r.confidence, c).toBe('unknown'); expect(r.place, c).toBeNull(); }
  });
  it('uses a building the student chose, and flags a code that disagrees', () => {
    const lib = nav.search('Library')[0].place, r = locate(nav, 'S35', lib); expect(r.place).toBe(lib); expect(r.how).toBe('chosen'); expect(r.message).toMatch(/looks like S3/);
  });
  it('uses a room record only when one exists', () => {
    const s3 = buildingFromCode(nav, 'S35')!.place, rec: RoomRecord = { building: s3.id, room: 'S35', source: 'test source', checked: '2026-12-17', confidence: 'verified' };
    expect(locate(nav, 's35', null, [rec]).confidence).toBe('room');
  });
  it('routes between two class buildings on the path network', () => {
    const a = locate(nav, 'S35').place!, b = locate(nav, 'ATC120').place!, r = nav.route(nav.approach(a), nav.approach(b));
    expect(r).not.toBeNull(); expect(r!.length).toBeGreaterThan(50); expect(r!.length).toBeLessThan(1500); expect(walkMinutes(r!.length)).toBeGreaterThan(0);
  });
});
