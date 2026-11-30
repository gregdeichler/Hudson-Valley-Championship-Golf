# HV Championship Golf

A 16-bit arcade golf game set on real Hudson Valley courses, in the spirit of Mario Golf. It runs in any browser, on desktop and on phones (landscape), and can be installed to a phone's home screen.

![Title screen](docs/screenshots/title.png)

You play a 9-hole event against three CPU golfers from around the valley: a 3-tap swing meter, wind, spin, curve, sloped greens, a live scorecard, a shareable final card, daily challenges, mini games and top-score boards.

| | |
|---|---|
| ![Tee shot](docs/screenshots/tee.png) | ![Creator](docs/screenshots/creator.png) |

## Courses
Every course uses the real pars, yardages and handicaps from its scorecard. Hole **shapes** are *inspired by* each course, not surveyed copies.

| Course | Town | Nines | Character |
|---|---|---|---|
| Vassar Golf Course | Poughkeepsie | 9 holes (par 34) | Campus parkland in fall colors, a creek, Walker Field House |
| Casperkill Golf Club | Poughkeepsie | Front 9, Back 9 | Robert Trent Jones Sr.'s old IBM course: rolling, tough greens, par 3s over water, geese |
| McCann Memorial | Poughkeepsie | Front 9, Back 9 | Municipal parkland, maples, ponds and a creek |
| James Baird State Park | Pleasant Valley | Front 9, Back 9 | RTJ on flat old farmland: wide, long par 5s, pines, barns and a silo |
| Beekman | Hopewell Junction | Taconic, Valley, Highland | Taconic: narrow and wet. Valley: rolling, with a giant oak. Highland: the climb toward Stormville Mountain |
| Dinsmore | Staatsburg | Front 9, Back 9 | One of the oldest courses in the US: no water hazards, big old trees, the Hudson and the Staatsburgh mansion |
| Links at Union Vale | LaGrangeville | Front 9 | Stephen Kay's links: nearly treeless, golden fescue, wide and windy |
| Red Hook Golf Club | Red Hook | Front 9 | Tiered, undulating greens; a lake in the middle of the 3rd fairway |
| Apple Greens | Highland | One nine | Through the apple orchards, lots of doglegs left |
| Wiltwyck Golf Club | Kingston | Front 9 | Robert Trent Jones Sr. parkland with big bunkers |
| Centennial | Carmel | Fairways nine | Larry Nelson's rolling hills, ponds and granite outcroppings |
| Trump National Hudson Valley | Hopewell Junction | Front 9 | Former bison farm: three lakes and lots of bunkers |
| Stony Ford | Montgomery | Front 9 | Orange County's course: doglegs and long par 3s |
| The Powelton Club | Newburgh | Front 9 | 1892 club above the Hudson with wild, sloping greens |

Each nine is its own round with its own top-score board; back nines are numbered 10–18. A small set of practice holes is included too.

## Play it
- **Hosted:** open the server's address in a browser. On a phone, use *Add to Home Screen* to install it; it then works offline (posting scores needs a connection).
- **Without a server:** `npm run build` makes a single self-contained `dist/index.html` that plays offline when double-clicked. Device-only top scores work; the shared EVERYONE board needs the server.

### Controls
| | Phone / mouse | Keyboard |
|---|---|---|
| Aim | Drag left/right, or tap a spot on the course | ← → |
| Club | Tap `<` `>` or the club name | ↑ ↓ |
| Spin (top / back / draw / fade) | Tap the ball icon | S |
| Whole-hole map | MAP | M |
| Swing | SWING, then 3 taps: **start → power → accuracy** (hit the yellow zone) | Space ×3 |
| Putt | PUTT, then 2 taps: **start → power** (blue tick = power for a flat putt) | Space ×2 |
| Chip (CH) | Auto-picked off the green inside 72 yds | Space ×3 |
| Scorecard | CARD | C |
| Drop (blocked by trees) | DROP: +1 stroke, nearest clear spot | D |
| Pause | MENU | Esc |

Title screen: ← → golfer (past either end = create your own), ↑ ↓ course, P Easy/Pro, D daily challenge, G mini games, T top scores, I my stats, H how to play.

