/**
 * Find My Class: a student's own weekly classes, kept only in this browser (localStorage). Nothing is sent anywhere.
 * Times are wall-clock "HH:MM" in 24 h; days 0 = Sunday … 6 = Saturday.
 */
export interface ClassEntry {
  id: string; course: string; room: string; /** place id of a building the student chose, if any */ building?: string; days: number[]; start: string; end?: string; notes?: string;
  /** absent: in person. An online class needs no room and gets no walking route; a hybrid class has a room and some meetings online. */
  mode?: ClassMode;
  /** optional term dates, campus calendar days as YYYY-MM-DD: the class meets only from `from` to `until`, both included */
  from?: string; until?: string;
  /** campus dates the class does not meet (holidays, cancelled meetings), YYYY-MM-DD, sorted */
  except?: string[];
}
export type ClassMode = 'online' | 'hybrid';
export const MODES: Record<ClassMode, string> = { online: 'Online', hybrid: 'Hybrid' };
export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** average adult walking speed, 1.3 m/s (about 4.7 km/h); adjustable in the panel */
export const WALK_SPEED = 1.3;
/** a passing period is "tight" when the estimated walk leaves less than this many minutes */
export const MARGIN_MIN = 5;
const KEY = 'deanza.schedule.v1';

export const minutes = (t: string) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(t ?? '').trim()); if (!m) return NaN; const h = +m[1], mi = +m[2]; return h < 24 && mi < 60 ? h * 60 + mi : NaN; };
export const clock12 = (t: string) => { const v = minutes(t); if (Number.isNaN(v)) return t; const h = Math.floor(v / 60), m = v % 60; return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
/** "9:05 " → "09:05"; anything that is not a 24 h time is returned trimmed so validation can reject it */
export const normTime = (t: unknown) => { const s = typeof t === 'string' ? t.trim() : ''; const v = minutes(s); return Number.isNaN(v) ? s : `${String(Math.floor(v / 60)).padStart(2, '0')}:${String(v % 60).padStart(2, '0')}`; };
/** collapses runs of spaces: "  PHYS   4B " → "PHYS 4B"; course names keep their case */
const squash = (s: string) => s.replace(/\s+/g, ' ').trim();
/** room codes as stored: upper case, single spaces ("s 35" → "S 35") */
export const normRoom = (r: unknown) => (typeof r === 'string' ? squash(r).toUpperCase() : '');
/** room codes as compared: no spaces or hyphens, so "S-35", "S 35" and "s35" are the same room */
export const roomKey = (r: string) => normRoom(r).replace(/[\s-]/g, '');
/** unique weekdays 0–6 in Sunday-first order; anything else is dropped */
export const normDays = (d: unknown) => (Array.isArray(d) ? [...new Set(d.filter((x): x is number => Number.isInteger(x) && x >= 0 && x < 7))].sort((a, b) => a - b) : []);

/** limits for one file and for the whole schedule */
export const LIMITS = { fileBytes: 512 * 1024, fileClasses: 100, total: 200, course: 40, room: 16, notes: 200, except: 60 } as const;
export const EXPORT_VERSION = 1;

/** checks an entry before saving; returns problems in plain words */
export function validate(e: Partial<ClassEntry>): string[] {
  const out: string[] = [];
  if (typeof e.course !== 'string' || !e.course.trim()) out.push('Enter the course, for example PHYS 4B.');
  if ((typeof e.room !== 'string' || !e.room.trim()) && !e.building && e.mode !== 'online') out.push('Enter a room code or choose a building, or mark the class as online.');
  if (!Array.isArray(e.days) || !e.days.length) out.push('Choose at least one day.');
  if (Number.isNaN(minutes(e.start ?? ''))) out.push('Enter a start time.');
  const st = minutes(e.start ?? ''), en = e.end ? minutes(e.end) : NaN;
  // a class that runs past midnight would need two calendar days; this map keeps one entry per day, so say so instead of guessing
  if (!Number.isNaN(en) && !Number.isNaN(st) && en <= st) out.push('The end time must be after the start time.');
  if (e.end && Number.isNaN(minutes(e.end))) out.push('The end time is not a time.');
  if (e.from !== undefined && !isDate(e.from)) out.push('The first day of the term is not a date.');
  if (e.until !== undefined && !isDate(e.until)) out.push('The last day of the term is not a date.');
  if (e.from && e.until && isDate(e.from) && isDate(e.until) && e.from > e.until) out.push('The term ends before it starts.');
  if (e.except !== undefined && (!Array.isArray(e.except) || e.except.length > LIMITS.except || !e.except.every(isDate))) out.push(`The dates without class must be a list of up to ${LIMITS.except} dates.`);
  return out;
}

type Draft = Omit<ClassEntry, 'id'>;
/** an end before the start means the class would run past midnight: one entry is one calendar day here, so the form and imports say how to enter it */
export const overnightHint = (start: string, end?: string) => (end && minutes(end) < minutes(start) ? 'An end time before the start would run past midnight. Classes past midnight are not supported: add the part after midnight as a separate class on the next day.' : null);
/** a real calendar date written YYYY-MM-DD (2026-02-30 is not one) */
export const isDate = (v: unknown) => { if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false; const d = new Date(`${v}T12:00:00Z`); return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v; };
/** Turns anything (a form, a stored record, an imported object) into a clean entry, or a list of problems. Never throws.
 *  Only strings are accepted for text fields, so an object or number in "course" is a problem rather than "[object Object]". */
export function normalize(raw: unknown): { entry: Draft; problems: [] } | { entry: null; problems: string[] } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { entry: null, problems: ['This entry is not a class.'] };
  const r = raw as Record<string, unknown>, bad: string[] = [];
  for (const k of ['course', 'room', 'building', 'start', 'end', 'notes', 'mode', 'from', 'until'] as const) if (r[k] != null && typeof r[k] !== 'string') bad.push(`The ${k} is not text.`);
  const mode = typeof r.mode === 'string' ? r.mode.trim().toLowerCase() : ''; if (mode && mode !== 'online' && mode !== 'hybrid' && mode !== 'in-person' && mode !== 'in person') bad.push(`The class mode "${String(r.mode).slice(0, 20)}" is not online, hybrid or in person.`);
  if (r.days != null && !Array.isArray(r.days)) bad.push('The days are not a list.');
  if (r.except != null && !Array.isArray(r.except)) bad.push('The dates without class are not a list.');
  if (bad.length) return { entry: null, problems: bad };
  const building = typeof r.building === 'string' && /^[\w-]{1,64}$/.test(r.building.trim()) ? r.building.trim() : undefined;
  const e: Draft = {
    course: squash((r.course as string | undefined) ?? '').slice(0, LIMITS.course), room: normRoom(r.room).slice(0, LIMITS.room), days: normDays(r.days), start: normTime(r.start),
    ...(building ? { building } : {}), ...(typeof r.end === 'string' && r.end.trim() ? { end: normTime(r.end) } : {}), ...(typeof r.notes === 'string' && r.notes.trim() ? { notes: r.notes.trim().slice(0, LIMITS.notes) } : {}),
    ...(mode === 'online' || mode === 'hybrid' ? { mode } : {}), ...(typeof r.from === 'string' && r.from.trim() ? { from: r.from.trim() } : {}), ...(typeof r.until === 'string' && r.until.trim() ? { until: r.until.trim() } : {}),
    ...(Array.isArray(r.except) && r.except.length ? { except: [...new Set(r.except.map((x) => (typeof x === 'string' ? x.trim() : String(x))))].sort() } : {}),
  };
  const problems = validate(e); return problems.length ? { entry: null, problems } : { entry: e, problems: [] };
}
/** What makes two classes the same: course, room, building, days, start and end after normalising. Notes are left out on purpose:
 *  an imported copy that differs only in its notes is a duplicate, and the notes already saved are kept. */
