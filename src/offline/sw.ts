// The service worker, compiled to dist/sw.js by tools/offline.ts with this deployment's file list (__OFFLINE__) in front of it.
//
// Every version has its own caches (deanza-map-<v>-core and -3d) and answers only from them, so a page, its JavaScript and the
// world data always come from the same deployment. A new version installs next to the old one and waits; the page offers a reload.
// Caches of older versions are deleted only once the new version has installed completely and taken over.
import { cacheName, obsolete, pathIn, total, type OfflineFile, type OfflineManifest, type Tier } from './plan';

declare const __OFFLINE__: OfflineManifest;
// the few service-worker types this file uses (lib "WebWorker" conflicts with the DOM library the rest of the project is checked with)
interface Extendable extends Event { waitUntil(p: Promise<unknown>): void }
interface Fetching extends Extendable { request: Request; respondWith(r: Promise<Response>): void }
interface Message extends Extendable { data: { t?: string } | null; ports: readonly MessagePort[] }
interface Scope {
  registration: { scope: string }; skipWaiting(): Promise<void>;
  clients: { claim(): Promise<void>; matchAll(o?: { includeUncontrolled?: boolean }): Promise<{ postMessage(m: unknown): void }[]> };
  addEventListener(t: 'install' | 'activate', f: (e: Extendable) => void): void; addEventListener(t: 'fetch', f: (e: Fetching) => void): void; addEventListener(t: 'message', f: (e: Message) => void): void;
}
const sw = self as unknown as Scope, M = __OFFLINE__, NAME: Record<Tier, string> = { core: cacheName(M.v, 'core'), pack: cacheName(M.v, 'pack') };
const files = new Map<string, { f: OfflineFile; tier: Tier }>([...M.core.map((f) => [f.u, { f, tier: 'core' as Tier }] as const), ...M.pack.map((f) => [f.u, { f, tier: 'pack' as Tier }] as const)]);
const abs = (u: string) => new URL(u, sw.registration.scope).href;
const tell = async (m: unknown) => { for (const c of await sw.clients.matchAll({ includeUncontrolled: true })) c.postMessage(m); };

/** fetches one file past the HTTP cache and stores it only if it is complete */
async function store(f: OfflineFile, cache: Cache) {
  const r = await fetch(abs(f.u), { cache: 'reload' }); if (!r.ok) throw new Error(`${f.u}: HTTP ${r.status}`);
  const body = await r.blob(); if (body.size !== f.b) throw new Error(`${f.u}: ${body.size} bytes, expected ${f.b}`);
  await cache.put(abs(f.u), new Response(body, { headers: { 'content-type': r.headers.get('content-type') ?? 'application/octet-stream' } }));
}
async function have(tier: Tier) { const c = await caches.open(NAME[tier]), keys = new Set((await c.keys()).map((k) => k.url)); return (tier === 'core' ? M.core : M.pack).filter((f) => keys.has(abs(f.u))); }

// install: the core must arrive whole, or this version does not install and the previous one keeps working
sw.addEventListener('install', (e) => e.waitUntil(caches.open(NAME.core).then((c) => Promise.all(M.core.map((f) => store(f, c))))));
sw.addEventListener('activate', (e) => e.waitUntil((async () => { for (const k of obsolete(await caches.keys(), M.v)) await caches.delete(k); await sw.clients.claim(); })()));

// fetch: this version's files from its caches, everything else (and files not downloaded) from the network as usual
sw.addEventListener('fetch', (e) => {
  const q = e.request; if (q.method !== 'GET') return;
  let p = pathIn(q.url, sw.registration.scope); if (p === null) return; if (q.mode === 'navigate') p = 'index.html';
  const hit = files.get(p); if (!hit) return;
  e.respondWith((async () => (await (await caches.open(NAME[hit.tier])).match(abs(p))) ?? fetch(q))());
});

let busy: Promise<void> | null = null;
async function download() {
  const c = await caches.open(NAME.pack), got = new Set((await have('pack')).map((f) => f.u)), want = M.pack.filter((f) => !got.has(f.u)), all = total(M.pack);
  let done = total(M.pack.filter((f) => got.has(f.u)));
  for (const f of want) { await store(f, c); done += f.b; await tell({ t: 'progress', done, all }); }
}
async function status() {
  const core = await have('core'), pack = await have('pack');
  return { v: M.v, core: { files: M.core.length, have: core.length, bytes: total(M.core) }, pack: { files: M.pack.length, have: pack.length, bytes: total(M.pack), got: total(pack) }, busy: !!busy };
}
sw.addEventListener('message', (e) => {
  const t = e.data?.t, reply = (m: unknown) => e.ports[0]?.postMessage(m);
  if (t === 'status') e.waitUntil(status().then(reply));
  else if (t === 'skip') e.waitUntil(sw.skipWaiting());
  else if (t === 'download') {
    // one download at a time; files already stored are kept, so a download that stopped carries on where it was
    busy ??= download().then(() => tell({ t: 'done' }), (x: unknown) => tell({ t: 'error', message: x instanceof Error ? x.message : String(x) })).finally(() => { busy = null; });
    e.waitUntil(busy);
  } else if (t === 'remove') e.waitUntil((busy ?? Promise.resolve()).then(() => caches.delete(NAME.pack)).then(() => reply({ t: 'removed' })));
});
