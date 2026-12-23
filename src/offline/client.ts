// The page side of offline support: registers the service worker, says when the device is offline, offers a reload when a new
// version has installed, and runs the optional 3D download from Settings. Schedules, saved places and settings live in
// localStorage, which the service worker never touches.
import { size } from './plan';

export interface OfflineStatus { v: string; core: { files: number; have: number; bytes: number }; pack: { files: number; have: number; bytes: number; got: number }; busy: boolean }
const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s);
const sw = () => ('serviceWorker' in navigator ? navigator.serviceWorker : null);

/** asks the active worker; null when there is none (first visit, unsupported browser, private mode) or it does not answer in time */
export async function status(ms = 1500): Promise<OfflineStatus | null> {
  const c = sw()?.controller; if (!c) return null;
  return new Promise((res) => { const ch = new MessageChannel(), t = setTimeout(() => res(null), ms); ch.port1.onmessage = (e) => { clearTimeout(t); res(e.data as OfflineStatus); }; c.postMessage({ t: 'status' }, [ch.port2]); });
}
export const packReady = (s: OfflineStatus | null) => !!s && s.pack.have === s.pack.files;

/** shows a small persistent bar; role=status so it is announced once */
function bar(id: string, text: string, action?: { label: string; run: () => void }) {
  let b = $(`#${id}`); if (!b) { b = document.createElement('div'); b.id = id; b.className = 'netbar'; b.setAttribute('role', 'status'); document.body.append(b); }
  b.replaceChildren(Object.assign(document.createElement('span'), { textContent: text })); b.hidden = false;
  if (action) { const k = document.createElement('button'); k.type = 'button'; k.textContent = action.label; k.onclick = action.run; b.append(k); }
  return b;
}
const hide = (id: string) => { const b = $(`#${id}`); if (b) b.hidden = true; };

/** offline indicator: what still works, in one line */
function network() {
  const show = () => { if (navigator.onLine) hide('netstate'); else bar('netstate', 'Offline. The map, search, directions and Find My Class keep working with what is saved on this device.'); };
  addEventListener('online', show); addEventListener('offline', show); show();
}

/** Registers ./sw.js in production. Tests opt in with ?sw, so the older browser suites keep intercepting the network themselves. */
export function startOffline() {
  network();
  const s = sw(), q = new URLSearchParams(location.search); if (!s || !import.meta.env.PROD || (q.has('test') && !q.has('sw'))) return;
  let reloading = false; s.addEventListener('controllerchange', () => { if (reloading) location.reload(); });
  const offer = (w: ServiceWorker) => bar('update', 'A new version of the map is ready.', { label: 'Reload', run: () => { reloading = true; w.postMessage({ t: 'skip' }); } });
  void s.register('./sw.js', { scope: './' }).then((reg) => {
    if (reg.waiting && s.controller) offer(reg.waiting);
    reg.addEventListener('updatefound', () => { const w = reg.installing; w?.addEventListener('statechange', () => { if (w.state === 'installed' && s.controller) offer(w); }); });
    addEventListener('online', () => void reg.update().catch(() => undefined));
  }, () => undefined);
}

/** Settings > Offline use: what is saved, and the optional 3D download with its size */
export function bindOfflineSettings(root: HTMLElement): () => Promise<void> {
  const line = root.querySelector<HTMLElement>('.off-state')!, get = root.querySelector<HTMLButtonElement>('.off-get')!, del = root.querySelector<HTMLButtonElement>('.off-del')!, prog = root.querySelector('progress')!;
  const s = sw(); if (!s) { line.textContent = 'This browser cannot keep the map for offline use.'; get.hidden = del.hidden = true; return async () => undefined; }
  const render = async () => {
    const st = await status(); prog.hidden = !st?.busy; get.disabled = false;
    if (!st) { line.textContent = s.controller ? 'Offline status is not available right now.' : 'Preparing offline use. Reload once to finish.'; get.hidden = del.hidden = true; return; }
    const left = st.pack.bytes - st.pack.got, ready = packReady(st);
    line.textContent = `Saved on this device: the 2D map, search, directions and Find My Class (${size(st.core.bytes)}). ${ready ? `3D map: downloaded (${size(st.pack.bytes)}).` : st.pack.have ? `3D map: partly downloaded, ${size(left)} to go.` : `3D map: not downloaded (${size(st.pack.bytes)}).`}`;
    get.hidden = ready; get.textContent = st.busy ? 'Downloading…' : st.pack.have ? `Finish 3D download (${size(left)})` : `Download 3D map (${size(st.pack.bytes)})`; get.disabled = st.busy; del.hidden = !st.pack.have;
  };
  s.addEventListener('message', (e: MessageEvent<{ t: string; done?: number; all?: number; message?: string }>) => {
    const m = e.data; if (m.t === 'progress') { prog.hidden = false; prog.max = m.all!; prog.value = m.done!; line.textContent = `Downloading the 3D map: ${size(m.done!)} of ${size(m.all!)}.`; }
    else if (m.t === 'done') void render(); else if (m.t === 'error') { void render().then(() => { line.textContent = `The 3D download stopped (${m.message}). What arrived is kept; try again to finish it.`; }); }
  });
  get.onclick = () => { const c = s.controller; if (!c) return; get.disabled = true; get.textContent = 'Downloading…'; prog.hidden = false; c.postMessage({ t: 'download' }); };
  del.onclick = () => { const c = s.controller; if (!c) return; const ch = new MessageChannel(); ch.port1.onmessage = () => void render(); c.postMessage({ t: 'remove' }, [ch.port2]); };
  void render(); return render;
}
