/**
 * Find My Class: a student's own weekly classes, kept only in this browser (localStorage). Nothing is sent anywhere.
 * Times are wall-clock "HH:MM" in 24 h; days 0 = Sunday … 6 = Saturday.
 */
export interface ClassEntry { id: string; course: string; room: string; /** place id of a building the student chose, if any */ building?: string; days: number[]; start: string; end?: string; notes?: string }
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
export const LIMITS = { fileBytes: 512 * 1024, fileClasses: 100, total: 200, course: 40, room: 16, notes: 200 } as const;
export const EXPORT_VERSION = 1;

/** checks an entry before saving; returns problems in plain words */
export function validate(e: Partial<ClassEntry>): string[] {
  const out: string[] = [];
  if (typeof e.course !== 'string' || !e.course.trim()) out.push('Enter the course, for example PHYS 4B.');
  if ((typeof e.room !== 'string' || !e.room.trim()) && !e.building) out.push('Enter a room code or choose a building.');
  if (!Array.isArray(e.days) || !e.days.length) out.push('Choose at least one day.');
  if (Number.isNaN(minutes(e.start ?? ''))) out.push('Enter a start time.');
  if (e.end && !Number.isNaN(minutes(e.end)) && minutes(e.end) <= minutes(e.start ?? '')) out.push('The end time must be after the start time.');
  if (e.end && Number.isNaN(minutes(e.end))) out.push('The end time is not a time.');
  return out;
}

type Draft = Omit<ClassEntry, 'id'>;
/** Turns anything (a form, a stored record, an imported object) into a clean entry, or a list of problems. Never throws.
 *  Only strings are accepted for text fields, so an object or number in "course" is a problem rather than "[object Object]". */
export function normalize(raw: unknown): { entry: Draft; problems: [] } | { entry: null; problems: string[] } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { entry: null, problems: ['This entry is not a class.'] };
  const r = raw as Record<string, unknown>, bad: string[] = [];
  for (const k of ['course', 'room', 'building', 'start', 'end', 'notes'] as const) if (r[k] != null && typeof r[k] !== 'string') bad.push(`The ${k} is not text.`);
  if (r.days != null && !Array.isArray(r.days)) bad.push('The days are not a list.');
  if (bad.length) return { entry: null, problems: bad };
  const building = typeof r.building === 'string' && /^[\w-]{1,64}$/.test(r.building.trim()) ? r.building.trim() : undefined;
  const e: Draft = {
    course: squash((r.course as string | undefined) ?? '').slice(0, LIMITS.course), room: normRoom(r.room).slice(0, LIMITS.room), days: normDays(r.days), start: normTime(r.start),
    ...(building ? { building } : {}), ...(typeof r.end === 'string' && r.end.trim() ? { end: normTime(r.end) } : {}), ...(typeof r.notes === 'string' && r.notes.trim() ? { notes: r.notes.trim().slice(0, LIMITS.notes) } : {}),
  };
  const problems = validate(e); return problems.length ? { entry: null, problems } : { entry: e, problems: [] };
}
/** What makes two classes the same: course, room, building, days, start and end after normalising. Notes are left out on purpose:
 *  an imported copy that differs only in its notes is a duplicate, and the notes already saved are kept. */
export const classKey = (e: Draft) => [squash(e.course).toUpperCase(), roomKey(e.room), e.building ?? '', normDays(e.days).join(','), normTime(e.start), e.end ? normTime(e.end) : ''].join('|');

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

export interface Leg { from: ClassEntry; to: ClassEntry; /** free minutes between the end of one and the start of the next; null when the first has no end time */ gap: number | null }
/** consecutive classes on one day, for passing-period checks */
export const legs = (day: ClassEntry[]): Leg[] => day.slice(1).map((to, i) => { const from = day[i]; return { from, to, gap: from.end ? minutes(to.start) - minutes(from.end) : null }; });

/** Estimated walking time in whole minutes (rounded up) for a route length. An estimate from mapped path length and an average speed,
 *  not a measured time: it leaves out doors, stairs inside buildings, crowds and waiting at crossings. */
export const walkMinutes = (metres: number, speed = WALK_SPEED) => Math.max(1, Math.ceil(metres / speed / 60));
export type Fit = 'ok' | 'tight' | 'late' | 'overlap' | 'unknown';
/** whether a passing period leaves enough time: `late` when the walk alone is longer than the gap */
export function fit(gap: number | null, walk: number | null): Fit { if (gap !== null && gap < 0) return 'overlap'; if (gap === null || walk === null) return 'unknown'; if (walk > gap) return 'late'; return gap - walk < MARGIN_MIN ? 'tight' : 'ok'; }

/** the next class to start from `now` (this device's clock), up to a week ahead; a class that started under 10 minutes ago still counts as "now" */
export interface Next { entry: ClassEntry; day: number; inDays: number; inMinutes: number }
export function nextClass(s: Schedule, now: Date): Next | null {
  const m0 = now.getHours() * 60 + now.getMinutes(), d0 = now.getDay();
  for (let k = 0; k < 8; k++) { const d = (d0 + k) % 7; for (const e of s.day(d)) { const t = minutes(e.start) + k * 1440 - m0; if (t >= -10) return { entry: e, day: d, inDays: k, inMinutes: t }; } }
  return null;
}
/** "now", "in 45 min", "today at 5:30 PM", "tomorrow at 9:30 AM", "Friday at 8:00 PM", "next Monday at 9:00 AM" */
export function whenText(n: Next): string {
  const at = clock12(n.entry.start);
  if (n.inMinutes <= 0) return 'now'; if (n.inDays === 0) return n.inMinutes < 120 ? `in ${n.inMinutes} min` : `today at ${at}`;
  if (n.inDays === 1) return `tomorrow at ${at}`; return `${n.inDays === 7 ? 'next ' : ''}${DAY_NAMES[n.day]} at ${at}`;
}
