// The service worker, compiled to dist/sw.js by tools/offline.ts with this deployment's file list (__OFFLINE__) in front of it.
//
// Versions never mix. Every version has its own caches (deanza-map-<v>-core and -3d), and each page is tied to the version it came
// from:
// - online, the page is fetched from the network. If it is this worker's version (same SHA-256 as in the list), the page uses the
//   caches first. If it is newer (a deployment this worker does not know yet), the page gets everything from the network and
//   nothing from these caches, and the browser is asked to fetch the new worker.
// - offline, or when the network takes over four seconds, the cached page is used, with cached files first.
// A new version installs next to the old one and waits, and the page offers a reload. Caches of older versions are deleted only
// after the new version has installed completely and taken over. Unchanged 3D files are carried over to the new version.
// Every stored file is checked against its size and hash; a damaged entry is deleted and fetched again.
import { cacheName, obsolete, pathIn, total, type OfflineFile, type OfflineManifest, type Tier } from './plan';

declare const __OFFLINE__: OfflineManifest;
// the few service-worker types this file uses (lib "WebWorker" conflicts with the DOM library the rest of the project is checked with)
interface Extendable extends Event { waitUntil(p: Promise<unknown>): void }
interface Fetching extends Extendable { request: Request; clientId: string; resultingClientId: string; respondWith(r: Promise<Response>): void }
interface Message extends Extendable { data: { t?: string } | null; ports: readonly MessagePort[] }
interface Scope {
  registration: { scope: string; update(): Promise<unknown> }; skipWaiting(): Promise<void>;
  clients: { claim(): Promise<void>; matchAll(o?: { includeUncontrolled?: boolean }): Promise<{ id: string; postMessage(m: unknown): void }[]> };
  addEventListener(t: 'install' | 'activate', f: (e: Extendable) => void): void; addEventListener(t: 'fetch', f: (e: Fetching) => void): void; addEventListener(t: 'message', f: (e: Message) => void): void;
}
const sw = self as unknown as Scope, M = __OFFLINE__, NAME: Record<Tier, string> = { core: cacheName(M.v, 'core'), pack: cacheName(M.v, 'pack') };
const files = new Map<string, { f: OfflineFile; tier: Tier }>([...M.core.map((f) => [f.u, { f, tier: 'core' as Tier }] as const), ...M.pack.map((f) => [f.u, { f, tier: 'pack' as Tier }] as const)]);
const abs = (u: string) => new URL(u, sw.registration.scope).href;
const tell = async (m: unknown) => { for (const c of await sw.clients.matchAll({ includeUncontrolled: true })) c.postMessage(m); };
const hex = async (b: ArrayBuffer) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b)).slice(0, 8)].map((x) => x.toString(16).padStart(2, '0')).join('');
const HASH = 'x-offline-hash';

class Mismatch extends Error {}
/** the file as this version lists it, from the network, or an error: HTTP failure, wrong size, or other content (another deployment) */
async function verified(f: OfflineFile, init?: RequestInit) {
  const lost = () => { throw new Error(`${f.u}: the connection was lost`); };
  const r = await fetch(abs(f.u), init).catch(lost); if (!r.ok) throw new Mismatch(`${f.u}: HTTP ${r.status}`);
  const body = await r.arrayBuffer().catch(lost); if (body.byteLength !== f.b) throw new Mismatch(`${f.u}: ${body.byteLength} bytes, expected ${f.b}`);
  if ((await hex(body)) !== f.h) throw new Mismatch(`${f.u}: the server has a different version of this file`);
  return new Response(body, { headers: { 'content-type': r.headers.get('content-type') ?? 'application/octet-stream', [HASH]: f.h } });
}
/** a storage limit becomes a readable reason */
async function put(c: Cache, f: OfflineFile, r: Response) {
  try { await c.put(abs(f.u), r); } catch (x) { throw new Error(x instanceof DOMException && x.name === 'QuotaExceededError' ? 'the device has no more room for the 3D map' : `${f.u} could not be stored`); }
}
/** a cached copy only if it is whole: right size and hash label. A damaged one is deleted ('damaged'); 'none' when not saved. */
async function cached(f: OfflineFile, tier: Tier): Promise<Response | 'none' | 'damaged'> {
  const c = await caches.open(NAME[tier]), r = await c.match(abs(f.u)); if (!r) return 'none';
  const body = await r.arrayBuffer().catch(() => null);
  if (body && body.byteLength === f.b && r.headers.get(HASH) === f.h) return new Response(body, { headers: r.headers });
  await c.delete(abs(f.u)); return 'damaged';
}
const whole = (r: Response | 'none' | 'damaged'): r is Response => r instanceof Response;
async function have(tier: Tier) { const c = await caches.open(NAME[tier]), keys = new Set((await c.keys()).map((k) => k.url)); return (tier === 'core' ? M.core : M.pack).filter((f) => keys.has(abs(f.u))); }

