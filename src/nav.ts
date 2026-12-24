import { centroid, pointInPoly, type Building, type Manifest, type P2 } from './world/data';
import { servicesOf, unplaced } from './places';
import { parseQuery, ROOMS } from './rooms';
export interface Place { id: string; name: string; sub: string; b: Building | null; at: P2; keys: string[]; slug?: string }
export type Confidence = 'room' | 'building' | 'inferred' | 'service';
export interface Hit { place: Place; note: string; conf: Confidence }
export interface Route { pts: P2[]; length: number; steps: boolean; stepFreeKnown: boolean; gap: number }
/** stable, readable identifier for share links: 'Campus Center' -> 'campus-center' */
export const slug = (s: string) => s.toLowerCase().replace(/&/g, ' and ').replace(/\(.*?\)/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export const norm = (s: string) => s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
/** Approach points checked against the references. Everything else uses the nearest mapped path. */
const APPROACH: Record<string, { at: P2; note: string }> = { 'way/221796549': { at: [-17.6, 4.5], note: 'Front steps, main quad side' }, 'way/221964540': { at: [16.5, 21.5], note: 'South-west corner, main quad side' }, 'way/221796552': { at: [14.5, -12.5], note: 'Entrance court, main quad side' } };
export class Navigator {
  places: Place[] = []; private adj: [number, number, number][][]; private comp: number[]; main = 0;
  constructor(private m: Manifest) {
    const n = m.nav.nodes; this.adj = n.map(() => []); for (const [a, b, l, f] of m.nav.edges) { this.adj[a].push([b, l, f]); this.adj[b].push([a, l, f]); }
    this.comp = n.map(() => -1); const size: number[] = []; n.forEach((_, i) => { if (this.comp[i] >= 0) return; const c = size.length, q = [i]; this.comp[i] = c; let k = 0; while (q.length) { const x = q.pop()!; k++; for (const [y] of this.adj[x]) if (this.comp[y] < 0) { this.comp[y] = c; q.push(y); } } size.push(k); }); this.main = size.indexOf(Math.max(...size));
    for (const b of m.buildings) { if (!b.name) continue; const ref = b.ref && !b.name.includes(b.ref) ? b.ref : '', name = b.name.replace(/^Building /, ''); this.places.push({ id: b.id, name, sub: APPROACH[b.id]?.note ?? (b.official && b.official !== b.name ? b.official : ref || 'Building'), b, at: centroid(b.outline), keys: [name, b.official, b.ref, ...b.aliases].filter(Boolean).map(norm) }); }
  }
  /** share-link identifier; two buildings with one name are told apart by code */
  slugOf(p: Place) { if (p.slug) return p.slug; const s = slug(p.name), twins = this.places.filter((o) => slug(o.name) === s); p.slug = twins.length > 1 && twins[0] !== p ? `${s}-${slug(p.b?.ref || p.id.split('/').pop() || '')}` : s; return p.slug; }
  bySlug(s: string): Place | null { const k = slug(s); return k ? (this.places.find((p) => this.slugOf(p) === k) ?? null) : null; }
  /** Search by name, code, service or room. Every result says how sure the map is:
   *  `room` a room record places it (none exist yet); `building` the name or code of a mapped building matched; `inferred` only the
   *  start of a room code matched a building code, so the building is likely and the room itself is not mapped; `service` an office
   *  the college campus map lists in that building. A room is never reported as existing because its prefix matches. */
  search(q: string): Hit[] {
    const pq = parseQuery(q, (c) => this.places.some((p) => p.keys.includes(c.toLowerCase()))), k = pq.kind === 'text' ? norm(q) : pq.code.toLowerCase(); if (!k) return [];
    const out: (Hit & { s: number })[] = [], code = pq.code.toUpperCase(), subj = pq.subject ? `${pq.subject} is read as a course subject. ` : '';
    const rec = pq.kind === 'room' ? ROOMS.find((r) => norm(r.room) === k) : undefined, rp = rec && this.places.find((p) => p.id === rec.building);
    if (rp && rec) out.push({ place: rp, note: `${subj}Room ${code}: ${rec.confidence === 'verified' ? 'placed from' : 'reported by'} ${rec.source}`, conf: 'room', s: 110 });
    for (const p of this.places) { let s = 0; for (const x of p.keys) s = Math.max(s, x === k ? 100 : pq.kind === 'building' ? 0 : x.startsWith(k) ? 70 - x.length * 0.2 : k.length > 2 && x.includes(k) ? 45 - x.length * 0.1 : 0); if (s && !out.some((o) => o.place === p)) out.push({ place: p, note: '', conf: 'building', s }); }
    // services printed on the college campus map: the building is confirmed, the office inside it is not mapped
    if (k.length > 2 && pq.kind === 'text') for (const p of this.places) { if (!p.b || out.some((o) => o.place === p)) continue; const sv = servicesOf(p.b).find((v) => { const n = norm(v); return n === k || n.startsWith(k) || (k.length > 3 && n.includes(k)); }); if (sv) out.push({ place: p, note: `${sv}: in this building, per the college campus map`, conf: 'service', s: norm(sv) === k ? 90 : 62 }); }
    // a room code only tells us the building when the building code itself is mapped
    const room = /^([a-z]+\d?)(\d{1,3}[a-z]?)$/.exec(k);
    if (room && pq.kind !== 'building' && !out.some((o) => o.s >= 100)) for (let c = k.length - 1; c >= 1; c--) { const pre = k.slice(0, c); if (!/\d|[a-z]{2}/.test(pre)) break; const hit = this.places.filter((p) => p.keys.includes(pre)); if (hit.length && /^\d/.test(k.slice(c))) { for (const p of hit) out.push({ place: p, note: `${subj}Room ${code} is not verified. Room codes start with the building code, so it is probably in ${p.name}; the room itself is not mapped`, conf: 'inferred', s: 60 }); break; } }
    // "Room S35" or "PHYS S35" that matched only a building outright: S35 could still be a building code, but say what was read
    if (pq.said === 'room') for (const o of out) if (o.conf === 'building' && o.s >= 100) o.note = `${subj}${code} is the code of this building; no room ${code} is mapped`;
    return out.sort((a, b) => b.s - a.s || a.place.name.localeCompare(b.place.name)).slice(0, 8).map(({ s: _s, ...h }) => h);
  }
  /** an honest answer for searches the map cannot place */
  unplaced(q: string) { return unplaced(norm(q)); }
  /** nearest point on the connected path network */
  snap(p: P2) {
    let best = { d: 1e9, e: 0, t: 0, at: p as P2 }; this.m.nav.edges.forEach(([a, b], i) => { if (this.comp[a] !== this.main) return; const A = this.m.nav.nodes[a], B = this.m.nav.nodes[b], dx = B[0] - A[0], dy = B[1] - A[1], L = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((p[0] - A[0]) * dx + (p[1] - A[1]) * dy) / L)), q: P2 = [A[0] + dx * t, A[1] + dy * t], d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d < best.d) best = { d, e: i, t, at: q }; }); return best;
  }
  approach(p: Place): P2 { const a = APPROACH[p.id]; if (a) return a.at; let best: P2 = p.at, d = 1e9; if (p.b) for (const o of p.b.outline.flatMap((v, i) => { const q = p.b!.outline[(i + 1) % p.b!.outline.length]; return [v, [(v[0] + q[0]) / 2, (v[1] + q[1]) / 2] as P2]; })) { const s = this.snap(o); if (s.d < d) { d = s.d; best = s.at; } } return best; }
  verified(p: Place) { return !!APPROACH[p.id]; }
  /** the last instruction of a route: a documented entrance by name, otherwise an honest "nearest mapped path" */
  arrival(p: Place) { const a = APPROACH[p.id]; return a ? `Arrive at ${p.name}: ${a.note.charAt(0).toLowerCase()}${a.note.slice(1)}` : `Arrive at the mapped path nearest ${p.name}. The entrance is not documented`; }
  route(from: P2, to: P2, avoidSteps = false): Route | null {
    const s = this.snap(from), g = this.snap(to), E = this.m.nav.edges, N = this.m.nav.nodes; if (s.d > 60 || g.d > 60) return null; const h = (i: number) => Math.hypot(N[i][0] - g.at[0], N[i][1] - g.at[1]);
    const dist = new Map<number, number>(), prev = new Map<number, number>(), open = new Set<number>(), done = new Set<number>(); const put = (i: number, d: number, p: number) => { if (d < (dist.get(i) ?? 1e9)) { dist.set(i, d); prev.set(i, p); open.add(i); } }; const se = E[s.e], ge = E[g.e];
    if (s.e === g.e) { const pts: P2[] = [from, s.at, g.at, to]; return { pts, length: len(pts), steps: !!(se[3] & 1), stepFreeKnown: false, gap: g.d }; } put(se[0], s.t * se[2], -1); put(se[1], (1 - s.t) * se[2], -1);
    let end = -1, endD = 1e9; while (open.size) { let c = -1, f = 1e9; for (const i of open) { const v = dist.get(i)! + h(i); if (v < f) { f = v; c = i; } } if (f >= endD) break; open.delete(c); done.add(c); const dc = dist.get(c)!; for (const [k, t] of [[ge[0], g.t * ge[2]], [ge[1], (1 - g.t) * ge[2]]]) if (c === k && dc + t < endD) { endD = dc + t; end = c; } for (const [y, l, fl] of this.adj[c]) { if (done.has(y) || (avoidSteps && fl & 1)) continue; put(y, dc + l * (fl & 2 ? 1.25 : 1), c); } }
    if (end < 0) return null; const ids: number[] = []; for (let i = end; i >= 0; i = prev.get(i)!) ids.unshift(i); let steps = false, known = true; for (let i = 1; i < ids.length; i++) { const e = this.adj[ids[i - 1]].find((x) => x[0] === ids[i])!; if (e[2] & 1) steps = true; if (!(e[2] & 4)) known = false; }
    const pts: P2[] = [from, s.at, ...ids.map((i) => N[i]), g.at, to].filter((p, i, a) => !i || Math.hypot(p[0] - a[i - 1][0], p[1] - a[i - 1][1]) > 0.05); return { pts, length: len(pts), steps, stepFreeKnown: known, gap: g.d };
  }
  /** straightens a mapped route wherever `clear` says the direct line is open pavement, such as across the main quad */
  straighten(r: Route, clear: (a: P2, b: P2) => boolean): Route {
    const d: P2[] = []; r.pts.forEach((p, i) => { if (i) { const a = r.pts[i - 1], L = Math.hypot(p[0] - a[0], p[1] - a[1]), k = Math.ceil(L / 2); for (let j = 1; j < k; j++) d.push([a[0] + ((p[0] - a[0]) * j) / k, a[1] + ((p[1] - a[1]) * j) / k]); } d.push(p); });
    const out: P2[] = [d[0]]; let i = 0; while (i < d.length - 1) { let j = Math.min(d.length - 1, i + 36); while (j > i + 1 && !clear(d[i], d[j])) j--; out.push(d[j]); i = j; }
    const pts = out.filter((p, k) => { if (!k || k === out.length - 1) return true; const a = out[k - 1], b = out[k + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / L > 0.03; }); return { ...r, pts, length: len(pts) };
  }
  buildingAt(e: number, n: number) { return this.m.buildings.find((b) => b.style !== 'canopy' && pointInPoly(e, n, b.outline)) ?? null; }
}
export const len = (p: P2[]) => p.reduce((a, q, i) => (i ? a + Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) : 0), 0);
/** progress along a route: remaining metres, distance off it, and the next real turn */
export function progress(r: Route, p: P2) {
  let best = { d: 1e9, i: 0, at: r.pts[0] }; for (let i = 0; i < r.pts.length - 1; i++) { const a = r.pts[i], b = r.pts[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)), q: P2 = [a[0] + dx * t, a[1] + dy * t], d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d < best.d - 0.01) best = { d, i, at: q }; }
  const rest: P2[] = [best.at, ...r.pts.slice(best.i + 1)]; let acc = 0, turn = 'Continue to the marker', dist = len(rest); for (let i = 1; i < rest.length - 1; i++) { acc += Math.hypot(rest[i][0] - rest[i - 1][0], rest[i][1] - rest[i - 1][1]); const a = Math.atan2(rest[i][1] - rest[i - 1][1], rest[i][0] - rest[i - 1][0]), b = Math.atan2(rest[i + 1][1] - rest[i][1], rest[i + 1][0] - rest[i][0]), k = Math.atan2(Math.sin(b - a), Math.cos(b - a)); if (Math.abs(k) > 0.6 && acc > 2) { turn = `${Math.abs(k) > 1.15 ? 'Turn' : 'Bear'} ${k > 0 ? 'left' : 'right'} in ${Math.max(1, Math.round(acc))} m`; break; } } return { off: best.d, remaining: dist, turn, rest };
}

