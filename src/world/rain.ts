import * as THREE from 'three';

/**
 * Light rain: thin streaks in a 50 m box that follows the camera, animated entirely on the GPU (one draw call, no per-frame uploads).
 * Streaks wrap inside the box, so there is no visible start or end of the rain. Simulated, not live weather.
 */
export class Rain {
  mesh: THREE.LineSegments; private u = { t: { value: 0 }, c: { value: new THREE.Vector3() }, k: { value: 0 }, col: { value: new THREE.Color(0xc8d2dc) } };
  constructor(count = 2600, public box = 50, public height = 30) {
    // per vertex: `end` is 0 for the head of a streak and 1 for its tail; `spd` is the drop's speed factor
    const p = new Float32Array(count * 6), end = new Float32Array(count * 2), spd = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) { const x = Math.random() * box, y = Math.random() * height, z = Math.random() * box, sp = 0.75 + Math.random() * 0.5; p.set([x, y, z, x, y, z], i * 6); end[i * 2 + 1] = 1; spd[i * 2] = spd[i * 2 + 1] = sp; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    g.setAttribute('end', new THREE.BufferAttribute(end, 1)); g.setAttribute('spd', new THREE.BufferAttribute(spd, 1));
    const m = new THREE.ShaderMaterial({
      uniforms: { ...this.u, box: { value: box }, hgt: { value: height } }, transparent: true, depthWrite: false, fog: false,
      vertexShader: `attribute float end, spd; uniform float t, box, hgt; uniform vec3 c; varying float a;
        void main() {
          vec3 q = position; q.y = mod(q.y - t * 9. * spd, hgt); vec2 o = c.xz - box * .5; q.xz = mod(q.xz - o, box) + o; q.y += c.y - hgt * .45;
          q += vec3(.06, .55, .02) * end * spd; // tail: up and slightly up-wind, length from the drop's speed and a 1/60 s exposure
          float d = length(q - cameraPosition); a = smoothstep(box * .5, box * .2, d) * smoothstep(.6, 2.5, d);
          gl_Position = projectionMatrix * viewMatrix * vec4(q, 1.); }`,
      fragmentShader: 'uniform float k; uniform vec3 col; varying float a; void main() { gl_FragColor = vec4(col, a * .32 * k); }',
    });
    this.mesh = new THREE.LineSegments(g, m); this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = 6; this.mesh.name = 'rain';
  }
  /** `k`: intensity 0-1 (0 hides it); call every frame while it rains */
  update(dt: number, cam: THREE.Vector3, k: number, dark: boolean) {
    this.mesh.visible = k > 0.01; if (!this.mesh.visible) return false; this.u.t.value += dt; this.u.c.value.copy(cam); this.u.k.value = k; this.u.col.value.setHex(dark ? 0x6c7684 : 0xc8d2dc); return true;
  }
  get time() { return this.u.t.value; }
}
