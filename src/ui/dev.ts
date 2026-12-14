import * as THREE from 'three';
import type { CampusBuilder, Collider } from '../world/buildings';
import { centroid, type Manifest } from '../world/data';
import type { Terrain } from '../world/terrain';
import { toLonLat } from '../geo';
const CONF: Record<string, number> = { measured: 0x2fbf5b, 'source-supported': 0x2f8fff, estimated: 0xffb020, unknown: 0xff3b3b };

/** F8 inspector: outlines coloured by confidence, origin, north, 50 m scale bar, colliders, paths and entrances. */
export class DevView {
  group = new THREE.Group(); private el = document.querySelector<HTMLPreElement>('#dev')!; on = false; frames: number[] = [];
  constructor(private m: Manifest, private b: CampusBuilder, private ter: Terrain, scene: THREE.Scene) { this.group.visible = false; scene.add(this.group); }
  private lines(p: number[], c: number, o = 1) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); this.group.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: c, transparent: o < 1, opacity: o, depthTest: false }))); }
  private label(t: string, x: number, y: number, z: number, c = '#fff') { const k = document.createElement('canvas'); k.width = 512; k.height = 64; const g = k.getContext('2d')!; g.font = '600 30px Consolas, monospace'; g.textAlign = 'center'; g.lineWidth = 6; g.strokeStyle = '#000'; g.strokeText(t, 256, 42, 500); g.fillStyle = c; g.fillText(t, 256, 42, 500); const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(k), depthTest: false })); s.scale.set(13, 1.6, 1); s.position.set(x, y, z); this.group.add(s); }
  private build() {
    for (const q of Object.keys(CONF)) { const p: number[] = []; for (const b of this.m.buildings) { if (b.conf.height !== q) continue; b.outline.forEach((a, i) => { const c = b.outline[(i + 1) % b.outline.length]; for (const y of [b.floor + 0.1, b.top]) p.push(a[0], y, -a[1], c[0], y, -c[1]); p.push(a[0], b.floor, -a[1], a[0], b.top, -a[1]); }); } if (p.length) this.lines(p, CONF[q]); }
    for (const b of this.m.buildings) { const c = centroid(b.outline); this.label(`${b.name || 'unnamed'} ${b.id.split('/')[1]}`, c[0], b.top + 4, -c[1]); this.label(`pos ${b.conf.position} · look ${b.conf.appearance} · door ${b.conf.entrance}`, c[0], b.top + 2.4, -c[1], '#ffd27a'); }
    const n: number[] = []; for (const [a, c] of this.m.nav.edges) { const A = this.m.nav.nodes[a], B = this.m.nav.nodes[c]; n.push(A[0], this.ter.at(A[0], -A[1]) + 0.3, -A[1], B[0], this.ter.at(B[0], -B[1]) + 0.3, -B[1]); } this.lines(n, 0xff4fd8);
    const d: number[] = []; for (const q of this.b.doors) { const y = this.ter.at(q.pos[0], -q.pos[1]); d.push(q.pos[0], y, -q.pos[1], q.pos[0], y + 3, -q.pos[1]); } this.lines(d, 0xffff00);
    const k: number[] = []; for (const c of this.b.colliders as Collider[]) if (c.t === 'box') { const s = Math.sin(c.yaw), q = Math.cos(c.yaw), P = (a: number, y: number, e: number) => [c.x + a * q + e * s, c.y + y, c.z - a * s + e * q], v = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, e]) => [a * c.hx, e * c.hz]); v.forEach((a, i) => { const e = v[(i + 1) % 4]; for (const y of [-c.hy, c.hy]) k.push(...P(a[0], y, a[1]), ...P(e[0], y, e[1])); k.push(...P(a[0], -c.hy, a[1]), ...P(a[0], c.hy, a[1])); }); } this.lines(k, 0x40e0ff, 0.35);
    this.lines([0, 1, 0, 10, 1, 0], 0xff3030); this.lines([0, 1, 0, 0, 1, -10], 0x30ff30); this.lines([0, 1, 0, 0, 11, 0], 0x5080ff); this.label('NORTH', 0, 2, -12, '#7f7'); this.label('ORIGIN', 0, 12, 0); this.lines([0, 1, 14, 50, 1, 14, 0, 0.5, 14, 0, 1.5, 14, 50, 0.5, 14, 50, 1.5, 14], 0xffffff); this.label('50 m', 25, 2.2, 14);
  }
  toggle() { this.on = !this.on; if (this.on && !this.group.children.length) this.build(); this.group.visible = this.on; this.el.hidden = !this.on; }
  frame(ms: number) { this.frames.push(ms); if (this.frames.length > 600) this.frames.shift(); }
  stats() { const s = [...this.frames].sort((a, b) => a - b); return { median: s[s.length >> 1] ?? 0, p95: s[Math.floor(s.length * 0.95)] ?? 0 }; }
  text(r: THREE.WebGLRenderer, cam: THREE.Camera, p: THREE.Vector3, heading: number, trees: number, over: string) { if (!this.on) return; const [lon, lat] = toLonLat(p.x, -p.z), s = this.stats(), v = cam.position; this.el.textContent = `frame ${s.median.toFixed(1)} ms median · ${s.p95.toFixed(1)} ms p95\ncalls ${r.info.render.calls} · tris ${(r.info.render.triangles / 1000).toFixed(0)}k · near trees ${trees}\npos E ${p.x.toFixed(2)} N ${(-p.z).toFixed(2)} Y ${p.y.toFixed(2)} · heading ${((heading * 180) / Math.PI).toFixed(0)}\nlat ${lat.toFixed(6)} lon ${lon.toFixed(6)}\ncam ${v.x.toFixed(2)}, ${v.y.toFixed(2)}, ${v.z.toFixed(2)}\nfeature ${over}\nC copies camera pose and feature id`; }
}
