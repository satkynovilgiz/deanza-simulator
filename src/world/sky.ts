import * as THREE from 'three';
import { sunDirection } from '../geo';
/** Real sun positions at the campus for 12 August 2018, the date of the plaza reference panorama (PDT = UTC-7). */
export const TIMES = { morning: '2018-08-12T16:30:00Z', afternoon: '2018-08-12T22:15:00Z', sunset: '2018-08-13T02:20:00Z' } as const;
export type TimeKey = keyof typeof TIMES;
const LOOK = {
  morning: { sun: 0xffe9c8, i: 3.5, top: 0x3f78bd, mid: 0x8db8df, hor: 0xd9e3e6, amb: 1.25, fog: 0xcbd9e2, exp: 1.18 },
  afternoon: { sun: 0xfff1d8, i: 4.1, top: 0x2f6db8, mid: 0x7fb0de, hor: 0xd2e0e8, amb: 1.35, fog: 0xc6d8e6, exp: 1.18 },
  sunset: { sun: 0xffb877, i: 3.9, top: 0x3a5d9a, mid: 0xd09a86, hor: 0xffb36b, amb: 1.4, fog: 0xdcb9a0, exp: 1.3 },
} as const;
export class Sky {
  sun = new THREE.DirectionalLight(0xffffff, 3); hemi = new THREE.HemisphereLight(0xbcd6f2, 0x8a7a60, 1); dir = new THREE.Vector3(); mesh: THREE.Mesh; mat: THREE.ShaderMaterial; private env: THREE.WebGLRenderTarget | null = null; private last = new THREE.Vector3(1e9, 0, 0);
  constructor(private scene: THREE.Scene, private r: THREE.WebGLRenderer, noise: THREE.Texture, shadow: number) {
    this.mat = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { top: { value: new THREE.Color() }, mid: { value: new THREE.Color() }, hor: { value: new THREE.Color() }, sunC: { value: new THREE.Color() }, sd: { value: this.dir }, nz: { value: noise }, t: { value: 0 }, hills: { value: 1 } },
      vertexShader: 'varying vec3 d; void main(){ d = position; vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position,1.); gl_Position = p.xyww; }',
      fragmentShader: `varying vec3 d; uniform vec3 top,mid,hor,sunC,sd; uniform sampler2D nz; uniform float t, hills;
      void main(){ vec3 v = normalize(d); float y = max(v.y, 0.); vec3 c = mix(hor, mid, smoothstep(0., .22, y)); c = mix(c, top, smoothstep(.12, .85, y));
        float s = max(dot(v, sd), 0.); c += sunC * (.16 * pow(s, 4.) + .25 * pow(s, 90.)) + sunC * 5. * smoothstep(.99985, .99995, s);
        if (v.y > .03) { // clouds; skipped below the horizon, which the map mostly sees
        vec2 u = v.xz / (v.y + .16); float n = texture2D(nz, u * .035 + t).r * .5 + texture2D(nz, u * vec2(.09,.16) + t * 1.6).r * .32 + texture2D(nz, u * vec2(.3,.4)).r * .18;
        float cl = smoothstep(.60, .76, n) * smoothstep(.03, .25, v.y) * .62; c = mix(c, mix(vec3(1.), sunC, .25) * (.92 + .25 * s), cl); }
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
    const L = LOOK[k]; this.dir.set(...sunDirection(new Date(TIMES[k]))).normalize(); this.sun.color.set(L.sun); this.sun.intensity = L.i; this.hemi.intensity = L.amb * 1.35; this.hemi.color.set(L.mid).lerp(new THREE.Color(0xffffff), 0.45);
    const u = this.mat.uniforms; u.top.value.set(L.top); u.mid.value.set(L.mid); u.hor.value.set(L.hor); u.sunC.value.set(L.sun); (this.scene.fog as THREE.Fog).color.set(L.fog); this.r.toneMappingExposure = L.exp;
    const p = new THREE.PMREMGenerator(this.r), sc = new THREE.Scene(), me = new THREE.Mesh(this.mesh.geometry, this.mat), gr = new THREE.Mesh(new THREE.CircleGeometry(40, 24), new THREE.MeshBasicMaterial({ color: 0x8f8779 })); gr.rotation.x = -Math.PI / 2; gr.position.y = -1.5; sc.add(me, gr);
    const e = p.fromScene(sc, 0.02, 0.1, 100); this.env?.dispose(); this.env = e; this.scene.environment = e.texture; this.scene.environmentIntensity = 0.5; p.dispose(); this.last.x = 1e9;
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
