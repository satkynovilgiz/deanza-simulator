import * as THREE from 'three';
import { sunDirection } from '../geo';
import { glow, interior } from './materials';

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
export class Sky {
  sun = new THREE.DirectionalLight(0xffffff, 3); hemi = new THREE.HemisphereLight(0xbcd6f2, 0x8a7a60, 1); dir = new THREE.Vector3(); mesh: THREE.Mesh; mat: THREE.ShaderMaterial; key: TimeKey = 'afternoon'; far = new THREE.Color(); private env: THREE.WebGLRenderTarget | null = null; private last = new THREE.Vector3(1e9, 0, 0);
  constructor(private scene: THREE.Scene, private r: THREE.WebGLRenderer, noise: THREE.Texture, shadow: number) {
    this.mat = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { top: { value: new THREE.Color() }, mid: { value: new THREE.Color() }, hor: { value: new THREE.Color() }, sunC: { value: new THREE.Color() }, sd: { value: this.dir }, nz: { value: noise }, t: { value: 0 }, hills: { value: 1 }, disc: { value: 1 }, stars: { value: 0 } },
      vertexShader: 'varying vec3 d; void main(){ d = position; vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position,1.); gl_Position = p.xyww; }',
      fragmentShader: `varying vec3 d; uniform vec3 top,mid,hor,sunC,sd; uniform sampler2D nz; uniform float t, hills, disc, stars;
      void main(){ vec3 v = normalize(d); float y = max(v.y, 0.); vec3 c = mix(hor, mid, smoothstep(0., .22, y)); c = mix(c, top, smoothstep(.12, .85, y));
        float s = max(dot(v, sd), 0.); c += disc * (sunC * (.16 * pow(s, 4.) + .25 * pow(s, 90.)) + sunC * 5. * smoothstep(.99985, .99995, s));
        if (stars > 0. && v.y > .02) { vec3 g = floor(v * 420.); float h = fract(sin(dot(g, vec3(12.99, 78.23, 37.72))) * 43758.55); c += vec3(.85, .9, 1.) * step(.9965, h) * (h - .9965) * 260. * stars * smoothstep(.02, .25, v.y); }
        if (v.y > .03) { // clouds; skipped below the horizon, which the map mostly sees
        vec2 u = v.xz / (v.y + .16); float n = texture2D(nz, u * .035 + t).r * .5 + texture2D(nz, u * vec2(.09,.16) + t * 1.6).r * .32 + texture2D(nz, u * vec2(.3,.4)).r * .18;
        float cl = smoothstep(.60, .76, n) * smoothstep(.03, .25, v.y) * .62; c = mix(c, mix(mix(vec3(1.), sunC, .25) * (.92 + .25 * s), top * 1.6 + hor * .25, 1. - disc), cl); }
        // coast-range silhouette to the south-west, visible in the aerial reference
        float az = atan(v.x, -v.z); float w = smoothstep(1.2, .2, abs(abs(az) - 2.35)) * step(az, 0.); float hill = .018 + w * (.035 + .012 * sin(az * 9.) + .006 * sin(az * 23. + 1.)); c = mix(c, mix(hor, vec3(.30,.40,.47), .55), smoothstep(hill + .003, hill, v.y) * hills);
        gl_FragColor = vec4(c, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 24), this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 10; scene.add(this.mesh, this.hemi, this.sun, this.sun.target);
    const s = this.sun.shadow; this.sun.castShadow = shadow > 0; s.mapSize.set(shadow || 1, shadow || 1); s.camera.near = 1; s.camera.far = 320; s.bias = -0.0006; s.normalBias = 0.05; s.radius = 2.5; scene.fog = new THREE.Fog(0xffffff, 140, 900);
  }
  set(k: TimeKey) {
    const L = LOOK[k], R = Math.PI / 180; this.key = k;
    // after sunset the shadows come from the moon or the afterglow, not from a sun below the ground
    if (L.key) { const [el, az] = L.key; this.dir.set(Math.cos(el * R) * Math.sin(az * R), Math.sin(el * R), -Math.cos(el * R) * Math.cos(az * R)); } else this.dir.set(...sunDirection(new Date(TIMES[k]))).normalize();
    this.sun.color.set(L.sun); this.sun.intensity = L.i; this.sun.shadow.intensity = L.shadow ?? 1; this.hemi.intensity = L.amb * 1.35; this.hemi.color.set(L.mid).lerp(new THREE.Color(0xffffff), L.glow ? 0.2 : 0.45);
    const u = this.mat.uniforms; u.top.value.set(L.top); u.mid.value.set(L.mid); u.hor.value.set(L.hor); u.sunC.value.set(L.sun); u.disc.value = L.disc ?? 1; u.stars.value = L.stars ?? 0; (this.scene.fog as THREE.Fog).color.set(L.fog); this.r.toneMappingExposure = L.exp; glow.value = L.glow ?? 0; interior.value = 0.24 * L.amb * (1 - (L.glow ?? 0) * 0.85); this.far.set(L.far);
    const p = new THREE.PMREMGenerator(this.r), sc = new THREE.Scene(), me = new THREE.Mesh(this.mesh.geometry, this.mat), gr = new THREE.Mesh(new THREE.CircleGeometry(40, 24), new THREE.MeshBasicMaterial({ color: 0x8f8779 })); gr.rotation.x = -Math.PI / 2; gr.position.y = -1.5; sc.add(me, gr);
    const e = p.fromScene(sc, 0.02, 0.1, 100); this.env?.dispose(); this.env = e; this.scene.environment = e.texture; this.scene.environmentIntensity = L.glow ? 0.5 * (1 - L.glow * 0.9) : 0.5; p.dispose(); this.last.x = 1e9;
  }
  /** near views fade into haze within a kilometre; the map view keeps the valley and the real hills visible */
  range(map: boolean, dist: number) { const f = this.scene.fog as THREE.Fog; f.near = map ? 500 + dist * 1.2 : 140; f.far = map ? 9500 + dist : 900; this.mat.uniforms.hills.value = map ? 0 : 1; }
  /** keeps the shadow window around the focus, snapped to texels; returns true when the map must be redrawn */
  follow(p: THREE.Vector3, r: number, size: number) {
    const s = this.sun, c = s.shadow.camera; if (s.shadow.mapSize.x !== size) { s.shadow.mapSize.set(size, size); s.shadow.map?.dispose(); s.shadow.map = null; this.last.x = 1e9; } if (c.right !== r) { c.left = -r; c.right = r; c.top = r; c.bottom = -r; c.updateProjectionMatrix(); this.last.x = 1e9; }
    const move = Math.max(3, r * 0.06); if (this.last.distanceToSquared(p) < move * move) return false; this.last.copy(p); const texel = (2 * r) / s.shadow.mapSize.x, back = Math.max(160, r * 1.7), m = new THREE.Matrix4().lookAt(this.dir, new THREE.Vector3(), new THREE.Vector3(0, 1, 0)), q = p.clone().applyMatrix4(m.clone().invert()); q.x = Math.round(q.x / texel) * texel; q.y = Math.round(q.y / texel) * texel; q.applyMatrix4(m);
    s.target.position.copy(q); s.position.copy(q).addScaledVector(this.dir, back); c.far = back * 2; c.updateProjectionMatrix(); s.shadow.normalBias = Math.max(0.05, texel * 0.9); s.target.updateMatrixWorld(); s.updateMatrixWorld(); return true;
  }
}
