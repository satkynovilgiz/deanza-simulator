import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { Navigator } from '../src/nav';
import { buildingFromCode, locate, type RoomRecord } from '../src/rooms';
import { classKey, clock12, fit, legs, LIMITS, minutes, nextClass, normalize, Schedule, validate, walkMinutes, whenText } from '../src/schedule';
import { importSummary } from '../src/ui/classes';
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
    const b = new Schedule(new Mem()); expect(b.importText(text)).toEqual({ added: 2, duplicates: 0, invalid: 0, saved: true, problems: [] }); expect(b.items.map((x) => x.course)).toEqual(['PHYS 4B', 'PHYS 4B Lab']);
    expect(b.importText(text)).toEqual({ added: 0, duplicates: 2, invalid: 0, saved: true, problems: [] });
    expect(b.importText(JSON.stringify({ format: 'deanza-schedule', version: 1, classes: [{ course: '', days: [1], start: '9:00' }, { course: 'X', room: 'L74', days: [9, 2], start: '09:00' }] }))).toMatchObject({ added: 1, duplicates: 0, invalid: 1 });
    expect(() => b.importText('nope')).toThrow(/not a schedule/); expect(() => b.importText('{"classes": []}')).toThrow(/not a schedule/);
  });
});

const file = (classes: unknown, extra: object = {}) => JSON.stringify({ format: 'deanza-schedule', version: 1, ...extra, classes });
const BASE = { course: 'PHYS 4B', room: 'S35', days: [1, 3], start: '17:30', end: '18:45' };
class Counting extends Mem { writes = 0; override setItem(k: string, v: string) { this.writes++; super.setItem(k, v); } }

describe('schedule import validation (Phase 6 regressions)', () => {
  it('treats reordered, repeated and padded values as the same class', () => {
    for (const v of [{ days: [3, 1] }, { days: [1, 3, 3, 1] }, { course: '  PHYS   4B ', room: ' s35 ' }, { room: 'S-35' }, { room: 's 35' }, { start: '17:30 ', end: ' 18:45' }, { notes: 'different notes' }]) {
      const s = new Schedule(new Mem()); s.put(BASE); const r = s.importText(file([{ ...BASE, ...v }]));
      expect(r, JSON.stringify(v)).toMatchObject({ added: 0, duplicates: 1 }); expect(s.items).toHaveLength(1);
    }
  });
  it('keeps the notes already saved when an import differs only in notes', () => {
    const s = new Schedule(new Mem()); s.put({ ...BASE, notes: 'mine' }); s.importText(file([{ ...BASE, notes: 'theirs' }])); expect(s.items[0].notes).toBe('mine');
  });
  it('sees the same class in a different building as a different class', () => {
    const s = new Schedule(new Mem()); s.put({ ...BASE, room: '', building: 'library' });
    expect(s.importText(file([{ ...BASE, room: '', building: 'planetarium' }]))).toMatchObject({ added: 1, duplicates: 0 }); expect(s.items.map((x) => x.building)).toEqual(['library', 'planetarium']);
    expect(classKey({ ...BASE, building: 'a' })).not.toBe(classKey({ ...BASE, building: 'b' }));
  });
  it('drops duplicates repeated inside one file', () => {
    const s = new Schedule(new Mem()); expect(s.importText(file([BASE, { ...BASE, days: [3, 1] }, BASE]))).toMatchObject({ added: 1, duplicates: 2 });
  });
  it('normalises what it stores: sorted unique days, padded times, upper-case rooms, single spaces', () => {
    const s = new Schedule(new Mem()); s.importText(file([{ course: ' MATH  1A ', room: ' s 43 ', days: [5, 1, 1, 3], start: '9:05', end: '9:55 ' }]));
    expect(s.items[0]).toMatchObject({ course: 'MATH 1A', room: 'S 43', days: [1, 3, 5], start: '09:05', end: '09:55' });
  });
  it('counts null, missing, mistyped and invalid entries without throwing', () => {
    const s = new Schedule(new Mem()), r = s.importText(file([null, undefined, 7, 'PHYS', [], {}, { ...BASE, course: '' }, { ...BASE, course: { a: 1 } }, { ...BASE, days: 'Mon' }, { ...BASE, start: '25:00' }, { ...BASE, start: '5:30 PM' },
      { ...BASE, end: '17:00' }, { ...BASE, days: [7, 9, -1] }, { ...BASE, course: 42 }, BASE]));
    expect(r).toMatchObject({ added: 1, duplicates: 0, invalid: 14, saved: true }); expect(r.problems).toHaveLength(5); expect(r.problems[0]).toMatch(/^Class 1: /);
    expect(s.items.map((x) => x.course)).toEqual(['PHYS 4B']);
    expect(normalize({ ...BASE, course: { a: 1 } }).problems).toContain('The course is not text.');
  });
  it('rejects whole files that are corrupt, foreign, from another version or too large, and changes nothing', () => {
    const mem = new Counting(), s = new Schedule(mem); s.put(BASE); const before = JSON.stringify(s.items), w = mem.writes;
    const bad: [string, RegExp][] = [['', /empty/], ['{not json', /could not be read/], ['null', /not a schedule/], ['"deanza"', /not a schedule/], ['[]', /not a schedule/], ['{"format":"other","classes":[]}', /not a schedule/],
      [JSON.stringify({ format: 'deanza-schedule', classes: {} }), /not a schedule/], [file([BASE], { version: 99 }), /version 99/], [file([BASE], { version: '1' }), /version 1/],
      [file(Array.from({ length: LIMITS.fileClasses + 1 }, (_, i) => ({ ...BASE, course: `C${i}` }))), /up to 100/], ['x'.repeat(LIMITS.fileBytes + 1), /too large/]];
    for (const [text, msg] of bad) expect(() => s.importText(text), text.slice(0, 40)).toThrow(msg);
    expect(JSON.stringify(s.items)).toBe(before); expect(mem.writes).toBe(w);
  });
  it('applies a mixed file in one write, so a bad entry never leaves a partial update', () => {
    const mem = new Counting(), s = new Schedule(mem), w = mem.writes;
    s.importText(file([BASE, null, { ...BASE, course: 'MATH 1A' }, { course: { x: 1 } }])); expect(mem.writes - w).toBe(1); expect(s.items).toHaveLength(2);
  });
  it('refuses an import that would pass the schedule limit, without adding any of it', () => {
    const s = new Schedule(new Mem()); for (let k = 0; k < 2; k++) s.importText(file(Array.from({ length: 100 }, (_, i) => ({ ...BASE, course: `C${k}-${i}` }))));
    expect(s.items).toHaveLength(LIMITS.total); expect(() => s.importText(file([{ ...BASE, course: 'One more' }]))).toThrow(/limit of 200/); expect(s.items).toHaveLength(LIMITS.total);
    expect(() => s.put({ ...BASE, course: 'One more' })).toThrow(/up to 200/);
  });
  it('keeps imported classes for this visit and says so when storage is full or blocked', () => {
    const full = { getItem: () => null, setItem: () => { throw new DOMException('full', 'QuotaExceededError'); } }, s = new Schedule(full), r = s.importText(file([BASE]));
    expect(r).toMatchObject({ added: 1, saved: false }); expect(s.items).toHaveLength(1); expect(s.persisted).toBe(false); expect(importSummary(r)).toMatch(/only until you close this page/);
    const none = new Schedule(null); expect(none.importText(file([BASE])).saved).toBe(false);
    const broken = { getItem: () => { throw new Error('denied'); }, setItem: () => {} }; expect(() => new Schedule(broken)).not.toThrow();
  });
  it('loads stored classes as saved and only drops broken records', () => {
    const mem = new Mem(); mem.setItem('deanza.schedule.v1', JSON.stringify([{ id: 'a', ...BASE, start: '5:30' }, { id: 'b', course: 7, days: [1], start: '9:00' }, null, 'x']));
    const s = new Schedule(mem); expect(s.items).toEqual([{ id: 'a', ...BASE, start: '5:30' }]);
    expect(s.importText(file([{ ...BASE, start: '05:30' }])).duplicates).toBe(1); // compared after normalising
  });
  it('summarises the result in plain words', () => {
    expect(importSummary({ added: 2, duplicates: 1, invalid: 1, saved: true, problems: ['Class 3: Enter a start time.'] })).toBe('2 classes added. 1 class was already in your schedule. 1 entry could not be read (Class 3: Enter a start time.).');
    expect(importSummary({ added: 1, duplicates: 0, invalid: 0, saved: true, problems: [] })).toBe('1 class added.');
  });
});

