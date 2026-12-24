# Credits and licences

Independent student project. Unofficial, not affiliated with or endorsed by De Anza College.

| Material | Source | Licence |
|---|---|---|
| Building outlines, paths, roads, props | [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright) | ODbL 1.0. `data/raw/osm_campus.json` and the derived `public/world/campus.json` stay under ODbL |
| Terrain, roof heights, tree positions, ground reflectance | U.S. Geological Survey, CA_SantaClaraCounty_2020 lidar | Public domain |
| Buildings around the campus | © OpenStreetMap contributors | ODbL 1.0, including the derived `public/context/buildings.json` |
| Terrain around the campus | U.S. Geological Survey, 3DEP | Public domain |
| Vegetation mask, roof colours, aerial image around the campus | USDA NAIP aerial imagery, served by the USGS | Public domain. A colour-adjusted copy ships in `public/context/` |
| Models, textures, sounds, code | Made for this project: textures by `tools/make_textures.py` and `tools/make_textures_pbr.py` (procedural, no photo or third-party source), the Library and Campus Center models by `tools/landmarks/export.ts`, the app icons by `tools/make_icons.py` (drawn from the project's own favicon), the social preview image `docs/social-preview.jpg` (a screenshot of this map), everything else in `src/` | No licence chosen yet |
| Poly Haven, ambientCG | Considered for PBR textures (both CC0). Not used: the procedural maps were enough, and this keeps every asset in the repository reproducible | — |
| Three.js | https://threejs.org | MIT |
| Rapier | https://rapier.rs | Apache-2.0 |
| Calendar (.ics) reading and writing | Written for this project (`src/ics.ts`); no third-party parser | — |

The college map PDF and the photos in the project root were used only for looking at. They are git-ignored and are not in the build. Their original authors and licences have not been checked, so do not republish them.
