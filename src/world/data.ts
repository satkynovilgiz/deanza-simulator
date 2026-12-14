import { DATUM, ORIGIN } from '../geo';
export type P2 = [number, number];
export type Confidence = 'measured' | 'source-supported' | 'estimated' | 'unknown';
export interface RoofModule { a: P2; b: P2; d: number; eave: number; ridge: number; par: number }
export interface Building {
  id: string; name: string; ref: string; official: string; aliases: string[]; style: 'deanza' | 'modern' | 'garage' | 'canopy' | 'trianon';
  landmark: string | null; note: string | null; floor: number; low: number; top: number; parapet?: number; shift: P2; osmHeight: string | null;
  conf: { position: Confidence; height: Confidence; appearance: Confidence; entrance: Confidence };
  modules: RoofModule[]; cores: P2[][]; coreHoles: P2[][][]; outline: P2[]; units: [number, number, number, number, number][];
  roof?: 'hip'; eave?: number; ridge?: number;
}
export interface Manifest {
  version: number; snapshot: string; origin: { lat: number; lon: number }; projection: string;
  window: { w: number; s: number; e: number; n: number }; height: { cols: number; rows: number; z0: number; scale: number };
  campus: P2[]; buildings: Building[]; trees: [number, number, number, number, number][];
  nav: { nodes: P2[]; edges: [number, number, number, number][] };
  props: [string, number, number, number | null, string][]; steps: { id: string; pts: P2[]; w: number; count: string | null }[];
  fences: [string, P2[]][]; pools: P2[][]; courts: P2[][]; fields: P2[][]; tracks: P2[][]; parking: P2[][]; roads: [string, number, P2[]][];
}
/** Throws a readable error if the generated manifest is unusable; converts elevations to world Y. */
export function parseManifest(raw: unknown): Manifest {
  const m = raw as Manifest;
  const need = (c: unknown, what: string) => { if (!c) throw new Error(`Campus data invalid: ${what}`); };
  need(m && m.version === 1, 'unsupported version');
  need(Math.abs(m.origin.lat - ORIGIN.lat) < 1e-9 && Math.abs(m.origin.lon - ORIGIN.lon) < 1e-9, 'origin mismatch with the game');
  need(m.buildings?.length > 10 && m.nav?.nodes?.length > 10 && m.trees?.length > 10, 'missing features');
  for (const b of m.buildings) {
    need(b.outline.length >= 3 && Number.isFinite(b.floor) && b.top > b.floor, `building ${b.id}`);
    b.floor -= DATUM; b.low -= DATUM; b.top -= DATUM;
    if (b.parapet !== undefined) b.parapet -= DATUM;
    if (b.eave !== undefined) b.eave -= DATUM;
    if (b.ridge !== undefined) b.ridge -= DATUM;
    for (const k of b.modules) { k.eave -= DATUM; k.ridge -= DATUM; k.par -= DATUM; }
  }
  for (const [a, b] of m.nav.edges) need(m.nav.nodes[a] && m.nav.nodes[b], 'path edge');
  return m;
}
export function pointInPoly(x: number, y: number, p: P2[]) {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++)
    if (p[i][1] > y !== p[j][1] > y && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
  return c;
}
export function centroid(p: P2[]): P2 {
  let a = 0, x = 0, y = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const k = p[j][0] * p[i][1] - p[i][0] * p[j][1]; a += k; x += (p[j][0] + p[i][0]) * k; y += (p[j][1] + p[i][1]) * k; }
  return [x / (3 * a), y / (3 * a)];
}
/** small deterministic PRNG so every visit and every client sees the same campus */
export function rng(seed: number) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export const hash = (s: string) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
