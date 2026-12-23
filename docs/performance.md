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

## Frame times

Baseline, Medium, 1280×720, same laptop, measured on 2026-12-22 with `tests/browser/perf-map.mjs` and `tests/browser/perf.mjs`.
The machine was slower than during Phase 5 (which recorded about 30 ms on the map), so compare only rows measured the same day.

| View | Before |
|---|---|
| Map, whole campus turning | median 62.0 ms, p95 125.3 ms, 185 draw calls, 1.13 M triangles |
| Map, quarter | median 60.9 ms, p95 95.6 ms, 167 calls, 1.24 M triangles |
| Map, close | median 61.6 ms, p95 95.7 ms, 233 calls, 1.55 M triangles |
| Walking | 70.7 ms (GPU wait 40.9 ms), 242 calls, 1.53 M triangles |
