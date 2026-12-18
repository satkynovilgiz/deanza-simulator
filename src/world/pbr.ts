import * as THREE from 'three';
import type { Tex } from './materials';

/**
 * Shared physically based materials. Every texture is original and procedural (tools/make_textures.py, tools/make_textures_pbr.py).
 * `size` is the real-world size of one texture repeat in metres; geometry UVs are in metres, so repeat = 1 / size and a brick is the
 * same size on every model. Values are chosen to look like the material in daylight, not tuned per scene:
 * no mirror concrete (roughness ≥ 0.8), no plastic stucco (roughness ≥ 0.85), metals rough enough to blur reflections.
 */
export interface PbrDef { color: number; map?: string; normal?: string; rough?: string; size: number; roughness: number; metalness: number; normalScale?: number; envMapIntensity?: number; macro?: number }
export const PBR = {
  stucco: { color: 0xffffff, map: 'stucco', normal: 'stucco_n', rough: 'stucco_r', size: 2.5, roughness: 0.95, metalness: 0, normalScale: 0.45, macro: 0.08 },
  paintedConcrete: { color: 0xf1ece3, map: 'concrete', normal: 'concrete_n', rough: 'concrete_r', size: 3, roughness: 0.88, metalness: 0, normalScale: 0.3, macro: 0.06 },
  weatheredConcrete: { color: 0xd9d3c8, map: 'concrete', normal: 'concrete_n', rough: 'concrete_r', size: 3, roughness: 0.96, metalness: 0, normalScale: 0.6, macro: 0.12 },
  pavement: { color: 0xffffff, map: 'paver', normal: 'paver_n', rough: 'paver_r', size: 2.4, roughness: 0.9, metalness: 0, normalScale: 0.5, macro: 0.08 },
  roofTile: { color: 0xffffff, map: 'tile', normal: 'tile_n', size: 2.4, roughness: 0.86, metalness: 0, macro: 0.05 },
  asphalt: { color: 0xffffff, map: 'asphalt', normal: 'asphalt_n', rough: 'asphalt_r', size: 2.2, roughness: 0.92, metalness: 0, normalScale: 0.5, macro: 0.1 },
  brick: { color: 0xffffff, map: 'brick', normal: 'brick_n', rough: 'brick_r', size: 1.2, roughness: 0.88, metalness: 0, normalScale: 0.7, macro: 0.06 },
  stone: { color: 0xffffff, map: 'stone', normal: 'stone_n', rough: 'stone_r', size: 2, roughness: 0.86, metalness: 0, normalScale: 0.7, macro: 0.06 },
  timber: { color: 0xffffff, map: 'timber', normal: 'timber_n', rough: 'timber_r', size: 1, roughness: 0.72, metalness: 0, normalScale: 0.4 },
  aluminium: { color: 0xffffff, map: 'aluminium', rough: 'aluminium_r', size: 0.5, roughness: 0.38, metalness: 0.85, envMapIntensity: 0.8 },
  paintedMetal: { color: 0x2a2b2d, rough: 'aluminium_r', size: 0.5, roughness: 0.5, metalness: 0.4 },
  glass: { color: 0x0b0e10, size: 1, roughness: 0.06, metalness: 0, envMapIntensity: 0.9 },
  rubber: { color: 0xffffff, map: 'rubber', rough: 'rubber_r', size: 0.5, roughness: 0.9, metalness: 0 },
  grass: { color: 0xffffff, map: 'grass', size: 2.1, roughness: 0.98, metalness: 0, macro: 0.12 },
  mulch: { color: 0xffffff, map: 'mulch', size: 2.6, roughness: 0.98, metalness: 0, macro: 0.1 },
  bark: { color: 0xffffff, map: 'bark', normal: 'bark_n', rough: 'bark_r', size: 1.5, roughness: 0.95, metalness: 0, normalScale: 0.8 },
  water: { color: 0x2b7774, size: 4, roughness: 0.05, metalness: 0, envMapIntensity: 1.05 },
} satisfies Record<string, PbrDef>;
export type PbrKey = keyof typeof PBR;
/** textures that the catalogue reads; loaded with the rest at start-up */
export const PBR_FILES = [...new Set(Object.values(PBR as Record<string, PbrDef>).flatMap((d) => [d.map, d.normal, d.rough]).filter((x): x is string => !!x))];

/** Low-frequency, world-space variation of colour and roughness, so a texture repeating every 2–3 m does not show a grid from afar,
 *  and two walls of the same stucco are not identical. Two octaves of value noise; a few instructions per pixel. */
export function macroVariation(mat: THREE.MeshStandardMaterial, k: number) {
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (s, r) => {
    prev?.call(mat, s, r);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vMw;').replace('#include <project_vertex>', '#include <project_vertex>\nvMw = (modelMatrix * vec4(transformed, 1.)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vMw;
      float mvH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float mvN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(mvH(i), mvH(i + vec2(1, 0)), f.x), mix(mvH(i + vec2(0, 1)), mvH(i + 1.), f.x), f.y); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
      vec2 mvP = vMw.xz + vMw.y * .37; float mv = mvN(mvP / 9.) * .65 + mvN(mvP / 2.7) * .35; diffuseColor.rgb *= 1. + ${k.toFixed(3)} * (mv * 2. - 1.);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = clamp(roughnessFactor * (1. + ${(k * 0.8).toFixed(3)} * (mv * 2. - 1.)), .04, 1.);`);
  };
  mat.customProgramCacheKey = () => `macro${k}|${prev ? prev.toString().length : 0}`;
  return mat;
}

const cache = new Map<string, THREE.MeshStandardMaterial>();
/** one shared material per key (and per option set); never one per object */
export function pbr(key: PbrKey, t: Tex, o: { vertexColors?: boolean; color?: number } = {}) {
  const id = `${key}|${o.vertexColors ? 1 : 0}|${o.color ?? ''}`; let m = cache.get(id); if (m) return m;
  const d: PbrDef = PBR[key], rep = (n?: string) => { if (!n || !t[n]) return null; const x = t[n].clone(); x.repeat.set(1 / d.size, 1 / d.size); x.needsUpdate = true; return x; };
  m = new THREE.MeshStandardMaterial({ name: key, color: o.color ?? d.color, roughness: d.roughness, metalness: d.metalness, vertexColors: !!o.vertexColors, envMapIntensity: d.envMapIntensity ?? 1 });
  const map = rep(d.map), nm = rep(d.normal), rm = rep(d.rough); if (map) m.map = map; if (nm) { m.normalMap = nm; m.normalScale.setScalar(d.normalScale ?? 1); } if (rm) { m.roughnessMap = rm; m.roughness = 1; } // the map holds absolute roughness
  if (d.macro) macroVariation(m, d.macro);
  cache.set(id, m); return m;
}
