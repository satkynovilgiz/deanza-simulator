import { describe, expect, it } from 'vitest';
import { sunDirection } from '../src/geo';
import { lookAt, pacific, pacificHours, TIMES, WEATHER, WX } from '../src/world/sky';

const elev = (d: Date) => (Math.asin(sunDirection(d)[1]) * 180) / Math.PI;
describe('time of day', () => {
  it('converts Cupertino wall-clock time to UTC with daylight saving', () => {
    expect(pacific(new Date('2018-08-12T00:00:00Z'), 15.5).toISOString()).toBe('2018-08-12T22:30:00.000Z'); // PDT, UTC-7
    expect(pacific(new Date('2026-01-15T00:00:00Z'), 9).toISOString()).toBe('2026-01-15T17:00:00.000Z'); // PST, UTC-8
  });
  it('reads the current Cupertino time', () => {
    expect(pacificHours(new Date('2026-07-01T21:45:00Z'))).toBe(14.75); expect(pacificHours(new Date('2026-12-18T08:30:00Z'))).toBe(0.5);
  });
  it('puts the sun where it really is over the campus', () => {
    const noon = elev(pacific(new Date(TIMES.midday), 13.1)); expect(noon).toBeGreaterThan(64); expect(noon).toBeLessThan(70); // ~67° at solar noon in mid-August at 37.3°N
    expect(elev(pacific(new Date('2026-12-21T00:00:00Z'), 12.2))).toBeLessThan(31); // winter solstice noon ~29°
    expect(elev(pacific(new Date(TIMES.midday), 23))).toBeLessThan(-15);
  });
  it('blends the presets smoothly by sun elevation', () => {
    let prev = lookAt(-30, false).i; for (let e = -29; e <= 70; e += 1) { const i = lookAt(e, false).i; expect(Math.abs(i - prev)).toBeLessThan(0.35); prev = i; }
    expect(lookAt(68, true).i).toBeCloseTo(4.2); expect(lookAt(-30, true).stars).toBe(1); expect(lookAt(30, false).key).toBeUndefined(); expect(lookAt(-10, false).key).toBeDefined();
  });
});
describe('weather', () => {
  it('has the five simulated presets, with clear as the neutral one', () => {
    expect(Object.keys(WEATHER)).toEqual(['clear', 'partly', 'overcast', 'rain', 'fog']);
    expect(WX.clear).toEqual({ cover: 0, sun: 1, shadow: 1, grey: 0, fog: 1, wet: 0 });
    expect(WX.rain.wet).toBe(1); expect(WX.fog.fog).toBeLessThan(WX.overcast.fog); expect(WX.overcast.sun).toBeLessThan(WX.partly.sun);
  });
});
