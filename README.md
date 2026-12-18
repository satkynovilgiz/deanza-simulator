# De Anza Simulator

An interactive 3D map of De Anza College in the browser. Orbit the whole campus, click or search for a building, get walking directions, then drop to the ground and walk or cycle there. The layout comes from OpenStreetMap and a 2020 lidar survey. Independent student project, unofficial.

![Campus from the air](docs/screenshots/map-opening.png)

## Run
```
npm install
npm run dev        # http://localhost:5173
```
Production build: `npm run build`, then `npm run preview` (http://localhost:4173).

## Map
| | |
|---|---|
| Drag | move the map |
| Wheel, pinch | zoom towards the pointer |
| Right-drag, two-finger twist | rotate and tilt |
| Click a building | details, directions, Walk here |
| / | search |
| N | face north |
| M | switch between map and walking |
| H | photography mode: hide everything but the view and the attribution |
| Arrows or WASD, Q/E, +/− | move, turn, zoom |

Use **Share** on a place card, or add `?place=` to the address, for example `?place=campus-center`, to link to a place. Older `#Library` links still work. The sun button sets one of eight times of day, from early morning to night. Without WebGL a flat 2D map opens instead, with the same search and routes; `?2d` forces it.

**Find My Class** (button above *Take a tour*): enter your classes (course, room, days, times). The map finds each room's building from its code, shows routes and estimated walking times between consecutive classes, and flags short passing periods. Rooms themselves are not placed: directions end at the building entrance. The schedule stays in your browser; *Save to file* and *Load from file* move it between browsers.

Settings also has a **clock** that puts the sun where it really is over the campus (12 Aug 2018, today's date, or *Now in Cupertino*), and five **simulated weather** presets, including light rain and morning fog. **Save** on a place card keeps it at the top of the search list.

## Walking
| | |
|---|---|
| WASD / arrows | move |
| Shift | run |
| Drag, wheel | look, zoom |
| Space | jump (brake on the bike) |
| B | get on or off the bike |
| E / G | interact / wave |
| M | back to the map |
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
npm run test:map         # map, search, directions, phone, 2D fallback
npm run test:browser     # walking, bike, touch
npm run test:descent     # flights into walking mode stay out of trees and walls
npm run test:phase4      # landmark camera, tour, reduced motion, phone
npm run test:phase5      # Library model, materials, cars, weather, Find My Class, keyboard
npm run models           # re-export public/models/library.glb
# both browser tests need npm run build and npm run preview, and use installed Chrome
```

## Rebuild the map
Needs Python 3 with numpy, shapely, pyproj, laspy and pillow in `.venv`.
1. Refresh `data/raw/osm_campus.json` by running `data/raw/campus.overpassql` on an Overpass server.
2. `npm run map:import` fetches the lidar (large; only needed once).
3. `npm run map:build` writes `public/world/` and `docs/feature-inventory.json`.
4. `npm run map:context` downloads the surrounding aerial, elevation and buildings, writes `public/context/` and measures roof colours.
5. `npm run map:validate`

Hand corrections live in `data/overrides/overrides.json`, keyed by OSM id. Imports never change that file.

## Coverage and accuracy
All 91 mapped buildings, 1,705 surveyed trees, paths and terrain are in place. Only the main quad (Library, Campus Center, Administration, fountain) was modelled against photos. Elsewhere, positions and heights are mostly measured and roof colours come from an aerial photo, but **doors, windows and wall colours are estimated**. Parked cars, stall lines and the trees outside the campus are illustrative. Interiors are not modelled. Details: `docs/sources.md`, `docs/landmarks/`, `CREDITS.md`.
