import * as THREE from 'three';
import type { Mat } from './mesher';
import type { Manifest } from './data';
import { AERIAL_GRADE, around } from './context';
import { macroVariation, PBR, PBR_FILES } from './pbr';
const PBR_UV = { timber: 1 / PBR.timber.size, metal: 1 / PBR.aluminium.size };
export interface Tex { [k: string]: THREE.Texture }
export const FILES = [...new Set(['stucco', 'stucco_n', 'tile', 'tile_n', 'paver', 'concrete', 'asphalt', 'grass', 'mulch', 'slats', 'bark', 'leaf_broad', 'leaf_small', 'needle', ...PBR_FILES])];
export async function loadTextures(base: string, aniso: number, done: () => void): Promise<Tex> {
  const l = new THREE.TextureLoader(), out: Tex = {};
  await Promise.all(FILES.map(async (f) => {
    const t = await l.loadAsync(`${base}tex/${f}.webp`).catch(() => { throw new Error(`Could not load texture ${f}`); });
    t.wrapS = t.wrapT = /leaf|needle/.test(f) ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping; t.colorSpace = /_(n|r)$/.test(f) ? THREE.NoColorSpace : THREE.SRGBColorSpace; t.anisotropy = aniso; out[f] = t; done();
  }));
  return out;
}
export const wind = { value: 0 };
/** simulated weather shared with the ground shader: wetness 0-1, the sky colour wet paving reflects, and a clock for rain ripples */
export const weather = { wet: { value: 0 }, sky: { value: new THREE.Color(0.6, 0.65, 0.7) }, t: { value: 0 } };
/** clock for swaying vegetation; separate from `wind` so trees can be still while water and flags keep moving */
export const sway = { value: 0 };
/** 0 by day, 1 at night: lit windows and lamps. Set by the sky. */
export const glow = { value: 0 };
/** how bright the generic rooms behind the glass look by day; set by the sky */
export const interior = { value: 0.3 };
/** Architectural glass: real reflections from the environment, plus a cheap fake room behind each pane (interior mapping) so windows are not flat black.
 *  Rooms are generic (a back wall, floor, ceiling and sometimes blinds); they do not claim anything about the real interiors. After dark some rooms are lit. */
