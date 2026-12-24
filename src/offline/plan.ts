// What the service worker caches, and under which names. Pure functions: the build (tools/offline.ts), the worker (sw.ts) and the
// unit tests share them; nothing here touches the network or the Cache API.

/** one served file: path relative to the site root, size in bytes, first 16 hex digits of its SHA-256 */
export interface OfflineFile { u: string; b: number; h: string }
/** v changes whenever any served file changes, so every deployment gets its own caches */
export interface OfflineManifest { v: string; core: OfflineFile[]; pack: OfflineFile[] }
export type Tier = 'core' | 'pack';

export const PREFIX = 'deanza-map-';
export const cacheName = (v: string, tier: Tier) => `${PREFIX}${v}-${tier === 'core' ? 'core' : '3d'}`;
/** caches made by other versions of this map; caches of other sites or tools on the same origin are left alone */
export const obsolete = (keys: string[], v: string) => keys.filter((k) => k.startsWith(PREFIX) && !k.startsWith(`${PREFIX}${v}-`));

/** The 3D map: Three.js, the 3D app, physics, terrain, textures, models and the surroundings. Downloaded for offline use only when
 *  asked for. Everything else (the page, the first module, the 2D map, Find My Class, the campus data) is the core, cached on the
 *  first visit. */
const PACK = [/^assets\/(main|three|GLTFLoader|rapier)[-_][\w-]+\.(js|wasm)$/, /^world\/(height\.bin|surf\d*\.webp)$/, /^(tex|models|context)\//];
/** never cached: the worker itself is fetched by the browser, source maps are for developers, and the link-preview image is for
 *  other sites' previews, not for the map */
const SKIP = [/^sw\.js$/, /\.map$/, /^social-preview\.jpg$/];
export function tierOf(path: string): Tier | null { if (SKIP.some((r) => r.test(path))) return null; return PACK.some((r) => r.test(path)) ? 'pack' : 'core'; }

/** the cached path for a request inside `scope`: query and hash dropped, the root is index.html; null outside the scope */
export function pathIn(url: string, scope: string): string | null {
  const u = new URL(url), s = new URL(scope); if (u.origin !== s.origin || !u.pathname.startsWith(s.pathname)) return null;
  const p = decodeURIComponent(u.pathname.slice(s.pathname.length)); return p === '' ? 'index.html' : p;
}
export const total = (fs: OfflineFile[]) => fs.reduce((a, f) => a + f.b, 0);
/** "13.6 MB", "820 kB": decimal units, as browsers and operating systems show storage */
export const size = (b: number) => (b >= 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} kB`);
