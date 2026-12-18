import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PBR, PBR_FILES, type PbrDef } from '../src/world/pbr';
import { FILES } from '../src/world/materials';

describe('material catalogue', () => {
  const all = Object.entries(PBR as Record<string, PbrDef>);
  it('every texture it names exists and is loaded at start-up', () => { for (const f of PBR_FILES) { expect(existsSync(`public/tex/${f}.webp`), f).toBe(true); expect(FILES).toContain(f); } });
  it('uses real-world repeat sizes between 10 cm and 10 m', () => { for (const [k, d] of all) { expect(d.size, k).toBeGreaterThanOrEqual(0.1); expect(d.size, k).toBeLessThanOrEqual(10); } });
  it('keeps masonry, plaster and paving matt: no mirror-like concrete or plastic stucco', () => {
    for (const k of ['stucco', 'paintedConcrete', 'weatheredConcrete', 'pavement', 'asphalt', 'brick', 'stone', 'grass', 'mulch'] as const) { expect(PBR[k].roughness, k).toBeGreaterThanOrEqual(0.85); expect(PBR[k].metalness, k).toBe(0); }
  });
  it('only metals are metallic, and macro variation stays subtle', () => { for (const [k, d] of all) { if (d.metalness > 0) expect(k).toMatch(/aluminium|Metal/); expect(d.macro ?? 0, k).toBeLessThanOrEqual(0.15); } });
});