export interface Step { text: string; metres: number; at: P2 }
const COMPASS = ['east', 'north-east', 'north', 'north-west', 'west', 'south-west', 'south', 'south-east'];
/** compass word for a direction in campus metres [east, north] */
export const compass = (de: number, dn: number) => COMPASS[(Math.round(Math.atan2(dn, de) / (Math.PI / 4)) + 8) % 8];
const roundM = (m: number) => (m < 20 ? Math.max(1, Math.round(m)) : Math.round(m / 5) * 5);
/** Turn-by-turn steps for a route: one step per real change of direction (over about 35 degrees), short wiggles merged, distances
 *  rounded (to 5 m past 20 m), and `arrive` as the last step. Turns follow the walker: left is counter-clockwise seen from above. */
export function instructions(r: { pts: P2[] }, arrive: string): Step[] {
  const segs: { a: P2; h: number; l: number }[] = []; for (let i = 1; i < r.pts.length; i++) { const a = r.pts[i - 1], b = r.pts[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l > 0.3) segs.push({ a, h: Math.atan2(b[1] - a[1], b[0] - a[0]), l }); }
  if (!segs.length) return [{ text: arrive, metres: 0, at: r.pts.at(-1) ?? [0, 0] }];
  const legs: { a: P2; h0: number; h1: number; l: number }[] = [];
  for (const g of segs) { const cur = legs.at(-1), k = cur ? Math.atan2(Math.sin(g.h - cur.h1), Math.cos(g.h - cur.h1)) : 0; if (cur && (Math.abs(k) < 0.6 || g.l < 2.5 || cur.l < 2.5)) { if (cur.l < 2.5 && g.l >= 2.5) cur.h0 = g.h; /* a short first wiggle does not set the direction */ cur.l += g.l; if (g.l >= 2.5) cur.h1 = g.h; } else legs.push({ a: g.a, h0: g.h, h1: g.h, l: g.l }); }
  const out: Step[] = legs.map((g, i) => {
    if (!i) return { text: `Head ${compass(Math.cos(g.h0), Math.sin(g.h0))} for ${roundM(g.l)} m`, metres: g.l, at: g.a };
    const k = Math.atan2(Math.sin(g.h0 - legs[i - 1].h1), Math.cos(g.h0 - legs[i - 1].h1));
    return { text: `${Math.abs(k) > 2.4 ? 'Turn around' : `${Math.abs(k) > 1.15 ? 'Turn' : 'Bear'} ${k > 0 ? 'left' : 'right'}`} and walk ${roundM(g.l)} m`, metres: g.l, at: g.a };
  });
  out.push({ text: arrive, metres: 0, at: r.pts.at(-1)! }); return out;
}
