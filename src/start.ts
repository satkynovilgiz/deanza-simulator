import { parseManifest } from './world/data';
import { startFlat } from './ui/flat';
/** Helpers shared by the first module (boot.ts) and the 3D app (main.ts). No side effects, no Three.js. */
const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;
const BASE = import.meta.env.BASE_URL, params = new URLSearchParams(location.search);
/** where the character first stands (main.ts) and where the flat map's "you are here" marker sits: east/north metres */
export const SPAWN = { x: 15.4, z: -14.4, heading: Math.atan2(-17.6 - 15.4, -4.5 + 14.4) };
export const FLAT_NOTICE = 'This browser cannot draw the 3D map, so here is the flat one. Search and routes work the same.';
/** asks a scratch canvas first, so a browser without WebGL 2 goes straight to the flat map without renderer errors in the console */
export const hasWebGL2 = () => { try { const g = document.createElement('canvas').getContext('webgl2'); g?.getExtension('WEBGL_lose_context')?.loseContext(); return !!g; } catch { return false; } };
export async function fetchOk(u: string) { const r = await fetch(BASE + u).catch(() => null); if (!r || !r.ok) throw new Error(`Could not load ${u}`); return r; }
export async function flat(notice: string) { const m = parseManifest(await (await fetchOk('world/campus.json')).json()), f = startFlat(m, { e: SPAWN.x, n: -SPAWN.z }, notice); if (params.has('test')) Object.assign(window, { __flat: f }); }
export const fail = (e: unknown) => { console.error(e); $('#loadtext').textContent = e instanceof Error ? e.message : 'The campus could not be loaded.'; $('#bar').hidden = true; $('#retry').hidden = false; };
