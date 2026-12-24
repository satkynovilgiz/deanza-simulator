# Phase 6 report: production readiness, realism and student experience

Branch `phase-6-production`, from 479c349 (2026-12-22 to 2026-12-24). Every number here comes from a run on the development laptop
(Intel i5-7200U, Intel HD 620, 8 GB, Windows 10, Chrome headless with D3D11) against `npm run build` + `npm run preview`.
Phones and tablets were **emulated** in Chrome; no physical device was used.

## Tasks

| # | Task | Status | Commits |
|---|---|---|---|
| 1 | Confirmed bugs | Completed | c15b09f, 746521c |
| 2 | Performance and loading | Completed | 6667382, a9ce3b2 |
| 3 | Mobile and tablet | Completed | 2cd4872, 4a1e199, e2e4d19 |
| 4 | Architectural landmarks | Completed (other five landmarks blocked on photos) | f73e2ae, 48efafb, dc3242b |
| 5 | Environmental realism | Completed | b595b80, 8bef2bb |
| 6 | Map design system | Completed | 1ca9bfa, 33be2e8 |
| 7 | Classroom navigation | Completed | bc89978, bcaf4b4 |
| 8 | Find My Class and calendar | Completed | d87ac0c, 73dbb17, 8305913 |
| 9 | Offline and PWA | Completed | 2e0c42c, 95dc308 |
| 10 | QA and release | Completed | 4e37efc, 78d3e7e, 0d85106, d4a3f29, 662d479, 0efb28a; follow-ups 41d1168, c390890 |

f978710 restored line endings that edits on Windows had changed in 28 files (no content change).

## Bugs reproduced and fixed

- **Schedule import** (c15b09f): nine problems reproduced, among them partial saves from an invalid file, duplicates missed because
  of weekday order, spacing or case, and identical classes in different buildings counted as duplicates. Imports are now validated as
  a whole and saved in one write; counts of added, skipped and invalid classes are exact; storage and quota failures are reported.
- **Mobile notice over Directions** (746521c): at 390×844 the 2D fallback notice intercepted taps on Directions, Share and Save for
  nine seconds. It no longer takes taps and is kept clear of the card; the Find My Class button over the sheet was fixed too.
- **Physics ground misses** (a9ce3b2): `Physics.ground` missed along whole-metre lines beside the Library (246 misses in a sample),
  present since 479c349; the bicycle test had only passed because its placement silently failed.
- **Bottom-sheet module** (e2e4d19): my own commit 2cd4872 stopped the schedule test file from loading (24 tests silently not run).
- **Bicycle test flake** (73dbb17): 3 failures in 7 runs, caused by reading the speed after a slow screenshot; 6/6 after.
- **Offline update for returning visitors** (95dc308): the first offline commit served the cached page first, so after a deployment
  a visitor without the 3D download could get an old page whose files the host no longer has. Fixed with per-version page checks.
- **Vite config warning** (78d3e7e): introduced by the offline plugin; future Vite versions would refuse the imports.
- **Model tools broken** (0d85106): since 2e0c42c the offline plugin also ran in the SSR builds behind `npm run models` and
  `npm run models:check`, which then failed. Found during the final verification.
- **Sweep screenshots mid-flight** (662d479): the card screenshots were taken while the camera was still flying in.
- **Search and Find My Class disagreed on unusual room codes** (41d1168): S999 was "probably S9" in search but "not found" in
  Find My Class. Decision by the project owner: both infer the building, with wording that neither building nor room is verified.
- **Labels overlapping during flights and under the search box** (c390890): a dropped label kept fading out where it was while
  the map moved; and the search box, chips and Map/Walk switch were not kept clear. Same probe before and after: overlapping
  pairs 1 → 0 (1440×900 and 320×568), labels under the top controls at 320×568 3 → 0.

## Bundle sizes

| | Before (479c349) | After Task 02 | Final |
|---|---|---|---|
| JavaScript before the 3D map can be used | 5,225.63 kB, 1,927.06 kB gzip | 247.6 kB gzip | 907.97 kB, 268.0 kB gzip |
| JavaScript for the 2D map | 1,927.06 kB gzip | 12.6 kB gzip | 62.10 kB, 24.15 kB gzip |
| Everything (3D map, models loader, walking physics) | 1,927.06 kB gzip | 1,487.6 kB gzip | 1,507.9 kB gzip |

Initial compressed JavaScript for the 3D map: **−86.1 %**; total: −21.8 %. Since Task 02 the 3D start grew by 20.4 kB gzip (design
system, labels, multi-stop routes, weekly planning, calendar, offline client) and the 2D map by 11.6 kB (offline client, Find My
Class host). Final chunks (gzip): entry 24.15, app 82.02, Three.js 151.85, Find My Class 9.98, GLTF loader 13.32, Rapier glue 38.94,
Rapier WebAssembly 1,187.63, CSS 7.94. Offline: core 11 files, 424 kB; optional 3D download 52 files, 15.9 MB.

