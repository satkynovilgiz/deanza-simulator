# De Anza Simulator: progress

Last updated 2026-12-13. Spec: `DE-ANZA-SIMULATOR.md`.

## Where it stands
| Milestone | State |
|---|---|
| 1. Data, coordinates, controllable player | Done |
| 2. Campus Center–Library walk | Done. Library front is close to the photo; Campus Center doors and signs are guesses |
| 3. Search, routes, customization, bike, touch | Done |
| 4. Wider campus | All 91 buildings present; everything outside the quad uses generic façades |
| 5. Multiplayer | Not started |

## Last verified (2026-12-13)
- `npm run typecheck`, `npm run lint`, `npm run build`: clean
- `npm test`: 20 of 20
- `npm run test:browser`: 28 of 28, real Chrome, keyboard, mouse and emulated touch
- Download: about 3.8 MB compressed
- Speed, i5-7200U with Intel HD 620, 1280×720, Medium: median 17–33 ms and p95 34–50 ms per frame across runs, after adaptive resolution dropped to 72%. The laptop was busy with other work, so treat this as a rough figure

## Not verified
- A real phone (touch was emulated), Firefox, Safari, Edge
- Sound, by ear
- Graphics context loss on a real device; memory over long sessions
- Returning to the Campus Center by bike along the whole route (the bike was tested on the quad, the return was walked)

## Known problems
- Distant text and foliage look soft when the resolution drops
- Pavement edges are smooth blobs where the lidar mask is 0.9 m soft
- Deciduous leaves look oversized on small trees
- Quality changes need a reload

## Next
1. New photos of the Campus Center (see `docs/shot-list.md`), then replace its guessed doors and signs
2. Real façades for MLC, VPAC, Science Center and ATC
3. Speed: ground and trees cost the most. `tests/browser/perf.mjs` shows time per layer
4. Multiplayer, per spec section 10

## Good to know
- Two ground fixes are applied in `src/world/terrain.ts`: under the Library steps and the fountain platform
- `?test=1` exposes `window.__sim` for tests. `tests/browser/shot.mjs` takes a picture from any camera position
- Disk space is tight (about 3 GB). Lidar tiles are not kept; `data/cache/lidar.npz` is
- The project has its own git repo in this folder (branch `main`). The spec `DE-ANZA-SIMULATOR.md` is deliberately not committed
