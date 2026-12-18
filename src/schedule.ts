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

export const minutes = (t: string) => { const m = /^(\d{1,2}):(\d{2})$/.exec(t.trim()); if (!m) return NaN; const h = +m[1], mi = +m[2]; return h < 24 && mi < 60 ? h * 60 + mi : NaN; };
export const clock12 = (t: string) => { const v = minutes(t); if (Number.isNaN(v)) return t; const h = Math.floor(v / 60), m = v % 60; return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };

/** checks an entry before saving; returns problems in plain words */
export function validate(e: Partial<ClassEntry>): string[] {
  const out: string[] = [];
  if (!e.course?.trim()) out.push('Enter the course, for example PHYS 4B.');
  if (!e.room?.trim() && !e.building) out.push('Enter a room code or choose a building.');
  if (!e.days?.length) out.push('Choose at least one day.');
  if (Number.isNaN(minutes(e.start ?? ''))) out.push('Enter a start time.');
  if (e.end && !Number.isNaN(minutes(e.end)) && minutes(e.end) <= minutes(e.start ?? '')) out.push('The end time must be after the start time.');
  if (e.end && Number.isNaN(minutes(e.end))) out.push('The end time is not a time.');
  return out;
}

export class Schedule {
  items: ClassEntry[] = [];
  constructor(private store: Pick<Storage, 'getItem' | 'setItem'> | null = typeof localStorage === 'undefined' ? null : localStorage) { this.load(); }
  private load() {
    try { const raw = JSON.parse(this.store?.getItem(KEY) ?? '[]'); if (Array.isArray(raw)) this.items = raw.filter((e) => e && typeof e.id === 'string' && typeof e.course === 'string' && Array.isArray(e.days)).map((e) => ({ ...e, days: e.days.filter((d: unknown) => Number.isInteger(d) && (d as number) >= 0 && (d as number) < 7) })); } catch { this.items = []; }
  }
  private save() { try { this.store?.setItem(KEY, JSON.stringify(this.items)); } catch { /* private mode or full storage: the schedule still works for this visit */ } }
  /** adds or replaces (same id); throws with the validation messages when the entry is incomplete */
  put(e: Omit<ClassEntry, 'id'> & { id?: string }): ClassEntry {
    const bad = validate(e); if (bad.length) throw new Error(bad.join(' '));
    const clean: ClassEntry = { id: e.id ?? `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, course: e.course.trim().slice(0, 40), room: e.room.trim().toUpperCase().slice(0, 16), days: [...new Set(e.days)].sort(), start: e.start, ...(e.building ? { building: e.building } : {}), ...(e.end ? { end: e.end } : {}), ...(e.notes?.trim() ? { notes: e.notes.trim().slice(0, 200) } : {}) };
    const i = this.items.findIndex((x) => x.id === clean.id); if (i >= 0) this.items[i] = clean; else this.items.push(clean); this.save(); return clean;
  }
  remove(id: string) { const n = this.items.length; this.items = this.items.filter((x) => x.id !== id); if (this.items.length !== n) { this.save(); return true; } return false; }
  /** a file the student can keep or move to another browser; nothing leaves the device unless they choose to share the file */
  exportText() { return JSON.stringify({ format: 'deanza-schedule', version: 1, classes: this.items.map(({ id: _id, ...e }) => e) }, null, 2); }
  /** adds the valid classes from an exported file and reports how many were added and skipped; existing classes are kept, exact duplicates are not added twice */
  importText(text: string): { added: number; skipped: number } {
    let data: unknown; try { data = JSON.parse(text); } catch { throw new Error('This file is not a schedule export.'); }
    const list = (data as { format?: string; classes?: unknown })?.format === 'deanza-schedule' ? (data as { classes: unknown }).classes : null; if (!Array.isArray(list)) throw new Error('This file is not a schedule export.');
    let added = 0, skipped = 0; const sig = (e: Omit<ClassEntry, 'id'>) => [e.course, e.room, e.days.join(), e.start, e.end ?? ''].join('|').toUpperCase(), have = new Set(this.items.map(sig));
    for (const raw of list.slice(0, 100)) {
      const e = raw as Partial<ClassEntry>, c = { course: String(e.course ?? ''), room: String(e.room ?? ''), building: typeof e.building === 'string' ? e.building : undefined, days: Array.isArray(e.days) ? e.days.filter((d) => Number.isInteger(d) && d >= 0 && d < 7) : [], start: String(e.start ?? ''), end: e.end ? String(e.end) : undefined, notes: e.notes ? String(e.notes) : undefined };
      if (validate(c).length || have.has(sig({ ...c, room: c.room.trim() }))) { skipped++; continue; } this.put(c); have.add(sig(c)); added++;
    }
    return { added, skipped };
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
