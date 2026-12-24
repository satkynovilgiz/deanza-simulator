# Sources

Local frame: 1 unit = 1 m, +X east, −Z north, transverse Mercator centred on 37.3203 N, 122.0460 W. World height = NAVD88 − 92 m.

| Source | Date | Used for | Limits |
|---|---|---|---|
| OpenStreetMap, `data/raw/campus.overpassql` | snapshot 2026-12-14 00:54 UTC | footprints, paths, steps, benches, names | Community data |
| USGS lidar CA_SantaClaraCounty_2020 (`s3://usgs-lidar-public`) | 2020 survey | ground, roof heights, trees, lawn/paving split | Anything built or removed since 2020 is wrong or missing |
| USDA NAIP orthophoto | capture date not given by the service | lawn/bed mask, roof colours, sports markings, image of the surroundings | Sits about 2 m off the lidar; shifted to align |
| USGS 3DEP elevation | downloaded 2026-12-14 | terrain up to 7.6 km away | 10 m grid near, 100 m grid far |
| OpenStreetMap buildings within 1.8 km | downloaded 2026-12-14 | neighbourhood blocks | Most have no height in OSM, so heights there are estimates |
| College campus map PDF, rev 05/25 (user file; linked from https://www.deanza.edu/maps-and-tours/) | 05/2025 | building names and codes | Schematic, not used for geometry |
| `Dehartlearningcenter.jpg` (user file) | unknown | Library front: six bays, slats, steps, lettering, lamps | Old; current signs and furniture may differ |
| `De_Anza_College_1_2018-08-12.jpg` (user file) | 2018-08-12 | quad, fountain, flagpole, Administration front, paving | One viewpoint |
| `campuscenter_rainbow_20181128.jpg` (user file) | 2018-11-28 | Campus Center greenhouse front; since Phase 6 also the detailed Campus Center model (`models/campus-center.glb`, see docs/landmarks/phase6-landmarks.md) | Partial view; arcade and entrance positions not fixed by it |
| `campus-aerial.jpg`, `DAC_Aerial-2.jpg` (user files) | unknown | roof shapes, layout check | Unknown date |

Not inspected: the college's virtual tour page and any other campus simulator. `deanza.edu` refused automated fetches.

Offline copies (Phase 6): the app caches only files in this repository: its own code, models and textures, the public-domain USGS and NAIP derivatives, and the ODbL OpenStreetMap derivatives (credited on the map). No third-party tiles or photos are cached. Parking, crosswalks outside the campus and parked cars remain illustrative; nothing in the map is live data.

## What the confidence labels mean (`docs/feature-inventory.json`)
- **measured**: taken from lidar or a footprint that agrees with lidar
- **source-supported**: visible in a reference photo
- **estimated**: plausible, but nobody has checked it

## What on the map is illustrative
- Parked cars and stall lines, including the garage top decks. The lots and aisles are mapped, the stalls are not surveyed. Vehicle types and colours are chosen from a fixed seed; cars never describe how full a real lot is.
- Bike racks, parked bicycles and recycling bins (Phase 5): placed by rule near entrances and mapped waste baskets, flagged `estimated` in `src/world/furniture.ts`. OpenStreetMap maps none of them on campus.
- Weather and the clock: weather presets are simulated, never live or forecast. The clock's sun position is computed for the campus coordinates and the chosen date; the look between presets is an artistic blend.
- Room locations in Find My Class: the building is read from the room code by a pattern (S35 → S3, ATC120 → ATC), so it is only ever "building only". No source places individual rooms; `ROOMS` in `src/rooms.ts` is empty and no room coordinates are invented.
- Trees outside the campus. They are scattered where the aerial image is green; they are not surveyed trees.
- Façades of the Media & Learning Center, Planetarium and VPAC: simplified from aerial photos. The rise of the MLC's curved roof is an estimate.
- Solar panels: roofs that look dark in the aerial are drawn as panels. Panel layout is not surveyed.
- Services on a building's card come only from the 05/25 college map. Hours, room locations and step-free access are not verified.

## Known disagreements
- OSM tags VPAC as 3 m high; lidar gives about 11.7 m. Lidar used.
- OSM has two buildings tagged F1; the college map has F1 and F6. The second is named F6 here.
- The ATC footprint needed the largest shift the matcher allows (2 m), so its position is less certain.
- Building A9 and three unnamed buildings have no usable lidar. Their heights are estimates.
- Flint Center is demolished. Only its parking structure is modelled.

## Phase 5 sources
- Library façade (GLB): `Dehartlearningcenter.jpg` in the project root, looked at only, not redistributed. Seven piers, six bays with the centre four glazed and doors, barrel-tile shed roof, slat band, parapet lettering, five risers with rails. Confidence: source-supported; the rear and sides are the procedural estimate.
- Textures added in Phase 5: original and procedural (`tools/make_textures_pbr.py`). Poly Haven and ambientCG (CC0) were considered and not used.
- Vehicle dimensions: typical ranges for US compact cars, sedans, SUVs, pickups, minivans and electric cars, not any one model. No brands, badges or plates.
- Sun position: the existing `sunDirection()` astronomical approximation at the campus origin; Pacific time and daylight saving from the browser's time zone data.
- Streets outside the campus: OpenStreetMap centrelines at the data's road-class widths (15, 13, 11, 9 m), draped on the lidar terrain. Widths are not surveyed; the gutter, double yellow centre line and lane dashes are illustrative, since lane counts and markings are not in the data. Highway 85 stays as the NAIP aerial photo.

## Phase 6: streets, ground and planting (what is mapped and what is illustrative)
- Street centrelines: OpenStreetMap. Widths: road-class defaults, not surveyed. Divided roads (one OSM line per direction) are detected
  from the data (a parallel street within the two half-widths plus 2 m) and drawn as one-way halves: no yellow centre line, no gutter
  where the halves overlap. This removes doubled and conflicting markings; it does not make the lane layout surveyed.
- Crosswalks: drawn where two differently named streets of at least 11 m class width meet. Illustrative: crossing positions, signals
  and markings are not in the data.
- Parking: no live availability, permits or rates are shown, and parking cards say so. Accessible parking is not placed, because no
  verified locations are in the project (search answers that honestly).
- Ground: per-slab concrete variation, soil at bed edges, and close-up grass detail are procedural shading of the mapped surfaces.
  Contact shade sits only under surveyed trees and placed shrubs; nothing new is scattered.
