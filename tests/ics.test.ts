import { describe, expect, it } from 'vitest';
import { campusOf, durationMin, lines, placeOf, readIcs, wallToInstant, writeIcs, zoneOf } from '../src/ics';
import { nextClass, Schedule, type ClassEntry } from '../src/schedule';

class Mem { m = new Map<string, string>(); getItem(k: string) { return this.m.get(k) ?? null; } setItem(k: string, v: string) { this.m.set(k, v); } }
const cal = (...ev: string[][]) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//test//EN', ...ev.flatMap((e) => ['BEGIN:VEVENT', ...e, 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n');
const PHYS = ['UID:1', 'SUMMARY:PHYS 4B', 'DTSTART;TZID=America/Los_Angeles:20260105T173000', 'DTEND;TZID=America/Los_Angeles:20260105T184500', 'RRULE:FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20260325T235959Z', 'LOCATION:Room S35\\, De Anza College'];

describe('reading lines', () => {
  it('unfolds long lines and keeps quoted parameters whole', () => {
    const p = lines('BEGIN:VCALENDAR\r\nSUMMARY:PHYS\r\n  4B\r\nDTSTART;TZID="America/Los_Angeles";X-A="a;b:c":20260105T173000\nEND:VCALENDAR');
    expect(p.map((x) => x.name)).toEqual(['BEGIN', 'SUMMARY', 'DTSTART', 'END']); expect(p[1].value).toBe('PHYS 4B'); expect(p[2].params).toEqual({ TZID: 'America/Los_Angeles', 'X-A': 'a;b:c' }); expect(p[2].value).toBe('20260105T173000');
  });
  it('knows IANA zones, Outlook zone names and prefixed TZIDs, and nothing else', () => {
    expect(zoneOf('America/New_York')).toBe('America/New_York'); expect(zoneOf('Pacific Standard Time')).toBe('America/Los_Angeles'); expect(zoneOf('/mozilla.org/20050126_1/America/Los_Angeles')).toBe('America/Los_Angeles'); expect(zoneOf('Mars/Olympus')).toBeNull();
  });
  it('reads durations', () => { expect(durationMin('PT1H15M')).toBe(75); expect(durationMin('PT50M')).toBe(50); expect(durationMin('P1D')).toBe(1440); expect(durationMin('PT')).toBeNaN(); expect(durationMin('1 hour')).toBeNaN(); });
  it('finds a room code in a location, and online classes', () => {
    expect(placeOf('Room S35, De Anza College')).toEqual({ room: 'S35' }); expect(placeOf('ATC 120')).toEqual({ room: 'ATC120' }); expect(placeOf('Online')).toEqual({ room: '', mode: 'online' });
    expect(placeOf('Zoom')).toEqual({ room: '', mode: 'online' }); expect(placeOf('S35 or Zoom')).toEqual({ room: 'S35', mode: 'hybrid' }); expect(placeOf('')).toEqual({ room: '' });
  });
});

describe('time zones and daylight saving', () => {
  it('converts every kind of start time to campus wall-clock time', () => {
    expect(campusOf({ name: 'DTSTART', params: { TZID: 'America/Los_Angeles' }, value: '20260105T173000' })).toMatchObject({ date: '2026-01-05', time: '17:30', day: 1 });
    expect(campusOf({ name: 'DTSTART', params: {}, value: '20260106T013000Z' })).toMatchObject({ date: '2026-01-05', time: '17:30', day: 1 }); // UTC, winter: UTC-8
    expect(campusOf({ name: 'DTSTART', params: {}, value: '20260407T003000Z' })).toMatchObject({ date: '2026-04-06', time: '17:30', day: 1 }); // UTC, summer: UTC-7
    expect(campusOf({ name: 'DTSTART', params: { TZID: 'America/New_York' }, value: '20260105T203000' })).toMatchObject({ time: '17:30', day: 1 });
    expect(campusOf({ name: 'DTSTART', params: {}, value: '20260105T173000' })).toMatchObject({ time: '17:30' }); // floating: campus time
    expect(campusOf({ name: 'DTSTART', params: { VALUE: 'DATE' }, value: '20260105' })).toBeNull();
    expect(campusOf({ name: 'DTSTART', params: { TZID: 'Nowhere' }, value: '20260105T173000' })).toEqual({ error: 'its time zone "Nowhere" is not recognised' });
  });
  it('finds the right instant on both sides of a daylight-saving change', () => {
    expect(new Date(wallToInstant(2026, 3, 7, 17, 30, 'America/Los_Angeles')).toISOString()).toBe('2026-03-08T01:30:00.000Z');
    expect(new Date(wallToInstant(2026, 3, 9, 17, 30, 'America/Los_Angeles')).toISOString()).toBe('2026-03-10T00:30:00.000Z');
    expect(new Date(wallToInstant(2026, 11, 2, 17, 30, 'America/Los_Angeles')).toISOString()).toBe('2026-11-03T01:30:00.000Z');
  });
  it('a weekly class written in UTC keeps its campus time and day across the change', () => {
    // 01:30 UTC Tuesday = 17:30 Monday PST; the BYDAY in UTC (TU) must become Monday on campus
    const r = readIcs(cal(['SUMMARY:PHYS 4B', 'DTSTART:20260106T013000Z', 'DTEND:20260106T024500Z', 'RRULE:FREQ=WEEKLY;BYDAY=TU;COUNT=20']));
    expect(r.classes).toHaveLength(1); expect(r.classes[0]).toMatchObject({ days: [1], start: '17:30', end: '18:45', from: '2026-01-05' });
  });
});

