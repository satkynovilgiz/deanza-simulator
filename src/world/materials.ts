import * as THREE from 'three';
import type { Mat } from './mesher';
import type { Manifest } from './data';
import { around } from './context';
export interface Tex { [k: string]: THREE.Texture }
const FILES = ['stucco', 'stucco_n', 'tile', 'tile_n', 'paver', 'concrete', 'asphalt', 'grass', 'mulch', 'slats', 'bark', 'leaf_broad', 'leaf_small', 'needle'];
export async function loadTextures(base: string, aniso: number, done: () => void): Promise<Tex> {
  const l = new THREE.TextureLoader(), out: Tex = {};
  await Promise.all(FILES.map(async (f) => {
    const t = await l.loadAsync(`${base}tex/${f}.webp`).catch(() => { throw new Error(`Could not load texture ${f}`); });
    t.wrapS = t.wrapT = /leaf|needle/.test(f) ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping; t.colorSpace = f.endsWith('_n') ? THREE.NoColorSpace : THREE.SRGBColorSpace; t.anisotropy = aniso; out[f] = t; done();
  }));
  return out;
}
export const wind = { value: 0 };
/** 0 by day, 1 at night: lit windows and lamps. Set by the sky. */
export const glow = { value: 0 };
/** adds warm light to some windows after dark; each window-sized cell is on or off, so floors and offices differ */
function litWindows(mat: THREE.MeshStandardMaterial) {
  mat.onBeforeCompile = (s) => {
    s.uniforms.glow = glow;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp;').replace('#include <project_vertex>', '#include <project_vertex>\nvWp = (modelMatrix * vec4(transformed, 1.)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp; uniform float glow;').replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      if (glow > 0.) { vec3 cell = floor(vWp / vec3(2.6, 3.6, 2.6)); float h = fract(sin(dot(cell, vec3(12.99, 78.23, 37.72))) * 43758.55);
        totalEmissiveRadiance += vec3(1., .66, .34) * step(.4, h) * glow * (.22 + .45 * fract(h * 7.3)); }`);
  };
  return mat;
}
export function buildingMaterials(t: Tex): Record<Mat, THREE.MeshStandardMaterial> {
  const rep = (x: THREE.Texture, s: number) => { const c = x.clone(); c.repeat.set(s, s); return c; };
  return {
    stucco: new THREE.MeshStandardMaterial({ color: new THREE.Color(1.18, 1.14, 1.1), map: rep(t.stucco, 0.4), normalMap: rep(t.stucco_n, 0.6), normalScale: new THREE.Vector2(0.45, 0.45), roughness: 0.95, vertexColors: true }),
    tile: new THREE.MeshStandardMaterial({ map: t.tile, normalMap: t.tile_n, roughness: 0.88, vertexColors: true }),
    plain: new THREE.MeshStandardMaterial({ roughness: 0.75, vertexColors: true }),
    glass: litWindows(new THREE.MeshStandardMaterial({ color: 0x27302f, roughness: 0.07, metalness: 0.25, envMapIntensity: 1.1 })),
    slats: new THREE.MeshStandardMaterial({ color: new THREE.Color(1.9, 1.85, 1.8), map: t.slats, roughness: 0.85, vertexColors: true }),
    panel: new THREE.MeshStandardMaterial({ color: 0x1c2f4d, roughness: 0.22, metalness: 0.35, envMapIntensity: 0.9 }),
    concrete: new THREE.MeshStandardMaterial({ map: rep(t.concrete, 1 / 3), roughness: 0.95, vertexColors: true }),
  };
}
/** `far`: the same surfaces for views from the air, using each texture's average colour instead of its detail (much cheaper per pixel) */
export function groundMaterial(t: Tex, s1: THREE.Texture, s2: THREE.Texture, m: Manifest, far = false) {
  const mat = new THREE.MeshLambertMaterial(), w = m.window;
  // soft mask of the campus boundary: outside it the ground is the public aerial image rather than the modelled surface
  const c = document.createElement('canvas'); c.width = 405; c.height = 450; const g = c.getContext('2d')!, k = 405 / (w.e - w.w); g.fillRect(0, 0, 405, 450); g.filter = 'blur(3px)'; g.fillStyle = '#fff'; g.beginPath(); m.campus.forEach((p) => g.lineTo((p[0] - w.w) * k, (w.n - p[1]) * k)); g.fill(); const mask = new THREE.CanvasTexture(c); mask.flipY = false;
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { s1: { value: s1 }, s2: { value: s2 }, tC: { value: t.concrete }, tP: { value: t.paver }, tA: { value: t.asphalt }, tG: { value: t.grass }, tM: { value: t.mulch }, mask: { value: mask }, around: around.map, aOn: around.on, win: { value: new THREE.Vector4(w.w, -w.n, 1 / (w.e - w.w), 1 / (w.n - w.s)) } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; uniform sampler2D s1,s2,tC,tP,tA,tG,tM,mask,around; uniform vec4 win; uniform float aOn;')
      .replace('#include <map_fragment>', `
      vec2 p = vW.xz, gx = dFdx(p), gy = dFdy(p); vec2 q = (p - win.xy) * win.zw; vec3 a = texture2D(s1, q).rgb, b = texture2D(s2, q).rgb;
      float mac = texture2D(tC, p * .021).g * 1.15, rag = 0.;
      #ifdef FAR_GROUND
      #define TX(t, k) textureLod(t, vec2(.5), 12.).rgb
      #else
      #define TX(t, k) textureGrad(t, p * (k), gx * (k), gy * (k)).rgb
      if (a.r + a.g > .08) rag = (TX(tM, .9).g - .3) * .55;
      #endif
      float bed = smoothstep(.40, .60, a.g + rag * .5), lawn = smoothstep(.42, .58, a.r + rag * .6), soft = max(bed, lawn);
      float off = aOn * (1. - texture2D(mask, q).r); vec3 col = vec3(.4);
      if (soft < .99) { // sample only the surfaces present at this pixel
        float as = smoothstep(.38, .62, a.b), pv = smoothstep(.45, .55, b.g); vec2 e = p - vec2(7.05, -5.0); vec2 d1 = abs(e) - vec2(17.25, 14.6); float band = max(d1.x, d1.y);
        // concrete band round the paver square and the square the fountain stands on (lidar reflectance)
        vec2 d2 = abs(p - vec2(1.5, -3.2)) - vec2(9.6, 8.9); float cc = max(step(-.75, band) * step(band, .02), step(max(d2.x, d2.y), 0.));
        if (as < .99 || cc > .5) col = TX(tC, 1. / 3.) * 1.12;
        if (as > .01 && cc < .5 && pv < .99) col = mix(col, TX(tA, 1. / 2.2) * vec3(1.42,1.37,1.29), as);
        if (pv > .01 && cc < .5) col = mix(col, TX(tP, 1. / 2.4), pv);
        col = mix(col, vec3(.50,.17,.13) * (.8 + .4 * mac), smoothstep(.45,.55,b.r));
        float edge = smoothstep(.22,.42,a.r+a.g) * (1.-smoothstep(.42,.62,a.r+a.g)); col *= 1. - .22 * edge;
      }
      if (bed > .01 && lawn < .99) col = mix(col, TX(tM, 1. / 2.6) * 1.12, bed);
      if (lawn > .01) { vec3 gr = mix(TX(tG, 1. / 2.1), TX(tG, 1. / 7.3), .35) * mix(vec3(1.12,1.02,.78), vec3(.92,1.04,.9), smoothstep(.55,.85,mac)) * vec3(.92,.96,1.02);
        // irrigated lawns in August are a muted green with straw-coloured patches where the sprinklers miss, not a uniform lawn green
        float gl = dot(gr, vec3(.3,.59,.11)); gr = mix(vec3(gl), gr, .8) * .94; gr = mix(gr, vec3(gl * 1.3, gl * 1.16, gl * .74), .38 * smoothstep(.42, .12, mac)); col = mix(col, gr, lawn); }
      col *= .70 + .42 * mac; if (off > .01) col = mix(col, texture2D(around, vec2(p.x + 1800., 1800. - p.y) / 3600.).rgb, off); diffuseColor.rgb *= col;`);
  };
  if (far) { mat.defines = { FAR_GROUND: '' }; mat.customProgramCacheKey = () => 'far-ground'; }
  return mat;
}
