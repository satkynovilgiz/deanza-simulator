import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Navigator } from '../src/nav';
import { parseManifest } from '../src/world/data';
import { STOPS, TourState } from '../src/ui/tour';

const nav = new Navigator(parseManifest(JSON.parse(readFileSync('public/world/campus.json', 'utf8'))));

describe('campus tour', () => {
  it('follows the suggested order and starts and ends on the whole campus', () => {
    expect(STOPS.map((s) => s.title)).toEqual(['De Anza College', 'Main Quad', 'Campus Center', 'Library', 'Fountain', 'Fujitsu Planetarium', 'Science Center', 'Visual & Performing Arts Center', 'Kirsch Center', 'Athletics', 'De Anza College']);
  });
  it('every building stop names a real mapped building, every stop names its source', () => {
    for (const s of STOPS) { expect(s.source.length).toBeGreaterThan(5); expect(!!s.find !== !!s.pose).toBe(true); if (s.find) expect(nav.search(s.find)[0]?.place.b, s.find).toBeTruthy(); if (s.walk) expect(nav.search(s.walk)[0]?.place.b).toBeTruthy(); }
  });
  it('does nothing until started', () => { const t = new TourState(STOPS.length); expect(t.on).toBe(false); expect(t.tick(100)).toBeNull(); });
  it('waits at a stop only after the camera arrives, then moves on', () => {
    const t = new TourState(3, 8); expect(t.start()).toEqual({ t: 'go', i: 0 }); expect(t.tick(20)).toBeNull(); // still flying
    t.arrive(); expect(t.tick(7.9)).toBeNull(); expect(t.tick(0.2)).toEqual({ t: 'go', i: 1 });
  });
  it('pauses on request or when the user moves the map, and resumes with a fresh wait', () => {
    const t = new TourState(3, 8); t.start(); t.arrive(); t.tick(6); t.pause(); expect(t.tick(60)).toBeNull(); t.pause(false); expect(t.tick(7)).toBeNull(); expect(t.tick(1.1)).toEqual({ t: 'go', i: 1 });
  });
  it('previous, next, finish and exit', () => {
    const t = new TourState(3); t.start(); expect(t.prev()).toEqual({ t: 'go', i: 0 }); t.next(); t.next(); expect(t.i).toBe(2);
    t.arrive(); expect(t.tick(100)).toBeNull(); // the last stop waits for the user
    expect(t.next()).toEqual({ t: 'end' }); expect(t.on).toBe(false); t.start(); expect(t.stop()).toEqual({ t: 'end' }); expect(t.tick(100)).toBeNull();
  });
});
