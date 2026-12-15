# De Anza Simulator: progress

Last updated 2026-12-14. Spec: `DE-ANZA-SIMULATOR.md`. Phase 3 details, screenshots and measurements: `docs/visual-quality.md`.

## Where it stands
The 3D map is the main experience; walking is the second mode.

| Part | State |
|---|---|
| Orbit, pan, zoom, tilt, flights between places | Done |
| Hover, click, search, categories, place cards, directions | Done. Services from the college map are searchable; unknown rooms and unplaced services say they are not verified |
| Share links (`?place=library`), recent searches, scale bar | Done |
| Aerial to walking and back | Done. The flight now avoids tree crowns and buildings |
| Lighting | Eight times of day from early morning to night, with lit windows and lamps after dark |
| Quality presets | Low, Medium, High, Ultra; switch without a reload |
| Surroundings: terrain, aerial image, buildings, trees | Done |
| Flat 2D map without WebGL | Done |
| Photo-referenced architecture | Main quad only. MLC, VPAC and the Planetarium are simplified from aerials; the rest is generic |
| Multiplayer | Deliberately not started |

## Phase 3 milestones
- A, baseline and speed: done. The map turns at about 29–33 fps on the HD 620, up from 23–26.
- B, environment: partly done. Done: foliage and lawn tone, roof tone, and lighting presets including night. Not done: sharp pavement edges, water and fountains, surroundings blending.
- C, architecture: not started. It needs photos.
- D, camera and interface: mostly done. Done: obstacle-aware descent, share links, search honesty, label dedupe, recent searches, scale bar and time menu. Not done: inertia tuning and double-click focus.
- E, verification: done for this round. Results below.

## Last verified (2026-12-14)
- `npm run typecheck`, `npm run lint`, `npm run build`: clean
- `npm test`: 36 of 36
- `npm run test:map`: all passed, real Chrome with mouse, wheel, keyboard and emulated touch, plus a run with WebGL turned off
- `npm run test:browser`: all passed. Walking measured 1.50 m/s
- `npm run test:descent`: 0 of 20 descents touch a tree crown or a wall (7 of 19 before)
- Download: JavaScript and CSS about 1.9 MB compressed; the world data is unchanged
- Speed on an i5-7200U with Intel HD 620 at 1280×720, Medium: median 30 ms per frame turning the whole campus, 32–34 ms closer in, 21 ms walking. The same script measured 38–44 ms and 23–29 ms on the previous version

## Not verified
- A real phone (touch was emulated), Firefox, Safari, Edge
- A faster graphics card
- Sound, by ear
- Graphics context loss on a real device; memory over long sessions
- Locations of International Student Programs, Counseling, food, coffee, accessible and bicycle parking. deanza.edu refused automated requests

## Known problems
- Closer map views are about 30 fps on integrated graphics
- Pavement edges are smooth blobs where the lidar mask is 0.9 m soft
- Façades away from the main quad are estimates; the Planetarium dome colour is a placeholder
- The aerial image outside the campus is soft when zoomed in
- At night the ground away from lamps is very dark

## Next
1. Photos of the Campus Center front, then MLC, VPAC, Science Center and ATC (see `docs/shot-list.md`), to replace estimated façades
2. Vector outlines for paths and lawns, for sharp pavement edges
3. Fountain water: animated surface and sound
4. Speed: `node tests/browser/perf-layers.mjs medium --layers` shows the cost of each layer

## Good to know
- Two ground fixes are applied in `src/world/terrain.ts`: under the Library steps and the fountain platform
- `?test=1` exposes `window.__sim` for tests. `tests/browser/compare.mjs` takes the fixed before/after views; `tests/browser/map-shot.mjs` and `tests/browser/shot.mjs` take a picture from any camera position
- Disk space is tight (about 3 GB). Lidar tiles are not kept; `data/cache/lidar.npz` is
- The project has its own git repo in this folder (branch `main`). The spec `DE-ANZA-SIMULATOR.md` is deliberately not committed
