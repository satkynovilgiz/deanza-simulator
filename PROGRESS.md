# De Anza Simulator: progress

Last updated 2026-12-14. Spec: `DE-ANZA-SIMULATOR.md`.

## Where it stands
The 3D map is now the main experience; walking is the second mode.

| Part | State |
|---|---|
| Orbit, pan, zoom, tilt, flights between places | Done |
| Hover, click, search, categories, place cards, directions | Done |
| Aerial to walking and back | Done. The descent can pass through tree canopy |
| Surroundings: terrain, aerial image, buildings, trees | Done |
| Flat 2D map without WebGL | Done |
| Photo-referenced architecture | Main quad only. MLC, VPAC and Planetarium are simplified from aerials; the rest is generic |
| Multiplayer | Deliberately not started |

## Last verified (2026-12-14)
- `npm run build`, `npm run lint`: clean
- `npm test`: 32 of 32
- `npm run test:map`: all passed, real Chrome with mouse, wheel, keyboard and emulated touch, plus a run with WebGL turned off
- `npm run test:browser`: all passed in 4 of 5 runs. One run measured walking at 1.30 m/s instead of 1.5 and has not been explained; a slow moment on the test laptop is the likely cause
- Download: about 5.5 MB compressed
- Speed on an i5-7200U with Intel HD 620 at 1280×720, Medium, after resolution dropped to 73%: 44–47 ms median per frame while the map turns (about 22 fps), 33 ms walking. At rest the map draws nothing and shows a full-resolution still

## Not verified
- A real phone (touch was emulated), Firefox, Safari, Edge
- A faster graphics card
- Sound, by ear
- Graphics context loss on a real device; memory over long sessions

## Known problems
- About 22 fps while turning the map on integrated graphics
- Pavement edges are smooth blobs where the lidar mask is 0.9 m soft
- Broadleaf trees look stylised up close, and their green is stronger than in photos
- The aerial image outside the campus is soft when zoomed in
- Quality changes need a reload

## Next
1. Photos of the Campus Center front, then MLC, VPAC, Science Center and ATC (see `docs/shot-list.md`), to replace estimated façades
2. Speed: trees and buildings cost the most. `tests/browser/perf-map.mjs` shows time per layer
3. A calmer descent that avoids tree canopy

## Good to know
- Two ground fixes are applied in `src/world/terrain.ts`: under the Library steps and the fountain platform
- `?test=1` exposes `window.__sim` for tests. `tests/browser/map-shot.mjs` (map) and `tests/browser/shot.mjs` (ground) take a picture from any camera position
- Disk space is tight (about 3 GB). Lidar tiles are not kept; `data/cache/lidar.npz` is
- The project has its own git repo in this folder (branch `main`). The spec `DE-ANZA-SIMULATOR.md` is deliberately not committed
