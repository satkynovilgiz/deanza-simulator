import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { cacheName, obsolete, pathIn, size, tierOf, total } from '../src/offline/plan';
import { manifestOf } from '../tools/offline';

describe('what is cached automatically and what is the optional 3D download', () => {
  it('keeps the page, the first module, the 2D map, Find My Class and the campus data in the core', () => {
    for (const p of ['index.html', 'manifest.webmanifest', 'icons/icon-192.png', 'assets/index-tuQ1e8Al.js', 'assets/index-C0k65u8B.css', 'assets/classes-AB12cd.js', 'world/campus.json', 'THIRD_PARTY.txt']) expect(tierOf(p), p).toBe('core');
  });
  it('puts Three.js, the 3D app, physics, terrain, textures, models and the surroundings in the 3D download', () => {
    for (const p of ['assets/main-D9jlo9Vr.js', 'assets/three-CLE30iUo.js', 'assets/GLTFLoader-CfyU0oau.js', 'assets/rapier-Bqh4q5yv.js', 'assets/rapier_wasm3d_bg-C6GCbKVJ.wasm', 'world/height.bin', 'world/surf1.webp', 'world/surf2.webp', 'tex/grass.webp', 'models/library.glb', 'context/near.webp']) expect(tierOf(p), p).toBe('pack');
  });
  it('never caches the worker itself, source maps or the link-preview image', () => { expect(tierOf('sw.js')).toBeNull(); expect(tierOf('assets/main-x.js.map')).toBeNull(); expect(tierOf('social-preview.jpg')).toBeNull(); });
  it('a chunk whose name only starts like a 3D one stays in the core', () => { expect(tierOf('assets/mainframe.js')).toBe('core'); expect(tierOf('assets/threeish-x.js')).toBe('core'); });
});

describe('cache names and cleanup', () => {
  it('names caches by version and tier', () => { expect(cacheName('abc', 'core')).toBe('deanza-map-abc-core'); expect(cacheName('abc', 'pack')).toBe('deanza-map-abc-3d'); });
  it('deletes only this map’s caches from other versions', () => {
    expect(obsolete(['deanza-map-old-core', 'deanza-map-old-3d', 'deanza-map-new-core', 'deanza-map-new-3d', 'other-app-v1', 'workbox-precache'], 'new')).toEqual(['deanza-map-old-core', 'deanza-map-old-3d']);
  });
});

describe('request paths', () => {
  const scope = 'https://example.org/map/';
  it('maps requests inside the scope to cached paths, ignoring the query', () => {
    expect(pathIn('https://example.org/map/', scope)).toBe('index.html'); expect(pathIn('https://example.org/map/?place=library&test=1', scope)).toBe('index.html');
    expect(pathIn('https://example.org/map/world/campus.json?v=2', scope)).toBe('world/campus.json'); expect(pathIn('https://example.org/map/tex/grass%20x.webp', scope)).toBe('tex/grass x.webp');
  });
  it('ignores other sites and paths outside the scope', () => { expect(pathIn('https://tiles.example.com/map/a.png', scope)).toBeNull(); expect(pathIn('https://example.org/other/x.js', scope)).toBeNull(); });
  it('formats sizes as browsers do', () => { expect(size(13_612_345)).toBe('13.6 MB'); expect(size(820_400)).toBe('820 kB'); expect(size(12)).toBe('1 kB'); });
});

describe('the build manifest', () => {
  const dir = mkdtempSync(join(tmpdir(), 'offline-')); afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const put = (p: string, body: string) => { mkdirSync(join(dir, p, '..'), { recursive: true }); writeFileSync(join(dir, p), body); };
  put('index.html', '<!doctype html>'); put('assets/index-a.js', 'boot'); put('assets/main-b.js', '3d app'); put('world/campus.json', '{}'); put('world/height.bin', 'xxxx'); put('sw.js', 'old worker'); put('assets/main-b.js.map', '{}');
  it('lists every served file with its size and hash, in its tier', () => {
    const m = manifestOf(dir);
    expect(m.core.map((f) => f.u)).toEqual(['assets/index-a.js', 'index.html', 'world/campus.json']); expect(m.pack.map((f) => f.u)).toEqual(['assets/main-b.js', 'world/height.bin']);
    expect(m.core.find((f) => f.u === 'index.html')).toMatchObject({ b: 15 }); expect(m.pack[0].h).toMatch(/^[0-9a-f]{16}$/); expect(total(m.pack)).toBe(10); expect(m.v).toMatch(/^[0-9a-f]{12}$/);
  });
  it('gets a new version when any file changes, and keeps it when nothing does', () => {
    const a = manifestOf(dir).v; expect(manifestOf(dir).v).toBe(a);
    put('world/campus.json', '{"changed":true}'); const b = manifestOf(dir).v; expect(b).not.toBe(a);
    put('sw.js', 'a different worker'); expect(manifestOf(dir).v).toBe(b); // the worker is not part of its own version
  });
});
