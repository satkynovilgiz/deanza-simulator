# Phase 4: realism, landmarks and the guided tour

Dated 2026-12-15. Phase 4 is **partly complete**. The camera, the tour and the testing parts are done. Most of the architectural and environmental work is partly done or not started (see the table at the end).

## What changed

### Landmark camera (Milestone A): done
- `src/map3d/viewpoint.ts` tries 16 headings × 4 tilts (64 candidates) around the selected building. For each candidate it traces sight lines to sample points on the footprint at several heights. It tests them against simplified obstacles: neighbouring buildings as boxes and each surveyed tree crown as an ellipsoid. Conifer and broadleaf crowns get different shapes.
- A candidate's score combines several terms. It gains for the visible fraction of the building and for how much façade shows, and for the entrance when one is known. It loses for the turn away from the current heading, for distance from a preferred tilt, and for a camera position blocked by a crown or a roof. The distance comes from the free part of the screen beside the info panel; on phones that is the area above the bottom sheet.
- Results are cached per building, field of view and aspect ratio (`ViewCache`).
- If no clear view exists, the steeper candidates win, so the camera looks down past the trees. No trees are removed.
- Double-clicking a building selects it and flies to the chosen view. Double-clicking open ground still zooms in. Any drag, click or wheel stops a flight at once.
- Planetarium, before and after: from the original fixed camera (`06-planetarium`) the building is still mostly hidden by its redwoods, because the trees are real. The camera the app now chooses (`21-planetarium-selected`) shows the whole dome.

### Architecture (Milestone B): partly done
- `src/world/landmarks.ts` adds per-building overrides, keyed by the existing building IDs. An override can replace parts of the generic geometry (the Planetarium dome replaces the lidar roof box). It can also name a GLB model, which loads lazily when the camera comes within a set distance. A model that fails to load leaves the procedural building in place and is not retried. No GLB models exist yet; the loader is tested with a stub.
- Planetarium dome: placed at the lidar roof object, which measures 14.5 × 13 m with its apex 9.8 m above the floor (OSM gives a height of 9.8 m). Sphere radius 7.6 m. Its colour, #37B1D8, is the median sampled from the college aerial photo, where the dome looks smooth.
- Windows: generic windows now have plaster jambs, a head and a sill, detail that is only drawn close up. The glass uses interior mapping, which shows generic room depth and not real layouts. At night the room glow is warm and varies between windows. The Library front bays and the Campus Center greenhouse keep their photo-based framing.
- Not done: detailed Campus Center, Library, VPAC, MLC and Science Center modelling beyond the above. LOD 0–3 for landmarks: the existing near/far split (`fine()` geometry hidden beyond 330 m) is still the only LOD.

### Ground, water and vegetation (Milestone C): partly done
- Ground edges: the lawn and planting-bed thresholds are now antialiased by screen-space width. Edges are sharper up close and do not shimmer from the air.
- Lawn curbs: a concrete mow curb about 0.17 m wide is drawn along lawn edges, using a distance estimated from the gradient of the lawn mask. It follows the mapped lawns, so it adds no new paths.
- Fountain: new water shader with four wave trains, rings from the splash, Fresnel environment reflection, and floor caustics that show most from above. The 220-drop spray is replaced by a single narrow central jet about 1.5 m high. The 2018 plaza photo appears to show a jet like this, but at that resolution it is not certain. The jet animates only when it is on screen and within 140 m, and it is hidden beyond 260 m. Water sound is not added.
- Trees: trunks now widen at the base and have 5–6 roots running into the ground. Surveyed positions and heights are unchanged.
- Not done: vector pavement meshes, expansion joints, drainage, crosswalks and parking markings beyond those already there; bark normal maps, wind, new species variants.

### Props, parking and surroundings (Milestone D): not started
Parked cars and stall lines were already present from earlier phases. They remain illustrative, as `docs/sources.md` already says. No new props, no surroundings blending.

### Guided tour (Milestone E): done
- A small "Take a tour" button sits at the bottom left of the map. The tour never starts by itself.
- It has 11 stops: Overview, Main Quad, Campus Center, Library, Fountain, Planetarium, Science Center, VPAC, Kirsch Center, Athletics, and Overview again. Building stops use the landmark camera. Each stop shows its source.
- Controls: Previous, Pause/Resume, Next/Finish, Explore on foot, and Exit (Escape also exits). Each stop waits 8 s after the camera arrives. Dragging the map pauses the tour. Reduced motion jumps between stops instead of flying.
- Text policy: only facts from the project's own data and reference photos. Stops without written text show the building's lidar height and its services from the college map. deanza.edu refused automated reading (HTTP 403), so facts seen only in search summaries are left out. Those include the 400-seat VPAC theatre, the Kirsch Center's LEED rating and the 139 planetarium seats.

