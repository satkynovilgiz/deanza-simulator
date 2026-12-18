import * as THREE from 'three';
import { Frame, Mesher, type Mat } from './mesher';
import { pointInPoly, rng, type Manifest, type P2 } from './data';
import type { Terrain } from './terrain';
import { glow } from './materials';
import type { Collider, Sign } from './buildings';
import { weather, wind } from './materials';

export const FOUNTAIN = { e: 2.0, n: 4.0 }, FLAGPOLE = { e: 23.7, n: -2.7 };
export interface Props { group: THREE.Group; update(dt: number): void; /** jet animation that skips work when it cannot be seen */ jetUpdate(dt: number, view?: { frustum: THREE.Frustum; eye: THREE.Vector3 }): boolean; labels: { text: string; x: number; y: number; z: number }[] }

/** draws one sign at 128 px per sign height: raised letters on a transparent ground, or a green plaque with a cream border */
function signCanvas(s: Sign) {
  const letters = s.kind === 'letters', c = document.createElement('canvas'), x = c.getContext('2d')!, font = `${letters ? 700 : 600} 92px ${letters ? 'Georgia, serif' : 'Arial, sans-serif'}`, sp = letters ? 14 : 2;
  x.font = font; const w = [...s.text].reduce((a, ch) => a + x.measureText(ch).width + sp, 0); c.width = Math.ceil(w + (letters ? 8 : 60)); c.height = 128;
  const g = c.getContext('2d')!; g.font = font;
  if (!letters) { g.fillStyle = '#1f4a39'; g.fillRect(0, 0, c.width, 128); g.strokeStyle = '#d9d2bd'; g.lineWidth = 5; g.strokeRect(7, 7, c.width - 14, 114); }
  g.textBaseline = 'middle'; g.fillStyle = letters ? '#3b3530' : '#f3eedd'; let px = letters ? 4 : 30;
  for (const ch of s.text) { g.fillText(ch, px, 66); px += g.measureText(ch).width + sp; }
  return c;
}

/** Packs rectangles of a fixed height into rows of width `W`; returns the top-left corner of each and the total height. Exported for tests. */
export function packRows(widths: number[], W: number, rowH: number, pad: number) {
  const at: [number, number][] = []; let x = 0, y = 0;
  for (const w of widths) { const ww = Math.min(W, w + pad * 2); if (x + ww > W) { x = 0; y += rowH + pad * 2; } at.push([x + pad, y + pad]); x += ww; }
  return { at, height: y + rowH + pad * 2 };
}

/** Every building sign in one texture atlas and one mesh: two draw calls (cut-out letters, opaque plaques) instead of one mesh, material and texture per sign. */
export function signBatch(signs: Sign[]) {
  const cs = signs.map(signCanvas), W = 4096, pad = 6, { at, height } = packRows(cs.map((c) => Math.min(c.width, W - pad * 2)), W, 128, pad), H = THREE.MathUtils.ceilPowerOfTwo(height);
  const atlas = document.createElement('canvas'); atlas.width = W; atlas.height = H; const g = atlas.getContext('2d')!; cs.forEach((c, i) => g.drawImage(c, at[i][0], at[i][1], Math.min(c.width, W - pad * 2), 128));
  const t = new THREE.CanvasTexture(atlas); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.flipY = false;
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: Record<Sign['kind'], number[]> = { letters: [], plaque: [] };
  signs.forEach((s, i) => {
    const h = s.h * 1.35, cw = Math.min(cs[i].width, W - pad * 2), w = (h * cw) / 128, c = Math.cos(s.yaw), sn = Math.sin(s.yaw), k = pos.length / 3, [u0, v0] = at[i];
    for (const [x, y] of [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]]) { pos.push(s.pos[0] + x * c, s.pos[1] + y, s.pos[2] - x * sn); nor.push(sn, 0, c); }
    uv.push(u0 / W, (v0 + 128) / H, (u0 + cw) / W, (v0 + 128) / H, (u0 + cw) / W, v0 / H, u0 / W, v0 / H); idx[s.kind].push(k, k + 1, k + 2, k, k + 2, k + 3);
  });
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex([...idx.letters, ...idx.plaque]); geo.addGroup(0, idx.letters.length, 0); geo.addGroup(idx.letters.length, idx.plaque.length, 1); geo.computeBoundingSphere();
  const mesh = new THREE.Mesh(geo, [new THREE.MeshStandardMaterial({ map: t, transparent: true, alphaTest: 0.25, roughness: 0.8 }), new THREE.MeshStandardMaterial({ map: t, roughness: 0.8 })]);
  mesh.name = 'signs'; mesh.receiveShadow = true; return mesh;
}

