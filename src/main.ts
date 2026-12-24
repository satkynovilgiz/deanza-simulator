import { bindOfflineSettings } from './offline/client';
import * as THREE from 'three';
import { Sound } from './audio';
import { Highlight } from './map3d/highlight';
import { Labels, type LabelItem } from './map3d/labels';
import { OrbitCamera, type Pose } from './map3d/orbit';
import { pickBuilding } from './map3d/pick';
import { Navigator, progress, type Place, type Route } from './nav';
import { locate } from './rooms';
import { Schedule } from './schedule';
import { Trip } from './trip';
import { TripPanel } from './ui/trip';
import { ClassesPanel } from './ui/classes';
import { areas, kindOf, rank, shortName } from './places';
import { Avatar, Bicycle } from './sim/avatar';
import { Input, type Settings } from './sim/input';
import { pavedLine } from './sim/clear';
import { Physics, STEP } from './sim/physics';
import { IDLE, Player } from './sim/player';
import { loadLook, openCustomizer } from './ui/customize';
import { DevView } from './ui/dev';
import { Explorer } from './ui/explorer';
import { STOPS, TourState, type TourEvent } from './ui/tour';
import { infoFor } from './places';
import { fail, FLAT_NOTICE, fetchOk, flat, hasWebGL2, SPAWN } from './start';
import { CampusMap } from './ui/map';
import { CampusBuilder } from './world/buildings';
import { loadSurroundings } from './world/context';
import { centroid, parseManifest, pointInPoly, type P2 } from './world/data';
import { buildingMaterials, FILES as TEX_FILES, groundMaterial, loadTextures, sway, weather, wind } from './world/materials';
import { buildFurniture } from './world/furniture';
import { buildProps, FOUNTAIN, signBatch } from './world/props';
import { grandstand, parking, sports } from './world/site';
import { crownOf, ViewCache, type Crown, type Solid } from './map3d/viewpoint';
import { pacificHours, Sky, TIME_NAMES, WEATHER, type TimeKey } from './world/sky';
import { buildStreets } from './world/streets';
import { Terrain } from './world/terrain';
import { Forest, SUN, Undergrowth } from './world/trees';
import { Rain } from './world/rain';
import { LandmarkModels } from './world/models';

const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;
const BASE = import.meta.env.BASE_URL, touch = matchMedia('(pointer: coarse)').matches, params = new URLSearchParams(location.search);
/** Quality presets. `aa`: multisampling, fixed when the page loads. `still`: resolution multiplier for the frame drawn once the map stops moving,
 *  which also smooths edges when multisampling is off. `mapShadow`: shadow map size for the aerial view. Everything except `aa` and `dens` applies at once. */
const Q = {
  low: { aa: false, dpr: touch ? 1.3 : 0.85, still: 1.25, shadow: 1024, mapShadow: 2048, r: 42, near: 34, dens: 0.6, under: 0.5 },
  medium: { aa: false, dpr: 1, still: 1.5, shadow: 2048, mapShadow: 4096, r: 62, near: 55, dens: 1, under: 0.8 },
  high: { aa: true, dpr: 1.75, still: 1.2, shadow: 4096, mapShadow: 4096, r: 85, near: 95, dens: 1.35, under: 1 },
  ultra: { aa: true, dpr: 2, still: 1.25, shadow: 4096, mapShadow: 8192, r: 110, near: 140, dens: 1.6, under: 1.2 },
} as const;
type Quality = keyof typeof Q;
const SKEY = 'deanza.settings.v1', S: Settings & { time: TimeKey } = { sensitivity: 1, invertY: false, toggleRun: false, reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches, pointerLock: false, volume: 0.7, muted: false, quality: touch ? 'low' : 'medium', minimap: true, treeMotion: !matchMedia('(prefers-reduced-motion: reduce)').matches, lightMode: 'preset', clock: 15.5, realSun: false, weather: 'clear', time: 'afternoon' };
try { const v = JSON.parse(localStorage.getItem(SKEY) ?? '{}') as Record<string, unknown>; for (const k of Object.keys(S) as (keyof typeof S)[]) if (typeof v[k] === typeof S[k]) (S as unknown as Record<string, unknown>)[k] = v[k]; } catch { /* defaults */ }
if (!(S.quality in Q)) S.quality = 'medium'; if (!(S.time in TIME_NAMES)) S.time = 'afternoon';
const save = () => { try { localStorage.setItem(SKEY, JSON.stringify(S)); } catch { /* private mode */ } };

/* SPAWN, where the character first stands (south-west corner of the Campus Center, facing the Library steps), lives in start.ts */
/** Opening view: the whole campus from the south-west, with the valley behind it. */
const OVERVIEW: Pose = { x: 40, z: 105, dist: 1000, az: 0.5, tilt: 0.86 };
const TIME_KEYS = Object.keys(TIME_NAMES) as TimeKey[];
type Mode = 'map' | 'enter' | 'play' | 'leave';
class NoWebGL extends Error {}

async function bitmap(u: string) { const b = await createImageBitmap(await (await fetchOk(u)).blob(), { colorSpaceConversion: 'none' }), c = document.createElement('canvas'); c.width = b.width; c.height = b.height; const g = c.getContext('2d', { willReadFrequently: true })!; g.drawImage(b, 0, 0); return { c, d: g.getImageData(0, 0, b.width, b.height) }; }

