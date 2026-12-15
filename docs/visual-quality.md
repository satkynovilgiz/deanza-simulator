# Visual quality and performance: Phase 3

Last updated 2026-12-14. This is a record of what changed in Phase 3, how it was measured and what is still wrong.

## How the comparisons were made
- **Screenshots:** `node tests/browser/compare.mjs <folder> [names…]` renders fixed views. Each view uses the same camera, a 1280×720 viewport at device pixel ratio 1 (phone: 390×844 at ratio 2), Medium quality and the afternoon preset unless a view sets another time.
  - Before: `docs/visual/before/`, from commit `4227fa4`.
  - After: `docs/visual/after/`, saved as JPEG at quality 88 to keep the repository small.
- **Speed:** `node tests/browser/perf-layers.mjs medium` measures four fixed map views while the camera turns, plus a walking turn. It reports median GPU time (`EXT_disjoint_timer_query_webgl2`), CPU time inside `render()`, frame time, draw calls and triangles.
  - "Before" ran the same script against a build of `4227fa4` on the same laptop and data, at the same viewport and quality, alternating with "after" runs.
- **Machine:** i5-7200U with Intel HD 620, Chrome headless with ANGLE/Direct3D 11, 1280×720.

## Screenshots

| View | Before | After |
|---|---|---|
| Campus overview | [before](visual/before/01-overview.png) | [after](visual/after/01-overview.jpg) |
| Main Quad from the air | [before](visual/before/02-main-quad.png) | [after](visual/after/02-main-quad.jpg) |
| Library entrance | [before](visual/before/03-library-entrance.png) | [after](visual/after/03-library-entrance.jpg) |
| Campus Center façade | [before](visual/before/04-campus-center.png) | [after](visual/after/04-campus-center.jpg) |
| Fountain | [before](visual/before/05-fountain.png) | [after](visual/after/05-fountain.jpg) |
| Planetarium | [before](visual/before/06-planetarium.png) | [after](visual/after/06-planetarium.jpg) |
| VPAC | [before](visual/before/07-vpac.png) | [after](visual/after/07-vpac.jpg) |
| Science Center | [before](visual/before/08-science-center.png) | [after](visual/after/08-science-center.jpg) |
| Stelling parking structure | [before](visual/before/09-parking-structure.png) | [after](visual/after/09-parking-structure.jpg) |
| Athletic fields | [before](visual/before/10-athletic-fields.png) | [after](visual/after/10-athletic-fields.jpg) |
| Pavement, close | [before](visual/before/11-pavement.png) | [after](visual/after/11-pavement.jpg) |
| Tree, close | [before](visual/before/12-tree.png) | [after](visual/after/12-tree.jpg) |
| Place card | [before](visual/before/13-info-card.png) | [after](visual/after/13-info-card.jpg) |
| Walking | [before](visual/before/14-walking.png) | [after](visual/after/14-walking.jpg) |
| Phone | [before](visual/before/15-mobile.png) | [after](visual/after/15-mobile.jpg) |
| Sunset | [before](visual/before/16-golden-hour.png) | [after](visual/after/16-golden-hour.jpg) |
| Night | did not exist | [after](visual/after/17-night.jpg) |
| Blue hour | did not exist | [after](visual/after/18-blue-hour.jpg) |
| Night, on the quad | did not exist | [after](visual/after/19-night-quad.jpg) |
| Midday | did not exist | [after](visual/after/20-midday.jpg) |

What changed, from inspecting these screenshots:
- **Foliage:** less saturated and nearer the dusty olive of the campus photos. Each tree's colour now varies a little in hue, not only in brightness.
- **Lawns:** a muted summer green with straw-coloured patches, instead of an even bright green.
- **Roofs:** white membrane roofs are a step darker. The aerial image they are sampled from clips them to near-white.
- **Night and blue hour:** stars, moonlight, lit windows (about six in ten glow) and lamp domes with a soft pool of light on the path. No real lights are added, so this costs two extra draw calls.
- **Interface:** a scale bar, a Share button on the place card and a time-of-day menu.

Most other views look almost the same as before. The architecture did not change in this phase; see below.

## Speed (median ms per frame, Medium, 1280×720)

| View | Before (2 runs) | After (2 runs) | Draw calls before → after |
|---|---|---|---|
| Whole campus, turning | 40.6 / 37.8 | 29.6 / 30.0 | 401 → 248 |
| Quarter of the campus | 43.1 / 43.6 | 34.3 / 34.1 | 328 → 229 |
| Close, 150 m | 42.1 / 43.0 | 32.2 / 32.5 | 286 → 242 |
| Low angle | 43.5 / 43.1 | 31.4 / 32.2 | 302 → 218 |
| Walking and turning | 29.0 / 23.1 | 20.7 / 21.3 | 328 → 204 |

GPU time dropped from about 32–38 ms to 26–29 ms in the map views. Turning the whole campus now has a median of about 33 fps on this laptop. The closer map views are 29–31 fps. So the 30 fps target is met for the overview and is borderline for the other map views. 60 fps on fast hardware and 30 fps on phones have not been measured: no such device was available.

