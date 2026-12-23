import * as THREE from 'three';
import { rng, type Manifest } from './data';
import type { Terrain } from './terrain';
import { sway, type Tex } from './materials';

interface Arch { H: number; R: number; leaf: THREE.BufferGeometry; wood: THREE.BufferGeometry; tex: string; /** medium distance: about a third of the leaf cards, the same outline */ mid?: THREE.BufferGeometry }
type N3 = [number, number, number];
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

class G {
  p: number[] = []; n: number[] = []; u: number[] = []; c: number[] = []; i: number[] = [];
  card(o: THREE.Vector3, x: THREE.Vector3, y: THREE.Vector3, nf: (p: THREE.Vector3) => N3, shade: (p: THREE.Vector3) => number) {
    const s = this.p.length / 3;
    for (const [a, b] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]) {
      const p = o.clone().addScaledVector(x, a).addScaledVector(y, b), k = shade(p);
      this.p.push(p.x, p.y, p.z); this.n.push(...nf(p)); this.u.push(a + 0.5, b + 0.5); this.c.push(k, k, k);
    }
    this.i.push(s, s + 1, s + 2, s, s + 2, s + 3);
  }
  tube(a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number, k = 7) {
    const d = b.clone().sub(a), L = d.length(); d.normalize();
    const x = (Math.abs(d.y) > 0.9 ? V(1, 0, 0) : V(0, 1, 0)).cross(d).normalize(), y = d.clone().cross(x), s = this.p.length / 3;
    for (let j = 0; j < 2; j++) for (let i = 0; i <= k; i++) {
      const q = (i / k) * Math.PI * 2, v = x.clone().multiplyScalar(Math.cos(q)).addScaledVector(y, Math.sin(q)), p = (j ? b : a).clone().addScaledVector(v, j ? r1 : r0), c = j ? 1 : 0.85;
      this.p.push(p.x, p.y, p.z); this.n.push(v.x, v.y, v.z); this.u.push((i / k) * 2, (j * L) / 2); this.c.push(c, c, c);
    }
    for (let i = 0; i < k; i++) this.i.push(s + i, s + i + 1, s + k + 1 + i, s + i + 1, s + k + 2 + i, s + k + 1 + i);
  }
  /** widening at the foot of a trunk and a few roots running into the ground, so the trunk does not stand on the surface like a pole */
  flare(r: number, seed: number, roots = 5) {
    const q = rng(seed); this.tube(V(0, -0.35, 0), V(0, r * 1.6, 0), r * 1.75, r * 1.02, 10);
    for (let i = 0; i < roots; i++) { const a = (i / roots) * 6.28 + q() * 0.8, L = r * (2.2 + q() * 1.6); this.tube(V(Math.cos(a) * r * 0.5, r * 0.55, Math.sin(a) * r * 0.5), V(Math.cos(a) * L, -0.12, Math.sin(a) * L), r * 0.42, r * 0.08, 5); }
  }
  /** every `keep`-th card, each grown by `grow` about its own centre: the same crown outline from fewer cards, for medium distances */
  thin(keep: number, grow: number) {
    const o = new G();
    for (let q = 0; q * 6 < this.i.length; q += keep) {
      const v = this.i[q * 6], c = [0, 1, 2].map((k) => (this.p[v * 3 + k] + this.p[(v + 2) * 3 + k]) / 2), s = o.p.length / 3;
      for (let j = 0; j < 4; j++) { for (let k = 0; k < 3; k++) o.p.push(c[k] + (this.p[(v + j) * 3 + k] - c[k]) * grow); o.n.push(...this.n.slice((v + j) * 3, (v + j) * 3 + 3)); o.u.push(...this.u.slice((v + j) * 2, (v + j) * 2 + 2)); o.c.push(...this.c.slice((v + j) * 3, (v + j) * 3 + 3)); }
      o.i.push(s, s + 1, s + 2, s, s + 2, s + 3);
    }
    return o.geo();
  }
  geo() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3)); g.setIndex(this.i); return g;
  }
}

