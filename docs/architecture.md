# Architecture

A static site: TypeScript, Three.js and Rapier, built with Vite. No server code and no accounts; everything a visitor enters stays in their
browser. About 4,800 lines of TypeScript in `src/`, plus Python data tools in `tools/`.

## Start-up (`src/boot.ts`)

`index.html` loads one small module. It checks for WebGL 2 on a scratch canvas, then imports either:
- the **flat 2D map** (`src/ui/flat.ts`): SVG drawing of the same data, with search, directions and Find My Class; no Three.js, or
- the **3D app** (`src/main.ts`).

Heavier parts load on first use: the GLTF loader when the first landmark model is needed, Rapier physics (a streamed `.wasm`) when the
player first walks. On the flat map, Find My Class loads when it is opened; in the 3D app it ships with the app chunk. `?2d` forces the flat map. Sizes: `docs/performance.md`.

## Geographic data pipeline (`tools/`, offline, run by hand)

```
OpenStreetMap (Overpass)  ─┐
USGS lidar 2020 (LAZ)     ─┼─ tools/build_world.py ─▶ public/world/campus.json   footprints, heights, paths, trees, props
USDA NAIP aerial          ─┤                          public/world/height.bin    1 m ground grid
data/overrides/*.json     ─┘                          public/world/surf*.webp    lawn, bed and paving masks
USGS 3DEP + OSM 1.8 km    ── tools/build_context.py ─▶ public/context/           aerial, far terrain, neighbourhood blocks
```

- Local frame: 1 unit = 1 m, +X east, −Z north, transverse Mercator centred on the campus (`src/geo.ts`, `tools/geo.py`).
- Building heights come from lidar roof returns; footprints from OSM; roof colours measured from the aerial.
- Hand corrections live in `data/overrides/overrides.json`, keyed by OSM id, and imports never overwrite them.
- `docs/feature-inventory.json` records the confidence of every feature (measured, mapped, estimated, illustrative).
- Sources and their limits: `docs/sources.md`.

## Rendering (`src/world/`, `src/map3d/`)

- `terrain.ts`: 255 height-field chunks, each a `THREE.LOD` (detailed within 150 m, coarse beyond, with hysteresis), textured from the
  surface masks; `context.ts` adds the aerial and far terrain around the campus.
- `buildings.ts`: extruded footprints with roofs, window bands and materials merged per building; `kit.ts` holds reusable parts
  (arches, columns, recessed windows, sloped glazing, stairs, ramps, rooftop units, signs); `landmarks.ts` and `models.ts` swap in
  GLB models (Library, Campus Center) with LOD0, LOD1 and separate collision meshes.
- `trees.ts`: 1,705 lidar-surveyed trees, instanced, with medium LOD and wind; `streets.ts`, `vehicles.ts`, `props.ts`,
  `furniture.ts`: roads, markings, parked cars and furniture (illustrative where not mapped).
- `sky.ts`, `rain.ts`: sun position from a real clock, eight times of day, five simulated weather presets.
- Render on demand: the map redraws only when the camera, time, weather or an animation changes. Static scenery computes its
  matrices once. Quality presets (Low to Ultra) change shadows, pixel ratio and detail without a reload.
- `map3d/`: orbit camera (`orbit.ts`), picking, highlights, labels with priority and collision handling (`labels.ts`), and the
  landmark camera that finds an unblocked view (`viewpoint.ts`).

## Navigation (`src/nav.ts`, `src/rooms.ts`, `src/trip.ts`)

- The pedestrian graph (`nav` in `campus.json`) is built by `tools/build_world.py` from mapped footpaths and steps, with a flag on
  edges that use steps. Routes start and end at the nearest point on a graph edge (within 60 m) and are found with **A\*** (straight-line
  distance as the heuristic) on the largest connected part of the network.
- Approach points checked against photos are listed in `nav.ts` (`APPROACH`); elsewhere the nearest mapped path is used and the card
  says the entrance is not documented.
- Routes record whether they use steps; "step-free" is only claimed when every segment is known.
- `rooms.ts` reads room spellings (`S35`, `S-35`, `Room S35`, `PHYS S35`) and separates a verified room, a verified building, an
  inferred building and an unknown destination; a prefix match alone never makes a room "verified".
- `trip.ts`: multi-stop routes (reorder, remove, reverse, leg and total distances, preview), kept across map and walking modes.

## Walking and physics (`src/sim/`)

- Rapier 3D: the terrain height field, building colliders (from footprints or the GLB collision meshes) and a kinematic character
  controller (`player.ts`), with a bicycle mode. `clear.ts` keeps the camera's flight down to the ground clear of trees and walls.
- Until Rapier has loaded, the player stands on the terrain grid and routes stay on the path network.

## Find My Class and calendar (`src/schedule.ts`, `src/ics.ts`, `src/ui/classes.ts`)

- Classes are stored in `localStorage`. Every import (JSON or `.ics`) is validated in full before anything is saved, then saved in
  one write; invalid files change nothing.
- Times are campus time (America/Los_Angeles) whatever the device's zone. Online classes have no building and no walking leg.
- `.ics` is read by the project's own parser: weekly classes with their rules, last day and cancelled dates; anything else is listed
  as skipped with a reason. Export writes a `VTIMEZONE` and weekly rules. Nothing is sent over the network.

## Offline and updates (`src/offline/`, `tools/offline.ts`)

- The build plugin lists every file with its size and SHA-256 and compiles the service worker with that list.
- The **core** (page, 2D map, search, routes, Find My Class, campus data: about 424 kB) is cached on the first visit. The **3D files**
  (about 15.9 MB) are cached only if the visitor asks in Settings, after a storage check.
- Caches are per version and never mixed. Each stored file is checked against its hash; damaged entries are deleted and fetched
  again. Unchanged 3D files are carried to the next version. Old caches are deleted only after the new version takes over.
- *Clear saved map files* deletes cached files only, never classes, saved places or settings.

## Tests

| Command | What it covers |
|---|---|
| `npm test` (vitest) | geography, routing, rooms, schedule and calendar parsing, physics, offline plan, model checks, design tokens |
| `npm run test:map` | map, search, directions, phone, 2D fallback, in Chrome |
| `npm run test:browser` | walking, bicycle, touch |
| `npm run test:descent` | flights to the ground stay clear of trees and walls |
| `npm run test:phase4`, `test:phase5` | landmark camera, tour, reduced motion, Library model, materials, weather, Find My Class |
| `npm run test:phase6` | Phase 6 features; `-- <section>` runs one (e.g. `sweep`, `a11y`, `engines`, `recovery`) |
| `npm run models:check` | landmark GLB dimensions, alignment, orientation, materials and colliders |

The browser tests drive installed Chrome (and Edge and Playwright's WebKit in `engines`) against `npm run build` + `npm run preview`.
Phones and tablets are emulated, not physical devices.
