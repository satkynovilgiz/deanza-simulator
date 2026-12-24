# Performance

All numbers come from real runs on the development laptop (Intel i5-7200U, Intel HD 620, Windows 10, Chrome headless with D3D11)
against `npm run build` + `npm run preview`. Sizes are Vite's report for the production build; "gzip" is Vite's gzip estimate.

## JavaScript download (Phase 6, Task 02)

Baseline is commit 479c349 (Phase 5 merged).

| | Before (479c349) | After (Task 02) |
|---|---|---|
| Chunks | 1 | entry, app, Three.js, GLTF loader, Rapier glue, Rapier .wasm |
| JavaScript before the 3D map can be used | 5,225.63 kB, 1,927.06 kB gzip | 853.5 kB, 247.6 kB gzip (entry 12.6 + app 83.7 + Three.js 151.3) |
| JavaScript for the flat map (no WebGL or `?2d`) | 5,225.63 kB, 1,927.06 kB gzip | 30.5 kB, 12.6 kB gzip |
| Loaded later, when needed | none | GLTF loader 13.4 kB gzip (first landmark model); Rapier glue 38.9 kB gzip + WebAssembly 3,082 kB, 1,187.6 kB gzip (walking) |
| Everything, 3D map plus walking | 1,927.06 kB gzip | 1,487.6 kB gzip |

Initial compressed JavaScript for the 3D map fell by 87 %; the total for a session that also walks fell by 23 %.

What changed:
- `src/boot.ts` is the only module in `index.html`. It checks for WebGL 2 on a scratch canvas and then imports either the flat map
  (shared code only) or the 3D app (`src/main.ts`).
- Rapier is imported on first use (`loadRapier` in `src/sim/physics.ts`). The 3D map no longer waits for it: the player stands on the
  terrain until physics arrives and is then placed properly. Asking to walk before then shows "Loading walking…" and continues on its own.
  Routes keep to the path network until physics can confirm a straight line is clear.
- `@dimforge/rapier3d-compat` inlines its WebAssembly as base64. A build-only Vite plugin (`rapierWasmFile` in `vite.config.ts`) points
  its loader at the `.wasm` file the same package ships, so the browser streams and compiles it instead of decoding 4.1 MB of text.
  The plugin stops the build if the package no longer matches the expected shape. Dev and unit tests use the package unchanged.
- The GLTF loader is imported when the first landmark model is requested.
- Three.js is its own chunk, so an app update does not invalidate it in the browser cache.

The Vite chunk-size limit is back at its default (500 kB); it had been raised to 4,000 kB. One warning remains: Three.js's prebuilt
`three.core.js` is a single 608 kB module that cannot be split further.

`npm run test:phase6 -- loading` checks this from real network requests: the flat map fetches no Three.js, app or physics code; the 3D map
answers directions before physics arrives; Rapier arrives as a `.wasm` file; walking requested early waits and then starts.
One local run: map ready 9.0 s after navigation, physics ready 13.5 s (localhost, this laptop, while other tests had just run).

## JavaScript at the end of Phase 6 (2026-12-24)

Later tasks added features to the start-up code. Final production build:

| | After Task 02 | Final |
|---|---|---|
| JavaScript before the 3D map can be used | 247.6 kB gzip | 907.97 kB, 268.0 kB gzip (entry 24.15 + app 82.02 + Three.js 151.85 + Find My Class 9.98) |
| JavaScript for the flat map | 12.6 kB gzip | 62.10 kB, 24.15 kB gzip (entry only) |
| Everything, 3D map plus walking | 1,487.6 kB gzip | 1,507.9 kB gzip |

Against 479c349 (1,927.06 kB gzip): start-up −86.1 %, total −21.8 %. What grew since Task 02: the design system and themes, label
priority, multi-stop routes, weekly planning, the calendar reader (in the Find My Class chunk) and the offline client (in the entry).
Offline: core 11 files, 424 kB, cached on the first visit; optional 3D download 52 files, 15.9 MB.

JavaScript heap after garbage collection, 126 building-card openings at 1280×720: 18.38 → 18.41 → 18.48 MB. Heap snapshots show no
detached DOM nodes and no growth over the second batch of 60 (198.85 → 198.84 MB); the first rise is V8 compiling code and Chrome's own
performance-timing and undo records.

## Frame times

Baseline, Medium, 1280×720, same laptop, measured on 2026-12-22 with `tests/browser/perf-map.mjs` and `tests/browser/perf.mjs`.
The machine was slower than during Phase 5 (which recorded about 30 ms on the map), so compare only rows measured the same day.

| View | Before (479c349 / Task 01) | After Task 04 |
|---|---|---|
| Map, whole campus turning | median 62.0 ms, p95 125.3 ms, 185 calls, 1.13 M triangles | median 52.9 ms, p95 65.9 ms, 185 calls, 1.13 M triangles |
| Map, quarter | median 60.9 ms, p95 95.6 ms, 167 calls, 1.24 M triangles | median 55.7 ms, p95 76.7 ms, 167 calls, 1.24 M triangles |
| Map, close | median 61.6 ms, p95 95.7 ms, 233 calls, 1.55 M triangles | median 54.5 ms, p95 86.4 ms, 233 calls, 1.26 M triangles |
| Walking at the spawn point | 70.7 ms (GPU wait 40.9 ms), 242 calls, 1.53 M triangles | 50.7 ms (GPU wait 25.6 ms), 242 calls, 1.20 M triangles |

Rows measured back to back on the same afternoon; the whole-campus view draws the same triangles as before, so its change is mostly
the CPU savings below plus run-to-run noise.

## Scene upkeep (Phase 6, Task 04)

Profiled in the browser with `renderer.info`, scene traversal and timed `updateMatrixWorld` calls:
- **Near terrain was 1.46 M triangles in 255 chunks at full detail at any distance.** Each chunk is now a `THREE.LOD`: the detailed
  surface within 150 m, the coarse aerial-view grid (height error under 0.4 m) beyond, 10 % hysteresis, deeper skirts on the coarse
  level. Walking at the spawn point: 20 chunks detailed, 235 coarse.
- **Matrices:** 1,134 objects; the scene root updated itself every frame, which marked every world matrix stale. Static scenery
  (terrain, buildings, lots, fields, props, bicycles, forest, undergrowth, surroundings) now computes its matrices once, and the root
  is frozen: `updateMatrixWorld` 1.0 ms → 0.25 ms per frame. `test:phase6 -- static` checks that frozen groups do not move.
- **Allocations:** the sun's shadow-camera follow and the forest re-sort reuse their scratch matrices, vectors and frustum.
- **Shadow pass while walking:** about 5.5 ms per redraw (40.9 ms without, 46.4 ms with, forced every frame). The 24 ms suggested by
  the first profile was a warm-up artifact; shadow policy is unchanged.
- **Leaks:** none found. Five rounds of quality presets, weather, lighting and Map/Walk: GPU geometries 468, 470, 474, 474, 474 and
  textures 41 throughout (geometry is uploaded the first time it is drawn, so counts rise at first and then level off). JS heap
  169.5 → 175.8 MB over the first rounds, then flat.

Found on the way: `Physics.ground` missed along whole-metre lines beside the Library (246 misses in a 21 × 19 m sample), because a ray
at an exact cell edge slips between heightfield cells. It now retries a few millimetres off the edge; a unit test covers the area.
The same miss existed at 479c349; the bicycle browser test only passed because its `place(-14, 8)` call silently failed.