function conifer(seed: number, H: number, R: number): Arch {
  const r = rng(seed), leaf = new G(), wood = new G(), base = H * 0.1, lv = 30;
  wood.flare(0.55, seed, 6); wood.tube(V(0, -0.4, 0), V(0, H * 0.45, 0), 0.55, 0.32, 9); wood.tube(V(0, H * 0.45, 0), V(0, H * 0.97, 0), 0.32, 0.04);
  for (let l = 0; l < lv; l++) {
    const t = l / (lv - 1), y = base + (H - base) * t ** 0.92, rad = R * (1 - t) ** 0.8 * (0.82 + 0.34 * r()) + 0.3, n = t > 0.85 ? 4 : 6, q0 = r() * 6.28;
    for (let i = 0; i < n; i++) {
      const q = q0 + (i / n) * 6.28 + (r() - 0.5) * 0.5, L = rad * (0.85 + 0.35 * r()), dr = -0.28 - 0.25 * r() + t * 0.55;
      const dir = V(Math.cos(q) * Math.cos(dr), Math.sin(dr), Math.sin(q) * Math.cos(dr)), side = V(-Math.sin(q), 0, Math.cos(q)), o = V(0, y, 0).addScaledVector(dir, L * 0.5);
      const sh = (p: THREE.Vector3) => 0.42 + 0.58 * Math.min(1, Math.hypot(p.x, p.z) / (rad * 0.9 + 0.01));
      const nf = (p: THREE.Vector3): N3 => { const m = V(p.x / R, 0.35 + t * 0.4, p.z / R).normalize(); return [m.x, m.y, m.z]; };
      const up = side.multiplyScalar(0.8).addScaledVector(V(0, 1, 0), 0.5 * (i % 2 ? 1 : -1)).normalize();
      leaf.card(o, dir.clone().multiplyScalar(L), up.multiplyScalar(L * 0.85 + 0.5), nf, sh);
    }
  }
  return { H, R, leaf: leaf.geo(), wood: wood.geo(), tex: 'needle', mid: leaf.thin(2, 1.3) };
}

function broad(seed: number, H: number, R: number, lobes: number, cards: number, size: number, tex: string, trunk = 0.3): Arch {
  const r = rng(seed), leaf = new G(), wood = new G(), y0 = H * trunk, cy = H * (trunk * 0.75 + 1) * 0.5 + H * 0.06, tr = 0.05 * R + 0.04, top = V(0.06 * R, y0, 0.03 * R);
  if (H > 4) wood.flare(tr * 1.35, seed); wood.tube(V(0, -0.3, 0), top, tr * 1.35, tr * 0.95, 9);
  const C: { c: THREE.Vector3; s: number }[] = [];
  for (let i = 0; i < lobes; i++) {
    const q = i * 2.4 + r(), f = Math.sqrt((i + 0.5) / lobes), rr = R * 0.66 * f;
    const c = V(Math.cos(q) * rr, cy + (H - cy) * (0.62 * (1 - f * f) + (r() - 0.5) * 0.7) - 0.02 * H, Math.sin(q) * rr);
    C.push({ c, s: R * (0.36 + 0.12 * r()) }); wood.tube(V(top.x, y0 * (0.85 + 0.15 * r()), top.z), c.clone().lerp(V(0, cy, 0), 0.15), tr * 0.55, tr * 0.12, 5);
  }
  const ctr = V(0, cy - H * 0.06, 0), el = V(R, H * 0.45, R), el2 = V(R, H * 0.5, R);
  const sh = (p: THREE.Vector3) => { const e = p.clone().sub(ctr).divide(el2).length(); return 0.38 + 0.62 * Math.min(1, e * e * 1.1); };
  for (let i = 0; i < cards; i++) {
    const L = C[i % lobes], v = V(r() * 2 - 1, r() * 2 - 1, r() * 2 - 1).normalize(), o = L.c.clone().addScaledVector(v.clone().multiply(V(1, (0.38 * H) / R, 1)), L.s * (0.55 + 0.5 * r()));
    const n = v.clone().lerp(V(r() - 0.5, r() - 0.5, r() - 0.5), 0.55).normalize(), x = V(0, 1, 0).cross(n).normalize(), y = n.clone().cross(x), a = r() * 6.28, s = size * (0.75 + 0.5 * r());
    const X = x.clone().multiplyScalar(Math.cos(a) * s).addScaledVector(y, Math.sin(a) * s), Y = x.clone().multiplyScalar(-Math.sin(a) * s).addScaledVector(y, Math.cos(a) * s);
    const nf = (p: THREE.Vector3): N3 => { const m = p.clone().sub(ctr).divide(el).normalize().multiplyScalar(0.65).addScaledVector(p.clone().sub(L.c).normalize(), 0.5).normalize(); return [m.x, m.y, m.z]; };
    leaf.card(o, X, Y, nf, sh);
  }
  return { H, R, leaf: leaf.geo(), wood: wood.geo(), tex, mid: leaf.thin(3, 1.5) };
}

