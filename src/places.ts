import type { Navigator, Place } from './nav';
import { centroid, type Building, type Manifest, type P2 } from './world/data';

export const KINDS = { service: 'Student services', study: 'Library and media', class: 'Classrooms', arts: 'Arts and culture', sport: 'Athletics', parking: 'Parking', other: 'Campus building' } as const;
export type Kind = keyof typeof KINDS;
/** Categories offered before typing. Order is the order shown. */
export const BROWSE: { kind: Kind; label: string }[] = [{ kind: 'service', label: 'Services' }, { kind: 'study', label: 'Library' }, { kind: 'arts', label: 'Arts' }, { kind: 'sport', label: 'Athletics' }, { kind: 'parking', label: 'Parking' }];

/** What the college's own campus map (revision 05/25) prints on or beside each building. Nothing here is inferred. */
const MAP: Record<string, string[]> = {
  'Registration & Student Services Building': ['Admissions & Records', 'Bookstore'], 'Baldwin Winery Building': ['Financial Aid', 'Part-time faculty offices'], 'Campus Center': ['Police Services', 'Health Services', 'ATM', 'Restrooms', 'Elevator'],
  'Administration Building': ['ADM classrooms', 'Restrooms'], Library: ['Pride Center', 'Restrooms', 'Elevator'], 'Learning Center West': ['Community Education', 'Elevator'], 'Visual & Performing Arts Center': ['Euphrat Museum of Art'],
  'California History Center (Trianon)': ['California History Center'], 'Media & Learning Center': ['Restrooms'], 'Advanced Technology Center': ['Division office', 'Restrooms', 'Elevator'], 'Seminar Building': ['Village Center', 'Restrooms'],
};
const VILLAGE = new Set(['L2', 'L7']);
/** buildings whose look was simplified from aerial photos rather than a close reference */
const AERIAL = new Set(['Media & Learning Center', 'Planetarium', 'Visual & Performing Arts Center', 'Grounds & Custodial Warehouse']);
export const SOURCE = 'De Anza College campus map, May 2025';
/** services the campus map prints beside a building */
export const servicesOf = (b: Pick<Building, 'name' | 'ref'>) => [...(MAP[b.name] ?? []), ...(VILLAGE.has(b.ref) ? ['Village Center'] : [])];
/** things people search for that the campus map does not place: answered honestly instead of guessed */
const UNPLACED: [RegExp, string][] = [
  [/^(isp|international(students?)?(programs?|office)?)$/, 'International Student Programs'], [/^counsel+ing/, 'Counseling'], [/^(food|dining|cafeteria|cafe|coffee|eat)/, 'Food and coffee'],
  [/^(accessible|disabled|ada|handicap)(parking)?/, 'Accessible parking'], [/^(bicycle|bike)(parking|racks?)?$/, 'Bicycle parking'],
];
export function unplaced(k: string): string | null { const u = UNPLACED.find(([r]) => r.test(k)); return u ? `${u[1]}: we have not verified where this is yet, so the map does not show it. Check deanza.edu for the current location.` : null; }

export function kindOf(b: Pick<Building, 'name' | 'ref' | 'style'>): Kind {
  const n = b.name, r = b.ref;
  if (b.style === 'garage' || /Parking/.test(n)) return 'parking';
  if (/^(Library|Learning Center West|Media & Learning)/.test(n)) return 'study';
  if (/Registration|Baldwin|Campus Center|Administration|Child Development|Multicultural/.test(n)) return 'service';
  if (/Planetarium|Trianon|Performing Arts|Creative Arts/.test(n)) return 'arts';
  if (/^PE\d/.test(r) || /\bPE\d/.test(n)) return 'sport';
  if (/Warehouse|Building G\b/.test(n)) return 'other';
  return n ? 'class' : 'other';
}
export interface Info { kind: Kind; services: string[]; heightM: number; areaM2: number; heightMeasured: boolean; exterior: string }
export function infoFor(b: Building): Info {
  const o = b.outline; let a = 0; for (let i = 0, j = o.length - 1; i < o.length; j = i++) a += o[j][0] * o[i][1] - o[i][0] * o[j][1];
  const services = servicesOf(b);
  return { kind: kindOf(b), services, heightM: b.top - b.floor, areaM2: Math.abs(a) / 2, heightMeasured: b.conf.height === 'measured', exterior: b.conf.appearance === 'source-supported' ? 'Modelled from a reference photo' : AERIAL.has(b.name) ? 'Simplified from aerial photos' : 'Generic façade. Roof colour from the aerial' };
}
export const ofKind = (nav: Navigator, k: Kind): Place[] => nav.places.filter((p) => p.b && kindOf(p.b) === k).sort((a, b) => rank(a.b!) - rank(b.b!) || a.name.localeCompare(b.name, 'en', { numeric: true }));
/** 0 landmark, 1 named building, 2 building known by a code */
export const rank = (b: Building) => (b.landmark ? 0 : /^(Building |F6$|S1$|A8|PE)/.test(b.name) ? 2 : 1);
export const shortName = (b: Building) => b.name.replace(/^Building /, '').replace(/ \(.*/, '').replace('Registration & Student Services Building', 'Student Services').replace('Visual & Performing Arts Center', 'Performing Arts').replace('Learning Center West', 'Learning Center West').replace(' Parking Structure', ' Garage');

/** Places that are areas rather than buildings, placed at the centre of their mapped outline. */
export function areas(m: Manifest): { name: string; at: P2 }[] {
  const mid = (l: P2[][], f: (p: P2) => boolean) => { const c = l.map(centroid).filter(f); return c.length ? ([c.reduce((a, p) => a + p[0], 0) / c.length, c.reduce((a, p) => a + p[1], 0) / c.length] as P2) : null; };
  const out: { name: string; at: P2 | null }[] = [{ name: 'Main Quad', at: [4, -6] }, { name: 'Stadium and Track', at: mid(m.fields, (p) => Math.hypot(p[0] - 94, p[1] + 315) < 12) }, { name: 'Pools', at: mid(m.pools, () => true) }, { name: 'Tennis Courts', at: mid(m.courts, () => true) }];
  return out.filter((a): a is { name: string; at: P2 } => !!a.at);
}
