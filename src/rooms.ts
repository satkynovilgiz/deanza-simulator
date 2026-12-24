import type { Navigator, Place } from './nav';
import type { P2 } from './world/data';

/**
 * Campus rooms. A record exists only when a public source places the room; none does yet, so `ROOMS` is empty and every class
 * is routed to its building's entrance. Nothing here invents a floor plan, an indoor position or an accessible route.
 */
export interface RoomRecord {
  /** OSM id of the building, as in campus.json */ building: string;
  /** room code as the college writes it, e.g. "S35" */ room: string;
  floor?: number;
  /** a documented entrance for this room, campus metres [east, north] */ entrance?: P2;
  /** only with a published floor plan */ indoor?: P2;
  source: string; /** ISO date the source was checked */ checked: string;
  confidence: 'verified' | 'reported';
}
export const ROOMS: RoomRecord[] = [];

/**
 * How sure the map is about where a class is:
 * - `room`: a room record places it (none yet).
 * - `building`: the building is known (chosen by the student, or read from the code) but the room inside it is not.
 * - `unknown`: neither; nothing is shown on the map.
 */
export type Confidence = 'room' | 'building' | 'unknown';
export interface Located { place: Place | null; confidence: Confidence; how: 'record' | 'chosen' | 'code' | 'none'; message: string; record?: RoomRecord }

const norm = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');

/** What a student typed, read as a building, a room, or plain text. Accepts the ways a room is commonly written: S35, S-35, S 35,
 *  "Room S35", "Rm. S35", a course subject in front ("PHYS S35"), and "Building S3" / "Bldg S3" for a building. */
export interface ParsedQuery { kind: 'room' | 'building' | 'text'; code: string; subject?: string; said?: 'room' | 'building' }
export function parseQuery(q: string, isBuilding: (code: string) => boolean = () => false): ParsedQuery {
  let t = q.toUpperCase().replace(/[\u2010-\u2015]/g, '-').replace(/\s+/g, ' ').trim(), said: ParsedQuery['said'], subject: string | undefined;
  const word = /^(?:CLASS\s*ROOM|ROOM|RM\.?)\s*#?\s*/.exec(t), bw = /^(?:BUILDING|BLDG\.?)\s*/.exec(t);
  if (word && /\d/.test(t.slice(word[0].length))) { said = 'room'; t = t.slice(word[0].length); } else if (bw && t.length > bw[0].length) { said = 'building'; t = t.slice(bw[0].length); }
  // a course subject before a room code: PHYS S35, MATH ATC 120. Kept only when the first word is not itself a building code (L, PE, ATC...)
  const sub = /^([A-Z]{2,5}) ([A-Z]{1,4}[ -]?\d{1,3}[A-Z]?)$/.exec(t); if (!said && sub && !isBuilding(norm(sub[1]))) { subject = sub[1]; t = sub[2]; said = 'room'; }
  const code = norm(t), looks = /^[A-Z]{1,4}\d{0,2}[A-Z]?\d{1,3}[A-Z]?$/.test(code) && /\d/.test(code);
  if (said === 'building') return { kind: 'building', code, said };
  return { kind: looks || said === 'room' ? 'room' : 'text', code: looks || said ? code : q.trim(), subject, said };
}

/**
 * Reads the building from a room code. Pattern used: a building code ending in a digit is followed by a one-digit room number
 * (S35 → S3, room 5; L74 → L7, room 4); a letters-only code is followed by two or three digits (ATC120 → ATC). This is the pattern of the
 * examples in the brief and of the codes on the campus map, not an official rule, so the result is only ever "building likely".
 * Codes that fit neither (S999) are left to `buildingFromPrefix`.
 */
export function buildingFromCode(nav: Navigator, code: string): { place: Place; ref: string; room: string } | null {
  const k = norm(code); if (!k) return null;
  for (let c = k.length - 1; c >= 1; c--) {
    const pre = k.slice(0, c), rest = k.slice(c); if (!/^\d/.test(rest)) continue;
    const fits = /\d$/.test(pre) ? /^\d[A-Z]?$/.test(rest) : /^\d{2,3}[A-Z]?$/.test(rest); if (!fits) continue;
    const place = nav.places.find((p) => p.b && (norm(p.b.ref ?? '') === pre || norm(p.name) === pre)); if (place) return { place, ref: pre, room: rest };
  }
  return null;
}

/** The looser reading search uses (`Navigator.search`), for codes the usual pattern does not fit: the longest building code at the
 *  start, followed by digits (S999 → S9). Shared so that search and Find My Class always give the same answer. */
export function buildingFromPrefix(nav: Navigator, code: string): { place: Place; ref: string; room: string } | null {
  const k = norm(code).toLowerCase();
  for (let c = k.length - 1; c >= 1; c--) {
    const pre = k.slice(0, c); if (!/\d|[a-z]{2}/.test(pre)) break; if (!/^\d/.test(k.slice(c))) continue;
    const place = nav.places.find((p) => p.b && p.keys.includes(pre)); if (place) return { place, ref: pre.toUpperCase(), room: k.slice(c).toUpperCase() };
  }
  return null;
}

/** where to send a student for `code`, optionally in a building they chose */
export function locate(nav: Navigator, code: string, chosen?: Place | null, rooms: RoomRecord[] = ROOMS): Located {
  const k = parseQuery(code, (c) => nav.places.some((p) => p.keys.includes(c.toLowerCase()))).code.toUpperCase().replace(/[^A-Z0-9]/g, ''), rec = rooms.find((r) => norm(r.room) === k);
  if (rec) { const place = nav.places.find((p) => p.id === rec.building) ?? null; if (place) return { place, confidence: 'room', how: 'record', record: rec, message: `Room ${k} ${rec.confidence === 'verified' ? 'is placed from' : 'is reported by'} ${rec.source} (checked ${rec.checked}).` }; }
  const guess = k ? buildingFromCode(nav, k) : null, loose = k && !guess ? buildingFromPrefix(nav, k) : null;
  if (chosen) {
    const clash = guess && guess.place !== chosen ? ` The code looks like ${guess.ref}; check your schedule.` : '';
    return { place: chosen, confidence: 'building', how: 'chosen', message: `You chose ${chosen.name}. Where room ${k || '(none)'} is inside it is not verified, so directions end at the building's ${nav.verified(chosen) ? 'documented entrance' : 'nearest mapped approach'}.${clash}` };
  }
  if (guess) return { place: guess.place, confidence: 'building', how: 'code', message: `${k} is probably room ${guess.room} of ${guess.place.name === guess.ref ? guess.ref : `${guess.ref} (${guess.place.name})`}: room codes start with the building code. The room's position inside is not verified, so directions end at the building's ${nav.verified(guess.place) ? 'documented entrance' : 'nearest mapped approach'}.` };
  if (loose) return { place: loose.place, confidence: 'building', how: 'code', message: `${k} does not follow the usual room-code pattern, but it starts with ${loose.ref}, so it is probably in ${loose.place.name === loose.ref ? loose.ref : `${loose.ref} (${loose.place.name})`}. Neither the building nor the room is verified: check the code on your schedule. Directions end at the building's ${nav.verified(loose.place) ? 'documented entrance' : 'nearest mapped approach'}.` };
  return { place: null, confidence: 'unknown', how: 'none', message: k ? `Room ${k} could not be matched to a mapped building. Choose the building yourself, or check the code on your schedule.` : 'No room entered. Choose a building to see it on the map.' };
}