/** sun direction in world space, shared with the sky (main.ts points it at the sky's own vector) */
export const SUN = { value: new THREE.Vector3(0.3, 0.8, 0.5) };
const SOFT_NORMAL = 'float faceDirection = 1.; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;';
const WIND = `#ifdef USE_INSTANCING
  vec3 ip = instanceMatrix[3].xyz; float hh = max(position.y, 0.), fq = .82 + .36 * fract(ip.x * .131 + ip.z * .071); // each tree sways at its own rate, so a grove never moves in step
  float sw = sin(wt * 1.3 * fq + ip.x * .05 + ip.z * .04) + .5 * sin(wt * 2.9 * fq + ip.x * .11) + .25 * sin(wt * .47 + ip.z * .2);
  transformed.xz += vec2(.8,.45) * sw * .00045 * hh * hh; transformed += normal * sin(wt * 4.2 + position.x * 3.1 + position.y * 2.3 + ip.x) * .022 * smoothstep(1.,4.,hh);
#endif`;
/** pulls the painted leaves from lime towards the deeper greens of the photos */
const LEAF = new THREE.Color(0.74, 0.84, 0.78), CAP = 420, MID_CAP = 900,
  // summer foliage in the campus photos is dusty olive rather than lawn green: take a fifth of the saturation out after the texture
  TONE = 'diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(.3, .59, .11))), diffuseColor.rgb, .78) * vec3(1.02, 1., .96);', VIEWS = [0, 0.5, 1, 1.45]; // radians above the horizon

/** Soft darkening where a trunk or shrub meets the ground. Shadow maps leave the foot of a trunk as bright as open ground when it stands
 *  in shade, so it looks pasted on. One flat instanced quad per plant, tilted to the terrain, fading out by 70 m so it costs nothing
 *  from the air. Positions are the surveyed trees (or the placed shrubs); nothing is added that is not already there. */
export class ContactShade {
  mesh: THREE.InstancedMesh; private M = new THREE.Matrix4(); private Q = new THREE.Quaternion(); private n = V(0, 1, 0); private up = V(0, 1, 0);
  constructor(cap: number, strength: number) {
    const g = new THREE.PlaneGeometry(2, 2); g.rotateX(-Math.PI / 2);
    const mat = new THREE.ShaderMaterial({
      uniforms: { k: { value: strength } }, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      vertexShader: 'varying vec2 vU; varying float vD; void main() { vU = uv * 2. - 1.; vec4 mv = viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.); vD = -mv.z; gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'uniform float k; varying vec2 vU; varying float vD; void main() { float r = length(vU), a = 1. - smoothstep(.12, 1., r); a *= a * k * (1. - smoothstep(45., 70., vD)); if (a < .004) discard; gl_FragColor = vec4(0., 0., 0., a); }',
    });
    this.mesh = new THREE.InstancedMesh(g, mat, cap); this.mesh.frustumCulled = false; this.mesh.count = 0; this.mesh.renderOrder = -1; this.mesh.name = 'contact-shade';
  }
  /** writes instance i at (x, z) with radius r, lying on the terrain */
  set(i: number, ter: Terrain, x: number, z: number, r: number) {
    const e = 0.6, hx = ter.at(x + e, z) - ter.at(x - e, z), hz = ter.at(x, z + e) - ter.at(x, z - e); this.n.set(-hx, 2 * e, -hz).normalize();
    this.M.compose(V(x, ter.at(x, z) + 0.03, z), this.Q.setFromUnitVectors(this.up, this.n), V(r, 1, r)); this.mesh.setMatrixAt(i, this.M);
  }
  done(n: number) { this.mesh.count = n; this.mesh.instanceMatrix.needsUpdate = true; }
}

export class Forest {
  group = new THREE.Group(); arch: Arch[]; near: { leaf: THREE.InstancedMesh; wood: THREE.InstancedMesh }[] = []; mid: THREE.InstancedMesh[] = []; far!: THREE.InstancedMesh; midCount = 0;
  items: { x: number; y: number; z: number; h: number; r: number; a: number; q: number; t: number; g: number }[] = []; nearDist = 60; nearCount = 0; farMat!: THREE.ShaderMaterial;
  private f = V(0, 0, 1); private lp = V(1e9, 0, 0); private lf = V(0, 0, 0); private lm = false; private ln = -1; private shade: THREE.InstancedMesh[] = []; contact!: ContactShade; around: THREE.InstancedMesh | null = null; private atlas!: THREE.WebGLRenderTarget;

