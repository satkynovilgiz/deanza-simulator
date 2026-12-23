# Phase 6 landmarks: pipeline, Campus Center, and the photographs still needed

## Pipeline
- **Parts** (`src/world/kit.ts`): barrel-tile roofs, piers, slat screens, curtain walls, rails, globe lamps, rooftop units (Phase 5);
  pierced walls with reveals, arches and arcades, round columns, punched windows, entrance doors, stair flights, ramps, corridor
  canopies, sloped glazing, battened timber fascia, parapet coping, sign panels and wall lights (Phase 6).
  Stairs and ramps return their walking slope; no part adds collision by itself.
- **Export** (`npm run models`): one GLB per landmark with an override, holding `LOD0` (kit detail), `LOD1` (procedural) and a
  `collision` mesh. The output is reproducible from `campus.json` and the code. The procedural building is the distant level and the fallback.
- **Validation** (`npm run models:check`, `tools/landmarks/checks.ts`) covers structure and version, root at the footprint
  centroid and floor, extent against the outline, height against the lidar roof and parapet, upright and unrotated, walls on the
  floor and nothing below the lowest lidar ground, material names and textures, duplicated and inside-out faces, and collider
  alignment and coverage. `tests/models.test.ts` breaks a model 15 ways and checks each break is caught.

## Campus Center (completed to the level the evidence supports)
| Element | Source | Confidence |
|---|---|---|
| Footprint, floor 92.17 m, eaves, parapet, rooftop units | OSM, 2020 lidar | measured |
| South greenhouse: sloped glazing with bars and a mid rail, battened dark timber fascia, three-light clerestory, stucco knee wall and fins, two arched windows in the end wall, a lamp on each pier, tile lean-to above | `campuscenter_rainbow_20181128.jpg` (2018-11-28) | source-supported (appearance) |
| Greenhouse length, bay count (6) and spacing, depth 4.6 m | that photo plus the aerial (Phase 4) | estimated |
| West, north and east fronts | none | generic procedural |

Detail is limited to the photographed front, so LOD0 is 29,874 triangles and LOD1 2,392. Before and after shots from the same
position are in `docs/visual/phase6/before|after/campus-center-greenhouse.jpg`.

Not modelled, although the photo shows them: the arcade arches and the entrance west of the greenhouse. The photo does not fix
their position along the wall, and the arcade module data does not place an entrance there. Drawing them would mean guessing
their location.

## Photographs needed for the other priority buildings
No usable ground-level photographs of these are in the project. Each would need dated, own or openly licensed photos, taken
square-on where possible, with a person or door for scale:
1. **Fujitsu Planetarium**: the entrance front and one side wall (the arcades and wall finish); a view of the dome from the plaza, for its colour and seams.
2. **Visual and Performing Arts Center (VPAC)**: the main entrance and lobby glazing; the theatre fly-tower side; the roof line from the north.
3. **Media and Learning Center (MLC)**: each street-facing front (window rhythm and sunshades); the entrances.
4. **Science Center (SC1/SC2)**: the courtyard-facing fronts, stairs and exterior corridors, and the entrances.
5. **Kirsch Center for Environmental Studies**: the south front (glazing and sunshades), the entrance, and roof views if any, for the solar panels and green roof.
6. **Campus Center, other sides**: the west arcade and entrance (with a view that shows where they sit relative to the greenhouse), and the north service side.

Measurements are never taken from a photo alone. Heights and footprints stay those of OSM and lidar, and a photo only supports
what a part looks like and how many of it there are.
