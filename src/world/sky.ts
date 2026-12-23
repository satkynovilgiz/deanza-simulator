import * as THREE from 'three';
import { sunDirection } from '../geo';
import { glow, interior, weather } from './materials';
const ORIGIN = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);

/** Atmospheric perspective: on top of the linear fog that hides the far edge of the world, a faint exponential haze scaled to the fog range,
 *  so mid-distance buildings and trees lose a little contrast instead of staying crisp up to the fog line. The fog ramp is eased, so its start is not a visible line. */
THREE.ShaderChunk.fog_fragment = `#ifdef USE_FOG
  #ifdef FOG_EXP2
    float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
  #else
    float fogT = smoothstep( fogNear, fogFar, vFogDepth ), haze = 1.0 - exp( - vFogDepth / max( fogFar * 1.4, 1.0 ) );
    float fogFactor = max( fogT, haze * 0.3 );
  #endif
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
#endif`;
/** Real sun positions at the campus for 12 August 2018, the date of the plaza reference panorama (PDT = UTC-7).
 *  Sun elevation: dawn 9°, morning 36°, midday 68°, afternoon 55°, golden 14°, sunset 7.5°, blue hour −5°, night −21°. */
export const TIMES = { dawn: '2018-08-12T14:15:00Z', morning: '2018-08-12T16:30:00Z', midday: '2018-08-12T20:15:00Z', afternoon: '2018-08-12T22:15:00Z', golden: '2018-08-13T01:45:00Z', sunset: '2018-08-13T02:20:00Z', dusk: '2018-08-13T03:25:00Z', night: '2018-08-13T05:00:00Z' } as const;
export type TimeKey = keyof typeof TIMES;
export const TIME_NAMES: Record<TimeKey, string> = { dawn: 'Early morning', morning: 'Morning', midday: 'Midday', afternoon: 'Afternoon', golden: 'Golden hour', sunset: 'Sunset', dusk: 'Blue hour', night: 'Night' };
/** `glow`: windows and lamps (0 by day). `stars`, `disc`: sky details. `key`: once the sun is down the key light is the moon or the western afterglow, given as [elevation°, azimuth°].
 *  `far`: tint for distant tree billboards, which are not lit. */
