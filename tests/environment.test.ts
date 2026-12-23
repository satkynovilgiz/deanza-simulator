import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ContactShade } from '../src/world/trees';
import type { Terrain } from '../src/world/terrain';

describe('contact shade under trees and shrubs', () => {
  // a plane rising 1 m in every 10 m towards +x
  const ter = { at: (x: number) => 0.1 * x } as unknown as Terrain;
  it('lies on the terrain at each plant, tilted with the slope, with the radius asked for', () => {
    const c = new ContactShade(4, 0.4); c.set(0, ter, 20, -5, 1.5); c.set(1, ter, -10, 3, 0.8); c.done(2);
    expect(c.mesh.count).toBe(2);
    const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    c.mesh.getMatrixAt(0, m); m.decompose(p, q, s);
    expect(p.x).toBeCloseTo(20); expect(p.z).toBeCloseTo(-5); expect(p.y).toBeCloseTo(2.03, 5); expect(s.x).toBeCloseTo(1.5); expect(s.z).toBeCloseTo(1.5);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q); expect(up.x).toBeCloseTo(-0.1 / Math.hypot(0.1, 1), 4); expect(up.z).toBeCloseTo(0, 6);
    c.mesh.getMatrixAt(1, m); m.decompose(p, q, s); expect(p.y).toBeCloseTo(-0.97, 5);
  });
  it('only darkens, never lights, and draws nothing into the shadow map', () => {
    const c = new ContactShade(1, 0.4), mat = c.mesh.material as THREE.ShaderMaterial;
    expect(mat.fragmentShader).toContain('gl_FragColor = vec4(0., 0., 0., a)'); expect(mat.transparent).toBe(true); expect(mat.depthWrite).toBe(false); expect(c.mesh.castShadow).toBe(false);
    expect(mat.fragmentShader).toMatch(/smoothstep\(45\., 70\., vD\)/); // gone by 70 m
  });
});