describe('recurrence', () => {
  it('reads a weekly class with its days, times, room and last day', () => {
    const r = readIcs(cal(PHYS)); expect(r.skipped).toEqual([]);
    expect(r.classes).toEqual([{ course: 'PHYS 4B', room: 'S35', start: '17:30', end: '18:45', days: [1, 3], from: '2026-01-05', until: '2026-03-25' }]);
  });
  it('turns COUNT into a last day', () => { expect(readIcs(cal(['SUMMARY:MATH', 'DTSTART;TZID=America/Los_Angeles:20260105T093000', 'DURATION:PT1H15M', 'RRULE:FREQ=WEEKLY;BYDAY=MO,WE;COUNT=4'])).classes[0]).toMatchObject({ days: [1, 3], end: '10:45', until: '2026-01-14' }); });
  it('keeps cancelled meetings (EXDATE) as exceptions, and a class does not meet on them', () => {
    const r = readIcs(cal([...PHYS, 'EXDATE;TZID=America/Los_Angeles:20260119T173000,20260216T173000', 'EXDATE;TZID=America/Los_Angeles:20260216T173000']));
    expect(r.classes[0].except).toEqual(['2026-01-19', '2026-02-16']);
    const s = new Schedule(new Mem()); s.put(r.classes[0]); const n = nextClass(s, new Date('2026-01-19T12:00:00-08:00'))!; expect(n.day).toBe(3); expect(n.inDays).toBe(2); // Monday the 19th is skipped
  });
  it('joins one-event-per-day calendars into one class', () => {
    const r = readIcs(cal(['SUMMARY:CHEM 1A', 'DTSTART;TZID=America/Los_Angeles:20260106T110000', 'DTEND;TZID=America/Los_Angeles:20260106T121500', 'RRULE:FREQ=WEEKLY;UNTIL=20260326T235959Z', 'LOCATION:SC1102'], ['SUMMARY:CHEM 1A', 'DTSTART;TZID=America/Los_Angeles:20260108T110000', 'DTEND;TZID=America/Los_Angeles:20260108T121500', 'RRULE:FREQ=WEEKLY;UNTIL=20260326T235959Z', 'LOCATION:SC1102']));
    expect(r.classes).toHaveLength(1); expect(r.classes[0]).toMatchObject({ days: [2, 4], from: '2026-01-06' });
  });
  it('a single event is a class that meets on that one date', () => { expect(readIcs(cal(['SUMMARY:Final exam', 'DTSTART;TZID=America/Los_Angeles:20260323T090000', 'DTEND;TZID=America/Los_Angeles:20260323T110000'])).classes[0]).toMatchObject({ days: [1], from: '2026-03-23', until: '2026-03-23' }); });
});