describe('next class', () => {
  const s = new Schedule(new Mem()); s.put(PHYS); s.put(LAB); // Monday 17:30, Wednesday 20:00
  const at = (iso: string) => { const n = nextClass(s, new Date(iso)); return n ? `${n.entry.course} ${whenText(n)}` : 'none'; };
  it('finds the next class and says when in plain words', () => {
    expect(at('2026-12-14T16:45:00-08:00')).toBe('PHYS 4B in 45 min'); // Monday
    expect(at('2026-12-14T17:35:00-08:00')).toBe('PHYS 4B now');
    expect(at('2026-12-14T09:00:00-08:00')).toBe('PHYS 4B today at 5:30 PM');
    expect(at('2026-12-14T19:00:00-08:00')).toBe('PHYS 4B Lab Wednesday at 8:00 PM');
    expect(at('2026-12-16T21:00:00-08:00')).toBe('PHYS 4B Monday at 5:30 PM');
    const one = new Schedule(new Mem()); one.put(PHYS); const n = nextClass(one, new Date('2026-12-14T18:00:00-08:00'))!; expect(whenText(n)).toBe('next Monday at 5:30 PM');
    expect(at('2026-12-13T10:00:00-08:00')).toBe('PHYS 4B tomorrow at 5:30 PM'); // Sunday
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
    for (const c of ['Z12', 'S3', 'ZZ999', '']) { const r = locate(nav, c); expect(r.confidence, c).toBe('unknown'); expect(r.place, c).toBeNull(); }
  });
  it('reads an unusual code the way search does (S999 → probably S9), saying neither building nor room is verified', () => {
    const r = locate(nav, 'S999'); expect(r.confidence).toBe('building'); expect(r.how).toBe('code'); expect(r.place?.b?.ref).toBe('S9');
    expect(r.message).toMatch(/usual room-code pattern/); expect(r.message).toMatch(/Neither the building nor the room is verified/);
  });
  it('agrees with search on which building a room code points to', () => {
    for (const c of ['S35', 'S999', 'L74', 'ATC120', 'PE15', 'E21', 'Z12', 'S3', 'MLC250']) {
      const hit = nav.search(c).find((h) => h.conf === 'inferred' || h.conf === 'room'), r = locate(nav, c);
      expect(r.place?.id ?? null, c).toBe(hit?.place.id ?? null);
    }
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
