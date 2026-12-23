// Local iCalendar (.ics, RFC 5545) import and export for Find My Class. Nothing leaves the browser.
//
// Why not a general parser: this map only needs weekly class meetings (title, start and end, time zone, weekly recurrence with its
// last day, cancelled dates, location). A full iCalendar library (ical.js is about 190 kB) would be a new dependency for features
// the schedule cannot hold anyway. What this reader does not understand it skips and names, instead of guessing.
import { addDays, CAMPUS_TZ, campusTime, isDate, LIMITS, minutes, type ClassEntry, type ClassMode } from './schedule';

type Draft = Omit<ClassEntry, 'id'>;
export interface IcsSkip { title: string; reason: string }
export interface IcsRead { classes: Draft[]; skipped: IcsSkip[]; events: number }

const DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
/** Windows zone names that Outlook writes in TZID, for the zones a De Anza student is likely to export from */
const WINDOWS: Record<string, string> = {
  'Pacific Standard Time': 'America/Los_Angeles', 'Mountain Standard Time': 'America/Denver', 'US Mountain Standard Time': 'America/Phoenix', 'Central Standard Time': 'America/Chicago',
  'Eastern Standard Time': 'America/New_York', 'Hawaiian Standard Time': 'Pacific/Honolulu', 'Alaskan Standard Time': 'America/Anchorage', UTC: 'UTC', 'GMT Standard Time': 'Europe/London',
};
const zoneOk = (z: string) => { try { new Intl.DateTimeFormat('en-US', { timeZone: z }); return true; } catch { return false; } };
/** the IANA zone for a TZID, or null; some exporters prefix it with a path such as /mozilla.org/20050126_1/America/Los_Angeles */
export function zoneOf(tzid: string): string | null {
  const t = tzid.replace(/^"|"$/g, '').trim(); if (WINDOWS[t]) return WINDOWS[t]; if (zoneOk(t)) return t;
  const m = /([A-Za-z]+\/[A-Za-z_]+(?:\/[A-Za-z_]+)?)$/.exec(t); return m && zoneOk(m[1]) ? m[1] : null;
}
/** offset of zone `z` from UTC at instant `t`, in minutes */
function offset(t: number, z: string) {
  const f: Record<string, string> = {}; for (const x of new Intl.DateTimeFormat('en-US', { timeZone: z, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(t)) f[x.type] = x.value;
  return (Date.UTC(+f.year, +f.month - 1, +f.day, +f.hour % 24, +f.minute, +f.second) - t) / 6e4;
}
/** the instant at which the wall clock in zone `z` shows y-m-d h:mi (a time skipped by a daylight-saving change moves forward) */
export function wallToInstant(y: number, mo: number, d: number, h: number, mi: number, z: string) {
  const guess = Date.UTC(y, mo - 1, d, h, mi); let t = guess - offset(guess, z) * 6e4; t = guess - offset(t, z) * 6e4; return t;
}

interface Prop { name: string; params: Record<string, string>; value: string }
/** unfolds continuation lines and splits each into name, parameters and value; quoted parameter values may hold ; and : */
export function lines(text: string): Prop[] {
  const out: Prop[] = [];
  for (const raw of text.replace(/\r\n|\r/g, '\n').replace(/\n[ \t]/g, '').split('\n')) {
    if (!raw.trim()) continue; let i = 0, q = false; while (i < raw.length && (q || (raw[i] !== ':' && raw[i] !== ';'))) { if (raw[i] === '"') q = !q; i++; }
    const name = raw.slice(0, i).toUpperCase(), params: Record<string, string> = {};
    while (raw[i] === ';') { let j = i + 1; q = false; while (j < raw.length && (q || (raw[j] !== ';' && raw[j] !== ':'))) { if (raw[j] === '"') q = !q; j++; } const kv = raw.slice(i + 1, j), e = kv.indexOf('='); if (e > 0) params[kv.slice(0, e).toUpperCase()] = kv.slice(e + 1).replace(/^"|"$/g, ''); i = j; }
    if (raw[i] !== ':' || !name) continue; out.push({ name, params, value: raw.slice(i + 1) });
  }
  return out;
}
export const unescapeText = (v: string) => v.replace(/\\([\\;,nN])/g, (_, c: string) => (c === 'n' || c === 'N' ? '\n' : c));
export const escapeText = (v: string) => v.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** a DATE-TIME as a campus wall-clock time: null for all-day dates and anything unreadable; `zone` reports an unknown TZID */
export function campusOf(p: Prop | undefined): { date: string; time: string; day: number; t: number } | { error: string } | null {
  if (!p) return null; const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(p.value.trim()); if (!m) return { error: 'its time could not be read' };
  if (!m[4] || p.params.VALUE === 'DATE') return null; const [y, mo, d, h, mi] = [+m[1], +m[2], +m[3], +m[4], +m[5]];
  let t: number;
  if (m[7]) t = Date.UTC(y, mo - 1, d, h, mi);
  else if (p.params.TZID) { const z = zoneOf(p.params.TZID); if (!z) return { error: `its time zone "${p.params.TZID.slice(0, 40)}" is not recognised` }; t = wallToInstant(y, mo, d, h, mi, z); }
  else t = wallToInstant(y, mo, d, h, mi, CAMPUS_TZ); // a "floating" time: read as campus time
  if (Number.isNaN(t)) return { error: 'its time could not be read' };
  const c = campusTime(new Date(t)); return { date: c.date, time: `${String(Math.floor(c.min / 60)).padStart(2, '0')}:${String(c.min % 60).padStart(2, '0')}`, day: c.day, t };
}
/** ISO 8601 duration such as PT1H15M or P1D, in minutes */
export const durationMin = (v: string) => { const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(v.trim()); if (!m || v.trim() === 'P' || v.trim() === 'PT') return NaN; return (m[1] === '-' ? -1 : 1) * ((+(m[2] ?? 0)) * 10080 + (+(m[3] ?? 0)) * 1440 + (+(m[4] ?? 0)) * 60 + (+(m[5] ?? 0)) + Math.round(+(m[6] ?? 0) / 60)); };

const ONLINE = /\b(online|zoom|canvas|remote|virtual|teams|asynchronous)\b/i;
/** a room code from a LOCATION field ("Room S35, De Anza College" -> S35), and whether it says the class is online */
export function placeOf(loc: string): { room: string; mode?: ClassMode } {
  const s = loc.trim(); if (!s) return { room: '' }; const online = ONLINE.test(s);
  const code = /\b([A-Z]{1,4})\s?-?\s?(\d{1,3}[A-Z]?)\b/.exec(s.toUpperCase().replace(/\bROOM\b|\bRM\.?/g, ' '));
  if (online && !code) return { room: '', mode: 'online' };
  return { room: code ? `${code[1]}${code[2]}` : s.slice(0, LIMITS.room).toUpperCase(), ...(online ? { mode: 'hybrid' as const } : {}) };
}

/** Reads every VEVENT. Weekly classes become one entry with their days, times, last day and cancelled dates; a single event becomes
 *  a class that meets on that one date. Everything else is listed in `skipped` with the reason. Never throws on content; only on a
 *  file that is not a calendar at all. */
export function readIcs(text: string): IcsRead {
  if (typeof text !== 'string' || !text.trim()) throw new Error('This file is empty.');
  if (text.length > LIMITS.fileBytes) throw new Error(`This file is larger than ${LIMITS.fileBytes / 1024} KB, too large for a class schedule.`);
  const ps = lines(text); if (!ps.some((p) => p.name === 'BEGIN' && p.value.trim().toUpperCase() === 'VCALENDAR')) throw new Error('This file is not an iCalendar (.ics) file.');
  const evs: Prop[][] = []; let cur: Prop[] | null = null, depth = 0;
  for (const p of ps) {
    const v = p.value.trim().toUpperCase();
    if (p.name === 'BEGIN' && v === 'VEVENT' && !cur) { cur = []; depth = 0; continue; }
    if (cur) { if (p.name === 'BEGIN') depth++; else if (p.name === 'END' && v === 'VEVENT' && !depth) { evs.push(cur); cur = null; continue; } else if (p.name === 'END') depth--; if (!depth && p.name !== 'END') cur.push(p); }
  }
  if (evs.length > LIMITS.fileClasses * 4) throw new Error(`This calendar has ${evs.length} events; a class schedule import reads up to ${LIMITS.fileClasses * 4}. Nothing was changed.`);
  const classes: Draft[] = [], skipped: IcsSkip[] = [], skip = (title: string, reason: string) => skipped.push({ title: title || '(untitled event)', reason });
  for (const e of evs) {
    const get = (n: string) => e.find((p) => p.name === n), all = (n: string) => e.filter((p) => p.name === n), title = unescapeText(get('SUMMARY')?.value ?? '').replace(/\s+/g, ' ').trim().slice(0, LIMITS.course);
    if (!title) { skip('', 'it has no title'); continue; }
    if ((get('STATUS')?.value ?? '').trim().toUpperCase() === 'CANCELLED') { skip(title, 'it is cancelled'); continue; }
    if (get('RECURRENCE-ID')) { skip(title, 'it changes one meeting of a repeating class; the weekly class itself is read from its own event'); continue; }
    const st = campusOf(get('DTSTART')); if (!st) { skip(title, get('DTSTART') ? 'it is an all-day event, not a class meeting' : 'it has no start time'); continue; } if ('error' in st) { skip(title, st.error); continue; }
    let end: string | undefined; const de = get('DTEND'), du = get('DURATION');
    if (de) { const en = campusOf(de); if (!en || 'error' in en) { skip(title, 'its end time could not be read'); continue; } if (en.t <= st.t) { skip(title, 'it ends before it starts'); continue; } if (en.date !== st.date) { skip(title, 'it runs past midnight, which a class entry cannot hold'); continue; } end = en.time; }
    else if (du) { const m = durationMin(du.value); if (!(m > 0)) { skip(title, 'its length could not be read'); continue; } const em = minutes(st.time) + m; if (em >= 1440) { skip(title, 'it runs past midnight, which a class entry cannot hold'); continue; } end = `${String(Math.floor(em / 60)).padStart(2, '0')}:${String(em % 60).padStart(2, '0')}`; }
    const loc = placeOf(unescapeText(get('LOCATION')?.value ?? '')), desc = unescapeText(get('DESCRIPTION')?.value ?? '').replace(/\s+/g, ' ').trim().slice(0, LIMITS.notes);
    const base = { course: title, room: loc.room, start: st.time, ...(end ? { end } : {}), ...(loc.mode ? { mode: loc.mode } : {}), ...(desc ? { notes: desc } : {}) };
    const rr = get('RRULE'); if (all('RRULE').length > 1) { skip(title, 'it has more than one repeat rule'); continue; } if (get('RDATE')) { skip(title, 'it repeats on a list of extra dates, which this map cannot hold'); continue; }
    if (!rr) { classes.push({ ...base, days: [st.day], from: st.date, until: st.date }); continue; }
    const r: Record<string, string> = {}; for (const kv of rr.value.split(';')) { const i = kv.indexOf('='); if (i > 0) r[kv.slice(0, i).toUpperCase()] = kv.slice(i + 1).toUpperCase(); }
    if (r.FREQ !== 'WEEKLY') { skip(title, `it repeats ${(r.FREQ ?? 'in an unknown way').toLowerCase()}; only weekly classes can be read`); continue; }
    if (r.INTERVAL && r.INTERVAL !== '1') { skip(title, `it repeats every ${r.INTERVAL} weeks; only every-week classes can be read`); continue; }
    if (r.BYSETPOS || r.BYMONTH || r.BYMONTHDAY || r.BYWEEKNO || r.BYYEARDAY || r.BYHOUR || r.BYMINUTE) { skip(title, 'its repeat rule is more detailed than "every week on these days"'); continue; }
    // BYDAY is written in the event's own time zone; a zone change that moves the start to another campus day moves every day with it
    const own = (() => { const m = /^(\d{4})(\d{2})(\d{2})/.exec(get('DTSTART')!.value.trim())!; return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay(); })(), shift = (st.day - own + 7) % 7;
    const by = (r.BYDAY ?? DAYS[own]).split(',').map((x) => x.trim()); if (by.some((d) => !DAYS.includes(d))) { skip(title, 'its repeat days could not be read'); continue; }
    const days = [...new Set(by.map((d) => (DAYS.indexOf(d) + shift) % 7))].sort((a, b) => a - b);
    let until: string | undefined;
    if (r.UNTIL) { const u = campusOf({ name: 'UNTIL', params: r.UNTIL.includes('T') && !r.UNTIL.endsWith('Z') && get('DTSTART')!.params.TZID ? { TZID: get('DTSTART')!.params.TZID } : {}, value: r.UNTIL }); until = u === null ? `${r.UNTIL.slice(0, 4)}-${r.UNTIL.slice(4, 6)}-${r.UNTIL.slice(6, 8)}` : 'error' in u ? undefined : u.date; if (!until || !isDate(until)) { skip(title, 'its last day could not be read'); continue; } }
    else if (r.COUNT) { const n = +r.COUNT; if (!(n >= 1 && n <= 400)) { skip(title, 'its number of meetings could not be read'); continue; } let k = 0, d = st.date; for (let i = 0; i < 7 * 60 && k < n; i++) { const dd = addDays(st.date, i); if (days.includes((st.day + i) % 7)) { k++; d = dd; } } until = d; }
    const ex = new Set<string>(); for (const x of all('EXDATE')) for (const v of x.value.split(',')) { const c = campusOf({ name: 'EXDATE', params: x.params, value: v }); if (c && !('error' in c)) ex.add(c.date); else if (c === null && /^\d{8}$/.test(v.trim())) ex.add(`${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}`); }
    classes.push({ ...base, days, from: st.date, ...(until ? { until } : {}), ...(ex.size ? { except: [...ex].sort().slice(0, LIMITS.except) } : {}) });
  }
  // calendars often store one event per weekday for the same class: join them when everything but the day matches
  const merged: Draft[] = [];
  for (const c of classes) { const same = merged.find((m) => m.course === c.course && m.room === c.room && m.start === c.start && m.end === c.end && m.mode === c.mode && m.until === c.until && (m.from === c.from || (c.from && m.from && Math.abs(Date.parse(c.from) - Date.parse(m.from)) < 7 * 864e5)) && JSON.stringify(m.except ?? []) === JSON.stringify(c.except ?? []) && (m.from !== m.until || c.from !== c.until)); if (same) { same.days = [...new Set([...same.days, ...c.days])].sort((a, b) => a - b); if (c.from && same.from && c.from < same.from) same.from = c.from; } else merged.push({ ...c, days: [...c.days] }); }
  return { classes: merged, skipped, events: evs.length };
}

// ---- export
const fold = (line: string) => { const out: string[] = []; let cur = '', bytes = 0; for (const ch of line) { const b = new TextEncoder().encode(ch).length; if (bytes + b > 75) { out.push(cur); cur = ' '; bytes = 1; } cur += ch; bytes += b; } out.push(cur); return out.join('\r\n'); };
const stamp = (t: number) => new Date(t).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const local = (date: string, time: string) => `${date.replace(/-/g, '')}T${time.replace(':', '')}00`;
const VTZ = ['BEGIN:VTIMEZONE', 'TZID:America/Los_Angeles', 'BEGIN:DAYLIGHT', 'TZOFFSETFROM:-0800', 'TZOFFSETTO:-0700', 'TZNAME:PDT', 'DTSTART:20070311T020000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU', 'END:DAYLIGHT', 'BEGIN:STANDARD', 'TZOFFSETFROM:-0700', 'TZOFFSETTO:-0800', 'TZNAME:PST', 'DTSTART:20071104T020000', 'RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU', 'END:STANDARD', 'END:VTIMEZONE'];
/** One weekly VEVENT per class, in campus time (America/Los_Angeles, with its VTIMEZONE). The first meeting is the first class day on
 *  or after the term start, or on or after `now` when there is no term. Online classes have LOCATION "Online". */
export function writeIcs(items: ClassEntry[], now = new Date(), where: (e: ClassEntry) => string = (e) => (e.mode === 'online' ? 'Online' : e.room)): string {
  const out = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//De Anza campus map (independent student project)//Find My Class//EN', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:My De Anza classes', 'X-WR-TIMEZONE:America/Los_Angeles', ...VTZ];
  const today = campusTime(now).date;
  for (const e of items) {
    const from = e.from ?? today, first = [0, 1, 2, 3, 4, 5, 6].map((k) => addDays(from, k)).find((d) => e.days.includes(new Date(`${d}T12:00:00Z`).getUTCDay()));
    if (!first || (e.until && first > e.until)) continue;
    const ev = ['BEGIN:VEVENT', `UID:${e.id}@find-my-class.local`, `DTSTAMP:${stamp(now.getTime())}`, `SUMMARY:${escapeText(e.course)}`, `DTSTART;TZID=America/Los_Angeles:${local(first, e.start)}`];
    if (e.end) ev.push(`DTEND;TZID=America/Los_Angeles:${local(first, e.end)}`);
    const once = e.from && e.until && e.from === e.until;
    // UNTIL is in UTC when DTSTART has a zone: the end of the last campus day
    if (!once) ev.push(`RRULE:FREQ=WEEKLY;BYDAY=${e.days.map((d) => DAYS[d]).join(',')}${e.until ? `;UNTIL=${stamp(wallToInstant(+e.until.slice(0, 4), +e.until.slice(5, 7), +e.until.slice(8, 10), 23, 59, CAMPUS_TZ) + 59e3)}` : ''}`);
    if (e.except?.length && !once) ev.push(`EXDATE;TZID=America/Los_Angeles:${e.except.map((d) => local(d, e.start)).join(',')}`);
    const loc = where(e); if (loc) ev.push(`LOCATION:${escapeText(loc)}`); if (e.notes) ev.push(`DESCRIPTION:${escapeText(e.notes)}`);
    ev.push('END:VEVENT'); out.push(...ev);
  }
  out.push('END:VCALENDAR'); return out.map(fold).join('\r\n') + '\r\n';
}
