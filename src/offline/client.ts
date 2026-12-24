// The page side of offline support: registers the service worker, says when the device is offline, offers a reload when a new
// version has installed, and runs the optional 3D download from Settings. Schedules, saved places and settings live in
// localStorage, which neither this file nor the service worker ever clears.
import { size } from './plan';

export interface OfflineStatus { v: string; core: { files: number; have: number; bytes: number }; pack: { files: number; have: number; bytes: number; got: number }; busy: boolean }
const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s);
const sw = () => ('serviceWorker' in navigator ? navigator.serviceWorker : null);
/** set when the visitor asks for the 3D download, cleared when they remove it: an interrupted or outdated download is then
 *  finished automatically when the connection is back */
const WANT = 'deanza.offline3d.v1';
const want = (on?: boolean) => { try { if (on === undefined) return localStorage.getItem(WANT) === '1'; if (on) localStorage.setItem(WANT, '1'); else localStorage.removeItem(WANT); } catch { /* storage blocked */ } return !!on; };

/** asks the active worker; null when there is none (first visit, unsupported browser, private mode) or it does not answer in time */
export async function status(ms = 1500): Promise<OfflineStatus | null> {
  const c = sw()?.controller; if (!c) return null;
  return new Promise((res) => { const ch = new MessageChannel(), t = setTimeout(() => res(null), ms); ch.port1.onmessage = (e) => { clearTimeout(t); res(e.data as OfflineStatus); }; c.postMessage({ t: 'status' }, [ch.port2]); });
}
export const packReady = (s: OfflineStatus | null) => !!s && s.pack.have === s.pack.files;
const ask = (t: string) => new Promise<void>((res) => { const c = sw()?.controller; if (!c) { res(); return; } const ch = new MessageChannel(); ch.port1.onmessage = () => res(); c.postMessage({ t }, [ch.port2]); });

/** shows a small persistent bar; role=status so it is announced once */
function bar(id: string, text: string, action?: { label: string; run: () => void }) {
  let b = $(`#${id}`); if (!b) { b = document.createElement('div'); b.id = id; b.className = 'netbar'; b.setAttribute('role', 'status'); document.body.append(b); }
  b.replaceChildren(Object.assign(document.createElement('span'), { textContent: text })); b.hidden = false;
  if (action) { const k = document.createElement('button'); k.type = 'button'; k.textContent = action.label; k.onclick = action.run; b.append(k); }
  return b;
}
const hide = (id: string) => { const b = $(`#${id}`); if (b) b.hidden = true; };

/** room for `bytes` more, as far as the browser says; null when it does not say */
async function room(bytes: number) { try { const e = await navigator.storage?.estimate?.(); if (!e?.quota) return null; const free = e.quota - (e.usage ?? 0); return { ok: free > bytes * 1.1, free }; } catch { return null; } }

/** starts or finishes the 3D download if the device has room; the reason when it does not start */
async function fetchPack(s: OfflineStatus): Promise<string | null> {
  const left = s.pack.bytes - s.pack.got, r = await room(left);
  if (r && !r.ok) return `There is not enough room on this device for the 3D map: it needs ${size(left)}, and the browser allows about ${size(Math.max(0, r.free))} more.`;
  void navigator.storage?.persist?.().catch(() => false); // asks the browser not to clear it when space runs low; it may say no
  sw()?.controller?.postMessage({ t: 'download' }); return null;
}
async function resume() { if (!navigator.onLine || !want()) return; const s = (await status(10000)) ?? (await status(10000)); if (s && !packReady(s) && !s.busy) await fetchPack(s); }

/** offline indicator: what still works, in one line */
function network() {
  const show = () => { if (navigator.onLine) hide('netstate'); else bar('netstate', 'Offline. The map, search, directions and Find My Class keep working with what is saved on this device.'); };
  addEventListener('online', show); addEventListener('offline', show); show();
}