What made the difference:
1. Window frames, mullions, tile ends, rails and stall lines go into separate meshes, hidden beyond 330 m. Building geometry is merged into 260 m cells instead of 110 m cells.
2. Neighbourhood houses beyond 700 m use a lighter version: corners that change a footprint's area by under 4 m² are dropped and roofs are flat.
3. Seen from the air, the ground uses each texture's average colour instead of sampling its detail. The sky skips its cloud texture below the horizon.
4. Low and Medium no longer use multisampling while moving. When the map stops, the still frame is drawn at 1.25× (Low) or 1.5× (Medium) resolution, which smooths edges.
5. Production builds no longer read each shader's compile log on first use. When walking started, that blocked for up to a second.
6. The automatic resolution moves between three fixed levels, and only after two checks agree. Each change reallocates the canvas, which stalls for a frame.

Quality presets are Low, Medium, High and the new Ultra. They now apply without a reload; only multisampling and leaf density wait for the next load, and the app says so.

## Bugs from the progress report

| Issue | Finding | Status |
|---|---|---|
| Descent passes through trees | The flight was a straight blend that ended in a near-vertical drop onto the walking camera. | Fixed. One waypoint is chosen from 40 candidate approach directions; the curve is checked against tree crowns, building colliders and the ground. `npm run test:descent` flies down at 20 places: before, 7 touched a crown or a wall; now none do. |
| Walking speed read 1.30 m/s once | 1.30 is exactly six fixed steps of acceleration from standing (6 × 13 m/s² ÷ 60). The loop allows at most six steps per frame, so a main-thread stall delayed the key and the sample came right after one capped frame. The physics holds 1.50 m/s on every step. | A test-timing problem, not a gameplay bug. The browser test now waits for 2.5 m of simulated walking, and a unit test checks speed on every step of the same path. The stall itself (shader log reads) is also fixed. |
| Low frame rate when turning the map | See Speed above. | Improved: 22–26 fps → about 29–33 fps. |
| Quality change needed a reload | | Fixed, except multisampling and leaf density. |
| Over-saturated vegetation | | Improved; see screenshots. |
| Soft pavement edges | The surface classes come from a 0.9 m lidar raster that is smoothed. | Not fixed. Sharp edges need vector outlines of paths and lawns; OpenStreetMap only partly has them. |
| Generic façades | | Not changed in this phase. |
| Soft aerial image up close | The public image is 0.6 m per pixel. | Not fixed; this is the source's limit. |

## Search and information

- **Services on the college map:** Health Services, Restrooms, Financial Aid, the Bookstore and the other services printed on the college campus map (May 2025 revision) now lead to their building. The result says the building comes from that map.
- **Room codes:** S35, S17 and S999 now say the room is not verified, and that the building is inferred from the code.
- **Services not placed:** International Student Programs, Counseling, food, coffee, accessible parking and bicycle parking are not placed on that map. deanza.edu refused automated requests (HTTP 403) when I tried to check them, so the app says their location is not verified instead of guessing.
- **Share links:** `?place=campus-center` style links open a place, and an unknown name says so. Older `#Library` links still work.
- **Duplicate labels:** two nearby buildings with the same name (Child Development Center) now get one label.
- **Recent searches:** the last five places chosen from search are kept only in this browser and can be cleared.

## Reference sources used in this phase
- Sun positions are computed (`src/geo.ts`) for 12 August 2018, the date of the plaza reference panorama.
- Roof tones come from the NAIP aerial, as before. Only the top of the brightness range was eased.
- Services come from the De Anza College campus map, May 2025 revision (`src/places.ts`).
- No new architectural references were used. No photographs were added to the repository or the build.

## Architectural accuracy
Unchanged from Phase 2:
- **From photos:** only the main quad buildings (Library, Administration, Campus Center front court) are modelled from reference photos.
- **From aerial photos:** MLC, VPAC and the Planetarium are simplified from aerial photos.
- **Estimated:** all other façades.
- **Planetarium dome:** its bright blue is still a placeholder. I found no reference that confirms its real colour.

## Outstanding problems
- The closer map views are still around 30 fps on integrated graphics; the overview is the only view clearly above it.
- Façades away from the main quad are estimates.
- Pavement edges are soft.
- At night the ground away from lamps is very dark. Lamp positions along walkways, beyond the six on the quad, are filler.
- The aerial image is soft when zoomed in.
- One of about eight map test runs lost its WebGL context in headless Chrome and the page reloaded. It has not happened since.
- Not tested: a real phone, Firefox, Safari, Edge, or a fast graphics card.

## Remaining work
1. Photographs of the Campus Center front, MLC, VPAC, Science Center and ATC (see `docs/shot-list.md`), to replace the estimated façades.
2. Vector outlines for paths and lawns, for sharp pavement edges.
3. Verified locations for ISP, Counseling, food and parking, from the college's pages read by a person.
4. Measurements on a phone and a discrete GPU.
