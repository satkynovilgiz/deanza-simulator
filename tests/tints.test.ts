import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { STUCCO_TINT, stuccoTint } from '../src/world/buildings';
import { parseManifest } from '../src/world/data';

const m = parseManifest(JSON.parse(readFileSync('public/world/campus.json', 'utf8')));
describe('stucco tints', () => {
  it('stay close to white: no channel is more than 9% below white', () => {
    for (const c of STUCCO_TINT) for (const sh of [16, 8, 0]) expect((c >> sh) & 255).toBeGreaterThanOrEqual(0xe9);
  });
  it('are stable per building and varied across the campus', () => {
    const ids = m.buildings.map((b) => b.id); expect(ids.map(stuccoTint)).toEqual(ids.map(stuccoTint));
    const used = new Set(ids.map(stuccoTint)); expect(used.size).toBe(STUCCO_TINT.length);
    const share = Math.max(...[...used].map((c) => ids.filter((i) => stuccoTint(i) === c).length)) / ids.length; expect(share).toBeLessThan(0.4);
  });
});