// install: the core must arrive whole and match this version, or this version does not install and the previous one keeps working
sw.addEventListener('install', (e) => e.waitUntil((async () => {
  const core = await caches.open(NAME.core); for (const f of M.core) await put(core, f, await verified(f, { cache: 'reload' }));
  // 3D files that did not change keep working offline across the update; changed ones are fetched later (see the page's resume)
  const old = obsolete(await caches.keys(), M.v).filter((k) => k.endsWith('-3d'));
  if (old.length) { const pack = await caches.open(NAME.pack); for (const k of old) { const oc = await caches.open(k); for (const f of M.pack) { const r = await oc.match(abs(f.u)); if (r && r.headers.get(HASH) === f.h && !(await pack.match(abs(f.u)))) await put(pack, f, r); } } }
})()));
sw.addEventListener('activate', (e) => e.waitUntil((async () => { for (const k of obsolete(await caches.keys(), M.v)) await caches.delete(k); await sw.clients.claim(); })()));
sw.addEventListener('message', (e) => { if (e.data?.t === 'tidy') e.waitUntil((async () => { const open = new Set((await sw.clients.matchAll()).map((c) => abs(`__page/${encodeURIComponent(c.id)}`))), c = await caches.open(PAGES); for (const k of await c.keys()) if (!open.has(k.url) && k.url !== SUPERSEDED) await c.delete(k); })()); });

/** How each open page was served: 'same' (this version: caches first) or 'newer' (a later deployment: network only). Browsers stop
 *  idle workers, so the answer is also kept in a small cache of this version, deleted with it. A page this version never served (one
 *  left open from before an update) is treated as newer: network only, never this version's files. */
type How = 'same' | 'newer';
const pages = new Map<string, How>(), PAGES = `${NAME.core.slice(0, -'core'.length)}pages`, pageKey = (id: string) => abs(`__page/${encodeURIComponent(id)}`);
async function mark(id: string, how: How) { pages.set(id, how); if (id) await (await caches.open(PAGES)).put(pageKey(id), new Response(how)).catch(() => undefined); }
/** Set once this worker has seen a later deployment: a page from the network that is not this version's, or a file whose bytes are
 *  not this version's. From then on, online pages are served as newer (network only). The new worker may stay waiting for a while
 *  (browsers activate it only once this one is idle), and pages loaded meanwhile must not get this version's files. */
