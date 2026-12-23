import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseManifest, pointInPoly } from '../src/world/data';
import { junctions, streetGeometry } from '../src/world/streets';

const m = parseManifest(JSON.parse(readFileSync('public/world/campus.json', 'utf8')));
const flat = { at: () => 0 };
const g = streetGeometry(m, flat);

describe('streets outside the campus', () => {
  it('cover the mapped city streets, not the freeway', () => {
    expect(g.roads).toBeGreaterThan(30); expect(g.length).toBeGreaterThan(4000); expect(g.length).toBeLessThan(13000); // about 4.8 km lies inside the terrain window
  });
  it('never draw inside the campus or past the terrain window', () => {
    const w = m.window;
    for (let i = 0; i < g.pos.length; i += 6) {
      const e = (g.pos[i] + g.pos[i + 3]) / 2, n = -(g.pos[i + 2] + g.pos[i + 5]) / 2;
      expect(pointInPoly(e, n, m.campus)).toBe(false); expect(e > w.w && e < w.e && n > w.s && n < w.n).toBe(true);
    }
  });
  it('face up, sit just above the ground and keep the mapped width', () => {
    let down = 0; // y of each triangle's normal; a few fold over on cul-de-sac turns tighter than the half-width
    for (let t = 0; t < g.index.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => g.index[t + k] * 3), u = [g.pos[b] - g.pos[a], g.pos[b + 2] - g.pos[a + 2]], v = [g.pos[c] - g.pos[a], g.pos[c + 2] - g.pos[a + 2]];
      if (u[1] * v[0] - u[0] * v[1] < 0) down++;
    }
    expect(down / (g.index.length / 3)).toBeLessThan(0.005);
    for (let i = 1; i < g.pos.length; i += 3) expect(g.pos[i]).toBeCloseTo(0.07, 5);
    for (let i = 0; i < g.rd.length; i += 8) expect(Math.abs(g.rd[i]) * 2).toBeGreaterThanOrEqual(9);
  });
  it('find the Stevens Creek and Stelling intersection', () => {
    expect(junctions(m).some((j) => Math.hypot(j[0] - 398, j[1] - 288) < 12)).toBe(true);
  });
  it('mark both halves of a divided road as paired, so they never draw two centre lines', () => {
    expect(g.paired).toBeGreaterThan(200);
    // Stevens Creek Boulevard near Stelling is two one-way lines about 10 m apart: every ribbon vertex there is paired
    let near = 0, pairedNear = 0;
    for (let v = 0; v < g.pos.length / 3; v++) { const e = g.pos[v * 3], n = -g.pos[v * 3 + 2]; if (Math.hypot(e - 300, n - 285) < 30) { near++; if (g.ov[v * 4 + 1] > 0.5) pairedNear++; } }
    expect(near).toBeGreaterThan(10); expect(pairedNear / near).toBeGreaterThan(0.9);
    // a quiet residential court is never paired
    const solo = m.roads.findIndex((r) => r[0] === 'Lily Court'); if (solo >= 0) expect(m.roads[solo][1]).toBeLessThan(11);
  });
  it('draw crosswalks only where two differently named wide streets meet, and the normals they use agree in sign', () => {
    const X = junctions(m, 11); expect(X.some((j) => Math.hypot(j[0] - 398, j[1] - 288) < 15)).toBe(true); expect(X.length).toBeLessThan(junctions(m).length);
    for (const j of X) expect(junctions(m).some((k) => Math.hypot(k[0] - j[0], k[1] - j[1]) < 1)).toBe(true);
    for (let v = 0; v < g.nd.length; v += 2) { const nx = g.nd[v], ny = g.nd[v + 1]; expect(nx > 1e-6 || (Math.abs(nx) <= 1e-6 && ny >= 0)).toBe(true); }
  });
});
