# Sources

Local frame: 1 unit = 1 m, +X east, −Z north, transverse Mercator centred on 37.3203 N, 122.0460 W. World height = NAVD88 − 92 m.

| Source | Date | Used for | Limits |
|---|---|---|---|
| OpenStreetMap, `data/raw/campus.overpassql` | snapshot 2026-12-14 00:54 UTC | footprints, paths, steps, benches, names | Community data |
| USGS lidar CA_SantaClaraCounty_2020 (`s3://usgs-lidar-public`) | 2020 survey | ground, roof heights, trees, lawn/paving split | Anything built or removed since 2020 is wrong or missing |
| USDA NAIP orthophoto | capture date not given by the service | lawn/bed mask, visual check | Sits about 2 m off the lidar; shifted to align |
| College campus map PDF, rev 05/25 (user file; linked from https://www.deanza.edu/maps-and-tours/) | 05/2025 | building names and codes | Schematic, not used for geometry |
| `Dehartlearningcenter.jpg` (user file) | unknown | Library front: six bays, slats, steps, lettering, lamps | Old; current signs and furniture may differ |
| `De_Anza_College_1_2018-08-12.jpg` (user file) | 2018-08-12 | quad, fountain, flagpole, Administration front, paving | One viewpoint |
| `campuscenter_rainbow_20181128.jpg` (user file) | 2018-11-28 | Campus Center greenhouse front | Partial view |
| `campus-aerial.jpg`, `DAC_Aerial-2.jpg` (user files) | unknown | roof shapes, layout check | Unknown date |

Not inspected: the college's virtual tour page and any other campus simulator. `deanza.edu` refused automated fetches.

## What the confidence labels mean (`docs/feature-inventory.json`)
- **measured**: taken from lidar or a footprint that agrees with lidar
- **source-supported**: visible in a reference photo
- **estimated**: plausible, but nobody has checked it

## Known disagreements
- OSM tags VPAC as 3 m high; lidar gives about 11.7 m. Lidar used.
- OSM has two buildings tagged F1; the college map has F1 and F6. The second is named F6 here.
- The ATC footprint needed the largest shift the matcher allows (2 m), so its position is less certain.
- Building A9 and three unnamed buildings have no usable lidar. Their heights are estimates.
- Flint Center is demolished. Only its parking structure is modelled.