  constructor(m: Manifest, ter: Terrain, t: Tex, r: THREE.WebGLRenderer, dens: number) {
    this.arch = [conifer(3, 24, 3.6), conifer(11, 20, 3.4),
      broad(5, 11, 4.6, 13, Math.round(430 * dens), 1.75, 'leaf_broad', 0.3), broad(8, 9, 3.4, 10, Math.round(330 * dens), 1.45, 'leaf_broad', 0.26),
      broad(21, 8, 3.2, 11, Math.round(360 * dens), 1.25, 'leaf_small', 0.24), broad(34, 3.2, 1.35, 6, Math.round(130 * dens), 0.85, 'leaf_small', 0.14)];
    const R = rng(99);
    for (const [e, n, h, rad, k] of m.trees) {
      const q = R(), a = k === 0 ? (q < 0.65 ? 0 : 1) : k === 1 ? (h > 9 && rad > 3 ? 2 : q < 0.5 ? 3 : 4) : 5;
      this.items.push({ x: e, z: -n, y: ter.at(e, -n) - 0.05, h: k === 0 ? h * 1.02 : h, r: rad * (k === 0 ? 1.02 : 1.06), a, q: R() * 6.28, t: 0.86 + 0.26 * R(), g: R() * 2 - 1 });
    }
    // trunk feet: radius grows with the crown but stays near the trunk; small trees and palms get less
    this.contact = new ContactShade(this.items.length, 0.42); this.items.forEach((t, i) => this.contact.set(i, ter, t.x, t.z, Math.min(2.4, 0.7 + t.r * 0.28))); this.contact.done(this.items.length); this.group.add(this.contact.mesh);
    const bark = new THREE.MeshLambertMaterial({ map: t.bark, normalMap: t.bark_n ?? null, normalScale: new THREE.Vector2(0.9, 0.9), vertexColors: true }), L: Record<string, THREE.MeshLambertMaterial> = {};
    for (const tex of ['needle', 'leaf_broad', 'leaf_small']) {
      const mt = new THREE.MeshLambertMaterial({ color: LEAF, map: t[tex], alphaTest: 0.42, side: THREE.DoubleSide, vertexColors: true });
      mt.onBeforeCompile = (s) => {
        s.uniforms.wt = sway; s.uniforms.sunW = SUN; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float wt;').replace('#include <begin_vertex>', '#include <begin_vertex>\n' + WIND);
        s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 sunW;').replace('#include <normal_fragment_begin>', SOFT_NORMAL).replace('#include <map_fragment>', '#include <map_fragment>\n' + TONE)
          // light through the leaves: when the camera looks towards the sun, crowns glow a warmer yellow-green at their thin edges
          .replace('#include <opaque_fragment>', 'vec3 Ls = normalize((viewMatrix * vec4(sunW, 0.)).xyz); float tr = pow(max(dot(normalize(vViewPosition), -Ls), 0.), 4.) * (.55 - .35 * abs(dot(normal, Ls))); outgoingLight += diffuseColor.rgb * vec3(1.05, 1.1, .55) * tr * .5;\n#include <opaque_fragment>');
      };
      L[tex] = mt;
    }
    for (const a of this.arch) {
      const leaf = new THREE.InstancedMesh(a.leaf, L[a.tex], CAP), wood = new THREE.InstancedMesh(a.wood, bark, CAP);
      leaf.castShadow = wood.castShadow = leaf.receiveShadow = wood.receiveShadow = true; leaf.frustumCulled = wood.frustumCulled = false; leaf.count = wood.count = 0;
      leaf.setColorAt(0, new THREE.Color(1, 1, 1)); leaf.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: t[a.tex], alphaTest: 0.42, side: THREE.DoubleSide });
      this.group.add(leaf, wood); this.near.push({ leaf, wood });
      const mid = new THREE.InstancedMesh(a.mid ?? a.leaf, L[a.tex], MID_CAP); mid.castShadow = true; mid.receiveShadow = true; mid.frustumCulled = false; mid.count = 0; mid.setColorAt(0, new THREE.Color(1, 1, 1)); mid.customDepthMaterial = leaf.customDepthMaterial; this.group.add(mid); this.mid.push(mid);
    }
    this.bake(r, t); this.buildFar(); this.buildShade();
  }

  /** renders each tree from four heights into an atlas: one column per tree, one row per view angle */
  private bake(r: THREE.WebGLRenderer, t: Tex) {
    const W = 224, Hh = 384, n = this.arch.length, k = VIEWS.length, sc = new THREE.Scene(), d = new THREE.DirectionalLight(0xffffff, 1.9); d.position.set(0.4, 1.0, 0.75); sc.add(new THREE.HemisphereLight(0xffffff, 0x8f8f70, 1.75), d);
    this.atlas = new THREE.WebGLRenderTarget(W * n, Hh * k, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    const tone = r.toneMapping, cc = r.getClearColor(new THREE.Color()).clone(), ca = r.getClearAlpha();
    r.toneMapping = THREE.NoToneMapping; r.setRenderTarget(this.atlas); r.setClearColor(0x2a3818, 0); r.clear();
    const auto = r.autoClear; r.autoClear = false;
    this.arch.forEach((a, i) => {
      const g = new THREE.Group(), lm = new THREE.MeshLambertMaterial({ color: LEAF, map: t[a.tex], alphaTest: 0.4, side: THREE.DoubleSide, vertexColors: true }); lm.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n' + TONE); };
      lm.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', SOFT_NORMAL); };
      g.add(new THREE.Mesh(a.leaf, lm), new THREE.Mesh(a.wood, new THREE.MeshLambertMaterial({ map: t.bark, vertexColors: true }))); sc.add(g);
      VIEWS.forEach((v, j) => { // same framing as the billboard shader below
        const w = a.R * 1.35, h = (a.H * 1.06 * Math.cos(v) + 2 * w * Math.sin(v)) / 2, c = new THREE.OrthographicCamera(-w, w, h, -h, 0, 200), mid = a.H * 0.53; c.position.set(0, mid + 100 * Math.sin(v), 100 * Math.cos(v)); c.lookAt(0, mid, 0);
        this.atlas.viewport.set(i * W, j * Hh, W, Hh); this.atlas.scissor.set(i * W, j * Hh, W, Hh); this.atlas.scissorTest = true; r.setRenderTarget(this.atlas); r.render(sc, c);
      });
      sc.remove(g); lm.dispose();
    });
    r.autoClear = auto; r.setRenderTarget(null); r.toneMapping = tone; r.setClearColor(cc, ca);
  }

  private buildFar() {
    const VS = VIEWS.map((v) => v.toFixed(4));
    this.farMat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { map: { value: null }, tint: { value: new THREE.Color(1, 1, 1) }, sd: { value: V(0, 1, 0) } }]), fog: true, side: THREE.DoubleSide,
      vertexShader: `attribute vec2 info; varying vec2 vU, vQ; varying float vT; varying vec3 vS; uniform vec3 sd;
      #include <fog_pars_vertex>
      void main(){ vec3 o = instanceMatrix[3].xyz; float w = instanceMatrix[0].x, hh = instanceMatrix[1].y; vec3 mid = o + vec3(0., hh * .5, 0.), d = normalize(cameraPosition - mid);
        // nearest baked view angle, with a little per-tree variation so a whole grove never switches at once
        float el = asin(clamp(d.y, 0., 1.)) + (fract(o.x * .37 + o.z * .61) - .5) * .14, row = el < ${((VIEWS[0] + VIEWS[1]) / 2).toFixed(4)} ? 0. : el < ${((VIEWS[1] + VIEWS[2]) / 2).toFixed(4)} ? 1. : el < ${((VIEWS[2] + VIEWS[3]) / 2).toFixed(4)} ? 2. : 3.;
        float v = row < .5 ? ${VS[0]} : row < 1.5 ? ${VS[1]} : row < 2.5 ? ${VS[2]} : ${VS[3]}; float h = hh * cos(v) + w * sin(v);
        vec3 camR = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]); float fl = length(d.xz); vec3 rt = fl > .08 ? vec3(d.z, 0., -d.x) / fl : camR, up = normalize(cross(d, rt));
        if (row < .5) { up = vec3(0., 1., 0.); } else mid += d * w * .3;
        vU = vec2((uv.x + info.x) / ${this.arch.length}., (uv.y + row) / ${VIEWS.length}.); vQ = uv * 2. - 1.; vT = info.y; vS = vec3(dot(sd, rt), dot(sd, up), dot(sd, d));
        vec4 mvPosition = viewMatrix * vec4(mid + rt * position.x * w + up * (position.y - .5) * h, 1.); gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
      fragmentShader: `uniform sampler2D map; uniform vec3 tint; varying vec2 vU, vQ; varying float vT; varying vec3 vS;
      #include <fog_pars_fragment>
      void main(){ vec4 c = texture2D(map, vU); if (c.a < .38) discard; vec3 n = vec3(vQ * .8, sqrt(max(0., 1. - dot(vQ, vQ) * .6))); float l = .78 + .42 * smoothstep(-.5, 1., dot(normalize(n), vS)); gl_FragColor = vec4(c.rgb / max(c.a, .6) * vT * tint * l, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
    });
    this.farMat.uniforms.map.value = this.atlas.texture; this.far = this.cards(this.items.length); this.group.add(this.far);
  }
  private cards(cap: number) {
    const g = new THREE.PlaneGeometry(1, 1); g.translate(0, 0.5, 0); const info = new THREE.InstancedBufferAttribute(new Float32Array(cap * 2), 2); info.setUsage(THREE.DynamicDrawUsage); g.setAttribute('info', info);
    const m = new THREE.InstancedMesh(g, this.farMat, cap); m.frustumCulled = false; m.count = 0; return m;
  }
  /** neighbourhood trees beyond the surveyed window: x, z, ground, height (decimetres), conifer flag */
  addSurroundings(t: Int16Array) {
    const n = t.length / 5, m = this.cards(n), info = m.geometry.getAttribute('info') as THREE.InstancedBufferAttribute, M = new THREE.Matrix4(), R = rng(17);
    for (let i = 0; i < n; i++) { const h = t[i * 5 + 3] / 10, k = t[i * 5 + 4], dark = k && R() < 0.4, a = dark ? (R() < 0.5 ? 0 : 1) : 2 + Math.floor(R() * 3), w = dark ? h * 0.42 : h * (0.95 + R() * 0.35); M.makeScale(w, h, 1).setPosition(t[i * 5] / 10, t[i * 5 + 2] / 10 - 0.3, t[i * 5 + 1] / 10); m.setMatrixAt(i, M); info.setXY(i, a, 0.95 + R() * 0.3); }
    m.count = n; m.computeBoundingSphere(); this.around = m; this.group.add(m);
  }
  /** simple crowns that only draw into the shadow map, so every tree shades the ground at any distance */
  private buildShade() {
    const mat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }), cone = new THREE.ConeGeometry(0.92, 0.94, 7); cone.translate(0, 0.53, 0); const ball = new THREE.IcosahedronGeometry(1, 1), p = ball.getAttribute('position') as THREE.BufferAttribute, r = rng(6);
    const seen = new Map<string, number>(); for (let i = 0; i < p.count; i++) { const k = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`; let s = seen.get(k); if (!s) seen.set(k, (s = 0.72 + r() * 0.34)); p.setXYZ(i, p.getX(i) * s, 0.62 + p.getY(i) * s * 0.38, p.getZ(i) * s); }
    this.shade = [cone, ball].map((g) => { const m = new THREE.InstancedMesh(g, mat, this.items.length); m.castShadow = true; m.frustumCulled = false; m.count = 0; this.group.add(m); return m; });
  }

  /** Re-sorts trees into full meshes and billboards when the view has changed enough; true when shadows need a redraw.
   *  `map` keeps every tree as a billboard whatever the camera faces, because the aerial view turns freely. */
  private tmp?: { fr: THREE.Frustum; pm: THREE.Matrix4; s: THREE.Sphere; M: THREE.Matrix4; Q: THREE.Quaternion; I: THREE.Quaternion; Y: THREE.Vector3; P: THREE.Vector3; S: THREE.Vector3; col: THREE.Color; E: THREE.Euler };
  update(cam: THREE.Camera, p: THREE.Vector3, force = false, map = false) {
    const f = cam.getWorldDirection(this.f), step = map ? (this.nearDist ? 12 : 1e6) : 2;
    if (!force && this.lm === map && this.ln === this.nearDist && this.lp.distanceToSquared(p) < step * step && (map || this.lf.dot(f) > 0.985)) return false;
    this.lp.copy(p); this.lf.copy(f); this.lm = map; this.ln = this.nearDist;
    // scratch objects are kept on the instance: this runs every 2 m of walking and on every map pan step
    const k = (this.tmp ??= { fr: new THREE.Frustum(), pm: new THREE.Matrix4(), s: new THREE.Sphere(), M: new THREE.Matrix4(), Q: new THREE.Quaternion(), I: new THREE.Quaternion(), Y: V(0, 1, 0), P: V(0, 0, 0), S: V(1, 1, 1), col: new THREE.Color(), E: new THREE.Euler(0, 0, 0, 'YXZ') });
    const fr = k.fr.setFromProjectionMatrix(k.pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)), { s, M, Q, I, Y, P, S, col } = k; I.identity();
    const cnt = this.arch.map(() => 0), wc = this.arch.map(() => 0), mc = this.arch.map(() => 0), info = this.far.geometry.getAttribute('info') as THREE.InstancedBufferAttribute, ns = [0, 0], E = k.E; let nf = 0;
    // crowns are not perfect circles and trunks are not plumb: a stable stretch and a lean of up to two degrees per tree
    const place = (t: Forest['items'][0], A: Arch) => M.compose(P.set(t.x, t.y, t.z), Q.setFromEuler(E.set(t.g * 0.035, t.q, (t.t - 1) * 0.25)), S.set((t.r / A.R) * (1 + 0.1 * t.g), t.h / A.H, (t.r / A.R) * (1 - 0.1 * t.g)));
    const midDist = this.nearDist * 2.3;
    for (const t of this.items) {
      const d = Math.hypot(t.x - p.x, t.z - p.z), A = this.arch[t.a]; s.center.set(t.x, t.y + t.h / 2, t.z); s.radius = t.h * 0.62 + t.r + (d < 100 ? 6 : 1); const vis = map || fr.intersectsSphere(s);
      if (d < this.nearDist && cnt[t.a] < CAP) { // trees behind the camera are kept nearby because their shadows may be visible
        if (!vis && d > 45) continue;
        const i = cnt[t.a]++, n = this.near[t.a]; place(t, A);
        n.leaf.setMatrixAt(i, M); n.wood.setMatrixAt(wc[t.a]++, M); n.leaf.setColorAt(i, col.setRGB(t.t * (1.01 + 0.05 * t.g), t.t, t.t * (0.94 - 0.06 * t.g))); /* g: some crowns yellower, some bluer, as in the aerial */ continue;
      }
      // medium distance: a thinned crown and the real trunk, so the silhouette does not change abruptly where full trees end
      if (!map && d < midDist && vis && mc[t.a] < MID_CAP && wc[t.a] < CAP) {
        const i = mc[t.a]++; place(t, A); this.mid[t.a].setMatrixAt(i, M); this.mid[t.a].setColorAt(i, col.setRGB(t.t * (1.01 + 0.05 * t.g), t.t, t.t * (0.94 - 0.06 * t.g))); this.near[t.a].wood.setMatrixAt(wc[t.a]++, M);
        if (d < 130) { const k = t.a < 2 ? 0 : 1; this.shade[k].setMatrixAt(ns[k]++, M.compose(P.set(t.x, t.y, t.z), Q.setFromAxisAngle(Y, t.q), S.set(t.r, t.h, t.r))); }
        continue;
      }
      if (map || d < 130) { const k = t.a < 2 ? 0 : 1; this.shade[k].setMatrixAt(ns[k]++, M.compose(P.set(t.x, t.y, t.z), Q.setFromAxisAngle(Y, t.q), S.set(t.r, t.h, t.r))); }
      if (vis) { M.compose(P.set(t.x, t.y, t.z), I, S.set(t.r * 2.7, t.h * 1.06, 1)); this.far.setMatrixAt(nf, M); info.setXY(nf, t.a, t.t); nf++; }
    }
    this.nearCount = cnt.reduce((a, b) => a + b, 0); this.midCount = mc.reduce((a, b) => a + b, 0);
    this.near.forEach((n, i) => { n.leaf.count = cnt[i]; n.wood.count = wc[i]; n.leaf.instanceMatrix.needsUpdate = n.wood.instanceMatrix.needsUpdate = true; n.leaf.instanceColor!.needsUpdate = true; });
    this.mid.forEach((m, i) => { m.count = mc[i]; m.instanceMatrix.needsUpdate = true; m.instanceColor!.needsUpdate = true; });
    this.shade.forEach((m, i) => { m.count = ns[i]; m.instanceMatrix.needsUpdate = true; });
    this.far.count = nf; this.far.instanceMatrix.needsUpdate = true; info.needsUpdate = true; return true;
  }
}

/** Low planting in mapped beds and grass tufts near the player: seeded filler placed only inside measured planting areas. */
export class Undergrowth {
  group = new THREE.Group(); private shrub: THREE.InstancedMesh; private tuft: THREE.InstancedMesh; private key = ''; private contact = new ContactShade(1400, 0.3);
  constructor(private ter: Terrain, t: Tex, private blocked: (x: number, z: number) => boolean, public q: number) {
    const fix = (s: { fragmentShader: string }) => { s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', SOFT_NORMAL); };
    const b = broad(77, 0.9, 0.62, 5, 46, 0.5, 'leaf_small', 0.02), mt = new THREE.MeshLambertMaterial({ map: t.leaf_small, alphaTest: 0.42, side: THREE.DoubleSide, vertexColors: true }); mt.onBeforeCompile = fix;
    this.shrub = new THREE.InstancedMesh(b.leaf, mt, 1400);
    const g = new G(), r = rng(5);
    for (let i = 0; i < 16; i++) {
      const q = r() * 6.28, s = g.p.length / 3, h = 0.07 + 0.07 * r(), x = (r() - 0.5) * 0.34, z = (r() - 0.5) * 0.34, w = 0.012;
      g.p.push(x - w * Math.cos(q), -0.01, z - w * Math.sin(q), x + w * Math.cos(q), -0.01, z + w * Math.sin(q), x + (r() - 0.5) * 0.08, h, z + (r() - 0.5) * 0.08);
      for (let k = 0; k < 3; k++) { const c = k === 2 ? 1 : 0.55; g.n.push(0, 1, 0); g.u.push(0, 0); g.c.push(0.23 * c, 0.34 * c, 0.1 * c); }
      g.i.push(s, s + 1, s + 2);
    }
    const gm = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, vertexColors: true }); gm.onBeforeCompile = fix; this.tuft = new THREE.InstancedMesh(g.geo(), gm, 4200);
    for (const m of [this.shrub, this.tuft]) { m.frustumCulled = false; m.receiveShadow = true; m.count = 0; this.group.add(m); }
    this.shrub.setColorAt(0, new THREE.Color());
    this.group.add(this.contact.mesh);
  }
  update(p: THREE.Vector3) {
    const k = `${Math.round(p.x / 5)},${Math.round(p.z / 5)},${this.q}`; if (k === this.key) return; this.key = k;
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), Y = V(0, 1, 0), P = V(0, 0, 0), S = V(1, 1, 1), c = new THREE.Color(), R = 46 * this.q, st = 1.15; let ns = 0, nt = 0;
    for (let i = Math.floor((p.x - R) / st); i < (p.x + R) / st; i++) for (let j = Math.floor((p.z - R) / st); j < (p.z + R) / st && ns < 1400; j++) {
      const r = rng(i * 7349 + j * 9151), x = (i + r()) * st, z = (j + r()) * st; if ((x - p.x) ** 2 + (z - p.z) ** 2 > R * R) continue;
      const s = this.ter.surface(x, z); if (s.bed < 0.8 || s.grass > 0.15 || r() > (s.canopy > 0.5 ? 0.22 : 0.55) || this.blocked(x, z)) continue;
      const h = 0.45 + r() * 0.75, v = 0.75 + r() * 0.5; M.compose(P.set(x, this.ter.at(x, z) - 0.05, z), Q.setFromAxisAngle(Y, r() * 6.28), S.set(h * 1.25, h * (0.6 + r() * 0.5), h * 1.25));
      this.contact.set(ns, this.ter, x, z, h * 0.95); this.shrub.setMatrixAt(ns, M); this.shrub.setColorAt(ns++, c.setRGB(v * (0.95 + r() * 0.3), v, v * (0.75 + r() * 0.35)));
    }
    const R2 = 13 * this.q, s2 = 0.34;
    for (let i = Math.floor((p.x - R2) / s2); i < (p.x + R2) / s2; i++) for (let j = Math.floor((p.z - R2) / s2); j < (p.z + R2) / s2 && nt < 4200; j++) {
      const r = rng(i * 3167 + j * 8753), x = (i + r()) * s2, z = (j + r()) * s2, d = Math.hypot(x - p.x, z - p.z); if (d > R2 || this.ter.surface(x, z).grass < 0.72 || r() > 1.15 - d / R2) continue;
      M.compose(P.set(x, this.ter.at(x, z), z), Q.setFromAxisAngle(Y, r() * 6.28), S.set(1, 0.7 + r() * 0.7, 1)); this.tuft.setMatrixAt(nt++, M);
    }
    this.contact.done(ns); this.shrub.count = ns; this.tuft.count = nt; this.shrub.instanceMatrix.needsUpdate = this.tuft.instanceMatrix.needsUpdate = true; if (this.shrub.instanceColor) this.shrub.instanceColor.needsUpdate = true;
  }
}
