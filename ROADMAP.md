# HV Championship Golf — Version 2.0 Roadmap

Version **1.6.0** introduced the first OpenStreetMap + DEM surveyed course (**Vassar Golf Course**), free-drop cart/road relief, baked tree rendering, and smooth 60 FPS replay capture. Version **2.0** builds on that foundation to bring real-course fidelity, full terrain physics, career progression, and multiplayer competition across the Hudson Valley.

---

## 1. Surveyed Hudson Valley Course Rollout (OSM + DEM Pipeline)

- [x] **Multi-Course Importer:** Generalized `scripts/import_osm_vassar.py` into `scripts/import_osm_course.py` driven by per-course configs (`scripts/courses/*.json`) with automatic polygon simplification, creek/pond matching, bunker isolation, multipolygon ring stitching, and offline/online DEM sampling.
- [x] **Wave 1 — Dutchess County (144 surveyed holes):**
  - Vassar Golf Course (`vassar`)
  - Casperkill Golf Club (`casperkill`, `casperkill-back`)
  - McCann Memorial Golf Course (`mccann`, `mccann-back`)
  - James Baird State Park (`baird`, `baird-back`)
  - Beekman Golf Course (`beekman`, `beekman-valley`, `beekman-highland`)
  - Dinsmore Golf Course (`dinsmore`, `dinsmore-back`)
  - The Links at Union Vale (`unionvale`, `unionvale-back`) & Red Hook Golf Club (`redhook`, `redhook-back`)
- [x] **Wave 2 — Ulster, Orange & Putnam Counties (99 surveyed holes + Powelton procedural):**
  - Apple Greens (`applegreens`, `applegreens-back`)
  - Wiltwyck Golf Club (`wiltwyck`, `wiltwyck-back`)
  - Centennial Golf Club (`centennial`, `centennial-meadows`, `centennial-lakes`)
  - Trump National Hudson Valley (`trumphv`, `trumphv-back`)
  - Stony Ford (`stonyford`, `stonyford-back`)
  - The Powelton Club (`powelton`, procedural — unmapped in OSM)
- [x] **Heritage & Road Trip Courses (36 surveyed holes):**
  - Dutchess Golf Club — Heritage (`dutchess`, `dutchess-back`)
  - Cronin's Golf Resort — Upper Hudson Road Trip (`cronins`, `cronins-back`)
- [x] **Interactive Yardage Book & Map View Overlays:** Toggleable flyover distances to bunkers, water carries, dogleg corners, and green front/middle/back depths.

## 2. Full-Hole 3D Elevation & Course Conditions

- [x] **Full-Hole DEM Elevation Grids:** Extend terrain elevation beyond greens to fairways, tees, and approaches so real uphill/downhill yardages play true to topography.
- [x] **Elevation Carry & Lie Mechanics:**
  - Uphill/downhill carry adjustment (`+1Y` / `-1Y` per yard of elevation change) with HUD elevation callouts on approach shots.
  - Sidehill/uphill/downhill lie effects that naturally nudge draw/fade tendency and launch trajectory.
- [x] **Dynamic Course Conditions & Weather:** Turf firmness (`SOFT` / `NORMAL` / `FIRM` green bite and roll) and Hudson Valley seasonal look switches (`SPRING` / `SUMMER` / `AUTUMN`).

## 3. Clubhouse, Custom Bag & Tour Career Mode

- **Tee Box Selection & Handicap Index:** Playable Red / White / Blue / Championship tees with authentic course ratings and slopes per venue.
- **Customizable 14-Club Bag:** Choose driver/3W/hybrid/long-iron/wedge setups in the clubhouse locker to match strategy and course length.
- **Hudson Valley Tour Season:** Multi-event Cup standings against AI tour rivals, cut lines, match-play playoffs, and Trophy Room unlockables.
- [x] **Career Accuracy & Short-Game Stats:** Expanded `MY STATS` (`OVERVIEW`) with Fairways Hit % (FIR), Greens in Regulation % (GIR), Scrambling %, and Average Putts / Hole.
- **Real Local Rules Engine:** Red vs. yellow penalty stakes, provisional balls off the tee, ground under repair, and configurable course-by-course free-drop features (roads, paths, immovable obstructions).

## 4. Social, Ghost Rounds & Live Multiplayer

- **Leaderboard Ghost Replays:** Race against ghost ball trajectories pulled from top rounds on `https://hvgolf.thedeichlers.com`.
- **Weekly Hudson Valley Open:** Rotating featured surveyed course + deterministic pin locations and winds with dedicated tournament boards.
- **Pass-and-Play & Live Rooms:** 2–4 player local foursomes plus optional WebSocket multiplayer rooms synced through the Node leaderboard server.
- [x] **Broadcast Shot Tracer:** TV-style colored shot-tracer arc, apex height, and carry yardage pill in Shot Replay GIF exports (plus toggleable live-flight tracer).

## 5. Hudson Valley Landmarks & Mobile Polish

- [x] **Custom Regional Pixel Art:** 16-bit Google Flow asset pack — custom Tour golfer portraits (16), 9-frame golfer swing + 5-frame putt animations, title crest (`HV CHAMPIONSHIP GOLF`), animated Canada goose/whitetail deer/red fox wildlife, and isometric Hudson Valley landmarks (Vassar Field House & Kenyon Hall, Dutchess Clubhouse, Cronin's Resort Lodge, Apple Greens Barn, Stone Manor).
- **One-Handed & Portrait Mobile Layout:** Optional thumb-friendly meter controls, haptic feedback tuning on impact and lip-outs, and wake-lock during rounds.
- [x] **Accessibility:** Colorblind-safe green slope grid/particle/aim/meter palettes and high-contrast HUD panel toggles.