describe('what is skipped, and why', () => {
  it('names every record it cannot read instead of guessing', () => {
    const r = readIcs(cal(
      ['SUMMARY:Holiday', 'DTSTART;VALUE=DATE:20260119'], ['SUMMARY:Biweekly lab', 'DTSTART:20260105T173000', 'RRULE:FREQ=WEEKLY;INTERVAL=2'], ['SUMMARY:Club', 'DTSTART:20260105T173000', 'RRULE:FREQ=MONTHLY;BYDAY=1MO'],
      ['SUMMARY:Moved', 'DTSTART:20260107T173000', 'RECURRENCE-ID:20260107T173000'], ['SUMMARY:Gone', 'STATUS:CANCELLED', 'DTSTART:20260105T173000'], ['DTSTART:20260105T173000'],
      ['SUMMARY:Night', 'DTSTART:20260105T230000', 'DTEND:20260106T010000'], ['SUMMARY:Backwards', 'DTSTART:20260105T180000', 'DTEND:20260105T170000'], ['SUMMARY:Elsewhere', 'DTSTART;TZID=Mars/Base:20260105T173000'], ['SUMMARY:Broken', 'DTSTART:yesterday'],
    ));
    expect(r.classes).toEqual([]); expect(r.events).toBe(10);
    expect(r.skipped.map((s) => `${s.title}: ${s.reason}`)).toEqual([
      'Holiday: it is an all-day event, not a class meeting', 'Biweekly lab: it repeats every 2 weeks; only every-week classes can be read', 'Club: it repeats monthly; only weekly classes can be read',
      'Moved: it changes one meeting of a repeating class; the weekly class itself is read from its own event', 'Gone: it is cancelled', '(untitled event): it has no title',
      'Night: it runs past midnight, which a class entry cannot hold', 'Backwards: it ends before it starts', 'Elsewhere: its time zone "Mars/Base" is not recognised', 'Broken: its time could not be read',
    ]);
  });
  it('refuses files that are not calendars, empty files and oversized files, before changing anything', () => {
    expect(() => readIcs('')).toThrow(/empty/); expect(() => readIcs('{"format":"deanza-schedule"}')).toThrow(/not an iCalendar/); expect(() => readIcs('BEGIN:VCALENDAR\r\n' + 'X'.repeat(600 * 1024))).toThrow(/larger than/);
    expect(() => readIcs(cal(...Array.from({ length: 401 }, (_, i) => [`SUMMARY:E${i}`, 'DTSTART:20260105T173000'])))).toThrow(/401 events/);
  });
  it('survives truncated and garbled content', () => {
    expect(readIcs('BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nSUMMARY:Half').classes).toEqual([]); expect(readIcs('BEGIN:VCALENDAR\r\n:::\r\n;;;\r\nBEGIN:VEVENT\r\nEND:VEVENT\r\nEND:VCALENDAR').skipped).toHaveLength(1);
    expect(() => readIcs(cal(['SUMMARY:\u0000\uffff', 'DTSTART:20261399T999999']))).not.toThrow();
  });
});

describe('export', () => {
  const items: ClassEntry[] = [
    { id: 'a', course: 'PHYS 4B, section 2', room: 'S35', days: [1, 3], start: '17:30', end: '18:45', notes: 'Lab notebook; bring it', from: '2026-01-05', until: '2026-03-25', except: ['2026-01-19'] },
    { id: 'b', course: 'HIST 17A', room: '', days: [2], start: '19:00', end: '20:15', mode: 'online' },
  ];
  const now = new Date('2026-01-01T12:00:00-08:00');
  it('writes a valid calendar in campus time with folded lines', () => {
    const t = writeIcs(items, now); expect(t.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n')).toBe(true); expect(t.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(t).toContain('BEGIN:VTIMEZONE\r\nTZID:America/Los_Angeles'); expect(t).toContain('DTSTART;TZID=America/Los_Angeles:20260105T173000'); expect(t).toContain('RRULE:FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20260326T065959Z');
    expect(t).toContain('EXDATE;TZID=America/Los_Angeles:20260119T173000'); expect(t).toContain('SUMMARY:PHYS 4B\\, section 2'); expect(t).toContain('LOCATION:Online');
    for (const l of t.split('\r\n')) expect(new TextEncoder().encode(l).length).toBeLessThanOrEqual(75);
  });
  it('reads back what it writes', () => {
    const back = readIcs(writeIcs(items, now)); expect(back.skipped).toEqual([]);
    expect(back.classes[0]).toEqual({ course: 'PHYS 4B, section 2', room: 'S35', start: '17:30', end: '18:45', notes: 'Lab notebook; bring it', days: [1, 3], from: '2026-01-05', until: '2026-03-25', except: ['2026-01-19'] });
    expect(back.classes[1]).toMatchObject({ course: 'HIST 17A', mode: 'online', days: [2], start: '19:00', from: '2026-01-06' });
  });
});
