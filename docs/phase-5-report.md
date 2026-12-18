# Phase 5 report

Branch `phase-5`, started from `main` at 6a641d6 (the reviewed Phase 4 merge; no newer commits existed).
Measured on the development laptop: Intel HD Graphics 620, Chrome through ANGLE/D3D11, Medium quality, 1280×720.

## Status by task

| # | Task | Status | What was done | What is missing |
|---|---|---|---|---|
| 1 | Bugs and performance | Completed | Failing test "typing lights matches in 3D" traced: the match (S3) was off screen after the Phase 4 landmark camera, not slow. The map now frames off-screen matches after a pause; the test is condition-based and latency is measured separately. Signs batched into one atlas mesh (meshes 254 → 146, textures 138 → 30), label update no longer allocates, per-frame scratch vectors, one-frame redraw for hover | — |
| 2 | Landmark models | Partially completed | Library (A. Robert DeHart Learning Center) as `public/models/library.glb`: LOD0 30 710 triangles, LOD1 1 892, 84 collision boxes, reproducible with `npm run models`. Loads lazily near the building, swaps LOD by distance, hides the procedural copy it replaces, falls back to it when missing | The other ten landmarks are **blocked**: no ground-level photographs of their façades were available. Blender is not installed; models are generated in TypeScript |
| 3 | Material system | Partially completed | Original procedural normal and roughness maps (concrete, asphalt, pavers, stucco, bark) and new brick, stone, timber, aluminium and rubber surfaces; a shared catalogue (`src/world/pbr.ts`) with real-world repeat sizes and matt limits; world-space macro variation against tiling; five close stucco tints per building; glass with per-pane tilt, frame shadow lines and softer reflections | KTX2/Basis compression: no `toktx`/`basisu` on this machine, so textures stay WebP. Brick, stone and rubber are in the catalogue but not yet applied; timber and metal are now used on benches, tables, racks and bollards |
| 4 | Vegetation | Partially completed | Surveyed positions unchanged. A medium detail level (thinned crowns with real trunks) between full trees and billboards; crown stretch and trunk lean per tree; leaf translucency towards the sun; bark normal map; per-tree wind rate with anchored bases; a "Trees move in the wind" setting, off with reduced motion | Species are not verified, so no species-specific models. No new hedges or flower beds |
| 5 | Parking and vehicles | Partially completed | Six original unbranded vehicle types with US dimensions, no plates, two LODs, instanced with shared materials; about 55% of stalls occupied, chosen from a fixed seed; no car within 2.4 m of a mapped footpath or 6 m of an entrance; zebra crossings where footpaths cross lot aisles; off on Low | Stall lines are not surveyed. No accessible stalls, signs or arrows: their positions are not in the public data. Parked cars are decoration, never availability |
| 6 | Furniture and fountain | Partially completed | Estimated bike racks (79) with parked bicycles and recycling bins (4), all flagged `estimated`, on the ground, with colliders and path clearance; fountain water panned left/right by heading and duller with distance | No new signs, plaques, fountains or bus-stop models; no fountain spray or splash interaction |
| 7 | Surroundings | Partially completed | One colour grade for the aerial image so the neighbourhood matches the campus at the seam; atmospheric perspective; eased fog; hysteresis on distant house detail; city streets outside the campus drawn as asphalt with an illustrative gutter, centre line and lane dashes that stop at junctions | No mountain silhouette from elevation data; no sidewalks (not in the data); the freeway is still the aerial photo |
| 8 | Lighting and weather | Completed | Eight presets kept. A real-sun clock (Pacific time with daylight saving, the campus position), today's date or the reference date; the look blends between presets by sun elevation. Five simulated weather presets; rain with streaks, wet paving, ripples and a quiet sound; streaks off on Low and with reduced motion; default stays clear afternoon | A *Now in Cupertino* button sets today's date and the current time. In rain, stucco, concrete and roof tile get wet (tops more than walls), and the fountain water shows raindrop rings. Contact and soft shadows were not changed |
| 9 | Map interface | Partially completed | Saved places (local), Entrance row on cards, photography mode (H) that keeps the attribution, Find My Class panel and phone bottom sheet | No typography or label-overlap rework; no official building links (no verified URLs per building) |
| 10 | First-person exploration | Partially completed | Synthesised traffic near arterials and bird phrases in daylight; the map view is restored after a short walk (tour and Find My Class included) | Movement, stairs and camera feel were not retuned |
| 11 | Find My Class | Completed | A next-class line ('Next: PHYS 4B in 45 min · S3'), saving the schedule to a file and loading it back, add, edit, delete, Today and Week, local storage only, room confidence (S35 → building S3, room not verified; S999 not found), estimated walking time with adjustable speed, short or overlapping passing periods, routes between class buildings, walk-there preview, `RoomRecord` structure for future verified rooms | No room records: no public source places individual rooms, so none are invented |