export const classKey = (e: Draft) => [squash(e.course).toUpperCase(), roomKey(e.room), e.building ?? '', normDays(e.days).join(','), normTime(e.start), e.end ? normTime(e.end) : '', ...(e.mode || e.from || e.until ? [e.mode ?? '', e.from ?? '', e.until ?? ''] : []), ...(e.except?.length ? [e.except.join(',')] : [])].join('|');

export interface ImportResult { added: number; /** already in the schedule, or repeated in the file */ duplicates: number; /** entries with missing or broken fields */ invalid: number;
  /** false when the browser could not store the change; the classes then last only for this visit */ saved: boolean; /** up to five problems in plain words, with the entry number */ problems: string[] }

export class Schedule {
  items: ClassEntry[] = [];
  /** false after a write failed (private mode, storage turned off or full) */
  persisted = true;
  constructor(private store: Pick<Storage, 'getItem' | 'setItem'> | null = Schedule.browserStore()) { this.load(); }
  private static browserStore() { try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; /* storage blocked by the browser's settings */ } }
  /** Stored classes are kept as they were saved (an older version may have saved a class without a room), with only broken records and
   *  impossible days dropped, so an update never deletes a student's existing schedule. Comparisons go through classKey, which normalises. */
  private load() {
    let raw: unknown = []; try { raw = JSON.parse(this.store?.getItem(KEY) ?? '[]'); } catch { raw = []; }
    this.items = Array.isArray(raw) ? raw.filter((e) => e && typeof e.id === 'string' && typeof e.course === 'string' && Array.isArray(e.days)).map((e) => ({ ...e, days: e.days.filter((d: unknown) => Number.isInteger(d) && (d as number) >= 0 && (d as number) < 7) })) : [];
  }
  private save(): boolean { if (!this.store) return (this.persisted = false); try { this.store.setItem(KEY, JSON.stringify(this.items)); return (this.persisted = true); } catch { return (this.persisted = false); /* private mode or full storage: the schedule still works for this visit */ } }
  private static newId() { return `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`; }
  /** adds or replaces (same id); throws with the validation messages when the entry is incomplete */
  put(e: Omit<ClassEntry, 'id'> & { id?: string }): ClassEntry {
    const n = normalize(e); if (!n.entry) throw new Error(n.problems.join(' '));
    const i = e.id ? this.items.findIndex((x) => x.id === e.id) : -1; if (i < 0 && this.items.length >= LIMITS.total) throw new Error(`A schedule can hold up to ${LIMITS.total} classes.`);
    const clean: ClassEntry = { id: e.id ?? Schedule.newId(), ...n.entry };
    if (i >= 0) this.items[i] = clean; else this.items.push(clean); this.save(); return clean;
  }
  /** an existing class that is the same as this one (see classKey), other than the one with `exceptId` */
  duplicateOf(e: Draft, exceptId?: string) { const n = normalize(e); if (!n.entry) return null; const k = classKey(n.entry); return this.items.find((x) => x.id !== exceptId && classKey(x) === k) ?? null; }
  remove(id: string) { const n = this.items.length; this.items = this.items.filter((x) => x.id !== id); if (this.items.length !== n) { this.save(); return true; } return false; }
  /** a file the student can keep or move to another browser; nothing leaves the device unless they choose to share the file */
  exportText() { return JSON.stringify({ format: 'deanza-schedule', version: EXPORT_VERSION, classes: this.items.map(({ id: _id, ...e }) => e) }, null, 2); }
  /** Adds the valid classes from an exported file. The whole file is checked first: a file that is not an export, is from an unknown
   *  version, or is too large changes nothing and throws a plain message. Then every valid, new class is added in one save; broken
   *  entries and duplicates are counted, never half-applied. */
  importText(text: string): ImportResult {
    const fail = (m: string): never => { throw new Error(m); };
    if (typeof text !== 'string' || !text.trim()) fail('This file is empty.');
    if (text.length > LIMITS.fileBytes) fail(`This file is larger than ${LIMITS.fileBytes / 1024} KB, too large for a schedule export.`);
    let data: unknown; try { data = JSON.parse(text); } catch { fail('This file is not a schedule export. It could not be read as JSON.'); }
    const d = data as { format?: unknown; version?: unknown; classes?: unknown } | null;
    if (!d || typeof d !== 'object' || Array.isArray(d) || d.format !== 'deanza-schedule' || !Array.isArray(d.classes)) fail('This file is not a schedule export.');
    if (d!.version !== undefined && d!.version !== EXPORT_VERSION) fail(`This schedule file is version ${String(d!.version)}; this map reads version ${EXPORT_VERSION}. Nothing was changed.`);
    const list = d!.classes as unknown[];
    if (list.length > LIMITS.fileClasses) fail(`This file has ${list.length} classes; a file can hold up to ${LIMITS.fileClasses}. Nothing was changed.`);
    return this.addMany(list);
  }
  /** Adds many classes at once (a schedule file, a calendar import): every entry is checked first, duplicates are skipped, and
   *  nothing is saved unless the whole set fits. Throws, changing nothing, when the total would pass LIMITS.total. */
  addMany(list: unknown[]): ImportResult {
    const fail = (m: string): never => { throw new Error(m); };
    const have = new Set(this.items.map(classKey)), add: ClassEntry[] = [], problems: string[] = []; let duplicates = 0, invalid = 0;
    list.forEach((raw, i) => {
      const n = normalize(raw); if (!n.entry) { invalid++; if (problems.length < 5) problems.push(`Class ${i + 1}: ${n.problems.join(' ')}`); return; }
      const k = classKey(n.entry); if (have.has(k)) { duplicates++; return; } have.add(k); add.push({ id: Schedule.newId() + i.toString(36), ...n.entry });
    });
    if (this.items.length + add.length > LIMITS.total) fail(`Adding ${add.length} classes would pass the limit of ${LIMITS.total}. Nothing was changed.`);
    let saved = this.persisted; if (add.length) { this.items = [...this.items, ...add]; saved = this.save(); }
    return { added: add.length, duplicates, invalid, saved, problems };
  }
  /** classes on a weekday, earliest first */
  day(d: number) { return this.items.filter((x) => x.days.includes(d)).sort((a, b) => minutes(a.start) - minutes(b.start) || a.course.localeCompare(b.course)); }
  week() { return DAY_NAMES.map((name, d) => ({ d, name, items: this.day(d) })).filter((x) => x.items.length); }
}

