// Validates every landmark model in public/models against the building it replaces.  npm run models:check
// Exits non-zero on any error, so it can gate a model export. See checks.ts for what is checked and why.
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { parseManifest } from '../../src/world/data';
import { landmarkOverride, MODEL_VERSION } from '../../src/world/landmarks';
import { checkModel } from './checks';

const m = parseManifest(JSON.parse(readFileSync('public/world/campus.json', 'utf8')));
const load = (f: string) => new Promise<THREE.Group>((ok, no) => { const b = readFileSync(f); new GLTFLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, '', (g) => ok(g.scene), no); });
let errors = 0, n = 0;
for (const b of m.buildings) {
  const o = landmarkOverride(b); if (!o?.glb) continue; n++;
  let root: THREE.Object3D;
  try { root = (await load(`public/${o.glb.url}`)).children[0]; } catch (e) { console.log(`FAIL ${o.glb.url}: cannot load (${e instanceof Error ? e.message : e})`); errors++; continue; }
  const r = checkModel(root, b, { version: MODEL_VERSION });
  const bad = r.issues.filter((i) => i.level === 'error'); errors += bad.length;
  console.log(`${bad.length ? 'FAIL' : 'PASS'} ${o.glb.url} (${o.name}) ${Object.entries(r.stats).map(([k, v]) => `${k}=${v}`).join(' ')}`);
  for (const i of r.issues) console.log(`  ${i.level === 'error' ? 'error  ' : 'warning'} [${i.check}] ${i.text}`);
}
console.log(n ? `${n} model(s), ${errors} error(s)` : 'no landmark has a model');
process.exit(errors ? 1 : 0);