async function boot() {
  const bar = $<HTMLElement>('#bar i'), txt = $('#loadtext'); let done = 0; const total = 8 + TEX_FILES.length, tick = () => { done++; bar.style.width = `${Math.min(100, (done / total) * 100)}%`; };
  const canvas = $<HTMLCanvasElement>('#view'); let r: THREE.WebGLRenderer;
  try { if (params.has('2d')) throw new Error('2D map requested'); if (!hasWebGL2()) throw new Error('no WebGL 2'); r = new THREE.WebGLRenderer({ canvas, antialias: Q[S.quality].aa, powerPreference: 'high-performance' }); } catch { throw new NoWebGL(); }
  let q: (typeof Q)[Quality] = Q[S.quality]; const AA = q.aa, DENS = q.dens; r.setPixelRatio(Math.min(devicePixelRatio, q.dpr)); /* reading each shader's log on first use blocks until the driver finishes it (up to a second when walking starts); development builds still check */ r.debug.checkShaderErrors = import.meta.env.DEV; r.toneMapping = THREE.ACESFilmicToneMapping; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.shadowMap.autoUpdate = false; r.info.autoReset = false;
  const aniso = Math.min(8, r.capabilities.getMaxAnisotropy()), seen = <T>(x: T) => { tick(); return x; };
  const [raw, hb, s1, s2, tex] = await Promise.all([fetchOk('world/campus.json').then((x) => x.json()).then(seen), fetchOk('world/height.bin').then((x) => x.arrayBuffer()).then(seen), bitmap('world/surf1.webp').then(seen), bitmap('world/surf2.webp').then(seen), loadTextures(BASE, aniso, tick)]);
  txt.textContent = 'Building campus…'; const yieldUI = () => new Promise((f) => setTimeout(f, 0)); await yieldUI();

  // ---- world
  const m = parseManifest(raw), ter = new Terrain(m, hb); ter.surf1 = s1.d; ter.surf2 = s2.d; const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(58, 1, 0.12, 1400);
  // the surroundings are scenery: without them the campus still works, so a failure is logged rather than fatal
  const ctx = await loadSurroundings(BASE, m, ter, aniso).catch((e: unknown) => { console.warn(e); return null; }); tick(); await yieldUI();
  const st = [s1.c, s2.c].map((c) => { const t = new THREE.CanvasTexture(c); t.flipY = false; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 4; return t; });
  const ground = groundMaterial(tex, st[0], st[1], m), groundNear = ter.build(ground), groundFar = ter.buildFar(groundMaterial(tex, st[0], st[1], m, true)); scene.add(groundNear, groundFar); tick(); await yieldUI();
  const b = new CampusBuilder(); for (const x of m.buildings) b.add(x); const props = buildProps(m, ter, b.m, b.colliders), furn = buildFurniture(m, ter, b.m, b.colliders, b.doors); furn.bicycles.visible = S.quality !== 'low'; grandstand(ter, b.m, b.colliders); const park = parking(m, ter, b.colliders, b.doors.map((d) => d.pos)), lots = park.group; park.parked.group.visible = S.quality !== 'low'; const fields = sports(ter, S.quality === 'low' ? 0.6 : 1), bmats = buildingMaterials(tex), bmesh = b.m.build(bmats), details = bmesh.children.filter((c) => c.userData.detail && !c.userData.group) as THREE.Mesh[]; scene.add(lots, fields, bmesh, props.group, signBatch(b.signs), furn.bicycles, buildStreets(m, ter, tex));
  for (const [e, n, h, rad, k] of m.trees) if (k < 2) b.colliders.push({ t: 'box', x: e, y: ter.at(e, -n) + 1.5, z: -n, hx: k ? 0.12 + rad * 0.03 : 0.42, hy: 2, hz: k ? 0.12 + rad * 0.03 : 0.42, yaw: h }); tick(); await yieldUI();
  const inCampus = (x: number, z: number) => pointInPoly(x, -z, m.campus), sky = new Sky(scene, r, tex.concrete, q.shadow); if (!(S.weather in WEATHER)) S.weather = 'clear'; sky.weather = S.weather; if (S.lightMode === 'clock') sky.setClock(S.clock, S.realSun ? new Date() : undefined); else sky.set(S.time);
  const rain = new Rain(S.quality === 'high' || S.quality === 'ultra' ? 4200 : 2600); scene.add(rain.mesh);
  const forest = new Forest(m, ter, tex, r, q.dens); forest.farMat.uniforms.sd.value = sky.dir; SUN.value = sky.dir; scene.add(forest.group); if (ctx) { scene.add(ctx.group); forest.addSurroundings(ctx.trees); }
  const nav = new Navigator(m), under = new Undergrowth(ter, tex, (x, z) => !!nav.buildingAt(x, -z), q.under); scene.add(under.group);
  // walking physics arrives after the map is usable: the player stands on the terrain until then and is placed properly once it loads
  let ph: Physics | null = null; const player = new Player(null, inCampus, (x, z) => ter.at(x, z)); player.teleport(SPAWN.x, ter.at(SPAWN.x, SPAWN.z) + 0.03, SPAWN.z, SPAWN.heading);
  const physics = Physics.create(ter, b.colliders).then((p) => { ph = p; player.attach(p); if (mode === 'map' && !player.place(SPAWN.x, SPAWN.z, SPAWN.heading)) console.error('Spawn point is blocked; the campus data needs checking.'); player.grounded = true; return p; });
  physics.catch((e: unknown) => console.error('Walking could not load', e));
  const av = new Avatar(loadLook()), bikeM = new Bicycle(), rider = new THREE.Group(); rider.rotation.order = 'YXZ'; rider.add(av.root, bikeM.root); bikeM.root.visible = false; scene.add(rider);
  const blobC = document.createElement('canvas'); blobC.width = blobC.height = 64; const bg = blobC.getContext('2d')!, gr = bg.createRadialGradient(32, 32, 2, 32, 32, 32); gr.addColorStop(0, 'rgba(0,0,0,.6)'); gr.addColorStop(0.5, 'rgba(0,0,0,.26)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); bg.fillStyle = gr; bg.fillRect(0, 0, 64, 64);
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(blobC), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 })); scene.add(blob);
  const snd = new Sound(S), dev = new DevView(m, b, ter, scene);
  // original landmark models, loaded when the camera comes near; the procedural building stays until then and if loading fails
  const models = new LandmarkModels(scene, m.buildings, bmesh, bmats, BASE, () => { dirty = true; wake(0.2); });

  // ---- state
  let rerouted = -1e9; // last automatic re-route, in seconds of `time`
  let tripNext: Place[] = []; // stops still ahead while walking a multi-stop route
  const trip = new Trip(nav), tripIds = new Set<string>(); let tripShown = false; // the route line on the map is the trip's
  let mode: Mode = 'map', trans = 0, transT = 1, first = false, route: Route | null = null, dest: Place | null = null, off = 0, time = 0, hintT = 0, noSteps = false, gesture = 0, uiT = 0, dirty = true, awake = 1, hover: string | null = null, matches = new Set<string>(), routeW = 1.5, redrawQ = false, revealT = 0;
  const pos = new THREE.Vector3(), head = new THREE.Vector3(), wake = (s = 0.5) => { awake = Math.max(awake, s); };
  /** one more frame for a change that does not move the camera (highlight, hover, labels): drawn at the current resolution, so an idle map does not reallocate its canvas twice */
  const redraw = () => { redrawQ = true; };
  const hint = (t: string, s = 3.5) => { const h = $('#hint'); h.textContent = t; h.classList.add('on'); hintT = s; wake(s + 0.2); }, modal = () => !!document.querySelector('dialog[open]');
  const byId = new Map(m.buildings.map((x) => [x.id, x])), placeOf = (id: string | null) => (id ? (nav.places.find((p) => p.id === id) ?? null) : null), named = m.buildings.filter((x) => x.name);

  // ---- route line
  const ribbonMat = new THREE.MeshBasicMaterial({ color: 0x1769d2, transparent: true, opacity: 0.62, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), ribbon = new THREE.Mesh(new THREE.BufferGeometry(), ribbonMat), pin = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.9, 5), new THREE.MeshStandardMaterial({ color: 0xa1452d, roughness: 0.5 })); ribbon.frustumCulled = false; ribbon.renderOrder = 22; pin.rotation.x = Math.PI; ribbon.visible = pin.visible = false; scene.add(ribbon, pin);
  const surfaceY = (e: number, n: number) => { const t = ter.at(e, -n), x = nav.buildingAt(e, n); return x ? Math.max(t, x.floor) : t; };
  /** dashes on the pavement while walking; one wide line, drawn over the trees, on the map */
  const drawRoute = (pts: P2[]) => {
    const map = mode === 'map', w = map ? routeW : 0.14, on = map ? 3 : 0.85, every = map ? 3 : 1.5, p: number[] = [], ix: number[] = []; let k = 0;
    for (let i = 0; i < pts.length - 1 && k < 900; i++) {
      const a = pts[i], c = pts[i + 1], L = Math.hypot(c[0] - a[0], c[1] - a[1]); if (L < 0.01) continue; const ux = (c[0] - a[0]) / L, uy = (c[1] - a[1]) / L, lap = map ? w * 0.7 : 0;
      for (let d = map ? 0 : 0.3; d < L; d += every) { const s = p.length / 3, d1 = Math.min(L, d + on) + (map && d + on >= L ? lap : 0); for (const [t, o] of [[d, -w], [d, w], [d1, w], [d1, -w]]) { const e = a[0] + ux * t - uy * o, n = a[1] + uy * t + ux * o; p.push(e, surfaceY(e, n) + (map ? 0.6 : 0.07), -n); } ix.push(s, s + 2, s + 1, s, s + 3, s + 2); k++; }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); ribbon.geometry.dispose(); ribbon.geometry = g; ribbonMat.depthTest = !map; ribbonMat.opacity = map ? 1 : 0.62; wake();
  };
  const clear = () => { tripNext = []; route = null; dest = null; ribbon.visible = pin.visible = false; mini.route = null; mini.dest = null; $('#guide').hidden = true; wake(); };
  const clearLine = pavedLine(() => ph, ter);
  const go = (p: Place, ns: boolean, from?: P2) => {
    const to = nav.approach(p), f: P2 = from ?? [player.pos.x, -player.pos.z], x0 = nav.route(f, to, ns), x = x0 && nav.straighten(x0, clearLine); dest = p; noSteps = ns; mini.dest = to; pin.position.set(to[0], surfaceY(...to) + 2.6, -to[1]); pin.visible = true; wake();
    if (!x) { route = null; mini.route = null; ribbon.visible = false; $('#guide').hidden = true; return ns ? 'No mapped route avoids steps. The destination marker is still shown.' : 'No connected path is mapped to this place. The destination marker is still shown.'; }
    route = x; mini.route = x; ribbon.visible = true; $('#gname').textContent = p.name; $('#guide').hidden = false; drawRoute(x.pts); uiT = 1; return null;
  };
  const mini = new CampusMap(m, nav, () => ({ e: player.pos.x, n: -player.pos.z, heading: player.heading }));

  // ---- 3D map
  const hoverFx = new Highlight(0xffffff, 0.2, 0.7), pickFx = new Highlight(0x2f8bff, 0.3, 1.1), matchFx = new Highlight(0xffb326, 0.28, 0.9); scene.add(matchFx.group, hoverFx.group, pickFx.group);
  const w = m.window, under3d = (x: number, y: number) => (x < 0 ? null : (labels.at(x, y) ?? pickBuilding(cam.position, orbit.ray(x, y), named)?.id ?? null));
  const orbit = new OrbitCamera(canvas, {
    ground: (x, z) => ter.at(x, z), roof: (x, z) => nav.buildingAt(x, -z)?.top ?? -1e3, bounds: { w: w.w, e: w.e, n: -w.n, s: -w.s }, reducedMotion: () => S.reducedMotion, onStart: () => { wake(); if (tour.on && !tour.paused) { tour.pause(); tourButtons(); } },
    onTap: (x, y) => { const id = under3d(x, y); ui.choose(placeOf(id), '', false); if (id) frameSelection(false); wake(); }, onHover: (x, y) => setHover(under3d(x, y)),
    onDouble: (x, y) => { const id = under3d(x, y); if (!id || id.startsWith('area/') || !byId.has(id)) return false; ui.choose(placeOf(id), '', false); frameSelection(true); wake(); return true; },
  }, { ...OVERVIEW, dist: 2100, tilt: 0.62 });
  // the zoom / compass column on the right: labels under it are skipped. Measured once per window size, since it only moves then.
  let ctlKey = '', ctlRect: { l: number; t: number; r: number; b: number } | null = null; const ctlBox = () => { const k = `${innerWidth}x${innerHeight}`; if (k !== ctlKey) { ctlKey = k; const r = $('#controls').getBoundingClientRect(); ctlRect = r.width ? { l: r.left - 4, t: r.top - 4, r: r.right, b: r.bottom } : null; } return ctlRect; };
  // the search box, category chips and Map/Walk switch float over the top of the map; ordinary labels keep out from under them
  // (measured again only when one of them changes size)
  type Rect = { l: number; t: number; r: number; b: number }; const TOP = ['#box', '#chips', '#modes']; let topRects: Rect[] | null = null; const topStale = () => { topRects = null; }; const topWatch = new ResizeObserver(topStale); for (const q of TOP) { const e = document.querySelector(q); if (e) topWatch.observe(e); } addEventListener('resize', topStale);
  const topBox = () => (topRects ??= TOP.map((q) => document.querySelector(q)?.getBoundingClientRect()).filter((r): r is DOMRect => !!r && r.width > 0 && r.height > 0).map((r) => ({ l: r.left - 4, t: r.top - 4, r: r.right + 4, b: r.bottom + 4 })));
  const items: LabelItem[] = named.map((x) => { const c = centroid(x.outline), k = rank(x); return { id: x.id, text: shortName(x), at: [c[0], Math.max(x.top, x.ridge ?? 0) + 2.5, -c[1]], rank: k, kind: kindOf(x), maxDist: k === 0 ? 3000 : k === 1 ? 1700 : 560 }; });
  for (const a of areas(m)) items.push({ id: `area/${a.name}`, text: a.name, at: [a.at[0], ter.at(a.at[0], -a.at[1]) + 2, -a.at[1]], rank: 1, kind: 'area', maxDist: 900 });
  items.push({ id: 'you', text: 'You', at: [0, 0, 0], rank: 0, kind: 'you', maxDist: 900 }); const labels = new Labels($('#labels'), items);
  const setHover = (id: string | null) => { if (id !== null && !byId.has(id)) id = null; if (id === hover) return; hover = id; canvas.classList.toggle('over', !!id); hoverFx.set(id && id !== ui.selected?.id ? [byId.get(id)!] : []); redraw(); };
  /** brings the selected building into view; a click only moves the camera when the building is small on screen */
  const frameSelection = (always: boolean) => {
    const p = ui.selected; if (!p?.b) return; const v = viewOf(p); if (!always && orbit.cur.dist < v.pose.dist * 1.7) return;
    orbit.flyTo(clearOfPanel(v.pose));
  };
  /** a viewpoint from which the building is least hidden by trees and other buildings; see map3d/viewpoint.ts */
  const crowns: Crown[] = forest.items.map((t) => crownOf(t, t.a < 2)), viewCache = new ViewCache(), solids: Solid[] = m.buildings.map((x) => ({ id: x.id, outline: x.outline, floor: x.floor, top: Math.max(x.top, x.ridge ?? 0) }));
  const viewOf = (p: Place, full = false) => {
    const b = p.b!, inset = full ? { left: 0, bottom: 0 } : ui.panelInset(), a = nav.approach(p), c = centroid(b.outline);
    return viewCache.best({ b: { id: b.id, outline: b.outline, floor: b.floor, top: Math.max(b.top, b.ridge ?? 0) }, others: solids, crowns, ground: ter.at(c[0], -c[1]), az: orbit.cur.az, fov: orbit.fov,
      aspect: full ? innerWidth / (innerHeight * 0.8) : Math.max(0.6, (innerWidth - inset.left) / Math.max(innerHeight * 0.3, innerHeight - inset.bottom)), entrance: { dx: a[0] - c[0], dz: -(a[1] - c[1]), sure: nav.verified(p) } });
  };
  /** shifts a view so its subject sits in the part of the window the panel leaves free: the right on a desktop, the top on a phone */
  const clearOfPanel = (v: Pose): Pose => {
    // shift the target so the building sits in the middle of the map area the open card leaves: beside a side panel, above a phone sheet
    const perPx = (2 * v.dist * Math.tan((orbit.fov * Math.PI) / 360)) / innerHeight, inset = ui.panelInset(), right = (-inset.left / 2) * perPx, up = ((-inset.bottom / 2) * perPx) / Math.max(0.5, Math.cos(v.tilt));
    return { ...v, x: v.x + Math.cos(v.az) * right + Math.sin(v.az) * up, z: v.z + Math.sin(v.az) * right - Math.cos(v.az) * up };
  };
  const frameBox = (pts: P2[], least: number, k: number, tilt: number) => { const xs = pts.map((v) => v[0]), ys = pts.map((v) => v[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys); orbit.flyTo(clearOfPanel({ x: (x0 + x1) / 2, z: -(y0 + y1) / 2, dist: Math.max(least, Math.hypot(x1 - x0, y1 - y0) * k), az: orbit.cur.az, tilt })); };
  /** true when some part of the building's roof is inside the part of the window the panel leaves free */
  const onScreen = (x: { outline: P2[]; top: number }) => { const inset = ui.panelInset(), lx = (inset.left / innerWidth) * 2 - 1, by = 1 - (inset.bottom / innerHeight) * 2, v = new THREE.Vector3(); return x.outline.some((o) => { v.set(o[0], x.top, -o[1]).project(cam); return v.z < 1 && v.x > lx && v.x < 0.98 && v.y > Math.max(-0.95, -by) && v.y < 0.95; }); };
  /** typing never moves the map; once it pauses, matches that are all out of view are brought into view */
  const reveal = (ids: string[]) => { if (mode !== 'map' || tour.on || ids.join() !== [...matches].join()) return; const bs = ids.map((i) => byId.get(i)!); if (!bs.some(onScreen)) frameBox(bs.flatMap((x) => x.outline), 200, 1.7, Math.min(0.75, orbit.cur.tilt || 0.75)); };
  const shareUrl = (p: Place | null) => { const u = new URL(location.href); u.hash = ''; if (p) u.searchParams.set('place', nav.slugOf(p)); else u.searchParams.delete('place'); return u.pathname + u.search; };
  const ui: Explorer = new Explorer(nav, {
    select: (p, fly) => { pickFx.set(p?.b ? [p.b] : []); hoverFx.set([]); history.replaceState(null, '', shareUrl(p)); if (p && fly) frameSelection(true); wake(); },
    matches: (ids, frame) => { matches = new Set(ids); if (matchFx.set(ids.map((i) => byId.get(i)!))) redraw(); clearTimeout(revealT); if (frame && ids.length) frameBox(ids.flatMap((i) => byId.get(i)!.outline), 260, 1.7, 0.75); else if (ids.length) revealT = window.setTimeout(() => reveal(ids), 450); }, hover: (id) => setHover(id), clearRoute: () => { clear(); if (trip.stops.length > 1) tripUI.render(); /* a chosen place keeps the multi-stop line on the map */ }, trip,
    // the phone sheet settled: if it now covers the selected building, bring the building back into the open part of the map
    sheet: (_px, st) => { const b = ui?.selected?.b; if (mode === 'map' && b && st !== 'full' && !tour.on && !onScreen(b)) frameSelection(true); }, walk: (p) => walk(p), from: 'your walking position',
    directions: (p, ns) => {
      const e = go(p, ns); if (e) return e; const x = route!; frameBox(x.pts, 190, 1.9, 0.7); return { metres: x.length, steps: x.steps, stepFreeKnown: x.stepFreeKnown, pts: x.pts };
    },
  });

  // ---- multi-stop route: one line through every stop, each stop labelled; preview and walking leg by leg
  const tripUI = new TripPanel(trip, {
    show: (plan, stops) => {
      tripIds.clear(); for (const p of stops) tripIds.add(p.id);
      if (!plan || !plan.pts.length) { if (tripShown) { tripShown = false; clear(); } wake(); return; } tripShown = true;
      const last = stops.at(-1)!, to = nav.approach(last); route = { pts: plan.pts, length: plan.metres, steps: plan.steps, stepFreeKnown: false, gap: 0 }; dest = last; mini.route = route; mini.dest = to;
      pin.position.set(to[0], surfaceY(...to) + 2.6, -to[1]); pin.visible = true; ribbon.visible = true; drawRoute(plan.pts); $('#gname').textContent = last.name; $('#guide').hidden = mode !== 'play'; wake();
    },
    preview: (plan, stops, animate) => {
      if (mode !== 'map') toMap(); const all = () => frameBox(plan.pts, 190, 1.9, 0.7);
      if (!animate) { all(); wake(); return; }
      // fly stop to stop, then show the whole route; any drag or zoom stops the flight (orbit.stop drops the callback)
      let i = 0; const next = () => { if (i >= stops.length) { all(); wake(); return; } const a = nav.approach(stops[i++]); orbit.flyTo({ x: a[0], z: -a[1], dist: 150, tilt: 0.85 }, () => setTimeout(next, 450)); wake(); }; next();
    },
    walk: (stops, ns) => { if (stops.length < 2) return; walk(stops[0], () => { const x = go(stops[1], ns); tripNext = stops.slice(2); if (x) hint(x); }); },
    select: (p) => ui.choose(p), reducedMotion: () => S.reducedMotion,
  }, $('#find'));

  // ---- Find My Class: the student's own schedule, kept in this browser; routes run between building entrances on the mapped paths
  const classes = new ClassesPanel(new Schedule(), {
    buildings: nav.places.filter((p) => p.b), locate: (c, chosen) => locate(nav, c, chosen),
    show: (p) => { if (mode !== 'map') toMap(); ui.choose(p); },
    route: (a, b) => { if (mode !== 'map') toMap(); const e = go(b, false, nav.approach(a)); if (e) return e; frameBox(route!.pts, 190, 1.9, 0.7); return route!.length; },
    measure: (a, b) => nav.route(nav.approach(a), nav.approach(b))?.length ?? null,
    walk: (p) => walk(p), toggled: () => wake(),
  });
  // ---- optional guided tour: uses the landmark camera, waits at each stop, and pauses as soon as the user moves the map
  const tour = new TourState(STOPS.length), tourEl = $('#tour'), tPause = $('#tpause');
  const tourButtons = () => { tPause.textContent = tour.paused ? 'Resume' : 'Pause'; tPause.setAttribute('aria-pressed', String(tour.paused)); ($('#tprev') as HTMLButtonElement).disabled = tour.i <= 0; $('#tnext').textContent = tour.i >= STOPS.length - 1 ? 'Finish' : 'Next'; const s = STOPS[tour.i]; ($('#twalk') as HTMLButtonElement).disabled = !s || !(s.find || s.walk); };
  /** a building's own measured data and college-map services, for stops without written text */
  const describe = (p: Place) => { const f = infoFor(p.b!), name = p.b!.official || p.name; return `${name}.${f.services.length ? ` On the college map: ${f.services.slice(0, 3).join(', ')}.` : ''} ${f.heightMeasured ? `${f.heightM.toFixed(1)} m tall, measured by lidar.` : ''}`.trim(); };
  const tourGo = (e: TourEvent) => {
    document.body.classList.toggle('touring', tour.on); tourEl.hidden = !tour.on; $('#tourbtn').hidden = tour.on || mode !== 'map';
    if (e.t === 'end') { pickFx.set([]); wake(); return; }
    const s = STOPS[e.i], p = s.find ? (nav.search(s.find)[0]?.place ?? null) : null; let pose = s.pose ?? orbit.goal;
    if (p?.b) { pose = viewOf(p, true).pose; pickFx.set([p.b]); } else pickFx.set([]);
    $('#tstep').textContent = `Stop ${e.i + 1} of ${STOPS.length}`; $('#ttitle').textContent = s.title; $('#ttext').textContent = s.text || (p?.b ? describe(p) : ''); $('#tsrc').textContent = `Source: ${s.source}`; tourButtons();
    const id = e.i; orbit.flyTo(pose, () => { if (tour.i === id) tour.arrive(); }); wake();
  };
  const startTour = () => { if (mode !== 'map') return; ui.reset(); tourGo(tour.start()); ($('#tnext') as HTMLButtonElement).focus(); };
  $('#tourbtn').onclick = startTour; $('#tnext').onclick = () => tourGo(tour.next()); $('#tprev').onclick = () => tourGo(tour.prev()); $('#texit').onclick = () => { tourGo(tour.stop()); $('#tourbtn').focus(); };
  tPause.onclick = () => { tour.pause(!tour.paused); tourButtons(); };
  $('#twalk').onclick = () => { const s = STOPS[tour.i], p = s && (nav.search(s.find ?? s.walk ?? '')[0]?.place ?? null); if (!p) return; tourGo(tour.stop()); walk(p); };
  tourEl.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); tourGo(tour.stop()); } });
  // the map stops drawing when idle, so the tour keeps its own clock
  setInterval(() => { if (!tour.on || document.hidden) return; const e = tour.tick(0.25); if (e) tourGo(e); }, 250);

  // ---- switching between the map and walking
  const ready = () => { input.setEnabled(mode === 'play' && !modal()); orbit.enabled = mode === 'map' && !modal(); };
  const from = { p: new THREE.Vector3(), q: new THREE.Quaternion(), fov: 42 };
  const setMode = (k: Mode) => {
    mode = k; const map = k === 'map' || k === 'leave'; document.body.dataset.mode = map ? 'map' : 'walk'; $('#explore').hidden = k !== 'map'; $('#tourbtn').hidden = k !== 'map' || tour.on; $('#credit').hidden = !map; $('#hud').hidden = map; $('#touch').hidden = map || !touch; $('#mini').hidden = !S.minimap; labels.show(k === 'map');
    $('#m-map').setAttribute('aria-pressed', String(map)); $('#m-walk').setAttribute('aria-pressed', String(!map)); canvas.setAttribute('aria-label', map ? '3D map of the campus. Drag to move, scroll to zoom, hold Shift and drag to rotate. Arrow keys also move the map.' : 'Walking view of the campus'); canvas.classList.remove('over');
    hover = null; hoverFx.set([]); pickFx.set(k === 'map' && ui.selected?.b ? [ui.selected.b] : []); matchFx.set(k === 'map' ? [...matches].map((i) => byId.get(i)!) : []);
    if (route) drawRoute(route.pts); dirty = true; scaleT = 0; wake(1); ready();
  };
  const begin = (k: 'enter' | 'leave', T: number) => { from.p.copy(cam.position); from.q.copy(cam.quaternion); from.fov = cam.fov; trans = 0; transId++; transT = S.reducedMotion ? 0.001 : T; setMode(k); };
  /** drops to walking height, at a chosen place or wherever the character already stands */
  // major mapped roads (11 m and wider: Stevens Creek, Stelling, Bubb, McClellan, Mary, Highway 85) for the traffic sound
  const arterials = m.roads.filter((x) => x[1] >= 11).flatMap((x) => x[2].slice(1).map((q, i) => [x[2][i], q] as [P2, P2])); let roadD = 999, ambT = 0;
  const roadDist = (e: number, n: number) => { let d = 1e9; for (const [a, c] of arterials) { const dx = c[0] - a[0], dy = c[1] - a[1], t = Math.max(0, Math.min(1, ((e - a[0]) * dx + (n - a[1]) * dy) / (dx * dx + dy * dy || 1))); d = Math.min(d, Math.hypot(a[0] + dx * t - e, a[1] + dy * t - n)); } return d; };
  /** where the map was before walking, restored on return unless the walk went far from where it started */
  let mapBefore: { pose: Pose; at: P2 } | null = null;
  let walkWait = false;
  const walk = (p: Place | null, then?: () => void) => {
    if (mode !== 'map') return;
    if (!ph) { if (walkWait) return; walkWait = true; hint('Loading walking…', 30); physics.then(() => { $('#hint').classList.remove('on'); walk(p, then); }, () => hint('Walking could not load. Check the connection and reload.', 6)).finally(() => (walkWait = false)); return; } snd.start(); snd.rain(S.weather === 'rain' ? 1 : 0); mapBefore = { pose: { ...orbit.cur }, at: [0, 0] };
    if (p) {
      const a = nav.approach(p); let ok = false; if (player.bike) { player.dismount(); bikeM.root.visible = !!player.bike; }
      for (const R of [0, 1, 2, 3.5, 5, 7]) for (let i = 0; i < (R ? 10 : 1) && !ok; i++) { const x = a[0] + Math.cos(i * 0.628) * R, z = -a[1] + Math.sin(i * 0.628) * R; ok = !nav.buildingAt(x, -z) && player.place(x, z, Math.atan2(p.at[0] - x, -p.at[1] - z)); }
      if (!ok) return hint('There is no clear standing spot mapped beside this building.'); player.grounded = true; clear();
    }
    then?.();
    const g = route && progress(route, [player.pos.x, -player.pos.z]).rest[1]; if (g) player.heading = player.prevHeading = Math.atan2(g[0] - player.pos.x, -g[1] - player.pos.z);
    if (mapBefore) mapBefore.at = [player.pos.x, player.pos.z]; pos.copy(player.pos); player.prev.copy(player.pos); input.yaw = player.heading; input.pitch = 0.1; begin('enter', 2.6); canvas.focus({ preventScroll: true }); $('#keys').classList.remove('off'); setTimeout(() => $('#keys').classList.add('off'), 12000);
  };
  const toMap = () => { if (mode !== 'play') return; const a = Math.PI - input.yaw, back = mapBefore && !route && Math.hypot(player.pos.x - mapBefore.at[0], player.pos.z - mapBefore.at[1]) < 60 ? mapBefore.pose : null; orbit.jump(back ?? { x: player.pos.x, z: player.pos.z, dist: route ? 320 : 260, az: Math.atan2(Math.sin(a), Math.cos(a)), tilt: 0.9 }); mapBefore = null; begin('leave', 2.1); };
  const show = (id: string) => { const d = $<HTMLDialogElement>(id); if (!d.open) d.showModal(); ready(); wake(); };
  const look = () => { $<HTMLDialogElement>('#dlg-pause').close(); openCustomizer(loadLook(), (l) => { if (l) av.setLook(l); ready(); wake(); }); ready(); };
  const bike = () => { if (player.bike) { const e = player.dismount(); if (e) hint(e); else bikeM.root.visible = false; } else { const e = player.mount(); if (e) hint(e); else { bikeM.root.visible = true; av.root.position.set(0, 0, 0); } } document.querySelectorAll('[data-act=bike]').forEach((x) => (x.textContent = player.bike ? 'Get off' : 'Bike')); };
  const act = (a: string) => {
    if (a === 'dev') { dev.toggle(); wake(1); return; } if (modal()) return;
    if (a === 'pause') { if (mode === 'map' && (ui.selected || matches.size)) ui.reset(); else show('#dlg-pause'); return; }
    if (a === 'map') return mode === 'map' ? walk(null) : toMap(); if (mode !== 'play') return;
    if (a === 'bike') bike(); else if (a === 'view') { first = !first; av.setFirstPerson(first); } else if (a === 'reset') { player.restore(); hint('Returned to your last safe position.'); } else if (a === 'wave') gesture = 1.8;
    else if (a === 'interact') { const n = [...props.labels].sort((x, y) => Math.hypot(x.x - player.pos.x, x.z - player.pos.z) - Math.hypot(y.x - player.pos.x, y.z - player.pos.z))[0], d = b.doors.map((x) => ({ x, d: Math.hypot(x.pos[0] - player.pos.x, -x.pos[1] - player.pos.z) })).sort((x, y) => x.d - y.d)[0]; if (d && d.d < 4) hint(`${byId.get(d.x.id)!.name || 'This building'}: interiors are not modelled.`); else if (n && Math.hypot(n.x - player.pos.x, n.z - player.pos.z) < 9) hint(n.text); else hint('Nothing to interact with here.'); }
  };
  const input = new Input(canvas, S, act, $('#pad'), $('#knob'), $('#tjump')); document.querySelectorAll<HTMLElement>('[data-act]').forEach((x) => x.addEventListener('click', () => { act(x.dataset.act!); x.blur(); }));
  const form = $<HTMLFormElement>('#settings'), tintFar = () => { forest.farMat.uniforms.tint.value.copy(sky.far); const pools = scene.getObjectByName('lampPools'); if (pools) pools.visible = sky.dark; }; tintFar(); sky.onChange = () => { tintFar(); dirty = true; wake(); };
  const clockOut = $('#clock-out'), fmtClock = (h: number) => { const H = Math.floor(h), M = Math.round((h - H) * 60); return `${((H + 11) % 12) + 1}:${String(M).padStart(2, '0')} ${H < 12 ? 'AM' : 'PM'}`; };
  const setClock = () => { S.lightMode = 'clock'; const el = sky.setClock(S.clock, S.realSun ? new Date() : undefined); clockOut.textContent = `${fmtClock(S.clock)} · sun ${Math.round(el)}°`; tintFar(); dirty = true; wake(); };
  clockOut.textContent = fmtClock(S.clock);
  // the real sun right now: today's date and the current Cupertino time (the slider shows it rounded to its 15-minute steps)
  $('#clock-now').onclick = () => { S.realSun = true; S.clock = Math.round(pacificHours() * 4) / 4; const f = form.elements; (f.namedItem('realSun') as HTMLInputElement).checked = true; (f.namedItem('clock') as HTMLInputElement).value = String(S.clock); setClock(); save(); };
  /** applies a preset without a reload; only multisampling and leaf density wait for the next load */
  const setQuality = (k: Quality) => {
    q = Q[k]; scale = Math.min(devicePixelRatio, q.dpr); under.q = q.under; park.parked.group.visible = furn.bicycles.visible = k !== 'low'; /* parked cars are decoration: off on Low */ dirty = true; scaleT = 0; wake(1);
    if (q.aa !== AA || q.dens !== DENS) hint('Most settings changed now. Edge smoothing and leaf detail change after a reload.', 4);
  };
  const setTime = (k: TimeKey) => { S.time = k; S.lightMode = 'preset'; sky.set(k); tintFar(); (form.elements.namedItem('time') as HTMLSelectElement).value = k; dirty = true; wake(); };
  window.addEventListener('keydown', (e) => {
    const typing = e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName); if (e.ctrlKey || e.metaKey || e.altKey || typing || modal()) return;
    if (e.key === '/' && mode === 'map') { e.preventDefault(); ui.focus(); } else if (e.code === 'KeyN' && mode === 'map') orbit.face(0);
    else if (e.code === 'KeyH') photo(!document.body.classList.contains('photo'));
    else if (e.code === 'KeyC' && dev.on) { const f = nav.buildingAt(player.pos.x, -player.pos.z), v = cam.position; void navigator.clipboard?.writeText(JSON.stringify({ cam: v.toArray().map((n) => +n.toFixed(2)), orbit: orbit.cur, yaw: +input.yaw.toFixed(3), feature: f?.id ?? null })).then(() => hint('Camera pose copied.'), () => undefined); }
  });
  /** photography mode: hides every control and label; the data attribution stays, as its licences require */
  const photo = (on: boolean) => { document.body.classList.toggle('photo', on); $('#photo-exit').hidden = !on; if (on) { ui.choose(null); hint('Photography mode. Press H or use the button to show the interface.', 3); } redraw(); dirty = true; wake(); };
  $('#photo-exit').onclick = () => photo(false); $('#p-photo').onclick = () => { $<HTMLDialogElement>('#dlg-pause').close(); photo(true); };
  $('#m-map').onclick = toMap; $('#m-walk').onclick = () => walk(null); let offlineUI: (() => Promise<void>) | null = null; $('#m-set').onclick = () => { show('#dlg-pause'); offlineUI ??= bindOfflineSettings($('#offline')); void offlineUI(); }; $('#credits').onclick = () => show('#dlg-credits'); $('#p-look').onclick = look; $('#p-reset').onclick = () => { $<HTMLDialogElement>('#dlg-pause').close(); player.restore(); }; $('#gstop').onclick = clear;
  const overview = (): Pose => ({ ...OVERVIEW, dist: innerWidth < innerHeight ? 1350 : OVERVIEW.dist });
  $('#c-north').onclick = () => orbit.face(0); $('#c-tilt').onclick = () => orbit.face(orbit.cur.az, orbit.cur.tilt > 0.15 ? 0 : 0.9); $('#c-in').onclick = () => orbit.flyTo({ dist: orbit.goal.dist / 1.7 }); $('#c-out').onclick = () => orbit.flyTo({ dist: orbit.goal.dist * 1.7 }); $('#c-home').onclick = () => orbit.flyTo(overview());
  // time of day: a short menu rather than cycling through eight presets
  const tb = $('#c-time'), menu = $('#times'), timeItems = TIME_KEYS.map((k) => { const b = document.createElement('button'); b.type = 'button'; b.role = 'menuitemradio'; b.textContent = TIME_NAMES[k]; b.dataset.k = k; b.onclick = () => { setTime(k); save(); close(); tb.focus(); }; menu.append(b); return b; });
  const close = () => { menu.hidden = true; tb.setAttribute('aria-expanded', 'false'); };
  tb.onclick = () => { if (!menu.hidden) return close(); for (const b of timeItems) b.setAttribute('aria-checked', String(b.dataset.k === S.time)); menu.hidden = false; tb.setAttribute('aria-expanded', 'true'); timeItems[TIME_KEYS.indexOf(S.time)].focus(); };
  menu.addEventListener('keydown', (e) => { const i = timeItems.indexOf(document.activeElement as HTMLButtonElement); if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); timeItems[(i + (e.key === 'ArrowDown' ? 1 : timeItems.length - 1)) % timeItems.length].focus(); } else if (e.key === 'Escape') { e.stopPropagation(); close(); tb.focus(); } });
  document.addEventListener('pointerdown', (e) => { if (!menu.hidden && !menu.contains(e.target as Node) && e.target !== tb && !tb.contains(e.target as Node)) close(); });
  document.querySelectorAll('dialog').forEach((d) => { d.addEventListener('close', () => { ready(); wake(); if (mode === 'play') canvas.focus(); }); d.querySelector<HTMLButtonElement>('.close')?.addEventListener('click', () => d.close()); });
  for (const el of form.elements as unknown as Iterable<HTMLInputElement | HTMLSelectElement>) { const k = el.name as keyof typeof S; if (!k || !(k in S)) continue; /* the clock's <output> and buttons are form elements too: writing S[''] into it showed "undefined" */ if (el instanceof HTMLInputElement && el.type === 'checkbox') el.checked = S[k] as boolean; else el.value = String(S[k]); el.addEventListener('input', () => { (S as unknown as Record<string, unknown>)[k] = el instanceof HTMLInputElement ? (el.type === 'checkbox' ? el.checked : +el.value) : el.value; save(); if (k === 'time') setTime(S.time); if (k === 'clock' || (k === 'realSun' && S.lightMode === 'clock')) setClock(); if (k === 'weather') { sky.setWeather(S.weather); snd.rain(S.weather === 'rain' ? 1 : 0); } if (k === 'quality') setQuality(S.quality); if (k === 'minimap') $('#mini').hidden = !S.minimap; snd.apply(); }); }
  form.addEventListener('submit', (e) => e.preventDefault());
  av.onStep = () => { const s = ter.surface(player.pos.x, player.pos.z), inB = nav.buildingAt(player.pos.x, -player.pos.z); snd.step(!inB && s.grass > 0.5 ? 'grass' : !inB && s.bed > 0.5 ? 'bed' : 'hard', Math.hypot(player.vel.x, player.vel.z)); };
  const resize = () => { const W = innerWidth, H = innerHeight; r.setSize(W, H, false); cam.aspect = W / H; orbit.resize(W, H); cam.updateProjectionMatrix(); dirty = true; wake(); }; window.addEventListener('resize', resize); resize();
  let lost = false; canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost = true; hint('Graphics were interrupted. Restoring…', 60); }); canvas.addEventListener('webglcontextrestored', () => location.reload());

  // ---- walking camera
  /* scratch vectors reused every frame, so walking and flying allocate nothing per frame */ const T1 = new THREE.Vector3(), T2 = new THREE.Vector3(), T3 = new THREE.Vector3(), FP = new THREE.Vector3();
  const camP = new THREE.Vector3(), tgt = new THREE.Vector3(), walkQ = new THREE.Quaternion(), look4 = new THREE.Matrix4(), UP = new THREE.Vector3(0, 1, 0); let dist = 4.3;
  const follow = (dt: number, snap = false) => {
    const y = input.yaw, pi = input.pitch, ride = !!player.bike, dir = T1.set(Math.sin(y) * Math.cos(pi), -Math.sin(pi), Math.cos(y) * Math.cos(pi)); head.copy(pos); head.y += ride ? 1.5 : 1.48;
    if (first) { const f = T2.set(Math.sin(player.heading), 0, Math.cos(player.heading)); camP.copy(pos).addScaledVector(f, ride ? 0.2 : 0.1); camP.y += ride ? 1.62 : 1.64; tgt.copy(camP).add(dir); return; }
    const right = T2.set(-Math.cos(y), 0, Math.sin(y)), sh = ph ? ph.cameraCast(head, right, 0.42) : 0.42, o = T3.copy(head).addScaledVector(right, sh * 0.9), want = input.zoom * (ride ? 1.25 : 1), back = dir.negate(), hit = Math.max(0.35, ph ? ph.cameraCast(o, back, want) : want); dist = snap ? hit : hit < dist ? Math.max(hit, dist - dt * 30) : dist + (hit - dist) * (1 - Math.exp(-dt * 5)); if (hit < dist) dist = hit; camP.copy(o).addScaledVector(back, dist); camP.y = Math.max(camP.y, ter.at(camP.x, camP.z) + 0.25); tgt.copy(o).addScaledVector(back, -4); av.root.visible = dist > 0.7;
  };
  /** Between the two cameras: cross the ground first, then come down, so the view arrives from above rather than through a wall. */
  // Flights between the air and the ground follow one curve through a waypoint chosen so the camera stays out of tree crowns, buildings and the ground.
  const way = new THREE.Vector3(), bq = new THREE.Vector3(); let wayFor = -1, transId = 0;
  const crown = (q: THREE.Vector3) => { for (const t of forest.items) { if (Math.abs(q.x - t.x) > t.r + 1 || Math.abs(q.z - t.z) > t.r + 1) continue; const dx = (q.x - t.x) / (t.r + 0.9), dz = (q.z - t.z) / (t.r + 0.9), dy = (q.y - (t.y + t.h * 0.6)) / (t.h * 0.42 + 0.9); if (dx * dx + dy * dy + dz * dz < 1) return true; } return false; };
  const bez = (a: THREE.Vector3, w: THREE.Vector3, z: THREE.Vector3, u: number, o: THREE.Vector3) => o.copy(a).multiplyScalar((1 - u) ** 2).addScaledVector(w, 2 * u * (1 - u)).addScaledVector(z, u * u);
  const pickWay = (a: THREE.Vector3, z: THREE.Vector3, zq: THREE.Quaternion) => {
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(zq), az0 = Math.atan2(-f.x, -f.z), D = THREE.MathUtils.clamp(a.distanceTo(z) * 0.3, 20, 90), R = Math.PI / 180, c: { w: THREE.Vector3; cost: number }[] = [];
    [0, 40, -40, 80, -80, 130, -130, 180].forEach((o, i) => [22, 36, 50, 64, 80].forEach((el, j) => { const az = az0 + o * R; c.push({ w: new THREE.Vector3(Math.cos(el * R) * Math.sin(az), Math.sin(el * R), Math.cos(el * R) * Math.cos(az)).multiplyScalar(D).add(z), cost: Math.ceil(i / 2) + j * 0.9 }); }));
    let best = c[0].w, bestHits = Infinity; const prev = new THREE.Vector3();
    for (const { w } of c.sort((x, y) => x.cost - y.cost)) {
      let hits = 0; bez(a, w, z, 0.3, prev);
      for (let k = 1; k <= 42 && hits < bestHits; k++) { const u = 0.3 + (0.7 * k) / 42; bez(a, w, z, u, bq); if (crown(bq) || (u < 0.97 && bq.y < ter.at(bq.x, bq.z) + 0.8) || (k % 2 === 0 && !!ph?.blocked(prev, bq))) hits++; if (k % 2 === 0) prev.copy(bq); }
      if (hits < bestHits) { bestHits = hits; best = w; } if (!hits) break;
    }
    way.copy(best);
  };
  const blend = (e: number, a: THREE.Vector3, aq: THREE.Quaternion, z: THREE.Vector3, zq: THREE.Quaternion) => {
    if (wayFor !== transId) { wayFor = transId; pickWay(a, z, zq); }
    // paced on a log scale, so the long drop from altitude is quick and the last metres are slow
    const D = Math.max(4, a.distanceTo(z) / 2.5), f = (k: number) => (Math.pow(D, 1 - k) - 1) / (D - 1); bez(a, way, z, 1 - f(e), cam.position); cam.quaternion.slerpQuaternions(aq, zq, e * e * (3 - 2 * e));
  };
  // metres per pixel at the focus of the view, rounded to a readable length of at most 110 px
  const scaleEl = $('#scale'), scaleI = scaleEl.querySelector('i')!, scaleTx = scaleEl.querySelector('span')!; let scaleKey = '';
  const scaleBar = (d: number) => { const mpp = (2 * d * Math.tan((cam.fov * Math.PI) / 360)) / innerHeight, nice = [2000, 1000, 500, 200, 100, 50, 20, 10, 5].find((m) => m / mpp <= 110) ?? 5, w = Math.round(nice / mpp), t = nice >= 1000 ? `${nice / 1000} km` : `${nice} m`; if (`${w}${t}` !== scaleKey) { scaleKey = `${w}${t}`; scaleI.style.width = `${w}px`; scaleTx.textContent = t; } };
  const fovWalk = () => (innerWidth < innerHeight ? 70 : 58);
  const lens = (map: boolean, d: number, fov: number) => { cam.near = map ? Math.max(0.3, d * 0.02) : 0.12; cam.far = map ? 16000 : 1400; cam.fov = fov; cam.updateProjectionMatrix(); sky.range(map, d); if (ctx) ctx.far.visible = map; };

  // ---- loop
  let last = performance.now(), acc = 0, frameMs = 17, scaleT = 0, scale: number = Math.min(devicePixelRatio, q.dpr), fc = 0, frames = 0, still = false, vote = 0, shadowK = 0, dbg: { p: THREE.Vector3; t: THREE.Vector3 } | null = null; const frust = new THREE.Frustum(), projView = new THREE.Matrix4(); let jetOn = false; const shadowAt = new THREE.Vector3(), needle = $<HTMLElement>('#c-north svg'), tiltB = $('#c-tilt');
  const frame = (now: number) => {
    requestAnimationFrame(frame); if (lost) return; const ms = now - last, dt = Math.min(0.1, ms / 1000); last = now; const onMap = mode === 'map' && !dbg;
    // the map only draws while something changes, plus one final frame at full resolution
    if (onMap) { if (orbit.update(dt)) wake(0.35); if (hintT > 0 && (hintT -= dt) <= 0) $('#hint').classList.remove('on'); awake -= dt; if (awake <= 0 && !dirty && !rain.mesh.visible) { /* falling rain keeps the map animating; everything else idles */ if (still && !redrawQ) return; still = true; redrawQ = false; } else { if (still) frameMs = 17; still = false; } } else still = false;
    dev.frame(ms); frames++; frameMs = frameMs * 0.95 + Math.min(100, ms) * 0.05; time += dt; if (!onMap) { wind.value = time; if (S.treeMotion) sway.value = time; }
    // character
    acc = Math.min(acc + (modal() || mode !== 'play' ? 0 : dt), STEP * 6); let land = 0; while (acc >= STEP) { player.step(input.enabled ? input.intent() : { ...IDLE, yaw: input.yaw }); land = Math.max(land, player.landing); acc -= STEP; } const a = acc / STEP;
    pos.lerpVectors(player.prev, player.pos, a); const dh = Math.atan2(Math.sin(player.heading - player.prevHeading), Math.cos(player.heading - player.prevHeading)), bk = player.bike; rider.position.copy(pos); rider.rotation.set(0, player.prevHeading + dh * a, bk ? -bk.lean : 0); gesture = Math.max(0, gesture - dt);
    if (bk) { const f = T1.set(Math.sin(player.heading), 0, Math.cos(player.heading)), A = ph?.ground(pos.x + f.x * 0.55, pos.y + 0.9, pos.z + f.z * 0.55, 2) ?? null, B = ph?.ground(pos.x - f.x * 0.5, pos.y + 0.9, pos.z - f.z * 0.5, 2) ?? null; if (A !== null && B !== null && Math.abs(A - B) < 0.6) rider.rotation.x = -Math.atan2(A - B, 1.05); bikeM.pose(bk.roll, bk.crank, bk.steer); if (bk.speed > 1 && !input.enabled) bk.speed *= 0.98; }
    const sp = Math.hypot(player.vel.x, player.vel.z); if (!modal() && mode !== 'map') av.update(dt, { speed: bk ? 0 : sp, turn: player.turn, grounded: player.grounded, vy: player.vel.y, landing: land, gesture, riding: bk ? { crank: bk.crank, lean: bk.lean, steer: bk.steer, coast: bk.coast } : null });
    if (bk && mode === 'play' && performance.now() - input.lastInput > 1200) { const e = Math.atan2(Math.sin(player.heading - input.yaw), Math.cos(player.heading - input.yaw)); input.yaw += e * (1 - Math.exp(-dt * 1.6)); }
    // camera
    let reach = orbit.cur.dist; av.root.visible = true;
    if (mode === 'map') { cam.position.copy(orbit.pos); cam.quaternion.copy(orbit.quat); lens(true, reach, orbit.fov); }
    else {
      follow(dt, mode !== 'play'); walkQ.setFromRotationMatrix(look4.lookAt(camP, tgt, UP));
      if (mode === 'play') { cam.position.copy(camP); cam.quaternion.copy(walkQ); lens(false, 0, fovWalk()); }
      else {
        trans = Math.min(1, trans + dt / transT); const e = trans * trans * (3 - 2 * trans), enter = mode === 'enter'; if (enter) blend(e, from.p, from.q, camP, walkQ); else blend(1 - e, orbit.pos, orbit.quat, from.p, from.q);
        reach = Math.max(6, cam.position.distanceTo(pos)); lens(true, reach, from.fov + ((enter ? fovWalk() : orbit.fov) - from.fov) * e); cam.near = reach > 9 ? reach * 0.45 : 0.3; cam.updateProjectionMatrix(); /* foliage between the camera and the character is cut away */ if (trans >= 1) setMode(enter ? 'play' : 'map');
      }
    }
    if (dbg) { cam.position.copy(dbg.p); cam.lookAt(dbg.t); reach = dbg.p.y > 40 ? dbg.p.distanceTo(dbg.t) : 0; lens(reach > 0, reach, reach > 0 ? orbit.fov : fovWalk()); }
    { const gy = player.grounded ? pos.y : ph ? ph.ground(pos.x, pos.y + 0.3, pos.z, 4) : null; blob.visible = av.root.visible && gy !== null; if (gy !== null) { const h = Math.max(0, pos.y - gy); blob.position.set(pos.x, gy + 0.015, pos.z); blob.rotation.y = player.heading; blob.scale.set(0.62, 1, bk ? 1.7 : 0.72); blob.material.opacity = Math.max(0, 1 - h * 1.2); } }
    cam.updateMatrixWorld(); sky.mesh.position.copy(cam.position); if (!onMap) sky.mat.uniforms.t.value = time * 0.00035;
    // detail follows the character when walking and the centre of the map when flying
    const wide = dbg ? reach > 0 : mode !== 'play', fp = dbg ? (wide ? dbg.t : dbg.p) : mode === 'map' ? FP.set(orbit.cur.x, ter.at(orbit.cur.x, orbit.cur.z), orbit.cur.z) : pos; forest.nearDist = !wide || reach < 170 ? q.near : 0; if (forest.update(cam, fp, dirty, wide)) dirty = true;
    groundFar.visible = wide && reach > 190; groundNear.visible = !groundFar.visible; under.group.visible = !wide || reach < 150; if (under.group.visible) under.update(fp);
    if (wide) { // whole-campus shadows from afar, a tighter and sharper window as the view comes down
      const k = reach > 560 ? 4 : reach > 330 ? 3 : reach > 190 ? 2 : 1; if (k === 4) shadowAt.set(40, 8, 110); else shadowAt.copy(fp); if (k !== shadowK) { shadowK = k; dirty = true; } if (sky.follow(shadowAt, [0, 110, 190, 320, 500][k], Math.min(q.mapShadow, r.capabilities.maxTextureSize))) dirty = true;
    } else { shadowK = 0; const ahead = cam.getWorldDirection(T1).setY(0).normalize(); if (sky.follow(T2.copy(fp).addScaledVector(ahead, q.r * 0.45), q.r, q.shadow)) dirty = true; }
    // the fountain jet animates only when it is on screen and close enough to see
    if (!onMap) { frust.setFromProjectionMatrix(projView.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)); jetOn = props.jetUpdate(dt, { frustum: frust, eye: cam.position }); }
    // resolution: lower while moving on slow hardware, full as soon as the map is at rest
    const max = Math.min(devicePixelRatio, q.dpr); scaleT += dt; if (scaleT > 1.2 && !document.hidden && !still) {
      // a few fixed levels, and a move only after two checks agree: every change reallocates the canvas, which stalls the GPU for a frame
      scaleT = 0; const L = [1, 0.86, 0.72], i = L.reduce((b, l, k) => (Math.abs(l * max - scale) < Math.abs(L[b] * max - scale) ? k : b), 0), want = frameMs > 24 ? Math.min(2, i + 1) : frameMs < 17.4 ? Math.max(0, i - 1) : i;
      vote = want === i ? 0 : vote + (want > i ? 1 : -1); if (Math.abs(vote) >= 2) { scale = L[want] * max; vote = 0; } else scale = L[i] * max;
    } const res = still ? Math.min(2.5, max * q.still) : scale; if (Math.abs(r.getPixelRatio() - res) > 0.005) r.setPixelRatio(res);
    if (wide) { if (dirty) r.shadowMap.needsUpdate = true; dirty = false; } else { fc++; if (dirty || S.quality !== 'low' || fc % 2 === 0) { r.shadowMap.needsUpdate = dirty || sp > 0.02 || !player.grounded || fc % 3 === 0; dirty = false; } }
    if (route && mode === 'map') { const rw = Math.max(0.5, reach * 0.0042); if (Math.abs(rw / routeW - 1) > 0.2) { routeW = rw; drawRoute(route.pts); } }
    if (pin.visible) { const k = mode === 'map' ? Math.max(1, reach * 0.02) : 1; pin.scale.setScalar(k); pin.rotation.y = onMap ? 0 : time * 1.2; pin.position.y = surfaceY(pin.position.x, -pin.position.z) + (k > 1 ? k * 0.5 : 2.6) + (S.reducedMotion || onMap ? 0 : Math.sin(time * 2) * 0.12); }
    // fine building detail only near the camera: past a few hundred metres it is smaller than a pixel
    for (const d of details) { const s = d.geometry.boundingSphere!; d.visible = cam.position.distanceTo(s.center) - s.radius < 330; }
    if (rain.update(dt, cam.position, S.weather === 'rain' && !S.reducedMotion && S.quality !== 'low' ? 1 : 0, sky.dark)) weather.t.value = rain.time; /* no falling streaks on Low or with reduced motion; the wet ground stays */
    ctx?.update(cam.position); models.update(cam.position, dt); if (park.parked.group.visible && park.parked.update(cam.position)) dirty = true;
    r.info.reset(); r.render(scene, cam);
    if (mode === 'map') {
      labels.move('you', [player.pos.x, player.pos.y + 2.1, player.pos.z]); const f = new Set(matches); if (ui.selected) f.add(ui.selected.id); if (hover) f.add(hover); if (dest) f.add(dest.id); for (const id of tripIds) f.add(id); const pinned = [ui.selected?.id, dest?.id, ...tripIds].filter((v): v is string => !!v), inset = ui.panelInset(), ctl = ctlBox(), block = [inset.left ? { l: 0, t: 0, r: inset.left, b: innerHeight } : inset.bottom ? { l: 0, t: innerHeight - inset.bottom, r: innerWidth, b: innerHeight } : null, ctl, ...topBox()].filter((v) => !!v) as { l: number; t: number; r: number; b: number }[]; if (!dbg) labels.update(cam, innerWidth, innerHeight, reach, f, matches.size > 0, pinned, block);
      scaleBar(reach); needle.style.transform = `rotate(${(-orbit.cur.az * 180) / Math.PI}deg)`; const flat = orbit.cur.tilt < 0.15; tiltB.textContent = flat ? '3D' : '2D'; tiltB.setAttribute('aria-label', flat ? 'Tilt the view' : 'Look straight down');
    }
    T1.set(FOUNTAIN.e - cam.position.x, 0, -FOUNTAIN.n - cam.position.z).normalize(); T2.setFromMatrixColumn(cam.matrixWorld, 0); snd.update(dt, mode === 'play' ? Math.hypot(pos.x - FOUNTAIN.e, pos.z + FOUNTAIN.n) : 999, bk, T1.dot(T2));
    if ((ambT -= dt) <= 0) { ambT = 0.5; roadD = mode === 'play' ? roadDist(pos.x, -pos.z) : 999; } snd.ambient(dt, roadD, mode === 'play' && !sky.dark && S.weather !== 'rain' && S.weather !== 'fog'); if (!onMap && hintT > 0 && (hintT -= dt) <= 0) $('#hint').classList.remove('on');
    uiT += dt; if (uiT > 0.15 && mode === 'play') { uiT = 0; const inside = nav.buildingAt(pos.x, -pos.z); let near = inside; if (!near) { let bd = 14; for (const x of named) { if (x.style === 'canopy') continue; for (const o of x.outline) { const d = Math.hypot(o[0] - pos.x, o[1] + pos.z); if (d < bd) { bd = d; near = x; } } } } const quad = Math.abs(pos.x - 7) < 18 && Math.abs(pos.z + 5) < 15; $('#where').textContent = quad ? 'Main Quad' : near ? near.name.replace(/^Building /, '') : ''; if (S.minimap) mini.drawMini(); dev.text(r, cam, pos, player.heading, forest.nearCount, near ? `${near.id} ${near.name}` : 'none');
      if (route && dest) { const g = progress(route, [pos.x, -pos.z]); $('#gturn').textContent = g.turn === 'Continue to the marker' ? (nav.verified(dest) ? `${dest.sub} ahead` : 'Entrance not documented: head for the marker') : g.turn; $('#gdist').textContent = `${Math.round(g.remaining)} m`; const e = pin.position; if (Math.hypot(e.x - pos.x, e.z - pos.z) < 3.2 && tripNext.length) { const nx = tripNext.shift()!, was = dest.name; const x = go(nx, noSteps); hint(x ?? `Reached ${was}. Next: ${nx.name}`, 4); } else if (Math.hypot(e.x - pos.x, e.z - pos.z) < 3.2) { hint(nav.verified(dest) ? `You have arrived at the ${dest.name}.` : `You have reached the mapped path nearest ${dest.name}.`, 5); clear(); } else if (g.off > 7) { off += 0.15; /* this block runs every 0.15 s */ if (off > 1.2 && time - rerouted > 4) { off = 0; rerouted = time; const x = go(dest, noSteps); hint(x ?? 'Off the route. New route from here.', 3); } } else { off = 0; mini.route = { ...route, pts: g.rest }; drawRoute(g.rest); } } }
    else if (mode === 'map') dev.text(r, cam, pos, player.heading, forest.nearCount, hover ?? 'none');
  };
  // static scenery: work out each local matrix once instead of on every frame (measured: about 0.9 ms of CPU per frame for 1,100 objects).
  // These groups never move after loading (checked by tests/browser/phase6.mjs "static"); animated parts move in shaders or instance buffers.
  const frozen = [groundNear, groundFar, lots, fields, bmesh, props.group, furn.bicycles, forest.group, under.group, ...(ctx ? [ctx.group] : [])];
  for (const o of frozen) { o.traverse((x) => { x.updateMatrix(); x.matrixAutoUpdate = false; }); o.updateMatrixWorld(true); }
  // the scene itself never moves; left automatic it marks every object's world matrix stale each frame (measured 1.0 ms → 0.25 ms per update)
  scene.updateMatrix(); scene.matrixAutoUpdate = false;
  bar.style.width = '100%'; cam.position.copy(orbit.pos); cam.quaternion.copy(orbit.quat); lens(true, 1000, orbit.fov); cam.updateMatrixWorld(); forest.update(cam, new THREE.Vector3(), true, true); await r.compileAsync(scene, cam); setMode('map'); $('#modes').hidden = false; requestAnimationFrame(frame);
  // ?place=campus-center is the share link; #Library links from before still open
  let linked: Place | null = null; const asked = params.get('place');
  if (asked) { linked = nav.bySlug(asked); if (!linked) setTimeout(() => hint(`That link names a place we don't have (“${asked.slice(0, 40)}”). Showing the whole campus.`, 6), 900); }
  else try { if (location.hash.length > 1) linked = nav.search(decodeURIComponent(location.hash.slice(1)))[0]?.place ?? null; } catch { /* malformed link */ }
  setTimeout(() => { $('#load').classList.add('gone'); setTimeout(() => ($('#load').hidden = true), 750); if (linked) ui.choose(linked); else if (!ui.selected) orbit.flyTo(overview()); }, 60);
  if (params.has('test')) Object.assign(window, { __sim: { get trip() { return { stops: trip.stops.map((p) => p.name), next: tripNext.map((p) => p.name), shown: tripShown, line: ribbon.visible, dest: dest?.name ?? null }; }, get pin() { return [pin.position.x, pin.position.z]; }, get ph() { return ph; }, physics, frozen, player, nav, cam, m, ter, b, r, dev, hl: { hover: hoverFx, pick: pickFx, match: matchFx }, models, park, furn, rain, classes, root: scene, setQuality, setWeather: (w: typeof S.weather) => { S.weather = w; sky.setWeather(w); }, setClock: (h: number, today = false) => { S.clock = h; S.realSun = today; setClock(); }, input, orbit, labels, ui, sky, forest, ctx, walk: () => walk(null), walkAt: (n: string) => walk(nav.search(n)[0]?.place ?? null), toMap, go: (n: string) => { const p = nav.search(n)[0]?.place; return p ? go(p, false) : 'none'; }, view: (p: number[] | null, t?: number[]) => { dbg = p && t ? { p: new THREE.Vector3(...(p as [number, number, number])), t: new THREE.Vector3(...(t as [number, number, number])) } : null; dirty = true; labels.show(!dbg && mode === 'map'); wake(); }, yaw: (v: number, p = 0.1) => { input.yaw = v; input.pitch = p; }, get mode() { return mode; }, get frames() { return frames; }, get hover() { return hover; }, get idle() { return still; }, get jetOn() { return jetOn; }, get route() { return route; }, aim: () => (route ? (progress(route, [player.pos.x, -player.pos.z]).rest.find((p) => Math.hypot(p[0] - player.pos.x, p[1] + player.pos.z) > 0.8) ?? null) : null), setTime, tour, startTour, viewOf: (n: string) => { const p = nav.search(n)[0]?.place; return p?.b ? viewOf(p) : null; }, viewCache, crowns, layers: { ground: groundNear, groundFar, buildings: bmesh, props: props.group, lots, sports: fields, forestNear: forest.near.flatMap((n) => [n.leaf, n.wood]), forestFar: forest.far, forestAround: forest.around, under: under.group, ctx: ctx?.group, sky: sky.mesh } } });
}

boot().catch((e: unknown) => { if (e instanceof NoWebGL) return flat(params.has('2d') ? 'Flat map.' : FLAT_NOTICE).catch(fail); fail(e); $('#useflat').hidden = false; });