const ring = (e: number, n: number, r: number, k: number): P2[] => Array.from({ length: k }, (_, i) => { const q = (i / k) * Math.PI * 2; return [e + Math.cos(q) * r, n + Math.sin(q) * r]; });

export function buildProps(m: Manifest, ter: Terrain, M: Mesher, col: Collider[]): Props {
  const group = new THREE.Group(), y = (e: number, n: number) => ter.at(e, -n), labels: Props['labels'] = [];
  const prism = (poly: P2[], z0: number, z1: number, mat: Mat, c: number, top = true, inward = false) => {
    poly.forEach((p, i) => { const q = poly[(i + 1) % poly.length], a = inward ? q : p, b = inward ? p : q; M.poly(mat, [[a[0], z0, -a[1]], [b[0], z0, -b[1]], [b[0], z1, -b[1]], [a[0], z1, -a[1]]], c); });
    if (top) M.poly(mat, poly.map((p) => [p[0], z1, -p[1]]), c);
  };
  const annulus = (o: P2[], i: P2[], z: number, c: number) => o.forEach((p, k) => { const j = (k + 1) % o.length; M.poly('concrete', [[p[0], z, -p[1]], [o[j][0], z, -o[j][1]], [i[j][0], z, -i[j][1]], [i[k][0], z, -i[k][1]]], c); });
  const cbox = (e: number, n: number, z0: number, z1: number, he: number, hn: number, yaw = 0) => col.push({ t: 'box', x: e, y: (z0 + z1) / 2, z: -n, hx: he, hy: (z1 - z0) / 2, hz: hn, yaw });

  // ---- fountain: 12 m raised square and star pool from lidar; inner basin from aerial + panorama
  const F = FOUNTAIN, pz = 0.52, top = 0.86, sq: P2[] = [[F.e - 6, F.n - 6], [F.e + 6, F.n - 6], [F.e + 6, F.n + 6], [F.e - 6, F.n + 6]];
  const star: P2[] = Array.from({ length: 16 }, (_, i) => { const q = (i / 16) * Math.PI * 2, r = i % 2 ? 4.15 : i % 4 ? 4.55 : 5.35; return [F.e + Math.cos(q) * r, F.n + Math.sin(q) * r]; });
  prism(sq, pz - 0.6, top, 'concrete', 0xe9d9b8, false);
  const all = [...sq, ...star], tr = THREE.ShapeUtils.triangulateShape(sq.map((p) => new THREE.Vector2(...p)), [star.map((p) => new THREE.Vector2(...p))]);
  M.poly('concrete', all.map((p) => [p[0], top, -p[1]]), 0xfff6e4, undefined, undefined, tr.map((t) => { const [a, b, c] = t.map((i) => all[i]); return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0 ? t : [t[0], t[2], t[1]]; }));
  prism(star, 0.3, top, 'concrete', 0xb9d0c0, false, true); M.poly('concrete', star.map((p) => [p[0], 0.34, -p[1]]), 0x7fb8ac);
  const b0 = ring(F.e, F.n, 2.45, 24), b1 = ring(F.e, F.n, 2.1, 24); prism(b0, 0.3, 1.02, 'concrete', 0xf5ead2, false); annulus(b0, b1, 1.02, 0xfff4de); prism(b1, 0.5, 1.02, 'concrete', 0xcfdccb, false, true); prism(ring(F.e, F.n, 0.62, 16), 0.5, 1.3, 'concrete', 0xf3e7cd);
  cbox(F.e, F.n, 0, top, 6, 6); cbox(F.e, F.n, 0, 1.3, 2.45, 2.45); labels.push({ text: 'Main Quad fountain', x: F.e, y: 3, z: -F.n });
  // Water: one opaque-looking but blended sheet per pool. Small overlapping wave sets perturb the normal (the environment map then gives Fresnel sky reflections);
  // rings spread from where the jet falls; the floor shows through more where the view is steep, with soft caustics; colour from the 2018 plaza photo (teal over a greenish floor).
  const waterMat = new THREE.MeshStandardMaterial({ color: 0x2b7774, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.9, envMapIntensity: 1.05, depthWrite: false });
  waterMat.onBeforeCompile = (s) => {
    s.uniforms.wt = wind; s.uniforms.fc = { value: new THREE.Vector2(F.e, -F.n) }; s.uniforms.wet = weather.wet; s.uniforms.rt = weather.t;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = (modelMatrix * vec4(position,1.)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vP; uniform float wt, wet, rt; uniform vec2 fc;')
      .replace('#include <normal_fragment_maps>', `vec2 q = vP.xz; vec2 g = vec2(0.);
      // four wave trains at different scales and headings; derivatives of sums of sines
      g += vec2(.8, .6) * cos(dot(q, vec2(.8, .6)) * 4.1 + wt * 1.7) * .05; g += vec2(-.5, .87) * cos(dot(q, vec2(-.5, .87)) * 6.3 - wt * 2.1) * .035;
      g += vec2(.17, -.98) * cos(dot(q, vec2(.17, -.98)) * 11.7 + wt * 3.3) * .022; g += vec2(-.94, -.34) * cos(dot(q, vec2(-.94, -.34)) * 17.9 - wt * 4.4) * .014;
      // rings from the jet's splash, fading with distance
      float rd = length(q - fc); g += normalize(q - fc + 1e-4) * cos(rd * 9. - wt * 6.) * .05 * exp(-rd * .55);
      // simulated rain: small rings where drops land, each cell on its own beat
      if (wet > .001) { vec2 cc = floor(q * 2.2), lq = fract(q * 2.2) - .5; float h = fract(sin(dot(cc, vec2(12.99, 78.23))) * 43758.55), ph = fract(rt * 1.4 + h), rr = length(lq); g += normalize(lq + 1e-4) * cos(rr * 46. - ph * 30.) * .06 * (1. - ph) * smoothstep(.45, .05, rr) * wet; }
      normal = normalize(normal + (viewMatrix * vec4(g.x, 0., g.y, 0.)).xyz * 2.2);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      { vec3 V = normalize(cameraPosition - vP); float steep = clamp(V.y, 0., 1.);
        // floor seen through the water: brighter caustic web when looking down, hidden by reflection at grazing angles
        vec2 c = vP.xz * 2.3; float k = abs(sin(c.x + sin(c.y * 1.3 + wt * .9))) * abs(sin(c.y * .9 + sin(c.x * 1.1 - wt * .8)));
        totalEmissiveRadiance += vec3(.16, .26, .22) * pow(1. - k, 6.) * steep * steep * .55; }`);
  };
  const water = (poly: P2[], h: number, mat: THREE.Material = waterMat) => { const g = new THREE.ShapeGeometry(new THREE.Shape(poly.map((p) => new THREE.Vector2(...p)))); g.rotateX(-Math.PI / 2); const w = new THREE.Mesh(g, mat); w.position.y = h; w.receiveShadow = true; w.renderOrder = 3; group.add(w); return w; };
  water(star, 0.66); water(b1, 0.94);
  // Jet: the 2018 photo shows one narrow white column rising from the centre pedestal, roughly 1.5 m. Drops rise in a tight bundle and fall back into the inner basin.
  const N = 260, jr = rng(2), J = Array.from({ length: N }, () => ({ t: jr() * 1.2, q: jr() * 6.28, v: 0.04 + jr() * 0.3, u: 4.9 + jr() * 0.8, s: 0.7 + jr() * 0.6 }));
  const jet = new THREE.InstancedMesh(new THREE.SphereGeometry(0.03, 5, 4), new THREE.MeshStandardMaterial({ color: 0xf2fbfc, roughness: 0.1, transparent: true, opacity: 0.75, depthWrite: false }), N);
  jet.position.set(F.e, 1.3, -F.n); jet.instanceMatrix.setUsage(THREE.DynamicDrawUsage); jet.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.8, 0), 2.2); jet.renderOrder = 4; group.add(jet);
  // a soft core so the column reads as continuous water rather than beads
  const core = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.07, 1.45, 8, 1, true).translate(0, 0.72, 0), new THREE.MeshBasicMaterial({ color: 0xe9f6f8, transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide }));
  core.position.copy(jet.position); core.renderOrder = 4; group.add(core);
  const jetSphere = new THREE.Sphere(new THREE.Vector3(F.e, 2.1, -F.n), 2.6);

  // ---- flagpole with the stepped stucco pier seen in the panorama
  const P = FLAGPOLE, py = y(P.e, P.n), f = new Frame(M, [P.e, P.n], 1, 0);
  for (const [w, a, b] of [[0.62, -0.3, 0.55], [0.42, 0.55, 1.7], [0.28, 1.7, 2.5]]) f.box('stucco', -w, w, -w, w, py + a, py + b, 0xf4ecdc);
  cbox(P.e, P.n, py, py + 3, 0.62, 0.62);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.11, 18, 10), new THREE.MeshStandardMaterial({ color: 0x55544f, metalness: 0.4, roughness: 0.5 })); pole.position.set(P.e, py + 9, -P.n); pole.castShadow = true; group.add(pole);
  const flag = (draw: (g: CanvasRenderingContext2D) => void, h: number, W: number) => {
    const c = document.createElement('canvas'); c.width = 190; c.height = 100; draw(c.getContext('2d')!); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const g = new THREE.PlaneGeometry(W, W * 0.53, 14, 1); g.translate(W / 2 + 0.06, 0, 0); const mt = new THREE.MeshStandardMaterial({ map: t, side: THREE.DoubleSide, roughness: 0.9 });
    mt.onBeforeCompile = (s) => { s.uniforms.wt = wind; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float wt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nfloat k = position.x; transformed.z += sin(k * 2.6 - wt * 4.) * .12 * k; transformed.y -= k * k * .07; transformed.x *= .93;'); };
    const me = new THREE.Mesh(g, mt); me.position.set(P.e, py + h, -P.n); me.rotation.y = -0.5; me.castShadow = true; group.add(me);
  };
  flag((g) => {
    for (let i = 0; i < 13; i++) { g.fillStyle = i % 2 ? '#f4f1ea' : '#a3263a'; g.fillRect(0, (i * 100) / 13, 190, 8); }
    g.fillStyle = '#2a3560'; g.fillRect(0, 0, 76, 54); g.fillStyle = '#fff'; for (let r = 0; r < 9; r++) for (let k = 0; k < (r % 2 ? 5 : 6); k++) g.fillRect(5 + k * 12.4 + (r % 2 ? 6.2 : 0), 4 + r * 5.6, 2.4, 2.4);
  }, 16.8, 2.9);
  flag((g) => {
    g.fillStyle = '#f1ede2'; g.fillRect(0, 0, 190, 100); g.fillStyle = '#a3263a'; g.fillRect(0, 84, 190, 16); g.beginPath(); g.arc(26, 18, 8, 0, 7); g.fill();
    g.fillStyle = '#6b4a2f'; g.beginPath(); g.ellipse(95, 46, 32, 14, 0, 0, 7); g.fill(); for (const x of [70, 88, 108]) g.fillRect(x, 53, 8, 17); g.beginPath(); g.arc(124, 42, 9, 0, 7); g.fill(); g.fillStyle = '#5b7a3a'; g.fillRect(58, 70, 78, 5);
  }, 14.7, 2.6);
  labels.push({ text: 'Flagpole', x: P.e, y: 5, z: -P.n });

  // ---- swimming pools
  const poolMat = new THREE.MeshStandardMaterial({ color: 0x1a9fd0, roughness: 0.1, metalness: 0.05 });
  for (const p of m.pools) { const xs = p.map((q) => q[0]), ys = p.map((q) => q[1]), e = (Math.min(...xs) + Math.max(...xs)) / 2, n = (Math.min(...ys) + Math.max(...ys)) / 2, z = y(e, n); water(p, z + 0.06, poolMat); cbox(e, n, z - 1, z + 0.7, Math.max(...xs) - e, Math.max(...ys) - n); }

  // ---- street furniture
  const blocked = (e: number, n: number) => m.buildings.some((b) => b.style !== 'canopy' && pointInPoly(e, n, b.outline));
  const bench = (e: number, n: number, yaw: number) => {
    const z = y(e, n), g = new Frame(M, [e, n], Math.cos(yaw), Math.sin(yaw)); for (let i = 0; i < 4; i++) g.box('timber', -0.95, 0.95, -0.24 + i * 0.125, -0.14 + i * 0.125, z + 0.42, z + 0.47, 0x7a5638, { bottom: true });
    for (const x of [-0.7, 0.7]) g.box('concrete', x - 0.12, x + 0.12, -0.22, 0.24, z - 0.1, z + 0.42, 0xe8e0d0); cbox(e, n, z, z + 0.46, 0.95, 0.25, yaw);
  };
  const bin = (e: number, n: number) => { const z = y(e, n); prism(ring(e, n, 0.3, 10), z - 0.1, z + 0.82, 'concrete', 0xd9cfbd); prism(ring(e, n, 0.31, 10), z + 0.82, z + 0.98, 'plain', 0x6b2a22); cbox(e, n, z, z + 0.95, 0.28, 0.28); };
  const wallAngle = (e: number, n: number) => {
    let best = 1e9, a = 0;
    for (const b of m.buildings) b.outline.forEach((p, i) => { const q = b.outline[(i + 1) % b.outline.length], dx = q[0] - p[0], dy = q[1] - p[1], t = Math.max(0, Math.min(1, ((e - p[0]) * dx + (n - p[1]) * dy) / (dx * dx + dy * dy))), d = (p[0] + dx * t - e) ** 2 + (p[1] + dy * t - n) ** 2; if (d < best) { best = d; a = Math.atan2(dy, dx); } });
    return a;
  };
  for (const [k, e, n, dir] of m.props) {
    if (blocked(e, n)) continue; const z = y(e, n);
    if (k === 'bench') bench(e, n, dir === null ? wallAngle(e, n) : (-dir * Math.PI) / 180);
    else if (k === 'waste_basket') bin(e, n);
    else if (k === 'picnic_table') {
      const g = new Frame(M, [e, n], 1, 0); g.box('timber', -0.9, 0.9, -0.38, 0.38, z + 0.7, z + 0.76, 0x7a5638, { bottom: true });
      for (const s of [-0.72, 0.72]) g.box('timber', -0.9, 0.9, s - 0.14, s + 0.14, z + 0.42, z + 0.47, 0x7a5638, { bottom: true }); g.box('concrete', -0.2, 0.2, -0.2, 0.2, z - 0.1, z + 0.7, 0xd8d0c0); cbox(e, n, z, z + 0.75, 0.9, 0.8);
    } else if (k === 'bollard') prism(ring(e, n, 0.1, 8), z, z + 0.95, 'metal', 0x8a857a);
  }
  // planters and bins visible in the plaza photos (positions read from the panorama, estimated)
  const pl = rng(12), flowers: THREE.Matrix4[] = [];
  for (const [e, n] of [[F.e - 8.6, F.n - 8.4], [F.e + 8.8, F.n - 8.6], [F.e + 8.8, F.n + 7.6], [F.e + 8.8, F.n - 0.5], [F.e - 1, F.n - 8.6], [-21.2, -7.6], [-21.2, 16.6]]) {
    const z = y(e, n), o = ring(e, n, 0.46, 14), q = ring(e, n, 0.4, 14); prism(o, z - 0.1, z + 0.74, 'concrete', 0xd8cdba, false); prism(q, z + 0.5, z + 0.74, 'concrete', 0xb8ad9a, false, true); M.poly('plain', q.map((p) => [p[0], z + 0.66, -p[1]]), 0x3e2d20); annulus(o, q, z + 0.74, 0xe0d6c3); cbox(e, n, z, z + 0.75, 0.4, 0.4);
    for (let i = 0; i < 46; i++) { const a = pl() * 6.28, r = Math.sqrt(pl()) * 0.4; flowers.push(new THREE.Matrix4().makeRotationY(a).setPosition(e + Math.cos(a) * r, z + 0.74 + pl() * 0.24 * (1.2 - r), -n + Math.sin(a) * r).scale(new THREE.Vector3().setScalar(0.6 + pl() * 0.7))); }
  }
  const fl = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.075, 0), new THREE.MeshLambertMaterial(), flowers.length); flowers.forEach((x, i) => { fl.setMatrixAt(i, x); fl.setColorAt(i, new THREE.Color([0x486b2c, 0x3d5c28, 0xe0607a, 0xd9486a, 0x55782f][i % 5])); }); fl.castShadow = true; group.add(fl);
  for (const [e, n] of [[-20.4, -5.6], [-8.8, 19], [25.5, 12]]) bin(e, n);

  // lamps: black pole with white dome as photographed; spacing along mapped walkways is filler
  const lp: P2[] = [[-18.6, -3.4], [-18.6, 12.6], [-9.2, 21.5], [12, 21], [26.5, -8.5], [26.5, 7]]; let acc = 12;
  for (const [a, b, L, flags] of m.nav.edges) {
    if (flags & 2) continue; acc += L; if (acc < 30) continue; acc = 0; const p = m.nav.nodes[a], q = m.nav.nodes[b], d = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    const e = (p[0] + q[0]) / 2 - ((q[1] - p[1]) / d) * 2.1, n = (p[1] + q[1]) / 2 + ((q[0] - p[0]) / d) * 2.1;
    if (!pointInPoly(e, n, m.campus) || blocked(e, n) || lp.some((k) => Math.hypot(k[0] - e, k[1] - n) < 16) || ter.surface(e, -n).paver > 0.3) continue; lp.push([e, n]);
  }
  const pg = new THREE.CylinderGeometry(0.045, 0.075, 3.9, 8); pg.translate(0, 1.95, 0); const dg = new THREE.SphereGeometry(0.27, 14, 7, 0, 7, 0, 1.6); dg.translate(0, 3.92, 0);
  const PI = new THREE.InstancedMesh(pg, new THREE.MeshStandardMaterial({ color: 0x1b1c1e, roughness: 0.5 }), lp.length), DI = new THREE.InstancedMesh(dg, new THREE.MeshStandardMaterial({ color: 0xeeeae0, roughness: 0.5, side: THREE.DoubleSide }), lp.length);
  lp.forEach(([e, n], i) => { const z = y(e, n), x = new THREE.Matrix4().setPosition(e, z - 0.05, -n); PI.setMatrixAt(i, x); DI.setMatrixAt(i, x); cbox(e, n, z, z + 3.9, 0.1, 0.1); }); PI.castShadow = DI.castShadow = true; group.add(PI, DI);
  // after dark the domes glow and each lamp lays a soft pool of light on the path: no real lights, so a hundred lamps cost two draw calls
  (DI.material as THREE.MeshStandardMaterial).onBeforeCompile = (s) => { s.uniforms.glow = glow; s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float glow;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1., .86, .64) * glow * 4.;'); };
  const pc = document.createElement('canvas'); pc.width = pc.height = 64; const px = pc.getContext('2d')!, rg = px.createRadialGradient(32, 32, 0, 32, 32, 32); rg.addColorStop(0, 'rgba(255,255,255,1)'); rg.addColorStop(0.35, 'rgba(255,255,255,.55)'); rg.addColorStop(1, 'rgba(255,255,255,0)'); px.fillStyle = rg; px.fillRect(0, 0, 64, 64);
  const lampPoolMat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(pc), color: 0xffc98c, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6, fog: true });
  lampPoolMat.onBeforeCompile = (s) => { s.uniforms.glow = glow; s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float glow;').replace('#include <opaque_fragment>', 'outgoingLight *= glow * .55;\n#include <opaque_fragment>'); };
  const pool = new THREE.InstancedMesh(new THREE.PlaneGeometry(9, 9).rotateX(-Math.PI / 2), lampPoolMat, lp.length); pool.name = 'lampPools'; pool.visible = false; pool.renderOrder = 2;
  lp.forEach(([e, n], i) => pool.setMatrixAt(i, new THREE.Matrix4().setPosition(e, y(e, n) + 0.04, -n))); pool.computeBoundingSphere(); group.add(pool);

  // ---- fences and walls from OSM
  const ch = document.createElement('canvas'); ch.width = ch.height = 64; const cg = ch.getContext('2d')!; cg.strokeStyle = '#3a3f3c'; cg.lineWidth = 5;
  for (const s of [-1, 1]) for (let k = -64; k <= 128; k += 32) { cg.beginPath(); cg.moveTo(k, 0); cg.lineTo(k + s * 64, 64); cg.stroke(); }
  const ct = new THREE.CanvasTexture(ch); ct.wrapS = ct.wrapT = THREE.RepeatWrapping; const fp: number[] = [], fu: number[] = [], fi: number[] = [];
  for (const [k, pts] of m.fences) for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.3) continue; const za = y(...a), zb = y(...b);
    if (k === 'fence') { const s = fp.length / 3; fp.push(a[0], za, -a[1], b[0], zb, -b[1], b[0], zb + 2, -b[1], a[0], za + 2, -a[1]); fu.push(0, 0, L * 3, 0, L * 3, 6, 0, 6); fi.push(s, s + 1, s + 2, s, s + 2, s + 3); }
    else Frame.edge(M, a, b).box(k === 'wall' ? 'stucco' : 'plain', 0, L, -0.15, 0.15, Math.min(za, zb) - 0.4, Math.max(za, zb) + (k === 'wall' ? 0.75 : 1.1), k === 'wall' ? 0xf2e9d9 : 0x3f5427);
    col.push({ t: 'box', x: (a[0] + b[0]) / 2, y: (za + zb) / 2 + 0.6, z: -(a[1] + b[1]) / 2, hx: L / 2, hy: 1.2, hz: 0.12, yaw: Math.atan2(b[1] - a[1], b[0] - a[0]) });
  }
  if (fp.length) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(fp, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(fu, 2)); g.setIndex(fi); g.computeVertexNormals();
    group.add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: ct, transparent: true, opacity: 0.75, alphaTest: 0.15, side: THREE.DoubleSide })));
  }
  const X = new THREE.Matrix4(), S = new THREE.Vector3(), Q = new THREE.Quaternion(), U = new THREE.Vector3(0, 1, 0), D = new THREE.Vector3();
  /** animates the jet only while it is on screen and near enough to see drops; returns true when it moved */
  const jetUpdate = (dt: number, view?: { frustum: THREE.Frustum; eye: THREE.Vector3 }) => {
    const on = !view || (view.frustum.intersectsSphere(jetSphere) && view.eye.distanceTo(jetSphere.center) < 140); jet.visible = core.visible = !view || view.eye.distanceTo(jetSphere.center) < 260; if (!on) return false;
    J.forEach((j, i) => { j.t += dt; const T = (2 * j.u) / 9.8 + 0.05; if (j.t > T) j.t %= T; const vy = j.u - 9.8 * j.t; D.set(Math.cos(j.q) * j.v, vy, Math.sin(j.q) * j.v).normalize(); Q.setFromUnitVectors(U, D); S.set(j.s, j.s * (1 + Math.min(2.5, Math.abs(vy) * 0.45)), j.s); X.compose(D.set(Math.cos(j.q) * j.v * j.t, Math.max(-0.35, j.u * j.t - 4.9 * j.t * j.t), Math.sin(j.q) * j.v * j.t), Q, S); jet.setMatrixAt(i, X); });
    jet.instanceMatrix.needsUpdate = true; return true;
  };
  return { group, labels, jetUpdate, update(dt) { jetUpdate(dt); } };
}
