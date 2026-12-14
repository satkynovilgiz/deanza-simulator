import * as THREE from 'three';
import type { Building, P2 } from '../world/data';

/** Tinted shell with a bright roof line around one or more buildings. The line shows through trees so a match is never hidden. */
export class Highlight {
  group = new THREE.Group(); private fill: THREE.Mesh; private rim: THREE.Mesh; private key = '';
  constructor(color: number, opacity: number, private width: number) {
    const o = { color, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false };
    this.fill = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ ...o, opacity, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })); this.rim = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ ...o, opacity: Math.min(1, opacity * 3.2), depthTest: false }));
    this.fill.renderOrder = 20; this.rim.renderOrder = 21; this.group.add(this.fill, this.rim); this.group.visible = false;
  }
  /** returns true when the set changed */
  set(list: Building[]) {
    const k = list.map((b) => b.id).join(); if (k === this.key) return false; this.key = k; this.group.visible = list.length > 0; if (!list.length) return true;
    const f: number[] = [], r: number[] = [], tri = (a: number[], p: number[][]) => a.push(...p[0], ...p[1], ...p[2], ...p[0], ...p[2], ...p[3]);
    for (const b of list) {
      const o: P2[] = THREE.ShapeUtils.area(b.outline.map((p) => new THREE.Vector2(...p))) > 0 ? b.outline : [...b.outline].reverse(), top = Math.max(b.top, b.parapet ?? 0, b.ridge ?? 0) + 0.5, n = o.length;
      const out = o.map((p, i) => { const a = o[(i + n - 1) % n], c = o[(i + 1) % n], u = unit(a, p), v = unit(p, c), x = u[1] + v[1], y = -u[0] - v[0], L = Math.hypot(x, y) || 1, k = this.width / Math.max(0.5, L / 2) / L; return [p[0] + x * k, p[1] + y * k] as P2; });
      o.forEach((p, i) => { const j = (i + 1) % n, q = o[j]; tri(f, [[p[0], b.floor - 0.5, -p[1]], [q[0], b.floor - 0.5, -q[1]], [q[0], top, -q[1]], [p[0], top, -p[1]]]); tri(r, [[p[0], top, -p[1]], [q[0], top, -q[1]], [out[j][0], top, -out[j][1]], [out[i][0], top, -out[i][1]]]); });
      for (const t of THREE.ShapeUtils.triangulateShape(o.map((p) => new THREE.Vector2(...p)), [])) for (const i of t) f.push(o[i][0], top, -o[i][1]);
    }
    for (const [m, p] of [[this.fill, f], [this.rim, r]] as const) { m.geometry.dispose(); m.geometry = new THREE.BufferGeometry(); m.geometry.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); }
    return true;
  }
}
const unit = (a: P2, b: P2): P2 => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; };
