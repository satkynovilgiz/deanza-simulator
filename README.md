# De Anza Simulator

Walk and cycle around a 3D model of De Anza College in the browser. The layout comes from OpenStreetMap and a 2020 lidar survey. Independent student project, unofficial.

## Run
```
npm install
npm run dev        # http://localhost:5173
```
Production build: `npm run build`, then `npm run preview` (http://localhost:4173).

## Controls
| | |
|---|---|
| WASD / arrows | move |
| Shift | run |
| Drag, wheel | look, zoom |
| Space | jump (brake on the bike) |
| B | get on or off the bike |
| E / G | interact / wave |
| M | map and search |
| V | first or third person |
| R | back to last safe position |
| Esc | pause and settings |
| F8 | developer view; C copies the camera pose |

Touch: left pad moves, dragging elsewhere looks. Cycling is a game mechanic, not advice about where bikes are allowed.

## Check
```
npm run typecheck
npm run lint
npm test                 # geography, routing, physics
npm run test:browser     # needs npm run build and npm run preview; uses installed Chrome
```

## Rebuild the map
Needs Python 3 with numpy, shapely, pyproj, laspy and pillow in `.venv`.
1. Refresh `data/raw/osm_campus.json` by running `data/raw/campus.overpassql` on an Overpass server.
2. `npm run map:import` fetches the lidar (large; only needed once).
3. `npm run map:build` writes `public/world/` and `docs/feature-inventory.json`.
4. `npm run map:validate`

Hand corrections live in `data/overrides/overrides.json`, keyed by OSM id. Imports never change that file.

## Coverage and accuracy
All 91 mapped buildings, 1,705 surveyed trees, paths and terrain are in place. Only the main quad (Library, Campus Center, Administration, fountain) was modelled against photos. Elsewhere, positions and heights are mostly measured but **doors, windows and colours are estimated**. Interiors are not modelled. Details: `docs/sources.md`, `docs/landmarks/`, `CREDITS.md`.