## Features
- **Shot physics:** drag, wind, draw/fade, top/back spin, bounce and roll by surface, sloped greens with drifting break dots, lip-outs. Rough, deep rough and sand cut power; water is +1; out of bounds is stroke and distance; trees knock the ball down.
- **Golfers:** 16 fictional locals (all 25+), each with Power / Control / Touch / Putting, a shot shape, a look, a catchphrase and shot banter. Rick is a lefty. Create up to 6 of your own (look, stats, name, age, hometown, catchphrase, left/right-handed).
- **Events:** you vs 3 simulated CPU golfers, leaderboard after every hole, champion at the end. Easy / Pro mode.
- **Scorecard and sharing:** live card during play; the final card shares as a 1280×720 pixel-art image.
- **Top scores:** THIS DEVICE (top 10 per course) and EVERYONE (each player's best, from the server). The first time you post, you pick a leaderboard name; change it from the EVERYONE tab.
- **Daily Challenge:** the same course, pins, wind and opponents for everyone each day, with its own board.
- **Mini games:** Closest to the Pin, Long Drive, Putting Challenge.
- **Career stats**, wildlife (deer, geese, groundhogs), autumn leaves, chiptune music and sound effects, phone vibration.

## Run it yourself

### Docker (recommended)
```sh
docker compose up -d        # builds the image and serves http://localhost:8080
```
Scores live in the `hvgolf-data` volume (`/data/scores.db`). Put it behind HTTPS with the examples in [`deploy/`](deploy): [`Caddyfile`](deploy/Caddyfile) (automatic certificates) or [`nginx.conf`](deploy/nginx.conf). HTTPS is needed for phone install and offline play.

### Node, no Docker (Node 22.13 or newer)
```sh
npm ci
npm run serve               # builds, then serves the game + API on :8080
```
For a permanent install there is a systemd unit in [`deploy/hvgolf.service`](deploy/hvgolf.service).

### Static hosting only
Copy everything in `dist/` to any web server (or GitHub Pages). Everything works except the EVERYONE board. To use a leaderboard API on another host, add `<meta name="hvgolf-api" content="https://scores.example.com/api/">` to `index.html` and start that server with `ALLOW_ORIGIN=https://your-game-host`.

### Server settings
| Variable | Default | |
|---|---|---|
| `PORT` | `8080` | |
| `HOST` | `0.0.0.0` | |
| `DATA_DIR` | `server/data` (`/data` in Docker) | where `scores.db` is kept |
| `STATIC_DIR` | `dist` | the built game |
| `TRUST_PROXY` | off | set `1` behind nginx/Caddy so rate limits see real client IPs |
| `ADMIN_TOKEN` | off | enables deleting a board entry |
| `ALLOW_ORIGIN` | off | only when the game is hosted on a different origin |

### Leaderboard API
| | |
|---|---|
| `GET /api/health` | `{ ok, service: "hvgolf", version }` |
| `GET /api/scores/:board` | top 25: `{ rows: [{ name, golfer, score, toPar, pro, won, date, me }] }` (send `X-Player-Id` to get `me`) |
| `POST /api/scores/:board` | `{ player, name, golfer, score, toPar, pro, won, date }`; keeps each player's best → `{ saved, rank }` |
| `DELETE /api/scores/:board/:NAME` | `Authorization: Bearer $ADMIN_TOKEN` |

Boards are course ids (`vassar`, `casperkill`, `casperkill-back`, `unionvale`, …), `daily-YYYY-MM-DD` and `mini-ctp` / `mini-drive` / `mini-putt`. Lower is better; higher-is-better mini games are stored negated. Each browser gets a private random player id; names are limited to the game font's characters. The server is one file with no npm dependencies (Node's built-in `http` and `sqlite`), with per-IP rate limiting on posts.

Remove an entry:
```sh
curl -X DELETE -H "Authorization: Bearer $ADMIN_TOKEN" https://golf.example.com/api/scores/vassar/SOMENAME
```

## Develop
```sh
npm install
npm run dev       # live-reload dev server (the EVERYONE board needs `npm start` running the API)
npm run build     # type-check + build dist/
npm start         # serve dist/ + the API
```

```
src/
  main.ts       canvas scaling, input, game loop, service worker
  game.ts       game states, camera, HUD, menus, rendering
  physics.ts    clubs, ball flight/bounce/roll, putting
  terrain.ts    surface map, tiles, trees and buildings for each hole
  holes.ts      Vassar + practice holes (shapes in yards; 1 yard = 1 pixel)
  courses.ts    the other courses, from a hole generator fed real scorecard data
  golfers.ts    the roster + how stats change play
  customize.ts  the golfer creator
  scores.ts     top scores: device, self-hosted server, claude.ai artifact
  art.ts        sprite atlas, tiles, golfer compose + recolor
  atlas.ts      generated by art/pack.py
server/server.mjs   game + leaderboard server
public/             manifest, service worker, icons, link-preview image
deploy/             Caddy, nginx and systemd examples
art/                pixel-art sources (see below)
scripts/            physics-check.ts, playtest.py and fuzz.py (headless tests; need Playwright)
```
Tuning knobs live at the top of `physics.ts` and in `golfers.ts`. New courses are a list of hole specs in `courses.ts` (par, yards, handicap, shape, hazards, trees, buildings).

## Pixel art
All art is drawn as code with [pxl](https://github.com/uilianks/pxl) (MIT) in `art/`:
- `golfer_parts.px.js`: bodies (3 builds × 5 swing frames) and 168 heads (7 hair styles × 4 facial hair × 3 hats, front and turned), drawn in placeholder colors that the game recolors per golfer, so every built-in and player-made golfer works.
- `course.px.js`: seamless ground tiles (plus links fescue), broadleaf trees (5 sizes × 4 fall colors), pines and spruces, apple trees, boulders, building textures, flag, ball, cup, tee markers, deer, geese and a groundhog.
- `ui.px.js`: the title logo and app icon.

Rebuild: in `art/`, run `node <pxl>/bin/pxl.js build <name>.px.js --no-preview` for golfer_parts, course and ui, then `python3 pack.py` (writes `src/atlas.ts`), then `npm run build`.

## Credits and notes
- Made by Greg Deichler with Claude. Pixel art made with pxl by uilianks (MIT).
- The golfers are fictional. Course names are used to describe the real places that inspired the holes; this project isn't affiliated with or endorsed by any course.

## License
[MIT](LICENSE)
