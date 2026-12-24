# De Anza Simulator: progress

Last updated 2026-12-24. Spec: `DE-ANZA-SIMULATOR.md`. Phase 4 details: `docs/phase-4-realism.md`. Phase 3: `docs/visual-quality.md`.

## Phase 6 checklist (started 2026-12-22, branch `phase-6-production`)
Statuses: Completed · Partially completed · Blocked · Not started. Details: `docs/phase-6-report.md`.
Baseline at 479c349: typecheck, lint and build clean; 103 unit tests in 13 files (one physics test times out at 5 s only when all files run in parallel on this laptop; it passes alone); JavaScript 5,225.63 kB, 1,927.06 kB gzip, one chunk.

| # | Task | Status | Notes |
|---|---|---|---|
| 1 | Confirmed bugs | Completed | Schedule import: 9 problems reproduced and fixed (whole-file validation, one atomic save). Mobile notice: reproduced over Directions/Share/Save, plus the Find My Class button over the sheet; fixed |
| 2 | Performance and loading | Completed | 3D map start-up JS 1,927 → 248 kB gzip; flat map 12.6 kB; Rapier as a streamed .wasm after the map. Terrain LOD, frozen static matrices: walking 70.7 → 50.7 ms on the HD 620 |
| 3 | Mobile and tablet | Completed | Bottom sheets (peek/half/full) for the place card and Find My Class, side panel on short landscape, 44 px targets, keyboard-aware results; tilt, double-tap, pinch hand-off, walking pinch. Emulated devices only |
| 4 | Architectural landmarks | Completed | Kit parts and `npm run models:check` validator (f73e2ae); Campus Center GLB from the 2018 photo (dc3242b); photographs needed for the other five listed in docs/landmarks/phase6-landmarks.md |
| 5 | Environmental realism | Completed | Slab variation, bed-edge soil, close-up grass, tree and shrub contact shade (b595b80); divided roads paired, conflicting markings removed, illustrative crosswalks, parking card states no live data. Known intermittent: walk.mjs bicycle check stalls (3 of 7 runs during T06-T07); to investigate in T10 |
| 6 | Map design system | Completed | Design tokens, light/dark/automatic theme with AA contrast tests, SVG close icons (1ca9bfa); label priority (selection, destination, matches, landmarks, academic, services), on-screen hysteresis, labels kept clear of the card and controls, card with entrance first and "Map data and sources" folded. Known intermittent: phase6 GPU leak check growth limit (+12 once, +3 and +1 on reruns) |
| 7 | Classroom navigation | Completed | Room spellings (S-35, Room S35, PHYS S35, Building S3), result confidence tags, documented vs undocumented arrival, turn-by-turn steps, re-route notice (bc89978); multi-stop routes with reorder, remove, reverse, leg and total times, preview (animated only on request, never with reduced motion), walking leg to leg, 3D and 2D. S999: search and Find My Class now both say probably S9, neither building nor room verified (41d1168, owner's decision) |
| 8 | Find My Class and calendar | Completed | Campus-time planning (America/Los_Angeles whatever the device zone, with a note when they differ), now and next with time left, week grid with course colours, side-by-side overlaps, today column and now line, online and hybrid classes (no walking legs to online ones), optional term dates, overnight explanation (d87ac0c). Local .ics import with a preview (duplicates locked, overlaps named, every skipped event with its reason, nothing stored before Add) and .ics export in campus time with weekly rules, last day and cancelled dates; JSON export unchanged; no network requests. Own reader instead of a library: weekly classes only, the rest is skipped by name. Bicycle check made reliable (73dbb17). |
| 9 | Offline and PWA | Completed | Installable app and offline map (2e0c42c): manifest (says unofficial), original icons, core (page, 2D map, Find My Class, campus data: 424 kB) cached on the first visit, 3D map (15.9 MB) only on request with its size, offline indicator, offline start on the flat map, update notice; Find My Class on the 2D map. Recovery: per-version caches never mixed (online pages are checked against the worker's own page hash; a newer page is served network only), SHA-256 check of every stored file, damaged entries repaired, unchanged 3D files carried to the next version, interrupted downloads resume (also by themselves on reconnection), storage checked before downloading and on writing, failed updates leave the working version alone, Clear saved map files keeps classes, saved places and settings. Assets are own work, public domain or ODbL, so caching them is allowed. Browser limit: Chrome decides when a requested takeover happens (once the old worker is idle); the page stays fresh meanwhile. |
| 10 | QA and release docs | Completed | New test:phase6 sections: sweep (7 sizes plus the 2D map: errors, failed requests, broken images, overflow, reachable controls, screenshots), a11y (names, keyboard, focus, reduced motion, WebGL context loss, heap growth), engines (Edge and WebKit; Firefox not installed). Fixed on the way: Vite config warning (78d3e7e), model tools broken by the offline plugin since 2e0c42c (0d85106). Link-preview image from a real render with Open Graph tags (d4a3f29). Follow-ups: labels no longer overlap during camera flights or sit under the search box (c390890); heap snapshots show no leak over 126 card openings. Docs: README, docs/architecture.md, docs/performance.md, docs/phase-6-report.md, docs/visual/phase6/. Final run: typecheck, lint clean; vitest 247/247; test:map, test:browser, test:phase4, test:phase5 all passed; test:descent 0 of 20; test:phase6 382/382 (after the follow-ups); models:check 0 errors; vitest 249/249 after 41d1168. Devices emulated only |

Phase 6 is complete on the branch; nothing is merged into `main` or deployed. Remaining limitations and next steps: `docs/phase-6-report.md`.

## Phase 5 checklist (started 2026-12-17)
Statuses: Completed · Partially completed · Blocked · Not started · Not verified. Details: `docs/phase-5-report.md`.

| # | Task | Status | Notes |
|---|---|---|---|
| 1 | Bugs and performance | Completed | Search test fixed (the match was off screen, not slow); signs batched, about 250 → 140 draw calls |
| 2 | Landmark models | Partially completed | Library GLB with LOD0/LOD1/collision and a reproducible export. The other ten are blocked on reference photos |
| 3 | Material system | Partially completed | PBR catalogue, normal/roughness maps, macro variation, tints, glass. No KTX2 (no encoder); brick/stone/timber not yet applied |
| 4 | Vegetation | Partially completed | Medium LOD, asymmetry, translucency, bark normals, per-tree wind and setting. Species unverified |
| 5 | Parking and vehicles | Partially completed | Six vehicle types, 2 LODs, clear of paths and doors, crossings, off on Low. No accessible stalls/signs (no data) |
| 6 | Furniture and fountain | Partially completed | Estimated bike racks, bicycles, recycling; panned fountain audio. No new signs or spray |
| 7 | Surroundings | Partially completed | Aerial grade at the seam, atmospheric haze, LOD hysteresis, asphalt streets with illustrative markings outside the campus. No DEM mountains or sidewalks |
| 8 | Lighting and weather | Completed | Real-sun clock, today's date option, five simulated weather presets, rain. Shadows unchanged |
| 9 | Map interface | Partially completed | Saved places, entrance info, photography mode. No typography or label-overlap rework |
| 10 | First-person exploration | Partially completed | Ambient traffic and birds; map view restored after a walk. Movement not retuned |
| 11 | Find My Class | Completed | Local schedule, room confidence, walking estimates, passing periods, routes; `npm run test:phase5` |

## Where it stands
The 3D map is the main experience; walking is the second mode.

| Part | State |
|---|---|
| Orbit, pan, zoom, tilt, flights between places | Done |
| Hover, click, search, categories, place cards, directions | Done. Services from the college map are searchable; unknown rooms and unplaced services say they are not verified |
| Share links (`?place=library`), recent searches, scale bar | Done |
| Aerial to walking and back | Done. The flight now avoids tree crowns and buildings |
| Lighting | Eight times of day from early morning to night, with lit windows and lamps after dark |
| Quality presets | Low, Medium, High, Ultra; switch without a reload |
| Surroundings: terrain, aerial image, buildings, trees | Done |
| Flat 2D map without WebGL | Done |
| Photo-referenced architecture | Main quad only. The Planetarium dome is now modelled from lidar and the aerial; other façades away from the quad are estimates |
| Landmark camera | Done. Picks an unblocked view of the selected building; double-click focus |
| Guided tour | Done. Optional, 11 stops, never starts by itself |
| Multiplayer | Deliberately not started |

## Phase 4 milestones
- A, landmark camera and double-click focus: completed.
- B, windows and landmark architecture: partially completed. Window surrounds, interior-mapped glass and the Planetarium dome are done. Detailed Campus Center, Library, VPAC, MLC and Science work is blocked on ground-level photos. LOD levels and GLB models are not started (the lazy loader exists).
- C, ground, water, vegetation: partially completed. Sharp lawn edges with curbs, the fountain water shader with a visibility-aware jet, and tree root flares are done. Vector pavement, joints, bark maps, wind and fountain sound are not started.
- D, props, parking, surroundings: not started.
- E, tour, tests, docs: completed. Speed is unchanged within noise.

## Phase 3 milestones
- A, baseline and speed: done. The map turns at about 29–33 fps on the HD 620, up from 23–26.
- B, environment: partly done. Done: foliage and lawn tone, roof tone, and lighting presets including night. Not done: sharp pavement edges, water and fountains, surroundings blending.
- C, architecture: not started. It needs photos.
- D, camera and interface: mostly done. Done: obstacle-aware descent, share links, search honesty, label dedupe, recent searches, scale bar and time menu. Not done: inertia tuning and double-click focus.
- E, verification: done for this round. Results below.

## Last verified (2026-12-15)
- typecheck and lint clean. `npm test` 63 of 63. `npm run test:phase4` 35 of 35. `test:browser` passed. `test:descent` 0 of 20
- `test:map`: one check, "typing lights matches in 3D", missed its 250 ms window twice while the machine was low on memory; HEAD was equally slow then. Needs a rerun on an unloaded machine
- Medium, HD 620, 1280×720: 29–35 ms map, 18.5–21.4 ms walking, the same as before within noise

## Verified 2026-12-14
- `npm run typecheck`, `npm run lint`, `npm run build`: clean
- `npm test`: 36 of 36
- `npm run test:map`: all passed, real Chrome with mouse, wheel, keyboard and emulated touch, plus a run with WebGL turned off
- `npm run test:browser`: all passed. Walking measured 1.50 m/s
- `npm run test:descent`: 0 of 20 descents touch a tree crown or a wall (7 of 19 before)
- Download: JavaScript and CSS about 1.9 MB compressed; the world data is unchanged
- Speed on an i5-7200U with Intel HD 620 at 1280×720, Medium: median 30 ms per frame turning the whole campus, 32–34 ms closer in, 21 ms walking. The same script measured 38–44 ms and 23–29 ms on the previous version

## Not verified
- A real phone (touch was emulated), Firefox, Safari, Edge
- A faster graphics card
- Sound, by ear
- Graphics context loss on a real device; memory over long sessions
- Locations of International Student Programs, Counseling, food, coffee, accessible and bicycle parking. deanza.edu refused automated requests

## Known problems
- Closer map views are about 30 fps on integrated graphics
- Pavement edges are sharper and lawns have curbs, but they still follow the 0.9 m lidar mask, not surveyed outlines
- Façades away from the main quad are estimates
- The aerial image outside the campus is soft when zoomed in
- At night the ground away from lamps is very dark

## Next
1. Photos of the Campus Center front, then MLC, VPAC, Science Center and ATC (see `docs/shot-list.md`), to replace estimated façades
2. Milestone D: props, parking detail, surroundings blending
3. Vector outlines for paths and lawns; fountain sound
4. Speed: `node tests/browser/perf-layers.mjs medium --layers` shows the cost of each layer

## Good to know
- Two ground fixes are applied in `src/world/terrain.ts`: under the Library steps and the fountain platform
- `?test=1` exposes `window.__sim` for tests. `tests/browser/compare.mjs` takes the fixed before/after views; `tests/browser/map-shot.mjs` and `tests/browser/shot.mjs` take a picture from any camera position
- Disk space is tight (about 3 GB). Lidar tiles are not kept; `data/cache/lidar.npz` is
- The project has its own git repo in this folder (branch `main`). The spec `DE-ANZA-SIMULATOR.md` is deliberately not committed