## Performance

Medium, 1280×720 (details in `docs/performance.md`):

| View | Before | After Task 04 |
|---|---|---|
| Map, whole campus turning | median 62.0 ms, p95 125.3 ms | median 52.9 ms, p95 65.9 ms |
| Map, close | median 61.6 ms, 1.55 M triangles | median 54.5 ms, 1.26 M triangles |
| Walking at the spawn point | 70.7 ms, 1.53 M triangles | 50.7 ms, 1.20 M triangles |

Memory: GPU geometries and textures level off over five rounds of switching quality, weather, lighting and Map/Walk (test:phase6
`static` and the leak check). JavaScript heap after garbage collection over 126 building-card openings: 18.38 → 18.41 → 18.48 MB.
Heap snapshots: no detached DOM nodes; the second batch of 60 openings added nothing (198.85 → 198.84 MB). The small rise during
the first batch is V8 compiling code as it warms up and Chrome's own performance-timing and text-field undo records, not a leak.

## Test results (final run, 2026-12-24, at c390890 plus the phase5 leg selection)

| Check | Result |
|---|---|
| `npm run typecheck`, `npm run lint` | clean |
| `npm test` | 249 of 249 in 21 files (baseline 103 in 13) |
| `npm run build` | clean; one remaining warning: Three.js's prebuilt core is a single 610 kB module |
| `npm run test:map` | all passed |
| `npm run test:browser` | all passed |
| `npm run test:descent` | 0 of 20 descents touched a crown or wall |
| `npm run test:phase4` | all passed (one intermittent failure, see below; 3 of 3 reruns passed) |
| `npm run test:phase5` | all passed |
| `npm run test:phase6` | 382 of 382 |
| `npm run models:check` | 2 models, 0 errors (after 0d85106) |

Known intermittent results, kept as they are rather than loosened:
- test:phase6 stopped once on a `page.fill` timeout (161 checks passed before it); the rerun passed 376/376.
- The GPU leak check's growth limit was exceeded once (+12 geometries) during Task 06; reruns +3 and +1.
- test:phase4 "a click during a flight stops it at once" failed once in the final full run (it checks the flight is still running
  250 ms after it starts, while the machine was busy); 3 of 3 reruns passed.

Browsers: Chrome (all suites), Microsoft Edge and Playwright's WebKit build (`engines`: map starts in 3D, search, no errors).
WebKit here is Safari's engine on Windows, not Safari on an iPhone. **Firefox is not installed on this machine and was not tested.**

## Screenshots

`docs/visual/phase6/before/` (479c349) and `docs/visual/phase6/after/` use the same names, so each pair compares directly:
`<size>-map.jpg` (opening view) and `<size>-library.jpg` (Library card) at 1440×900, 1280×720, 1024×768, 768×1024, 390×844,
375×667 and 320×568, plus the 2D map. Feature screenshots in `after/`: themes, building cards, multi-stop routes, Find My Class
week, calendar import preview, offline states, Campus Center model, streets and planting beds; `engine-edge.jpg`, `engine-webkit.jpg`.

Visible changes: the place card is a bottom sheet on phones with the selected building kept in view above it; buttons, icons and
type follow one design system with light and dark themes; labels are prioritised and kept apart; the card leads with the entrance
and folds the map data away; streets have paired carriageways and crosswalks; planting beds have soil edges and contact shade.

## Remaining limitations

- Only the Library and Campus Center are modelled from photos. The Planetarium, VPAC, MLC, Science Center and Kirsch Center need
  ground-level photos; the exact list is in `docs/landmarks/phase6-landmarks.md`. Elsewhere doors, windows and wall colours are
  estimated.
- Entrances are documented for a few buildings only; elsewhere routes end at the nearest mapped path and say so. Step-free routing
  is claimed only where every segment is known.
- Parked cars, stall lines and crosswalks outside the campus are illustrative. No live parking data; no accessible stalls shown,
  because no reliable source was found.
- Chrome decides when a waiting offline version takes over (once the old worker is idle; up to about 70 s in tests). Pages stay
  fresh meanwhile, and the new version is in charge once the tabs are closed.
- Calendar import reads weekly classes only; other repeating patterns are listed as skipped.
- The lidar is from 2020.

## Next steps

1. Collect the photos listed in `docs/landmarks/phase6-landmarks.md` and model the next landmark.
2. Test on physical phones (iOS Safari, Android Chrome) and in Firefox.
3. Verify entrances and step-free segments for more buildings with the college.