/** two classes meet at the same time on some day: a shared weekday, overlapping times (a class without an end counts as one minute)
 *  and overlapping terms */
export function overlaps(a: Pick<ClassEntry, 'days' | 'start' | 'end' | 'from' | 'until'>, b: Pick<ClassEntry, 'days' | 'start' | 'end' | 'from' | 'until'>) {
  if (!a.days.some((d) => b.days.includes(d))) return false; const span = (e: typeof a) => [minutes(e.start), e.end ? minutes(e.end) : minutes(e.start) + 1];
  const [a0, a1] = span(a), [b0, b1] = span(b); if (!(a0 < b1 && b0 < a1)) return false;
  return (!a.until || !b.from || b.from <= a.until) && (!b.until || !a.from || a.from <= b.until);
}
export interface Leg { from: ClassEntry; to: ClassEntry; /** free minutes between the end of one and the start of the next; null when the first has no end time */ gap: number | null }
/** consecutive classes on one day, for passing-period checks */
export const legs = (day: ClassEntry[]): Leg[] => day.slice(1).map((to, i) => { const from = day[i]; return { from, to, gap: from.end ? minutes(to.start) - minutes(from.end) : null }; });

/** Estimated walking time in whole minutes (rounded up) for a route length. An estimate from mapped path length and an average speed,
 *  not a measured time: it leaves out doors, stairs inside buildings, crowds and waiting at crossings. */
