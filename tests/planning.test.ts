import { describe, expect, it } from 'vitest';
import { addDays, campusTime, classKey, currentClasses, inTerm, isDate, nextClass, normalize, overnightHint, Schedule, validate, whenText, zoneNote } from '../src/schedule';

class Mem { m = new Map<string, string>(); getItem(k: string) { return this.m.get(k) ?? null; } setItem(k: string, v: string) { this.m.set(k, v); } }
const PHYS = { course: 'PHYS 4B', room: 'S35', days: [1], start: '17:30', end: '18:45' };

describe('campus time', () => {
  it('reads the campus clock whatever the instant was written in', () => {
    expect(campusTime(new Date('2026-12-14T16:45:00-08:00'))).toEqual({ day: 1, min: 16 * 60 + 45, date: '2026-12-14' });
    // the same instant written in Tokyo time is still Monday 16:45 at the campus
    expect(campusTime(new Date('2026-12-15T09:45:00+09:00'))).toEqual({ day: 1, min: 16 * 60 + 45, date: '2026-12-14' });
    // 00:30 UTC on Tuesday is still Monday evening in Cupertino
    expect(campusTime(new Date('2026-12-15T00:30:00Z'))).toEqual({ day: 1, min: 16 * 60 + 30, date: '2026-12-14' });
  });
  it('follows daylight saving time: Pacific is UTC-8 in winter and UTC-7 in summer', () => {
    expect(campusTime(new Date('2026-03-08T09:59:00Z')).min).toBe(1 * 60 + 59); // 01:59 PST, just before the change
    expect(campusTime(new Date('2026-03-08T10:00:00Z')).min).toBe(3 * 60); // clocks jump to 03:00 PDT
    expect(campusTime(new Date('2026-11-01T08:59:00Z')).min).toBe(1 * 60 + 59); // 01:59 PDT
    expect(campusTime(new Date('2026-11-01T09:00:00Z')).min).toBe(1 * 60); // back to 01:00 PST
  });
  it('keeps class times on the campus wall clock across a daylight-saving change', () => {
    const s = new Schedule(new Mem()); s.put(PHYS); // Monday 17:30 campus time
    // Friday before the March change, 17:00 PST; the next class is Monday 17:30 PDT, after the clocks moved
    const n = nextClass(s, new Date('2026-03-06T17:00:00-08:00'))!; expect(n.inDays).toBe(3); expect(whenText(n)).toBe('Monday at 5:30 PM');
    expect(nextClass(s, new Date('2026-03-09T17:20:00-07:00'))!.inMinutes).toBe(10);
  });
  it('adds calendar days without drifting at a daylight-saving change', () => { expect(addDays('2026-03-07', 1)).toBe('2026-03-08'); expect(addDays('2026-03-08', 1)).toBe('2026-03-09'); expect(addDays('2026-10-31', 2)).toBe('2026-11-02'); expect(addDays('2026-12-31', 1)).toBe('2027-01-01'); });
  it('notes when the device is not on campus time, and only then', () => {
    const at = new Date('2026-12-14T16:45:00-08:00');
    expect(zoneNote(at, 'America/Los_Angeles')).toBeNull();
    // the device offset comes from this machine's clock, so the exact wording depends on where the test runs
    const n = zoneNote(at, 'Asia/Tokyo'), here = -new Date('2026-12-14T16:45:00-08:00').getTimezoneOffset() / 60, ahead = here + 8;
    if (ahead === 0) expect(n).toBeNull(); else expect(n).toBe(`Your device is on Asia/Tokyo, ${Math.abs(ahead)} h ${ahead > 0 ? 'ahead of' : 'behind'} the campus. Class times here are campus time.`);
  });
});

describe('online and hybrid classes', () => {
  it('an online class needs no room or building; an in-person class still does', () => {
    expect(validate({ course: 'HIST 17A', room: '', days: [2], start: '10:00', mode: 'online' })).toEqual([]);
    expect(validate({ course: 'HIST 17A', room: '', days: [2], start: '10:00' }).join(' ')).toMatch(/room code or choose a building, or mark the class as online/);
  });
  it('reads modes from files, and rejects modes it does not know', () => {
    expect(normalize({ ...PHYS, mode: 'Hybrid' }).entry?.mode).toBe('hybrid'); expect(normalize({ ...PHYS, mode: 'in person' }).entry?.mode).toBeUndefined();
    expect(normalize({ ...PHYS, mode: 'hologram' }).problems.join(' ')).toMatch(/not online, hybrid or in person/); expect(normalize({ ...PHYS, mode: 3 }).problems.join(' ')).toMatch(/mode is not text/);
  });
  it('an online section is not a duplicate of the same course in person, and keys of existing classes do not change', () => {
    const a = normalize(PHYS).entry!, b = normalize({ ...PHYS, mode: 'online' }).entry!; expect(classKey(a)).not.toBe(classKey(b));
    expect(classKey(a)).toBe('PHYS 4B|S35||1|17:30|18:45');
  });
});

describe('term dates', () => {
  it('accepts real dates in order only', () => {
    expect(isDate('2026-01-05')).toBe(true); expect(isDate('2026-02-30')).toBe(false); expect(isDate('2026-1-5')).toBe(false); expect(isDate(20260105)).toBe(false);
    expect(validate({ ...PHYS, from: '2026-03-27', until: '2026-01-05' })).toContain('The term ends before it starts.');
    expect(validate({ ...PHYS, from: 'soon' })).toContain('The first day of the term is not a date.');
  });
  it('a class meets only inside its term', () => {
    const e = { from: '2026-01-05', until: '2026-03-27' }; expect(inTerm(e, '2026-01-04')).toBe(false); expect(inTerm(e, '2026-01-05')).toBe(true); expect(inTerm(e, '2026-03-27')).toBe(true); expect(inTerm(e, '2026-03-28')).toBe(false); expect(inTerm({}, '1999-01-01')).toBe(true);
    const s = new Schedule(new Mem()); s.put({ ...PHYS, ...e });
    expect(nextClass(s, new Date('2026-01-02T12:00:00-08:00'))?.inDays).toBe(3); // Friday before the term: the first Monday of term
    expect(nextClass(s, new Date('2026-03-24T12:00:00-07:00'))).toBeNull(); // after the last Monday of term
  });
});

describe('current class and overnight times', () => {
  it('reports classes going on now with minutes left, overlaps included', () => {
    const s = new Schedule(new Mem()); s.put(PHYS); s.put({ course: 'PHYS 4B Lab', room: 'S17', days: [1], start: '18:00', end: '19:00' }); s.put({ course: 'No end', room: 'S1', days: [1], start: '17:00' });
    const at = (iso: string) => currentClasses(s, new Date(iso)).map((c) => `${c.entry.course} ${c.left}`);
    expect(at('2026-12-14T17:15:00-08:00')).toEqual([]); expect(at('2026-12-14T17:45:00-08:00')).toEqual(['PHYS 4B 60']); expect(at('2026-12-14T18:30:00-08:00')).toEqual(['PHYS 4B 15', 'PHYS 4B Lab 30']); expect(at('2026-12-15T17:45:00-08:00')).toEqual([]);
  });
  it('explains an end time before the start instead of guessing a time past midnight', () => {
    expect(overnightHint('21:00', '01:00')).toMatch(/past midnight/); expect(overnightHint('09:00', '10:00')).toBeNull(); expect(overnightHint('09:00')).toBeNull();
    expect(validate({ ...PHYS, start: '21:00', end: '01:00' })).toEqual(['The end time must be after the start time.']);
  });
});