## Performance (perf-layers, Medium, HD 620)

| View | Before: frame / p95 ms, calls | After: frame / p95 ms, calls |
|---|---|---|
| Whole campus | 27.3 / 124.5, 250 | 31.3 / 64.4, 172 |
| Quarter | 33.9 / 42.9, 234 | 34.5 / 47.6, 156 |
| Close | 32.2 / 138.6, 246 | 36.8 / 59.7, 224 |
| Low angle | 31.8 / 65.8, 224 | 34.1 / 48.3, 155 |
| Walking, turning | 21.7, 207 | 23.0, 198 |

Draw calls fell by 9–33% and the worst frames (p95) roughly halved. Average frame time rose 1–5 ms with the added cars, bicycles, medium trees and heavier shaders. That is about 30 FPS on this older laptop, and the map still idles when nothing moves. Rain is the one state that renders continuously.
Search: from a key press to a rendered highlight, the median is 32–34 ms and the maximum is under 100 ms over five runs.

## Tests (all on the final build)

`npm run typecheck` and `npm run lint` are clean. `npm test` passes 94 of 94. `npm run build` succeeds. `test:map`, `test:browser` and `test:phase4` all pass. `test:descent` reports 0 of 20 descents touching a crown or wall. The new `test:phase5` passes 41 checks:

- search responsiveness
- GLB loading, LOD and fallback
- materials
- cars
- prop colliders
- clock and weather transitions
- Find My Class: create, edit, delete, persistence, walking time, confidence, routes, no network
- keyboard
- photography mode
- reduced motion
- phone layout

## Visual evidence (`docs/visual/phase5/`)

Before and after use the same camera, viewport, time and quality, from the Phase 4 build and the final build. Views that need features the old build lacks have an *after* image only.

| Brief | File |
|---|---|
| 01 Entire campus | `01-overview` |
| 02 Main Quad | `02-main-quad` |
| 03 Campus Center | `04-campus-center` |
| 04 Library | `03-library-entrance` |
| 05 Planetarium | `06-planetarium` |
| 06 VPAC | `07-vpac` |
| 07 Science Center | `08-science-center` |
| 08 Fountain | `05-fountain` |
| 09 Parking lot | `25-parking-lot`, `33-cars-close` |
| 10 Street intersection | `44-intersection`, `45-intersection-map`: Stevens Creek Blvd at Stelling Rd. The before image is the aerial photo on the terrain, blurred at eye level; after, the mapped streets have an asphalt surface and illustrative markings |
| 11 Tree close-up | `12-tree` |
| 12 Building windows | `03-library-entrance`, `37-overcast` |
| 13 Pavement | `11-pavement` |
| 14 First-person view | `03`, `11`, `12` (eye level) |
| 15 Third-person view | `14-walking` |
| 16 Golden hour | `16-golden-hour` |
| 17 Night | `17-night`, `19-night-quad` |
| 18 Rain | `34-rain`, `35-rain-street` |
| 19 Mobile map | `15-mobile` |
| 20 Find My Class | `40-find-my-class` |
| 21 Route between two classes | `41-route-between-classes` |

Also: `46-fountain-rain`, `32-bike-rack`, `36-morning-fog`, `38-partly-cloudy`, `39-clock-0715`, `42-card-saved`, `43-photo-mode`.

## Sources and confidence

- Library façade: from `Dehartlearningcenter.jpg` (reference only, not redistributed). It shows 7 piers, 6 bays with the centre four glazed, a barrel-tile shed roof, a slat band, parapet lettering, 5 risers and rails. Recorded as "source-supported", not "verified".
- Room codes: the building is read from the code by a pattern (S35 → S3, ATC120 → ATC). This is not an official rule, so a building found this way is always "building only".
- Textures, models and sounds: original and procedural; see `CREDITS.md`. Poly Haven and ambientCG (CC0) were considered but not used.

## Remaining limitations and missing information

- Ground-level photographs of the Campus Center, VPAC, MLC, Science Center, Kirsch Center, ATC, Baldwin Winery, California History Center and Registration façades are needed for Task 2.
- No public room-to-building or floor data is available, so classrooms route to building entrances only.
- Species of the surveyed trees are unknown.
- Parking stall layout, accessible stalls and signage positions are not in public data.
- The headless capture of the clock view crashed once at the end of a long run on this 8 GB machine; that image comes from an earlier capture of the same build.