export const walkMinutes = (metres: number, speed = WALK_SPEED) => Math.max(1, Math.ceil(metres / speed / 60));
export type Fit = 'ok' | 'tight' | 'late' | 'overlap' | 'unknown';
/** whether a passing period leaves enough time: `late` when the walk alone is longer than the gap */
export function fit(gap: number | null, walk: number | null): Fit { if (gap !== null && gap < 0) return 'overlap'; if (gap === null || walk === null) return 'unknown'; if (walk > gap) return 'late'; return gap - walk < MARGIN_MIN ? 'tight' : 'ok'; }

/** De Anza is in Cupertino: every class time is campus time, whatever time zone this device is set to */
export const CAMPUS_TZ = 'America/Los_Angeles';
const campusFmt = new Intl.DateTimeFormat('en-US', { timeZone: CAMPUS_TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short' });
/** weekday (0 Sunday), minutes since midnight and calendar date at the campus at instant `now` */
export function campusTime(now: Date): { day: number; min: number; date: string } {
  const f: Record<string, string> = {}; for (const x of campusFmt.formatToParts(now)) f[x.type] = x.value;
  return { day: DAY_SHORT.indexOf(f.weekday), min: (+f.hour % 24) * 60 + +f.minute, date: `${f.year}-${f.month}-${f.day}` };
}
/** calendar date `k` days after `date` (YYYY-MM-DD) */
export const addDays = (date: string, k: number) => new Date(Date.parse(`${date}T12:00:00Z`) + k * 864e5).toISOString().slice(0, 10);
/** does the class meet on campus date `date` (term dates permitting)? */
export const inTerm = (e: Pick<ClassEntry, 'from' | 'until' | 'except'>, date: string) => (!e.from || date >= e.from) && (!e.until || date <= e.until) && !e.except?.includes(date);
/** when this device's clock is not on campus time: a short note saying so, or null */
export function zoneNote(now: Date, deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone): string | null {
  const c = campusTime(now), dev = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours(), now.getMinutes()), camp = Date.parse(`${c.date}T00:00:00Z`) + c.min * 6e4, diff = Math.round((dev - camp) / 36e5 * 2) / 2;
  if (deviceZone === CAMPUS_TZ || diff === 0) return null;
  return `Your device is on ${deviceZone || 'another time zone'}, ${Math.abs(diff)} h ${diff > 0 ? 'ahead of' : 'behind'} the campus. Class times here are campus time.`;
}

/** the next class to start, in campus time, up to a week ahead; a class that started under 10 minutes ago still counts as "now". Term dates are respected. */
export interface Next { entry: ClassEntry; day: number; inDays: number; inMinutes: number }
export function nextClass(s: Schedule, now: Date): Next | null {
  const c = campusTime(now);
  for (let k = 0; k < 8; k++) { const d = (c.day + k) % 7, date = addDays(c.date, k); for (const e of s.day(d)) { if (!inTerm(e, date)) continue; const t = minutes(e.start) + k * 1440 - c.min; if (t >= -10) return { entry: e, day: d, inDays: k, inMinutes: t }; } }
  return null;
}
/** classes going on at `now` (campus time) that have an end time, with minutes left; overlapping classes can both be current */
export function currentClasses(s: Schedule, now: Date): { entry: ClassEntry; left: number }[] {
  const c = campusTime(now); return s.day(c.day).filter((e) => e.end && inTerm(e, c.date) && minutes(e.start) <= c.min && c.min < minutes(e.end)).map((entry) => ({ entry, left: minutes(entry.end!) - c.min }));
}
/** "now", "in 45 min", "today at 5:30 PM", "tomorrow at 9:30 AM", "Friday at 8:00 PM", "next Monday at 9:00 AM" */
export function whenText(n: Next): string {
  const at = clock12(n.entry.start);
  if (n.inMinutes <= 0) return 'now'; if (n.inDays === 0) return n.inMinutes < 120 ? `in ${n.inMinutes} min` : `today at ${at}`;
  if (n.inDays === 1) return `tomorrow at ${at}`; return `${n.inDays === 7 ? 'next ' : ''}${DAY_NAMES[n.day]} at ${at}`;
}