/** Registers ./sw.js in production. Tests opt in with ?sw, so the older browser suites keep intercepting the network themselves. */
export function startOffline() {
  network();
  const s = sw(), q = new URLSearchParams(location.search); if (!s || !import.meta.env.PROD || (q.has('test') && !q.has('sw'))) return;
  // controllerchange: the first install taking over (nothing to do but finish a wanted download), this tab's own Reload, or another
  // tab's Reload: this page then belongs to the previous version, so it reloads if it was still loading, or says so
  // controllerchange: the first install taking over (finish a wanted download), this tab's own Reload, or a takeover requested by
  // another tab: this page then still runs the previous version's code, so it reloads if still loading, or says so
  let reloading = false; const had = !!s.controller;
  s.addEventListener('controllerchange', () => { if (reloading || (had && stuck())) location.reload(); else if (had) bar('update', 'The map was updated.', { label: 'Reload', run: () => location.reload() }); else void resume(); });
  // Reload asks the new version to take over. Browsers do that only once the old worker is idle, which can take a while, so the page
  // reloads after three seconds regardless: the old worker, knowing it is out of date, then serves the newer deployment from the
  // network (see sw.ts). The page is fresh and consistent either way; the new version takes over at the latest when tabs close.
  const use = (w: ServiceWorker) => { reloading = true; w.postMessage({ t: 'skip' }); setTimeout(() => location.reload(), 3000); };
  // a page that failed to load (a deployment changed data the old version had not saved, which the worker refuses to mix in)
  // just reloads into the newer deployment
  const stuck = () => { const l = $('#load'); return !!l && !l.hidden; }, failed = () => { const r = $('#retry'); return !!r && !r.hidden; };
  const offer = (w: ServiceWorker) => { if (failed()) location.reload(); else bar('update', 'A new version of the map is ready.', { label: 'Reload', run: () => use(w) }); };
  void s.register('./sw.js', { scope: './' }).then((reg) => {
    // a new version may already be waiting or installing by now (the worker starts the update while serving a newer page), or it
    // may be found later. A version whose core cannot be fetched whole never installs ('redundant'); the current one keeps working
    // and the browser tries again on the next visit or reconnection.
    const track = (w: ServiceWorker | null) => { if (!w || !s.controller) return; if (w.state === 'installed') { offer(w); return; } w.addEventListener('statechange', () => { if (w.state === 'installed' && s.controller) offer(w); }); };
    track(reg.waiting); track(reg.installing); reg.addEventListener('updatefound', () => track(reg.installing));
    addEventListener('online', () => { void reg.update().catch(() => undefined); void resume(); });
    void s.ready.then(() => { void resume(); s.controller?.postMessage({ t: 'tidy' }); });
  }, () => undefined);
}

/** Settings > Offline use: what is saved, the optional 3D download with its size, and clearing saved map files */
export function bindOfflineSettings(root: HTMLElement): () => Promise<void> {
  const line = root.querySelector<HTMLElement>('.off-state')!, get = root.querySelector<HTMLButtonElement>('.off-get')!, del = root.querySelector<HTMLButtonElement>('.off-del')!, clr = root.querySelector<HTMLButtonElement>('.off-clear')!, prog = root.querySelector('progress')!;
  const s = sw(); if (!s) { line.textContent = 'This browser cannot keep the map for offline use.'; get.hidden = del.hidden = clr.hidden = true; return async () => undefined; }
  let note = '';
  const render = async () => {
    const st = await status(); prog.hidden = !st?.busy; get.disabled = false;
    if (!st) { line.textContent = s.controller ? 'Offline status is not available right now.' : 'Preparing offline use. Reload once to finish.'; get.hidden = del.hidden = clr.hidden = true; return; }
    const left = st.pack.bytes - st.pack.got, ready = packReady(st);
    line.textContent = note || `Saved on this device: the 2D map, search, directions and Find My Class (${size(st.core.bytes)}). ${ready ? `3D map: downloaded (${size(st.pack.bytes)}).` : st.pack.have ? `3D map: partly downloaded, ${size(left)} to go.` : `3D map: not downloaded (${size(st.pack.bytes)}).`}`;
    note = ''; get.hidden = ready; get.textContent = st.busy ? 'Downloading…' : st.pack.have ? `Finish 3D download (${size(left)})` : `Download 3D map (${size(st.pack.bytes)})`; get.disabled = st.busy || !navigator.onLine; del.hidden = !st.pack.have; clr.hidden = false;
  };
  s.addEventListener('message', (e: MessageEvent<{ t: string; done?: number; all?: number; message?: string }>) => {
    const m = e.data; if (m.t === 'progress') { prog.hidden = false; prog.max = m.all!; prog.value = m.done!; line.textContent = `Downloading the 3D map: ${size(m.done!)} of ${size(m.all!)}.`; }
    else if (m.t === 'done' || m.t === 'repaired') void render();
    else if (m.t === 'error') { note = `The 3D download stopped: ${m.message}. What arrived is kept; try again to finish it.`; void render(); }
  });
  get.onclick = async () => { const st = await status(); if (!st) return; want(true); get.disabled = true; const why = await fetchPack(st); if (why) { note = why; void render(); } else { get.textContent = 'Downloading…'; prog.hidden = false; } };
  del.onclick = async () => { want(false); await ask('remove'); void render(); };
  clr.onclick = async () => { want(false); clr.disabled = true; await ask('clear'); clr.disabled = false; note = 'Saved map files cleared and the basic offline map saved again. Your classes, saved places and settings are unchanged.'; void render(); };
  addEventListener('online', () => void render()); addEventListener('offline', () => void render());
  void render(); return render;
}
