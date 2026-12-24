# De Anza Simulator

An interactive 3D map of De Anza College (Cupertino, California) in the browser. Orbit the campus, search for a building or a room,
get walking directions with several stops, plan your week with Find My Class, then drop to the ground and walk or cycle there.
It works offline as an installable app, and falls back to a 2D map where WebGL is not available.

Independent student project. **Unofficial**, not affiliated with or endorsed by De Anza College.

**Live demo:** https://deanza-simulator.vercel.app/

![Campus from the air](docs/social-preview.jpg)

| | |
|---|---|
| ![Building card](docs/visual/phase6/after/card-light-1280-card.jpg) | ![Multi-stop route](docs/visual/phase6/after/multi-stop-1280.jpg) |
| ![Find My Class week](docs/visual/phase6/after/find-my-class-week.jpg) | ![Phone, dark theme](docs/visual/phase6/after/theme-dark-390-card.jpg) |

## What it does

- **3D campus map:** 91 buildings, 1,705 surveyed trees, paths, terrain and the surrounding streets, from OpenStreetMap and a 2020
  USGS lidar survey. Eight times of day, a real-sun clock, five simulated weather presets, four quality presets.
- **Search and directions:** buildings, services and room codes (`S35`, `S-35`, `Room S35`, `PHYS S35`), with honest confidence labels:
  a room is only "verified" when it is documented. Turn-by-turn steps, multi-stop routes, share links (`?place=library`).
- **Find My Class:** a weekly schedule in campus time, now and next class, walking time and short passing periods between buildings,
  online and hybrid classes, term dates, JSON and `.ics` calendar import and export. Everything stays in the browser.
- **Walking:** first or third person with Rapier physics, and a bicycle.
- **Offline app:** the 2D map, search, directions and Find My Class work offline after the first visit; the 3D map (about 15.9 MB) is
  downloaded only if you choose it in Settings.
- **Accessibility:** keyboard use throughout (`/` to search, arrows and Enter, Escape), labelled controls and dialogs, polite status
  announcements, light and dark themes with AA contrast checks, reduced-motion support, 44 px touch targets.

## Technology

TypeScript (strict), Three.js, Rapier (WebAssembly), Vite, Vitest, oxlint, Playwright (browser tests), Python with numpy, shapely,
pyproj, laspy and Pillow (data pipeline). Static hosting; no server code.

How it fits together: [docs/architecture.md](docs/architecture.md): start-up and lazy loading, the geographic data pipeline,
rendering, A\* routing on the footpath graph, physics, Find My Class and calendar, offline caching and updates.

## Run

```
npm install
npm run dev        # http://localhost:5173
```

Production build: `npm run build`, then `npm run preview` (http://localhost:4173). `?2d` forces the 2D map.

## Controls

| Map | |
|---|---|
| Drag | move the map |
| Wheel, pinch | zoom towards the pointer |
| Right-drag, two-finger twist or vertical drag | rotate and tilt |
| Click, double-tap a building | details, directions, focus |
| / | search |
| N | face north |
| M | switch between map and walking |
| H | photography mode: hide everything but the view and the attribution |
| Arrows or WASD, Q/E, +/− | move, turn, zoom |
| Esc | settings |

| Walking | |
|---|---|
| WASD / arrows, Shift | move, run |
| Drag, wheel | look, zoom |
| Space | jump (brake on the bike) |
| B | get on or off the bike |
| E / G | interact / wave |
| V | first or third person |
| R | back to the last safe position |
| Esc | pause and settings |
| F8 | developer view |

Touch: the left pad moves, dragging elsewhere looks. Cycling is a game mechanic, not advice about where bikes are allowed.

## Tests

```
npm run typecheck
npm run lint
npm test                 # unit tests: geography, routing, rooms, schedule, calendar, physics, offline, models
npm run models:check     # landmark models: size, position, orientation, materials, colliders
# browser tests: npm run build, then npm run preview in another terminal; they use installed Chrome
npm run test:map         # map, search, directions, phone, 2D fallback
npm run test:browser     # walking, bicycle, touch
npm run test:descent     # flights to the ground stay clear of trees and walls
npm run test:phase4      # landmark camera, tour, reduced motion
npm run test:phase5      # Library model, materials, cars, weather, Find My Class
npm run test:phase6      # Phase 6; `npm run test:phase6 -- sweep` runs one section
```

Phones and tablets in the browser tests are emulated by Chrome, not physical devices. Results of the latest run:
[docs/phase-6-report.md](docs/phase-6-report.md).

## Performance

Measured on a 2017 laptop (Intel i5-7200U, HD 620). Details and method: [docs/performance.md](docs/performance.md).

| | Before Phase 6 | Now |
|---|---|---|
| JavaScript before the 3D map can be used | 1,927 kB gzip (one chunk) | 268 kB gzip |
| JavaScript for the 2D map | 1,927 kB gzip | 24 kB gzip |
| Walking frame time, Medium, 1280×720 | 70.7 ms | 50.7 ms |

## Rebuild the map data

Needs Python 3 with numpy, shapely, pyproj, laspy and Pillow in `.venv`.
1. Refresh `data/raw/osm_campus.json` by running `data/raw/campus.overpassql` on an Overpass server.
2. `npm run map:import` fetches the lidar (large; only needed once).
3. `npm run map:build` writes `public/world/` and `docs/feature-inventory.json`.
4. `npm run map:context` downloads the surrounding aerial, elevation and buildings and writes `public/context/`.
5. `npm run map:validate`

Hand corrections live in `data/overrides/overrides.json`, keyed by OSM id. Imports never change that file.
`npm run models` re-exports the landmark GLB models from `tools/landmarks/export.ts`.

## Accuracy and limits

- Positions, footprints and heights are mostly measured. Only the main quad (Library, Campus Center, Administration, fountain) was
  modelled against photos; elsewhere **doors, windows and wall colours are estimated**.
- Interiors are not modelled; directions end at a building entrance, and only some entrances are documented.
- Parked cars, stall lines, crosswalks outside the campus and the trees beyond it are illustrative. The map has **no live parking
  data**, and no accessible parking is shown because no reliable source was found.
- The lidar is from 2020: anything built or removed since is wrong or missing.

Sources: [docs/sources.md](docs/sources.md). Credits and licences: [CREDITS.md](CREDITS.md).

## Roadmap

- Ground-level photos of the Planetarium, VPAC, MLC, Science Center and Kirsch Center, to model them like the Library and Campus Center
  (the list of needed photos is in `docs/landmarks/phase6-landmarks.md`).
- Verified entrances and step-free routes for more buildings.
- Testing on physical phones and in Firefox.