## Architectural reference inventory

| Building | Geometry source | References | Confidence | Missing |
|---|---|---|---|---|
| Fujitsu Planetarium | OSM footprint, lidar dome object | college aerials (`campus-aerial.jpg`, `DAC_Aerial-2.jpg`, undated). Search summaries of deanza.edu/planetarium/aboutus.html give a "50-foot" dome, but the page itself could not be read | Dome size and position: measured. Colour: from the aerial. Walls: estimated | Any ground-level photo; the entrance |
| Library (De Hart Learning Center) | OSM, lidar | `Dehartlearningcenter.jpg` (undated) | Front: source-supported | Sides and back |
| Hinson Campus Center | OSM, lidar | `campuscenter_rainbow_20181128.jpg` (2018, partial) | Greenhouse front: source-supported. Rest: estimated | Front entrance and the west side |
| Fountain | lidar, OSM | `De_Anza_College_1_2018-08-12.jpg` | Shape: measured. Water colour and jet: from that photo | Close view of the jet and basins |
| VPAC | OSM, lidar | aerials only. Opened 2008/09 (La Voz, 2007). Architect not found | Massing: measured. Façades: estimated | All façades |
| MLC | OSM, lidar | aerials only. Architect: Ratcliff (ratcliffarch.com); later roof work by Moore Ruble Yudell with SGH | Massing: measured. Façades: estimated | All façades |
| Science Center, Kirsch, ATC, Baldwin Winery, California History Center, RSS, athletics, garages | OSM, lidar | none beyond aerials | Massing: measured. Façades: estimated | All façades |

No proprietary 3D models or textures were used. `docs/shot-list.md` lists the photos still needed.

## Screenshots
The same fixed cameras before and after are in `docs/visual/phase4/`: `*-before.jpg` is HEAD c61f0ca and `*-after.jpg` is this change. The views are 03 Library, 04 Campus Center, 05 Fountain, 06 Planetarium (fixed camera), 11 pavement, 12 tree, 21 Planetarium selected (chosen camera), 23 VPAC selected and 29 fountain at night. None of the fixed views were moved. Views 21–31 were added to `tests/browser/compare.mjs` this phase.

## Performance
- Setup: Intel HD 620 (i5-7200U), Chrome headless with ANGLE/D3D11, 1280×720, Medium preset, adaptive resolution on (the scale reached is shown as dpr). Script: `node tests/browser/perf-layers.mjs medium`.
- The values are median frame times in ms. The table shows two runs each; p95 for this change was 40–50 ms.

| View | Before (HEAD) | After |
|---|---|---|
| Whole campus | 29.6 / 31.3 | 29.3 / 30.8 |
| Quarter | 34.0 / 34.3 | 32.9 / 34.8 |
| Close | 33.1 / 32.2 | 33.5 / 34.7 |
| Low angle | 32.2 / 32.5 | 32.4 / 32.3 |
| Walking, turning | 19.8 / 20.8 | 21.4 / 18.5 |

- The differences are within run-to-run noise. On the map views draw calls rose by 2 to 6: 248→250, 229→234, 242→248 and 218→224. The walking measurement went from 293 to 207 calls; the cause was not investigated.
- The map still stops drawing when still. The fountain jet keeps the walking view drawing while it is on screen; on the map it does not animate.

## Tests (2026-12-15)
- `typecheck` and `lint`: clean.
- `npm test`: 63 of 63. New: `viewpoint.test.ts` (13), `landmarks.test.ts` (8), `tour.test.ts` (6).
- `npm run test:phase4` (new, real Chrome): 35 of 35. It covers:
  - landmark framing and visibility for seven buildings, and the candidate cache
  - double-click focus, and interrupting a flight
  - every tour control, and the tour not starting by itself
  - the fountain jet animating only on screen
  - quality switching and graphics context loss/recovery
  - reduced motion, and phone sheet framing
- `test:browser` (walking): all passed. `test:descent`: 0 of 20 descents touch a crown or a wall.
- `test:map`: every check passed except one, "typing lights matches in 3D", twice in a row. The highlight does appear, but later than the test's 250 ms window. HEAD was just as slow on this machine at the time (about 1.5 s): the system was critically low on memory. The test was not changed. It needs a rerun on an unloaded machine.

## Unresolved
- No ground-level photos of most buildings, so façades away from the main quad are still estimates.
- No LOD levels beyond the near/far split; no GLB landmark models.
- No props, parking or surroundings work this phase; no fountain sound.
- Bark normal maps, wind and new tree species variants.
- Camera inertia tuning was not changed.
