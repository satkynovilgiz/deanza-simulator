/** The small first module: it decides between the 3D map and the flat map, so a browser that cannot draw 3D never downloads Three.js,
 *  Rapier or the 3D world. */
import { fail, FLAT_NOTICE, flat, hasWebGL2 } from './start';
import { packReady, startOffline, status } from './offline/client';
import { initTheme } from './ui/theme';
initTheme(); // before anything is drawn, so the loading screen and the 2D map have the right theme too
const $ = (s: string) => document.querySelector<HTMLElement>(s)!, params = new URLSearchParams(location.search);
$('#retry').onclick = () => location.reload(); $('#useflat').onclick = () => void flat('Flat map. Reload to try 3D again.').catch(fail);
startOffline();
const OFFLINE_NOTICE = 'You are offline and the 3D map is not saved on this device, so here is the flat map. Search, directions and Find My Class work offline.';
const three = () => import('./main').catch((e: unknown) => { fail(e); $('#useflat').hidden = false; });
if (params.has('2d') || !hasWebGL2()) void flat(params.has('2d') ? 'Flat map.' : FLAT_NOTICE).catch(fail);
// offline: the 3D map needs its download (Settings > Offline use); without it, go straight to the flat map instead of failing
else if (!navigator.onLine) void status().then((s) => (packReady(s) ? three() : flat(OFFLINE_NOTICE).catch(fail)));
else void three();