function litWindows(mat: THREE.MeshStandardMaterial) {
  mat.onBeforeCompile = (s) => {
    s.uniforms.glow = glow; s.uniforms.inside = interior;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp;').replace('#include <project_vertex>', '#include <project_vertex>\nvWp = (modelMatrix * vec4(transformed, 1.)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp; uniform float glow, inside;')
      // panes are not perfectly flat: a tiny tilt per 1.25 m pane breaks the reflection into slightly different pieces, as real glazing does
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      { vec3 Nw = normalize(cross(dFdx(vWp), dFdy(vWp))); vec3 Tw = abs(Nw.y) > .9 ? vec3(1., 0., 0.) : normalize(cross(vec3(0., 1., 0.), Nw)); vec2 pc = floor(vec2(dot(vWp, Tw), vWp.y) / vec2(1.25, 1.6));
        float a = fract(sin(dot(pc, vec2(41.3, 17.9))) * 9173.1) - .5, b = fract(sin(dot(pc, vec2(7.7, 93.1))) * 3591.7) - .5; normal = normalize(normal + (viewMatrix * vec4(Tw * a * .035 + vec3(0., b * .025, 0.), 0.)).xyz); }`)
      // a soft shadow line inside each frame, where the mullion shades the glass
      .replace('#include <opaque_fragment>', `{ vec3 Nw = normalize(cross(dFdx(vWp), dFdy(vWp))); vec3 Tw = abs(Nw.y) > .9 ? vec3(1., 0., 0.) : normalize(cross(vec3(0., 1., 0.), Nw)); vec2 pl = fract(vec2(dot(vWp, Tw), vWp.y) / vec2(1.25, 1.6));
        float e = min(min(pl.x, 1. - pl.x) * 1.25, min(pl.y, 1. - pl.y) * 1.6); outgoingLight *= mix(.62, 1., smoothstep(.0, .09, e)); }
      #include <opaque_fragment>`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      {
        vec3 V = normalize(vWp - cameraPosition), N = normalize(cross(dFdx(vWp), dFdy(vWp))); if (dot(N, V) > 0.) N = -N;
        vec3 T = abs(N.y) > .9 ? vec3(1., 0., 0.) : normalize(cross(vec3(0., 1., 0.), N));
        vec2 room = vec2(3.2, 3.6), g = vec2(dot(vWp, T), vWp.y), cid = floor(g / room), loc = g / room - cid;
        float h = fract(sin(dot(cid, vec2(12.99, 78.23)) + dot(floor(vWp.xz / 37.), vec2(3.1, 7.7))) * 43758.55);
        // follow the view ray to a back wall 3.5–5.5 m in; where it leaves the room first it meets the floor, ceiling or a side wall
        float ci = max(dot(V, -N), .12), D = 3.5 + 2. * h; vec3 P = vWp + V * (D / ci); vec2 b = vec2(dot(P, T), P.y) / room - cid;
        vec3 wall = mix(vec3(.56, .54, .5), vec3(.43, .46, .5), fract(h * 3.7)), c = wall;
        if (b.y < 0.) c = vec3(.17, .15, .14); else if (b.y > 1.) c = vec3(.72, .72, .7) * (.8 + .2 * step(.5, fract(b.x * 2.))); else if (b.x < 0. || b.x > 1.) c = wall * .72;
        // some rooms have blinds partly down, as office windows do
        float bl = step(.62, fract(h * 13.7)) * (.25 + .6 * fract(h * 5.1)); if (loc.y > 1. - bl) c = vec3(.8, .78, .72) * (.85 + .15 * step(.5, fract(loc.y * 22.)));
        float F = .04 + .96 * pow(1. - ci, 5.), lit = step(.4, h) * glow;
        totalEmissiveRadiance += c * (1. - F) * (inside * (.75 + .5 * fract(h * 9.1)) + lit * vec3(1., .7, .4) * (.35 + .5 * fract(h * 7.3)));
      }`);
  };
  return mat;
}
/** Rain on built surfaces: upward-facing ones (steps, sills, platforms, flat roofs) darken and turn glossy; walls darken a little where rain runs down.
 *  Driven by the shared weather uniform, so it costs nothing when dry beyond one uniform read. */
export function wettable<T extends THREE.MeshStandardMaterial>(mat: T, top = 0.55, wall = 0.85): T {
  const prev = mat.onBeforeCompile, key = mat.customProgramCacheKey.bind(mat);
  mat.onBeforeCompile = (s, r) => {
    prev?.call(mat, s, r); s.uniforms.wet = weather.wet;
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float wet;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      float wUp = 0.; if (wet > .001) { wUp = smoothstep(.55, .9, dot(normal, normalize((viewMatrix * vec4(0., 1., 0., 0.)).xyz))); diffuseColor.rgb *= mix(1., mix(${wall.toFixed(2)}, ${top.toFixed(2)}, wUp), wet); roughnessFactor = mix(roughnessFactor, .18, wet * wUp * .85); }`);
  };
  mat.customProgramCacheKey = () => `wet|${key()}`; return mat;
}
export function buildingMaterials(t: Tex): Record<Mat, THREE.MeshStandardMaterial> {
  const rep = (x: THREE.Texture, s: number) => { const c = x.clone(); c.repeat.set(s, s); return c; };
  return {
    stucco: wettable(macroVariation(new THREE.MeshStandardMaterial({ color: new THREE.Color(1.18, 1.14, 1.1), map: rep(t.stucco, 0.4), normalMap: rep(t.stucco_n, 0.6), normalScale: new THREE.Vector2(0.45, 0.45), roughnessMap: rep(t.stucco_r, 0.4), roughness: 1, vertexColors: true }), 0.06)),
    tile: wettable(macroVariation(new THREE.MeshStandardMaterial({ map: t.tile, normalMap: t.tile_n, roughness: 0.88, vertexColors: true }), 0.05)),
    plain: new THREE.MeshStandardMaterial({ roughness: 0.75, vertexColors: true }),
    glass: litWindows(new THREE.MeshStandardMaterial({ color: 0x07090a, roughness: 0.06, metalness: 0, envMapIntensity: 0.95 })),
    slats: new THREE.MeshStandardMaterial({ color: new THREE.Color(1.9, 1.85, 1.8), map: t.slats, roughness: 0.85, vertexColors: true }),
    panel: new THREE.MeshStandardMaterial({ color: 0x1c2f4d, roughness: 0.22, metalness: 0.35, envMapIntensity: 0.9 }),
    // street furniture: wood grain at 1 m per repeat and painted or bare metal, both tinted by vertex colour (mesher UVs are in metres)
    timber: new THREE.MeshStandardMaterial({ map: rep(t.timber, PBR_UV.timber), normalMap: rep(t.timber_n, PBR_UV.timber), normalScale: new THREE.Vector2(0.4, 0.4), roughnessMap: rep(t.timber_r, PBR_UV.timber), roughness: 1, vertexColors: true }),
    metal: new THREE.MeshStandardMaterial({ roughnessMap: rep(t.aluminium_r, PBR_UV.metal), roughness: 0.9, metalness: 0.55, envMapIntensity: 0.8, vertexColors: true }),
    concrete: wettable(macroVariation(new THREE.MeshStandardMaterial({ map: rep(t.concrete, 1 / 3), normalMap: rep(t.concrete_n, 1 / 3), normalScale: new THREE.Vector2(0.35, 0.35), roughnessMap: rep(t.concrete_r, 1 / 3), roughness: 1, vertexColors: true }), 0.08)),
  };
}
/** near-ground only: per-slab variation of poured concrete (see the comment inside) */
const SLAB = `
#ifndef FAR_GROUND
// Poured concrete is scored into 1.5 m slabs (the texture's joints fall on that grid in world space). Each slab takes one of the texture's
// four slabs, mirrored at random, and a small tone of its own, as separate pours weather differently; the joints stay where they are.
vec3 slab(sampler2D t, vec2 p, vec2 gx, vec2 gy) {
  vec2 c = floor(p / 1.5), f = fract(p / 1.5); float h = fract(sin(dot(c, vec2(41.3, 289.1))) * 43758.5453), h2 = fract(h * 13.7 + .31);
  if (h > .5) f.x = 1. - f.x; if (h2 > .5) f.y = 1. - f.y; vec2 o = floor(vec2(fract(h * 7.1), fract(h2 * 5.3)) * 2.) * .5;
  return textureGrad(t, o + f * .5, gx / 3., gy / 3.).rgb * (1. + (h - .5) * .09 + (h2 - .5) * .04) * mix(vec3(1.015, 1., .975), vec3(.985, 1., 1.02), h2);
}
#endif`;
/** `far`: the same surfaces for views from the air, using each texture's average colour instead of its detail (much cheaper per pixel) */
export function groundMaterial(t: Tex, s1: THREE.Texture, s2: THREE.Texture, m: Manifest, far = false) {
  const mat = new THREE.MeshLambertMaterial(), w = m.window;
  // soft mask of the campus boundary: outside it the ground is the public aerial image rather than the modelled surface
  const c = document.createElement('canvas'); c.width = 405; c.height = 450; const g = c.getContext('2d')!, k = 405 / (w.e - w.w); g.fillRect(0, 0, 405, 450); g.filter = 'blur(3px)'; g.fillStyle = '#fff'; g.beginPath(); m.campus.forEach((p) => g.lineTo((p[0] - w.w) * k, (w.n - p[1]) * k)); g.fill(); const mask = new THREE.CanvasTexture(c); mask.flipY = false;
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { wet: weather.wet, wetSky: weather.sky, rt: weather.t, s1: { value: s1 }, s2: { value: s2 }, tC: { value: t.concrete }, tP: { value: t.paver }, tA: { value: t.asphalt }, tG: { value: t.grass }, tM: { value: t.mulch }, mask: { value: mask }, around: around.map, aOn: around.on, win: { value: new THREE.Vector4(w.w, -w.n, 1 / (w.e - w.w), 1 / (w.n - w.s)) } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvec3 wetSheen = vec3(0.);\nvarying vec3 vW; uniform sampler2D s1,s2,tC,tP,tA,tG,tM,mask,around; uniform vec4 win; uniform float aOn, wet, rt; uniform vec3 wetSky;\n' + SLAB).replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += wetSheen;')
      .replace('#include <map_fragment>', `
      vec2 p = vW.xz, gx = dFdx(p), gy = dFdy(p); vec2 q = (p - win.xy) * win.zw; vec3 a = texture2D(s1, q).rgb, b = texture2D(s2, q).rgb;
      float mac = texture2D(tC, p * .021).g * 1.15, rag = 0.;
      #ifdef FAR_GROUND
      #define TX(t, k) textureLod(t, vec2(.5), 12.).rgb
      #else
      #define TX(t, k) textureGrad(t, p * (k), gx * (k), gy * (k)).rgb
      if (a.r + a.g > .08) rag = (TX(tM, .9).g - .3) * .55;
      #endif
      // edges: an antialiased threshold whose width follows the pixel footprint, so a lawn edge is sharp up close and does not shimmer from the air
      float vb = a.g + rag * .5, vl = a.r + rag * .6, wb = clamp(fwidth(vb) * .75, .012, .1), wl = clamp(fwidth(vl) * .75, .012, .1);
      float bed = smoothstep(.5 - wb, .5 + wb, vb), lawn = smoothstep(.5 - wl, .5 + wl, vl), soft = max(bed, lawn);
      float off = aOn * (1. - texture2D(mask, q).r); vec3 col = vec3(.4);
      if (soft < .99) { // sample only the surfaces present at this pixel
        float as = smoothstep(.38, .62, a.b), pv = smoothstep(.45, .55, b.g); vec2 e = p - vec2(7.05, -5.0); vec2 d1 = abs(e) - vec2(17.25, 14.6); float band = max(d1.x, d1.y);
        // concrete band round the paver square and the square the fountain stands on (lidar reflectance)
        vec2 d2 = abs(p - vec2(1.5, -3.2)) - vec2(9.6, 8.9); float cc = max(step(-.75, band) * step(band, .02), step(max(d2.x, d2.y), 0.));
        #ifdef FAR_GROUND
        if (as < .99 || cc > .5) col = TX(tC, 1. / 3.) * 1.12;
        #else
        if (as < .99 || cc > .5) col = slab(tC, p, gx, gy) * 1.12;
        #endif
        if (as > .01 && cc < .5 && pv < .99) col = mix(col, TX(tA, 1. / 2.2) * vec3(1.42,1.37,1.29), as);
        if (pv > .01 && cc < .5) col = mix(col, TX(tP, 1. / 2.4), pv);
        col = mix(col, vec3(.50,.17,.13) * (.8 + .4 * mac), smoothstep(.45,.55,b.r));
        float edge = smoothstep(.22,.42,a.r+a.g) * (1.-smoothstep(.42,.62,a.r+a.g)); col *= 1. - .22 * edge;
      }
      if (bed > .01 && lawn < .99) col = mix(col, TX(tM, 1. / 2.6) * 1.12, bed);
      #ifndef FAR_GROUND
      // Bed edges: bare soil where the mulch thins at the edge, and a little soil kicked out onto the paving (distance in metres, as for the curb)
      if (abs(vb - .5) < .3 && lawn < .5) {
        vec2 ox = vec2(.45 * win.z, 0.), oy = vec2(0., .45 * win.w); vec2 gb = vec2(texture2D(s1, q + ox).g - texture2D(s1, q - ox).g, texture2D(s1, q + oy).g - texture2D(s1, q - oy).g) / .9;
        float d = (vb - .5) / max(length(gb), .06), patchy = TX(tM, 1. / .7).g; // > 0 inside the bed
        float soil = bed * (1. - smoothstep(0., .22, d)) * .55 + smoothstep(-.3, 0., d) * (1. - bed) * .3 * smoothstep(.25, .45, patchy);
        col = mix(col, vec3(.36, .27, .19) * (.75 + .5 * patchy), soil);
      }
      #endif
      if (lawn > .01) { vec3 gr = mix(TX(tG, 1. / 2.1), TX(tG, 1. / 7.3), .35) * mix(vec3(1.12,1.02,.78), vec3(.92,1.04,.9), smoothstep(.55,.85,mac)) * vec3(.92,.96,1.02);
        // irrigated lawns in August are a muted green with straw-coloured patches where the sprinklers miss, not a uniform lawn green
        float gl = dot(gr, vec3(.3,.59,.11)); gr = mix(vec3(gl), gr, .8) * .94; gr = mix(gr, vec3(gl * 1.3, gl * 1.16, gl * .74), .38 * smoothstep(.42, .12, mac)); 
        #ifndef FAR_GROUND
        // blades up close: more contrast between blades only where a pixel covers a few centimetres, so lawns do not shimmer from further away
        float nearK = 1. - smoothstep(.015, .05, length(fwidth(p))); if (nearK > 0.) { float bl = dot(TX(tG, 1. / .6), vec3(.3, .59, .11)); gr *= mix(1., clamp(bl / .33, .55, 1.5), nearK * .55); }
        #endif
        col = mix(col, gr, lawn); }
      #ifndef FAR_GROUND
      // Concrete mow curb round lawns, as along the quad's walks: distance to the lawn edge in metres from the mask's gradient (a cheap signed distance)
      if (abs(vl - .5) < .3) {
        vec2 ox = vec2(.45 * win.z, 0.), oy = vec2(0., .45 * win.w); vec2 gv = vec2(texture2D(s1, q + ox).r - texture2D(s1, q - ox).r, texture2D(s1, q + oy).r - texture2D(s1, q - oy).r) / .9;
        float d = (vl - .5) / max(length(gv), .06), aw = fwidth(d) * .7 + .004; // > 0 inside the lawn
        float curb = smoothstep(-.17 - aw, -.17 + aw, d) * (1. - smoothstep(-aw, aw, d)) * (1. - bed * (1. - lawn));
        col = mix(col, TX(tC, 1. / 3.) * vec3(1.2, 1.18, 1.13), curb * .9);
        col *= 1. - .2 * smoothstep(-aw, aw, d) * (1. - smoothstep(.04, .16, d)); // grass shaded where it meets the curb
      }
      #endif
      col *= .70 + .42 * mac; if (off > .01) { vec3 a = max(texture2D(around, vec2(p.x + 1800., 1800. - p.y) / 3600.).rgb - ${AERIAL_GRADE.black}, 0.) * ${AERIAL_GRADE.gain.toFixed(3)}; a = max(mix(vec3(dot(a, vec3(.2126, .7152, .0722))), a, ${AERIAL_GRADE.sat.toFixed(3)}), 0.); col = mix(col, a, off); } /* same grade as the surrounding tiles, so the seam does not change tone */ diffuseColor.rgb *= col;
      #ifndef FAR_GROUND
      // Rain: paved surfaces darken and take a sky-coloured sheen at grazing angles; small rings spread where drops land. Lawns and beds only darken a little.
      if (wet > .001) { float hard = (1. - soft) * (1. - off); diffuseColor.rgb *= mix(1., mix(.88, .52, hard), wet);
        vec3 Vw = normalize(cameraPosition - vW); float fr = .04 + .96 * pow(1. - clamp(Vw.y, 0., 1.), 5.);
        vec2 cell = floor(p * 1.6), lp = fract(p * 1.6) - .5; float h = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453), ph = fract(rt * .9 + h), ring = smoothstep(.03, 0., abs(length(lp) - ph * .28)) * (1. - ph) * (1. - ph);
        wetSheen = wetSky * (fr * .42 + ring * .05 * step(.55, h)) * hard * wet; }
      #endif`);
  };
  if (far) { mat.defines = { FAR_GROUND: '' }; mat.customProgramCacheKey = () => 'far-ground'; }
  return mat;
}