let superseded = false; const SUPERSEDED = abs('__superseded');
async function supersede() { if (superseded) return; superseded = true; await (await caches.open(PAGES)).put(SUPERSEDED, new Response('1')).catch(() => undefined); void sw.registration.update().catch(() => undefined); }
const isSuperseded = async () => superseded || (superseded = !!(await (await caches.open(PAGES)).match(SUPERSEDED)));
async function howOf(id: string): Promise<How> {
  const m = pages.get(id); if (m) return m;
  const r = id ? await (await caches.open(PAGES)).match(pageKey(id)) : undefined, how: How = r ? ((await r.text()) === 'same' ? 'same' : 'newer') : navigator.onLine ? 'newer' : 'same';
  pages.set(id, how); return how;
}
const timeout = <T>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(new Error('timeout')), ms))]);
async function page(q: Request, id: string) {
  const index = files.get('index.html')!.f;
  if (navigator.onLine) {
    try {
      const r = await timeout(fetch(q), 4000);
      if (r.ok) { const body = await r.arrayBuffer(), same = (await hex(body)) === index.h && !(await isSuperseded()); await mark(id, same ? 'same' : 'newer'); if (!same) await supersede(); return new Response(body, { status: r.status, headers: r.headers }); }
    } catch { /* offline or slow: the saved page below */ }
  }
  const c = await cached(index, 'core'); if (whole(c)) { await mark(id, 'same'); return c; }
  await mark(id, 'newer'); return fetch(q);
}
async function file(q: Request, f: OfflineFile, tier: Tier, client: string) {
  const how = await howOf(client);
  // a newer page must not get this version's world data or code; if the network fails it fails, rather than mixing versions
  if (how === 'newer') return fetch(q);
  const c = await cached(f, tier); if (whole(c)) return c;
  // not saved, or damaged: this version's copy from the network. It is saved again if it belongs in the core, or if it replaces a
  // damaged file of a 3D download the visitor made; 3D files never downloaded are not saved here.
  try { const r = await verified(f); if (tier === 'core' || c === 'damaged') { await put(await caches.open(NAME[tier]), f, r.clone()).catch(() => undefined); void tell({ t: 'repaired', u: f.u }); } return r; }
  catch (x) { if (x instanceof Mismatch && navigator.onLine) await supersede(); return new Response(`Not available offline: ${f.u}`, { status: 503, headers: { 'content-type': 'text/plain' } }); }
}
sw.addEventListener('fetch', (e) => {
  const q = e.request; if (q.method !== 'GET') return;
  const p = pathIn(q.url, sw.registration.scope); if (p === null) return;
  if (q.mode === 'navigate') { e.respondWith(page(q, e.resultingClientId)); return; }
  const hit = files.get(p); if (hit) e.respondWith(file(q, hit.f, hit.tier, e.clientId));
});

let busy: Promise<void> | null = null;
/** the missing or damaged 3D files, one at a time; whatever arrives is kept, so a download that stops carries on where it was */
async function download() {
  const c = await caches.open(NAME.pack), ok = new Set<string>();
  for (const f of M.pack) if (whole(await cached(f, 'pack'))) ok.add(f.u);
  let done = total(M.pack.filter((f) => ok.has(f.u))); const all = total(M.pack);
  for (const f of M.pack) { if (ok.has(f.u)) continue; await put(c, f, await verified(f, { cache: 'reload' })); done += f.b; await tell({ t: 'progress', done, all }); }
}
async function status() {
  const core = await have('core'), pack = await have('pack');
  return { v: M.v, core: { files: M.core.length, have: core.length, bytes: total(M.core) }, pack: { files: M.pack.length, have: pack.length, bytes: total(M.pack), got: total(pack) }, busy: !!busy };
}
/** deletes every saved map file of every version, then saves this version's core again; localStorage is not touched */
async function clear() { for (const k of await caches.keys()) if (k.startsWith('deanza-map-')) await caches.delete(k); const core = await caches.open(NAME.core); for (const f of M.core) await put(core, f, await verified(f, { cache: 'reload' })).catch(() => undefined); }
sw.addEventListener('message', (e) => {
  const t = e.data?.t, reply = (m: unknown) => e.ports[0]?.postMessage(m), after = () => busy ?? Promise.resolve();
  if (t === 'status') e.waitUntil(status().then(reply));
  else if (t === 'skip') e.waitUntil(sw.skipWaiting());
  else if (t === 'download') {
    busy ??= download().then(() => tell({ t: 'done' }), (x: unknown) => tell({ t: 'error', message: x instanceof Error ? x.message : String(x) })).finally(() => { busy = null; });
    e.waitUntil(busy);
  } else if (t === 'remove') e.waitUntil(after().then(() => caches.delete(NAME.pack)).then(() => reply({ t: 'removed' })));
  else if (t === 'clear') e.waitUntil(after().then(clear).then(() => reply({ t: 'cleared' })));
});