type Look = { sun: number; i: number; top: number; mid: number; hor: number; amb: number; fog: number; exp: number; far: number; glow?: number; stars?: number; disc?: number; key?: [number, number]; shadow?: number };
const LOOK: Record<TimeKey, Look> = {
  dawn: { sun: 0xffd4ac, i: 2.7, top: 0x46719f, mid: 0xa9bcd3, hor: 0xf0d6bd, amb: 1.15, fog: 0xd3cfc9, exp: 1.22, far: 0xe6d6c2 },
  morning: { sun: 0xffe9c8, i: 3.5, top: 0x3f78bd, mid: 0x8db8df, hor: 0xd9e3e6, amb: 1.25, fog: 0xcbd9e2, exp: 1.18, far: 0xf2e6d0 },
  midday: { sun: 0xfff6ea, i: 4.2, top: 0x2b69b6, mid: 0x7aaede, hor: 0xcfdfea, amb: 1.3, fog: 0xc5d8e7, exp: 1.12, far: 0xf6f3e2 },
  afternoon: { sun: 0xfff1d8, i: 4.1, top: 0x2f6db8, mid: 0x7fb0de, hor: 0xd2e0e8, amb: 1.35, fog: 0xc6d8e6, exp: 1.18, far: 0xf4f0dc },
  golden: { sun: 0xffd09a, i: 3.9, top: 0x3b66a6, mid: 0xaab4c4, hor: 0xf2c896, amb: 1.3, fog: 0xd9c7ae, exp: 1.24, far: 0xeac69c },
  sunset: { sun: 0xffb877, i: 3.9, top: 0x3a5d9a, mid: 0xd09a86, hor: 0xffb36b, amb: 1.4, fog: 0xdcb9a0, exp: 1.3, far: 0xe0b08a, glow: 0.15 },
  dusk: { sun: 0x9db0dc, i: 0.45, top: 0x1d2d5a, mid: 0x4b5f92, hor: 0xd59b7c, amb: 0.62, fog: 0x59647f, exp: 1.45, far: 0x6c7690, glow: 0.75, stars: 0.12, disc: 0, key: [24, -70], shadow: 0.5 },
  night: { sun: 0x8fa6d8, i: 0.32, top: 0x050916, mid: 0x0d162c, hor: 0x2b3047, amb: 0.36, fog: 0x161c2b, exp: 1.65, far: 0x2e3546, glow: 1, stars: 1, disc: 0, key: [38, 145], shadow: 0.6 },
};
/** Simulated weather presets. They change light, sky, fog and surfaces; they are not live or forecast weather. */
export const WEATHER = { clear: 'Clear California daylight', partly: 'Partly cloudy', overcast: 'Overcast', rain: 'Light rain', fog: 'Morning fog' } as const;
export type Weather = keyof typeof WEATHER;
/** cover: cloud cover 0-1; sun, shadow: multipliers; grey: how far sky and fog move to grey; fog: multiplier on the fog distances; wet: wet surfaces 0-1 */
export const WX: Record<Weather, { cover: number; sun: number; shadow: number; grey: number; fog: number; wet: number }> = {
  clear: { cover: 0, sun: 1, shadow: 1, grey: 0, fog: 1, wet: 0 },
  partly: { cover: 0.38, sun: 0.9, shadow: 0.85, grey: 0.08, fog: 0.9, wet: 0 },
  overcast: { cover: 1, sun: 0.2, shadow: 0.15, grey: 0.62, fog: 0.55, wet: 0 },
  rain: { cover: 1, sun: 0.13, shadow: 0.1, grey: 0.72, fog: 0.38, wet: 1 },
  fog: { cover: 0.7, sun: 0.4, shadow: 0.35, grey: 0.5, fog: 0.1, wet: 0.2 },
};
/** presets ordered by sun elevation, separately for the morning and the evening sky */
const AM: [number, TimeKey][] = [[-21, 'night'], [-5, 'dusk'], [9, 'dawn'], [36, 'morning'], [68, 'midday']], PM: [number, TimeKey][] = [[-21, 'night'], [-5, 'dusk'], [7.5, 'sunset'], [14, 'golden'], [55, 'afternoon'], [68, 'midday']];
const mixHex = (a: number, b: number, k: number) => new THREE.Color(a).lerp(new THREE.Color(b), k).getHex();
/** the look for a sun elevation in degrees: linear between the two neighbouring presets */
export function lookAt(el: number, morning: boolean): Look {
  const A = morning ? AM : PM; let i = 0; while (i < A.length - 2 && el > A[i + 1][0]) i++;
  const [e0, k0] = A[i], [e1, k1] = A[i + 1], k = Math.max(0, Math.min(1, (el - e0) / (e1 - e0))), a = LOOK[k0], b = LOOK[k1], n = (x: number | undefined, y: number | undefined, d: number) => (x ?? d) + ((y ?? d) - (x ?? d)) * k;
  const L: Look = { sun: mixHex(a.sun, b.sun, k), i: n(a.i, b.i, 0), top: mixHex(a.top, b.top, k), mid: mixHex(a.mid, b.mid, k), hor: mixHex(a.hor, b.hor, k), amb: n(a.amb, b.amb, 0), fog: mixHex(a.fog, b.fog, k), exp: n(a.exp, b.exp, 0), far: mixHex(a.far, b.far, k), glow: n(a.glow, b.glow, 0), stars: n(a.stars, b.stars, 0), disc: n(a.disc, b.disc, 1), shadow: n(a.shadow, b.shadow, 1) };
  if (el < -1) L.key = (el < -5 ? LOOK.night.key : LOOK.dusk.key); // below the horizon the key light is the moon or afterglow, as in the presets
  return L;
}
const nearestKey = (el: number, morning: boolean): TimeKey => (morning ? AM : PM).reduce((b, x) => (Math.abs(x[0] - el) < Math.abs(b[0] - el) ? x : b))[1];
/** the current wall-clock time in Cupertino, in hours (14.5 = 2:30 PM) */
export function pacificHours(now = new Date()): number {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hourCycle: 'h23', hour: 'numeric', minute: 'numeric' }).formatToParts(now).map((x) => [x.type, +x.value]));
  return p.hour + p.minute / 60;
}
/** UTC instant for a wall-clock time in Cupertino (America/Los_Angeles, daylight saving included) on the given calendar date */
export function pacific(date: Date, hours: number): Date {
  const y = date.getUTCFullYear(), mo = date.getUTCMonth(), d = date.getUTCDate(), guess = Date.UTC(y, mo, d, Math.floor(hours), Math.round((hours % 1) * 60));
  const f = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }), p = Object.fromEntries(f.formatToParts(new Date(guess)).map((x) => [x.type, +x.value]));
  const wall = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute); return new Date(guess + (guess - wall));
}
export class Sky {
  sun = new THREE.DirectionalLight(0xffffff, 3); hemi = new THREE.HemisphereLight(0xbcd6f2, 0x8a7a60, 1); dir = new THREE.Vector3(); mesh: THREE.Mesh; mat: THREE.ShaderMaterial; key: TimeKey = 'afternoon'; far = new THREE.Color(); clock: number | null = null; date: Date | null = null; weather: Weather = 'clear'; wet = 0; dark = false; onChange?: () => void;
  private map = true; private dist = 1000; private envIntensity = 0.5; private envAt = 0; private envT = 0; private env: THREE.WebGLRenderTarget | null = null; private last = new THREE.Vector3(1e9, 0, 0);
  constructor(private scene: THREE.Scene, private r: THREE.WebGLRenderer, noise: THREE.Texture, shadow: number) {
    this.mat = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { top: { value: new THREE.Color() }, mid: { value: new THREE.Color() }, hor: { value: new THREE.Color() }, sunC: { value: new THREE.Color() }, sd: { value: this.dir }, nz: { value: noise }, t: { value: 0 }, hills: { value: 1 }, disc: { value: 1 }, stars: { value: 0 }, cover: { value: 0 } },
      vertexShader: 'varying vec3 d; void main(){ d = position; vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position,1.); gl_Position = p.xyww; }',
      fragmentShader: `varying vec3 d; uniform vec3 top,mid,hor,sunC,sd; uniform sampler2D nz; uniform float t, hills, disc, stars, cover;
      void main(){ vec3 v = normalize(d); float y = max(v.y, 0.); vec3 c = mix(hor, mid, smoothstep(0., .22, y)); c = mix(c, top, smoothstep(.12, .85, y));
        float s = max(dot(v, sd), 0.); c += disc * (sunC * (.16 * pow(s, 4.) + .25 * pow(s, 90.)) + sunC * 5. * smoothstep(.99985, .99995, s));
        if (stars > 0. && v.y > .02) { vec3 g = floor(v * 420.); float h = fract(sin(dot(g, vec3(12.99, 78.23, 37.72))) * 43758.55); c += vec3(.85, .9, 1.) * step(.9965, h) * (h - .9965) * 260. * stars * smoothstep(.02, .25, v.y); }
        if (v.y > .03) { // clouds; skipped below the horizon, which the map mostly sees
        vec2 u = v.xz / (v.y + .16); float n = texture2D(nz, u * .035 + t).r * .5 + texture2D(nz, u * vec2(.09,.16) + t * 1.6).r * .32 + texture2D(nz, u * vec2(.3,.4)).r * .18;
        float cl = smoothstep(.60 - cover * .42, .76 - cover * .3, n) * smoothstep(.03, .25, v.y) * (.62 + cover * .38); vec3 cc = mix(mix(vec3(1.), sunC, .25) * (.92 + .25 * s), top * 1.6 + hor * .25, 1. - disc); c = mix(c, mix(cc, mid * (.95 + .2 * n), cover * .8), cl); }
        // coast-range silhouette to the south-west, visible in the aerial reference
        float az = atan(v.x, -v.z); float w = smoothstep(1.2, .2, abs(abs(az) - 2.35)) * step(az, 0.); float hill = .018 + w * (.035 + .012 * sin(az * 9.) + .006 * sin(az * 23. + 1.)); c = mix(c, mix(hor, vec3(.30,.40,.47), .55), smoothstep(hill + .003, hill, v.y) * hills);
        gl_FragColor = vec4(c, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 24), this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 10; scene.add(this.mesh, this.hemi, this.sun, this.sun.target);
    const s = this.sun.shadow; this.sun.castShadow = shadow > 0; s.mapSize.set(shadow || 1, shadow || 1); s.camera.near = 1; s.camera.far = 320; s.bias = -0.0006; s.normalBias = 0.05; s.radius = 2.5; scene.fog = new THREE.Fog(0xffffff, 140, 900);
  }
  /** an artistic preset: the eight looks of Phase 4, each at a fixed sun position on the reference date */
  set(k: TimeKey) {
    const L = LOOK[k], R = Math.PI / 180; this.key = k; this.clock = null;
    // after sunset the shadows come from the moon or the afterglow, not from a sun below the ground
    if (L.key) { const [el, az] = L.key; this.dir.set(Math.cos(el * R) * Math.sin(az * R), Math.sin(el * R), -Math.cos(el * R) * Math.cos(az * R)); } else this.dir.set(...sunDirection(new Date(TIMES[k]))).normalize();
    this.apply(L);
  }
  /** Real sun: the computed sun position at the campus for a local (Pacific) time of day on a date, with the look blended between the presets
   *  by sun elevation, morning and evening separately. `date` defaults to the reference date of the presets. */
  setClock(hours: number, date: Date = new Date(TIMES.midday)) {
    const t = pacific(date, hours), sd = new THREE.Vector3(...sunDirection(t)).normalize(), el = Math.asin(sd.y) / (Math.PI / 180), L = lookAt(el, hours < 12.5);
    this.clock = hours; this.date = date; this.key = nearestKey(el, hours < 12.5);
    if (L.key) { const R = Math.PI / 180, [e2, az] = L.key; this.dir.set(Math.cos(e2 * R) * Math.sin(az * R), Math.sin(e2 * R), -Math.cos(e2 * R) * Math.cos(az * R)); } else this.dir.copy(sd);
    this.apply(L, true); return el;
  }
  /** simulated weather on top of the time of day; never a forecast or live conditions */
  setWeather(w: Weather) { this.weather = w; if (this.clock !== null) this.setClock(this.clock, this.date ?? undefined); else this.set(this.key); }
  private apply(L0: Look, soon = false) {
    const W = WX[this.weather], L = { ...L0 }, grey = new THREE.Color(), cg = (h: number, to: number, k: number) => grey.set(h).lerp(new THREE.Color(to), k).getHex();
    if (W.grey) { const lum = L.glow && L.glow > 0.5 ? 0x22262e : 0xaab0b6; L.top = cg(L.top, lum, W.grey); L.mid = cg(L.mid, lum, W.grey * 0.9); L.hor = cg(L.hor, lum, W.grey * 0.8); L.fog = cg(L.fog, lum, W.grey * 0.85); L.far = cg(L.far, lum, W.grey * 0.6); L.amb *= 1 + W.grey * 0.12; }
    L.i *= W.sun; L.shadow = (L.shadow ?? 1) * W.shadow; this.wet = W.wet; weather.wet.value = W.wet; weather.sky.value.set(L.hor).lerp(new THREE.Color(L.top), 0.3).multiplyScalar(L.glow && L.glow > 0.5 ? 0.5 : 1);
    this.sun.color.set(L.sun); this.sun.intensity = L.i; this.sun.shadow.intensity = L.shadow; this.hemi.intensity = L.amb * 1.35; this.hemi.color.set(L.mid).lerp(new THREE.Color(0xffffff), L.glow ? 0.2 : 0.45);
    const u = this.mat.uniforms; u.top.value.set(L.top); u.mid.value.set(L.mid); u.hor.value.set(L.hor); u.sunC.value.set(L.sun); u.disc.value = (L.disc ?? 1) * (1 - Math.min(1, W.cover * 1.1)); u.stars.value = (L.stars ?? 0) * (1 - W.cover); u.cover.value = W.cover; (this.scene.fog as THREE.Fog).color.set(L.fog); this.r.toneMappingExposure = L.exp; glow.value = L.glow ?? 0; interior.value = 0.24 * L.amb * (1 - (L.glow ?? 0) * 0.85); this.far.set(L.far); this.dark = (L.glow ?? 0) > 0.5;
    this.envIntensity = L.glow ? 0.5 * (1 - L.glow * 0.9) : 0.5; this.range(this.map, this.dist);
    // the reflection probe is the costly part: while a slider is dragged it is rebuilt at most every 200 ms, and once more when it stops
    const now = performance.now(); clearTimeout(this.envT); if (soon && now - this.envAt < 200) { this.envT = window.setTimeout(() => this.rebuildEnv(), 200); return; } this.rebuildEnv();
  }
  private rebuildEnv() {
    this.envAt = performance.now(); const p = new THREE.PMREMGenerator(this.r), sc = new THREE.Scene(), me = new THREE.Mesh(this.mesh.geometry, this.mat), gr = new THREE.Mesh(new THREE.CircleGeometry(40, 24), new THREE.MeshBasicMaterial({ color: 0x8f8779 })); gr.rotation.x = -Math.PI / 2; gr.position.y = -1.5; sc.add(me, gr);
    const e = p.fromScene(sc, 0.02, 0.1, 100); this.env?.dispose(); this.env = e; this.scene.environment = e.texture; this.scene.environmentIntensity = this.envIntensity; p.dispose(); gr.geometry.dispose(); (gr.material as THREE.Material).dispose(); this.last.x = 1e9; this.onChange?.();
  }
  /** near views fade into haze within a kilometre; the map view keeps the valley and the real hills visible */
  range(map: boolean, dist: number) { this.map = map; this.dist = dist; const f = this.scene.fog as THREE.Fog, k = WX[this.weather].fog; f.near = (map ? 500 + dist * 1.2 : 140) * k; f.far = (map ? 9500 + dist : 900) * Math.max(k * (map ? 0.8 : 1), map ? 0.07 : 0.2); /* fog: about 0.7 km from the air, 180 m on foot */ this.mat.uniforms.hills.value = map ? 0 : 1 - Math.min(1, WX[this.weather].grey * 1.3); }
  /** keeps the shadow window around the focus, snapped to texels; returns true when the map must be redrawn */
  private fm = new THREE.Matrix4(); private fi = new THREE.Matrix4(); private fq = new THREE.Vector3();
  follow(p: THREE.Vector3, r: number, size: number) {
    const s = this.sun, c = s.shadow.camera; if (s.shadow.mapSize.x !== size) { s.shadow.mapSize.set(size, size); s.shadow.map?.dispose(); s.shadow.map = null; this.last.x = 1e9; } if (c.right !== r) { c.left = -r; c.right = r; c.top = r; c.bottom = -r; c.updateProjectionMatrix(); this.last.x = 1e9; }
    const move = Math.max(3, r * 0.06); if (this.last.distanceToSquared(p) < move * move) return false; this.last.copy(p); const texel = (2 * r) / s.shadow.mapSize.x, back = Math.max(160, r * 1.7), m = this.fm.lookAt(this.dir, ORIGIN, UP), q = this.fq.copy(p).applyMatrix4(this.fi.copy(m).invert()); q.x = Math.round(q.x / texel) * texel; q.y = Math.round(q.y / texel) * texel; q.applyMatrix4(m);
    s.target.position.copy(q); s.position.copy(q).addScaledVector(this.dir, back); c.far = back * 2; c.updateProjectionMatrix(); s.shadow.normalBias = Math.max(0.05, texel * 0.9); s.target.updateMatrixWorld(); s.updateMatrixWorld(); return true;
  }
}
