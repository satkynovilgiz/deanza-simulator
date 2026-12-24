import type { Place } from '../nav';
import type { Located } from '../rooms';
import { Sheet } from './sheet';
import { readIcs, writeIcs, type IcsRead } from '../ics';
import { campusTime, clock12, currentClasses, overlaps, type ImportResult, DAY_NAMES, DAY_SHORT, fit, legs, minutes, MODES, nextClass, overnightHint, Schedule, walkMinutes, WALK_SPEED, whenText, zoneNote, type ClassEntry, type ClassMode } from '../schedule';

/** what the panel needs from the map; the panel itself knows nothing about 3D */
export interface ClassHost {
  buildings: Place[];
  locate(code: string, chosen: Place | null): Located;
  /** shows a place on the map (selects it and frames it) */ show(p: Place): void;
  /** draws a walking route between two places; metres, or a reason there is none */ route(a: Place, b: Place): number | string;
  /** a route length without drawing it */ measure(a: Place, b: Place): number | null;
  /** enters walking mode at a place; absent on the 2D map, which has no walking */ walk?: (p: Place) => void;
  /** the panel opened or closed */ toggled(open: boolean): void;
}
const el = <K extends keyof HTMLElementTagNameMap>(t: K, cls = '', text = '') => { const e = document.createElement(t); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
const btn = (text: string, cls = '', label = '') => { const b = el('button', cls, text); b.type = 'button'; if (label) b.setAttribute('aria-label', label); return b; };
const SPEEDS: [string, number][] = [['Slow (1.0 m/s)', 1.0], ['Average (1.3 m/s)', WALK_SPEED], ['Brisk (1.6 m/s)', 1.6]], SKEY = 'deanza.walkspeed';
const CONF = { room: ['Room placed', 'ok'], building: ['Building only', 'warn'], unknown: ['Not found', 'bad'] } as const;
/** a course keeps its colour: picked from the course name, so it does not change when other classes are added */
export const courseColor = (course: string) => { let h = 0; for (const ch of course.toUpperCase().replace(/\s+/g, '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h % 8; };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const shortDate = (d: string) => `${MONTHS[+d.slice(5, 7) - 1]} ${+d.slice(8, 10)}`;
const termText = (e: ClassEntry) => (e.from && e.until ? `${shortDate(e.from)} to ${shortDate(e.until)}` : e.from ? `from ${shortDate(e.from)}` : e.until ? `until ${shortDate(e.until)}` : '');

/**
 * Find My Class: a compact panel over the map. Today and Week views, add, edit and delete, locate a class, route between consecutive classes,
 * preview a class on foot. Schedules stay in this browser. Walking times are estimates and are always labelled so.
 */
export class ClassesPanel {
  root = document.getElementById('classes')!; open = false; private sheet = new Sheet(this.root, '--classes-h'); private view: 'today' | 'week' = 'today'; private editing: ClassEntry | null | 'new' = null; private pending: { read: IcsRead; keep: boolean[] } | null = null; private speed: number;
  constructor(public sched: Schedule, private host: ClassHost, private now = () => new Date()) {
    let saved: string | null = null; try { saved = localStorage.getItem(SKEY); } catch { /* storage blocked */ } this.speed = +(saved ?? WALK_SPEED) || WALK_SPEED;
    document.getElementById('classbtn')!.onclick = () => this.toggle(true);
    this.root.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); if (this.editing || this.pending) { this.editing = null; this.pending = null; this.render(); } else this.toggle(false); } });
  }
  toggle(on: boolean) { this.open = on; this.root.hidden = !on; if (!on) this.sheet.set('half'); document.body.classList.toggle('classing', on); this.host.toggled(on); if (on) { this.render(); (this.root.querySelector('h2') as HTMLElement | null)?.focus(); } else document.getElementById('classbtn')?.focus(); }
  private place(e: ClassEntry) { return e.mode === 'online' ? { place: null, confidence: 'unknown' as const, how: 'none' as const, message: 'Online class: no campus room, so no walking route.' } : this.host.locate(e.room, this.host.buildings.find((b) => b.id === e.building) ?? null); }
  render() { this.draw(); this.sheet.attach(this.editing ? 'full' : this.sheet.state); }
  private draw() {
    const r = this.root; r.replaceChildren();
    const head = el('header'), h = el('h2', '', 'Find My Class'); h.id = 'classes-h'; h.tabIndex = -1; const x = btn('Close', 'close', 'Close Find My Class'); x.onclick = () => this.toggle(false); head.append(h, x); r.append(head);
    if (this.editing) { r.append(this.form(this.editing === 'new' ? null : this.editing)); return; }
    if (this.pending) { r.append(this.preview(this.pending)); return; }
    const tabs = el('div', 'tabs'); tabs.setAttribute('role', 'group'); tabs.setAttribute('aria-label', 'Show');
    for (const [k, t] of [['today', 'Today'], ['week', 'Week']] as const) { const b = btn(t); b.setAttribute('aria-pressed', String(this.view === k)); b.onclick = () => { this.view = k; this.render(); }; tabs.append(b); }
    const add = btn('Add class', 'primary'); add.onclick = () => { this.editing = 'new'; this.render(); }; tabs.append(add); r.append(tabs);
    // what is on now and what is next, on the campus clock (Pacific time), with a one-tap way to find it
    const now = this.now(), zn = zoneNote(now); if (zn) r.append(el('p', 'zone', zn));
    for (const c of currentClasses(this.sched, now)) { const n = el('div', 'next now'); n.style.setProperty('--c', `var(--course-${courseColor(c.entry.course)})`); n.append(el('span', '', 'Now: '), el('strong', '', c.entry.course), ` · ${c.left} min left${c.entry.mode === 'online' ? ' · online' : ''}`); r.append(n); }
    const nx = nextClass(this.sched, now);
    if (nx && !(nx.inMinutes <= 0 && currentClasses(this.sched, now).some((c) => c.entry === nx.entry))) { const n = el('div', 'next'), loc = this.place(nx.entry); n.append(el('span', '', 'Next: '), el('strong', '', nx.entry.course), ` ${whenText(nx)}${loc.place ? ` · ${loc.place.name}` : ''}`); if (loc.place) { const s = btn('Show', 'small', `Show ${nx.entry.course} on the map`); s.onclick = () => this.host.show(loc.place!); n.append(' ', s); } r.append(n); }
    const list = el('div', 'list');
    if (!this.sched.items.length) list.append(el('p', 'empty', 'Add your classes to find each room’s building, see routes between them and check passing periods.'));
    else if (this.view === 'today') { const d = campusTime(this.now()).day, items = this.sched.day(d); list.append(el('h3', '', `Today, ${DAY_NAMES[d]}`)); if (items.length) this.dayList(list, items); else { const next = [1, 2, 3, 4, 5, 6, 7].map((k) => (d + k) % 7).find((k) => this.sched.day(k).length); list.append(el('p', 'empty', next === undefined ? 'No classes today.' : `No classes today. Next: ${DAY_NAMES[next]}.`)); } }
    else { list.append(this.grid()); const td = campusTime(this.now()).day; for (const w of this.sched.week()) { const hd = el('h3', w.d === td ? 'today' : '', w.name); if (w.d === td) hd.append(el('span', 'badge', 'Today')); list.append(hd); this.dayList(list, w.items); } }
    r.append(list);
    const foot = el('div', 'foot'), lab = el('label', '', 'Walking speed '), sel = el('select'); for (const [t, v] of SPEEDS) { const o = el('option', '', t); o.value = String(v); o.selected = Math.abs(v - this.speed) < 0.01; sel.append(o); }
    sel.onchange = () => { this.speed = +sel.value; try { localStorage.setItem(SKEY, sel.value); } catch { /* kept for this visit */ } this.render(); }; lab.append(sel);
    // move a schedule between browsers as a file; nothing is uploaded
    const files = el('div', 'acts'), ex = btn('Save to file', 'small'), im = btn('Load from file', 'small'), pick = el('input'); pick.type = 'file'; pick.accept = '.json,.ics,application/json,text/calendar'; pick.hidden = true;
    ex.disabled = !this.sched.items.length; ex.onclick = () => { const a = el('a'), url = URL.createObjectURL(new Blob([this.sched.exportText()], { type: 'application/json' })); a.href = url; a.download = 'de-anza-schedule.json'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); this.say('Schedule saved to a file.'); };
    im.onclick = () => pick.click(); pick.onchange = async () => { const f = pick.files?.[0]; if (!f) return; pick.value = ''; const text = await f.text().catch(() => ''); if (/\.ics$/i.test(f.name) || /^\s*BEGIN:VCALENDAR/i.test(text)) { try { const read = readIcs(text); this.pending = { read, keep: read.classes.map((c) => !this.sched.duplicateOf(c)) }; this.render(); } catch (x) { this.say((x as Error).message); } return; } try { const msg = importSummary(this.sched.importText(text)); this.render(); this.say(msg); } catch (x) { this.say((x as Error).message); } };
    const ic = btn('Calendar file (.ics)', 'small', 'Save as a calendar file (.ics)'); ic.disabled = !this.sched.items.length; ic.onclick = () => { const a = el('a'), url = URL.createObjectURL(new Blob([writeIcs(this.sched.items, this.now())], { type: 'text/calendar' })); a.href = url; a.download = 'de-anza-classes.ics'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); this.say('Calendar file saved. Weekly classes are in campus time (Pacific).'); };
    files.append(ex, ic, im, pick); foot.append(files);
    foot.append(lab, el('p', 'fine', 'Times are campus time (Pacific). Saved only in this browser; nothing is uploaded. Walking times are estimates from mapped path length and the speed above, not measured times, and end at the building entrance.')); r.append(foot);
  }
  /** Week at a glance: one column per day (Monday to Friday, and weekend days that have classes), course colours, overlaps side
   *  by side, today marked and, on today, a line at the current campus time. Hidden from screen readers: the day lists say the same. */
  private grid() {
    const c = campusTime(this.now()), days = [1, 2, 3, 4, 5, 6, 0].filter((d) => (d >= 1 && d <= 5) || this.sched.day(d).length), all = this.sched.items, span = (e: ClassEntry) => [minutes(e.start), e.end ? minutes(e.end) : minutes(e.start) + 50] as const;
    const t0 = Math.min(8 * 60, ...all.map((e) => Math.floor(span(e)[0] / 60) * 60)), t1 = Math.max(17 * 60, ...all.map((e) => Math.ceil(span(e)[1] / 60) * 60)), H = 26, px = (m: number) => ((m - t0) / 60) * H;
    const g = el('div', 'week'); g.setAttribute('aria-hidden', 'true'); g.style.setProperty('--cols', String(days.length)); g.style.setProperty('--h', `${px(t1)}px`);
    const hours = el('div', 'hours'); for (let t = t0; t <= t1; t += 120) { const x = el('span', '', clock12(`${String(t / 60).padStart(2, '0')}:00`).replace(':00', '')); x.style.top = `${px(t)}px`; hours.append(x); } g.append(el('span', 'corner'), ...days.map((d) => el('span', `dh${d === c.day ? ' today' : ''}`, DAY_SHORT[d])), hours);
    for (const d of days) {
      const col = el('div', `col${d === c.day ? ' today' : ''}`), items = this.sched.day(d), lanes: number[] = [], lane = items.map((e) => { const [a] = span(e); let k = lanes.findIndex((end) => end <= a); if (k < 0) k = lanes.push(0) - 1; lanes[k] = span(e)[1]; return k; });
      items.forEach((e, i) => { const [a, b] = span(e), blk = el('div', `blk${e.end ? '' : ' open'}`); blk.style.cssText = `top:${px(a)}px;height:${Math.max(14, px(b) - px(a) - 1)}px;left:${(lane[i] / lanes.length) * 100}%;width:${100 / lanes.length}%`; blk.style.setProperty('--c', `var(--course-${courseColor(e.course)})`); blk.append(el('b', '', e.course), el('small', '', clock12(e.start))); col.append(blk); });
      if (d === c.day && c.min >= t0 && c.min <= t1) { const now = el('i', 'nowline'); now.style.top = `${px(c.min)}px`; col.append(now); }
      g.append(col);
    }
    return g;
  }
  /** What a calendar file would add, before anything changes: each class with its days, times, place and term, already-saved
   *  classes unticked, overlaps named, and every skipped event with its reason. Nothing is stored until "Add". */
  private preview(pd: { read: IcsRead; keep: boolean[] }) {
    const { read, keep } = pd, v = el('div', 'icsprev'), cls = read.classes, n = keep.filter(Boolean).length;
    v.append(el('h3', '', `From your calendar: ${cls.length} ${cls.length === 1 ? 'class' : 'classes'}`), el('p', 'fine', `${read.events} ${read.events === 1 ? 'event' : 'events'} read in this browser; nothing is uploaded. Times are converted to campus time (Pacific).`));
    const ul = el('ul', 'icslist');
    cls.forEach((c, i) => {
      const li = el('li'), lab = el('label', 'check'), box = el('input'), dup = this.sched.duplicateOf(c); box.type = 'checkbox'; box.checked = keep[i]; box.disabled = !!dup; box.onchange = () => { keep[i] = box.checked; this.render(); };
      const when = `${c.days.map((d) => DAY_SHORT[d]).join(' ')} · ${clock12(c.start)}${c.end ? `–${clock12(c.end)}` : ''}`, term = termText({ ...c, id: '' }).replace(/([A-Z][a-z]{2}) (\d)/g, '$1\u00a0$2'), where = c.mode === 'online' ? 'Online' : c.room || 'No room';
      lab.append(box, el('strong', '', c.course)); li.append(lab, el('span', 'when', `${when} · ${where}${c.mode === 'hybrid' ? ' · Hybrid' : ''}${term ? ` · ${term}` : ''}${c.except?.length ? ` · ${c.except.length} ${c.except.length === 1 ? 'date' : 'dates'} without class` : ''}`));
      if (dup) li.append(el('span', 'conf warn', 'Already in your schedule'));
      const clash = [...this.sched.items, ...cls.filter((o, k) => k !== i && keep[k])].filter((o) => o !== c && overlaps(c, o)); if (clash.length && keep[i]) li.append(el('span', 'conf bad', `Overlaps ${clash.slice(0, 2).map((o) => o.course).join(', ')}${clash.length > 2 ? '…' : ''}`));
      ul.append(li);
    });
    if (cls.length) v.append(ul); else v.append(el('p', 'empty', 'No weekly classes were found in this file.'));
    if (read.skipped.length) { const d = el('details', 'skipped'), sl = el('ul'); d.open = read.skipped.length <= 3; d.append(el('summary', '', `${read.skipped.length} ${read.skipped.length === 1 ? 'event is' : 'events are'} not imported`)); for (const k of read.skipped) sl.append(el('li', '', `${k.title}: ${k.reason}.`)); d.append(sl); v.append(d); }
    const acts = el('div', 'acts'), go = btn(n ? `Add ${n} ${n === 1 ? 'class' : 'classes'}` : 'Nothing to add', 'primary'), no = btn('Cancel'); go.disabled = !n; acts.append(go, no); v.append(acts);
    go.onclick = () => { try { const res = this.sched.addMany(cls.filter((_, i) => keep[i])); this.pending = null; this.view = 'week'; this.render(); this.say(importSummary(res)); } catch (x) { this.say((x as Error).message); } };
    no.onclick = () => { this.pending = null; this.render(); this.say('Calendar import cancelled. Nothing was changed.'); };
    return v;
  }
  private dayList(list: HTMLElement, items: ClassEntry[]) {
    const ls = legs(items);
    items.forEach((e, i) => {
      list.append(this.row(e));
      const l = ls[i]; if (!l) return; const a = this.place(l.from).place, b = this.place(l.to).place, leg = el('div', 'leg');
      if (l.from.mode === 'online' || l.to.mode === 'online') { leg.append(el('span', '', `No walk: ${l.from.mode === 'online' ? l.from.course : l.to.course} is online.${l.gap === null ? '' : l.gap < 0 ? ` These classes overlap by ${-l.gap} min.` : ` ${l.gap} min between classes.`}`)); if (l.gap !== null && l.gap < 0) leg.append(' ', el('strong', 'fit late', 'Times overlap')); list.append(leg); return; }
      if (!a || !b) { leg.textContent = 'Walk time unknown: one of these rooms is not on the map.'; list.append(leg); return; }
      const m = a === b ? 0 : this.host.measure(a, b), w = m === null ? null : m === 0 ? 0 : walkMinutes(m, this.speed), f = fit(l.gap, w);
      const txt = m === null ? 'No mapped route between these buildings.' : m === 0 ? 'Same building.' : `About ${w} min walk (${Math.round(m)} m), estimated.`;
      const gap = l.gap === null ? ' Add an end time to check the break.' : l.gap < 0 ? ` These classes overlap by ${-l.gap} min.` : ` ${l.gap} min between classes.`; leg.append(el('span', '', txt + gap));
      if (f === 'tight' || f === 'late' || f === 'overlap') { const t = el('strong', `fit ${f === 'tight' ? 'tight' : 'late'}`, f === 'overlap' ? 'Times overlap' : f === 'late' ? 'Walk is longer than the break' : 'Short passing period'); leg.append(' ', t); }
      if (m) { const go = btn('Route', 'small', `Route from ${l.from.course} to ${l.to.course}`); go.onclick = () => { const res = this.host.route(a, b); if (typeof res === 'string') this.say(res); }; leg.append(' ', go); }
      list.append(leg);
    });
  }
  private row(e: ClassEntry) {
    const loc = this.place(e), row = el('article', 'cls'), [chip, tone] = e.mode === 'online' ? (['Online', 'ok'] as const) : CONF[loc.confidence]; row.style.setProperty('--c', `var(--course-${courseColor(e.course)})`);
    const t = el('div', 'top'); t.append(el('strong', '', e.course), el('span', 'when', `${e.days.map((d) => DAY_SHORT[d]).join(' ')} · ${clock12(e.start)}${e.end ? `–${clock12(e.end)}` : ''}`)); row.append(t);
    const w = el('div', 'where'); w.append(el('span', '', e.mode === 'online' ? 'Online' : `${e.room || 'No room'}${loc.place ? ` · ${loc.place.name}` : ''}`), el('span', `conf ${tone}`, chip)); if (e.mode === 'hybrid') w.append(el('span', 'conf mode', MODES.hybrid)); row.append(w);
    const term = termText(e); if (term) row.append(el('p', 'term', `Term: ${term}`));
    const note = el('p', 'fine', loc.message); row.append(note); if (e.notes) row.append(el('p', 'notes', e.notes));
    const acts = el('div', 'acts');
    if (loc.place) { const s = btn('Show', '', `Show ${e.course} on the map`); s.onclick = () => this.host.show(loc.place!); acts.append(s); const walk = this.host.walk; if (walk) { const wk = btn('Walk there', '', `Preview ${e.course} on foot`); wk.onclick = () => { this.toggle(false); walk(loc.place!); }; acts.append(wk); } }
    const ed = btn('Edit', '', `Edit ${e.course}`); ed.onclick = () => { this.editing = e; this.render(); };
    const del = btn('Delete', 'quiet', `Delete ${e.course}`); del.onclick = () => { if (del.dataset.sure) { this.sched.remove(e.id); this.render(); this.say(`${e.course} deleted.`); } else { del.dataset.sure = '1'; del.textContent = 'Confirm delete'; del.setAttribute('aria-label', `Confirm delete ${e.course}`); } };
    acts.append(ed, del); row.append(acts); return row;
  }
  private form(e: ClassEntry | null) {
    const f = el('form', 'cform'); f.noValidate = true; const field = (label: string, input: HTMLElement) => { const l = el('label', '', label); l.append(input); f.append(l); return input; };
    const course = field('Course', Object.assign(el('input'), { name: 'course', value: e?.course ?? '', placeholder: 'PHYS 4B', autocomplete: 'off', required: true })) as HTMLInputElement;
    const msel = el('select'); msel.name = 'mode'; for (const [v, t] of [['', 'In person'], ['hybrid', 'Hybrid'], ['online', 'Online']] as const) { const o = el('option', '', t); o.value = v; o.selected = (e?.mode ?? '') === v; msel.append(o); } field('Meets', msel);
    const room = field('Room', Object.assign(el('input'), { name: 'room', value: e?.room ?? '', placeholder: 'S35', autocomplete: 'off' })) as HTMLInputElement;
    const bsel = el('select'); bsel.name = 'building'; const o0 = el('option', '', 'Work it out from the room code'); o0.value = ''; bsel.append(o0);
    for (const p of [...this.host.buildings].sort((a, b) => a.name.localeCompare(b.name))) { const o = el('option', '', p.b?.ref && !p.name.includes(p.b.ref) ? `${p.name} (${p.b.ref})` : p.name); o.value = p.id; o.selected = p.id === e?.building; bsel.append(o); }
    field('Building', bsel); const hint = el('p', 'fine'); hint.setAttribute('aria-live', 'polite'); f.append(hint);
    const upd = () => { const on = msel.value === 'online'; room.closest('label')!.hidden = bsel.closest('label')!.hidden = on; if (on) { hint.textContent = 'Online: no room or building needed, and no walking route.'; hint.dataset.conf = 'room'; return; } const l = this.host.locate(room.value, this.host.buildings.find((b) => b.id === bsel.value) ?? null); hint.textContent = l.message; hint.dataset.conf = l.confidence; }; room.oninput = upd; bsel.onchange = upd; msel.onchange = upd; upd();
    const days = el('fieldset', 'days'); days.append(el('legend', '', 'Days')); const boxes = DAY_SHORT.map((d, i) => { const l = el('label', 'check'), c = el('input'); c.type = 'checkbox'; c.value = String(i); c.checked = !!e?.days.includes(i); l.append(c, ` ${d}`); l.title = DAY_NAMES[i]; days.append(l); return c; }); f.append(days);
    const times = el('div', 'times'); f.append(times); const tf = (label: string, v: string) => { const l = el('label', '', label), i = el('input'); i.type = 'time'; i.value = v; l.append(i); times.append(l); return i; };
    const start = tf('Starts', e?.start ?? ''), end = tf('Ends (optional)', e?.end ?? ''), over = el('p', 'fine over'); over.setAttribute('aria-live', 'polite'); f.append(over);
    const ov = () => { over.textContent = overnightHint(start.value, end.value) ?? ''; }; start.oninput = end.oninput = ov; ov();
    const term = el('fieldset', 'term'); term.append(el('legend', '', 'Term dates (optional)')); f.append(term); const df = (label: string, v: string) => { const l = el('label', '', label), i = el('input'); i.type = 'date'; i.value = v; l.append(i); term.append(l); return i; };
    const from = df('First day', e?.from ?? ''), until = df('Last day', e?.until ?? '');
    const notes = field('Notes (optional)', Object.assign(el('input'), { name: 'notes', value: e?.notes ?? '', maxLength: 200, autocomplete: 'off' })) as HTMLInputElement;
    const err = el('p', 'err'); err.setAttribute('role', 'alert'); f.append(err);
    const acts = el('div', 'acts'), save = btn(e ? 'Save changes' : 'Add class', 'primary'), cancel = btn('Cancel'); save.type = 'submit'; acts.append(save, cancel); f.append(acts);
    cancel.onclick = () => { this.editing = null; this.render(); };
    f.onsubmit = (ev) => { ev.preventDefault(); try { const c = this.sched.put({ id: e?.id, course: course.value, room: room.value, building: bsel.value || undefined, days: boxes.filter((b) => b.checked).map((b) => +b.value), start: start.value, end: end.value || undefined, notes: notes.value, mode: (msel.value || undefined) as ClassMode | undefined, from: from.value || undefined, until: until.value || undefined, ...(msel.value === 'online' ? { room: '', building: undefined } : {}) }); this.editing = null; if (!c.days.includes(campusTime(this.now()).day)) this.view = 'week'; this.render(); this.say(`${c.course} saved.`); } catch (x) { err.textContent = (x as Error).message; } };
    queueMicrotask(() => course.focus()); return f;
  }
  /** short status for screen readers and sighted users */
  private say(t: string) { let s = this.root.querySelector<HTMLElement>('.status'); if (!s) { s = el('p', 'status'); s.setAttribute('role', 'status'); this.root.append(s); } s.textContent = t; }
}

/** "2 classes added. 1 already in your schedule. 1 could not be read (Class 3: Enter a start time.)." */
export function importSummary(r: ImportResult): string {
  const n = (k: number, one: string, many = one + 'es') => `${k} ${k === 1 ? one : many}`, parts = [`${n(r.added, 'class')} added.`];
  if (r.duplicates) parts.push(`${n(r.duplicates, 'class was', 'classes were')} already in your schedule.`);
  if (r.invalid) parts.push(`${n(r.invalid, 'entry', 'entries')} could not be read${r.problems.length ? ` (${r.problems.join(' ')})` : ''}.`);
  if (r.added && !r.saved) parts.push('This browser could not store them, so they last only until you close this page.');
  return parts.join(' ');
}
