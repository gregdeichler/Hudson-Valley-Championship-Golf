// HV Championship Golf: Vassar course sample (pxl).
// 16x16 seamless ground textures (the game paints hole shapes with them), autumn trees,
// deer and geese. Colors follow the current game's terrain palette.

pal({
  k: "#1b1630",
  // rough
  r: "#4a9238", R: "#408632", Q: "#327228", q: "#5aa244",
  // deep rough
  d: "#326c2e", D: "#2a6028", E: "#204e20", F: "#3e7a36",
  // fairway (two mow stripes) and fringe
  f: "#72c64c", g: "#66ba44", h: "#80d258", j: "#5aae3e", x: "#5aae40",
  // green
  G: "#7cc85a", H: "#8ad466", I: "#70bc50",
  // sand
  s: "#ead698", S: "#dac484", T: "#c6ac6c", t: "#f6e8b8",
  // water
  w: "#326cce", W: "#2a5cb8", v: "#4886e2", V: "#a6d0f6",
  // path
  p: "#cec4aa", P: "#beb498", o: "#a89e84",
  // fallen leaves
  l: "#d8662a", L: "#c23a2e", y: "#dcb432",
  // trunk
  b: "#5e3e26", B: "#3e2818",
})

const N = 16
// Draw a pixel wrapping around the tile edges, so textures repeat seamlessly.
const wpx = (c, x, y, col) => c.px(((x % N) + N) % N, ((y % N) + N) % N, col)

// A grass tuft: a dark root pixel with two lighter blades.
const tuft = (c, x, y, dark, light) => { wpx(c, x, y, dark); wpx(c, x - 1, y - 1, light); wpx(c, x + 1, y - 1, light) }

sprite("rough", { w: N, h: N }, rect(0, 0, N, N, "r"), (c) => {
  const rnd = c.rng(3)
  for (let i = 0; i < 5; i++) { const x = Math.floor(rnd() * N), y = Math.floor(rnd() * N); for (let k = 0; k < 4; k++) wpx(c, x + (k % 2), y + (k >> 1), "R") }
  for (let i = 0; i < 9; i++) tuft(c, Math.floor(rnd() * N), Math.floor(rnd() * N), "Q", "q")
})

sprite("deep_rough", { w: N, h: N }, rect(0, 0, N, N, "d"), (c) => {
  const rnd = c.rng(5)
  for (let i = 0; i < 7; i++) { const x = Math.floor(rnd() * N), y = Math.floor(rnd() * N); for (let k = 0; k < 5; k++) wpx(c, x + (k % 3), y + (k > 2 ? 1 : 0), "D") }
  for (let i = 0; i < 12; i++) { const x = Math.floor(rnd() * N), y = Math.floor(rnd() * N); wpx(c, x, y, "E"); wpx(c, x, y - 1, "E"); wpx(c, x - 1, y - 2, "F"); wpx(c, x + 1, y - 2, "F") }
  // a few fallen leaves blown in from the trees
  for (let i = 0; i < 3; i++) wpx(c, Math.floor(rnd() * N), Math.floor(rnd() * N), ["l", "L", "y"][i])
})

// Fairway: the game alternates the two stripe tiles in wide diagonal bands.
// Inside a tile, a faint grain shows the mower's direction.
for (const [name, base, grain] of [["fairway_a", "f", "h"], ["fairway_b", "g", "j"]]) {
  sprite(name, { w: N, h: N }, rect(0, 0, N, N, base), (c) => {
    for (let y = 0; y < N; y += 4) for (let x = 0; x < N; x += 2) wpx(c, x + (y >> 2) % 2, y, grain)
  })
}

sprite("fringe", { w: N, h: N }, rect(0, 0, N, N, "x"), (c) => {
  for (let y = 0; y < N; y += 2) for (let x = (y >> 1) % 2; x < N; x += 3) wpx(c, x, y, "j")
})

// Green: tight checkerboard mowing, the classic putting-green look.
sprite("green", { w: N, h: N }, (c) => {
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) c.px(x, y, ((x >> 2) + (y >> 2)) % 2 ? "G" : "H")
  const rnd = c.rng(9)
  for (let i = 0; i < 6; i++) wpx(c, Math.floor(rnd() * N), Math.floor(rnd() * N), "I")
})

sprite("tee", { w: N, h: N }, rect(0, 0, N, N, "h"), (c) => {
  for (let y = 0; y < N; y += 3) for (let x = 0; x < N; x++) if ((x + y) % 5 === 0) wpx(c, x, y, "f")
})

// Sand is granular, so speckle is honest here; plus faint rake lines.
sprite("sand", { w: N, h: N }, rect(0, 0, N, N, "s"), (c) => {
  for (let y = 2; y < N; y += 5) for (let x = 0; x < N; x++) if ((x * 7 + y) % 4 !== 0) wpx(c, x, y, "S")
  const rnd = c.rng(11)
  for (let i = 0; i < 10; i++) wpx(c, Math.floor(rnd() * N), Math.floor(rnd() * N), "T")
  for (let i = 0; i < 8; i++) wpx(c, Math.floor(rnd() * N), Math.floor(rnd() * N), "t")
})

sprite("path", { w: N, h: N }, rect(0, 0, N, N, "p"), (c) => {
  const rnd = c.rng(13)
  for (let i = 0; i < 18; i++) wpx(c, Math.floor(rnd() * N), Math.floor(rnd() * N), "P")
  for (let i = 0; i < 6; i++) wpx(c, Math.floor(rnd() * N), Math.floor(rnd() * N), "o")
})

// Water: 4-frame loop. Ripple dashes drift right; a couple of sparkles blink.
anim("water", { w: N, h: N, frames: 4, fps: 4 }, (c) => {
  c.rect(0, 0, N, N, "w")
  const f = c.frame
  const dash = (x, y, col, len) => { for (let i = 0; i < len; i++) wpx(c, x + i, y, col) }
  dash(2 + f, 3, "v", 3); dash(10 + f, 7, "v", 4); dash(5 + f, 12, "v", 3)
  dash(13 + f, 1, "W", 2); dash(0 + f, 9, "W", 3); dash(8 + f, 14, "W", 2)
  if (f === 0 || f === 1) wpx(c, 11, 4, "V")
  if (f === 2 || f === 3) wpx(c, 4, 10, "V")
})

sheet("ground", ["rough", "deep_rough", "fairway_a", "fairway_b", "fringe", "green", "tee", "sand", "path", "water"], { cols: 10, pad: 0 })

// ------------------------------------------------------------------ trees
// One leafy canopy built from lit lobes (light from the top-left), in three sizes;
// colors are a 4-step ramp swapped per variety.
const TREE_PALS = {
  orange: ["#4a1e0c", "#a8401a", "#d8662a", "#f2a04a"],
  red:    ["#3e0e12", "#8e1e22", "#c23a2e", "#e8725a"],
  yellow: ["#4a3a0c", "#b08a1a", "#dcb432", "#f4dc78"],
  green:  ["#14381e", "#2c6a34", "#3f8a44", "#62ad58"],
}
pal({ 1: TREE_PALS.orange[0], 2: TREE_PALS.orange[1], 3: TREE_PALS.orange[2], 4: TREE_PALS.orange[3] })
ramps("1234")

const LOBES = {
  xs: { R: 4, lobes: [[0, 0, 4], [-2, 1, 2], [2, 1, 2]], trunk: 3 },
  t: { R: 5, lobes: [[0, 0, 4], [-2, 1, 3], [2, 1, 3], [0, -2, 3]], trunk: 4 },
  // [dx, dy, r] relative to the canopy center, sized for canopy radius R
  s: { R: 6, lobes: [[0, 0, 5], [-3, 1, 3], [3, 1, 3], [0, -3, 3]], trunk: 4 },
  m: { R: 8, lobes: [[0, 0, 6], [-4, 2, 4], [4, 2, 4], [-2, -4, 4], [3, -3, 4]], trunk: 5 },
  l: { R: 11, lobes: [[0, 0, 8], [-6, 2, 5], [6, 2, 5], [-3, -6, 5], [4, -5, 5], [-3, 4, 5], [3, 4, 5]], trunk: 6 },
}
for (const [size, T] of Object.entries(LOBES)) {
  const W = T.R * 2 + 3, H = T.R * 2 + T.trunk + 2, cx = T.R + 1, cy = T.R + 1
  sprite(`tree_${size}`, { w: W, h: H, outline: "B" }, (c) => {
    // trunk below the canopy
    c.rect(cx - 1, cy + T.R - 3, 2, T.trunk + 3, "b")
    c.px(cx, cy + T.R - 2, "B")
    // canopy: dark base, mid lobes, lit tops, highlights
    for (const [dx, dy, r] of T.lobes) c.circ(cx + dx, cy + dy, r, "2")
    for (const [dx, dy, r] of T.lobes) c.circ(cx + dx - 1, cy + dy - 1, r - 1, "3")
    for (const [dx, dy, r] of T.lobes) if (r >= 4) c.circ(cx + dx - 2, cy + dy - 2, Math.max(1, r - 3), "4")
    // shade the lower-right of every lobe
    for (const [dx, dy, r] of T.lobes) {
      for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) {
        const d = Math.hypot(x, y)
        if (d <= r && d > r - 1.6 && x + y > r * 0.6) {
          const X = cx + dx + x, Y = cy + dy + y
          if (c.is(X, Y, "34")) c.px(X, Y, "2")
        }
      }
    }
    // leaf clusters: small dark notches give the canopy a leafy edge
    const rnd = c.rng(size.charCodeAt(0))
    for (let i = 0; i < T.R * 3; i++) {
      const a = rnd() * Math.PI * 2, rr = rnd() * (T.R - 1)
      const X = Math.round(cx + Math.cos(a) * rr), Y = Math.round(cy + Math.sin(a) * rr)
      if (c.is(X, Y, "3")) { c.px(X, Y, "2"); if (c.is(X - 1, Y - 1, "3")) c.px(X - 1, Y - 1, "4") }
    }
  })
  for (const [variety, cols] of Object.entries(TREE_PALS)) {
    if (variety === "orange") continue
    sprite(`tree_${size}_${variety}`, { base: `tree_${size}`, swap: { 1: cols[0], 2: cols[1], 3: cols[2], 4: cols[3] } })
  }
}
sheet("trees", ["xs", "t", "s", "m", "l"].flatMap((z) => [`tree_${z}`, `tree_${z}_red`, `tree_${z}_yellow`, `tree_${z}_green`]), { cols: 4, pad: 1 })

// ------------------------------------------------------------------ wildlife
// White-tailed deer (side view, facing right) and Canada geese.
pal({ a: "#9a6a3a", A: "#7a4e28", c: "#b88a56", e: "#f4f0e0", n: "#1a1010", m: "#5a3a1a",
      u: "#7a6a58", U: "#5e5040", z: "#1a1414", Z: "#e8e4dc", i: "#3a3a3a", O: "#e8a040" })

// Body is outlined; legs are drawn after, 1px and unoutlined, so they stay slim.
sprite("_deer_body", { outline: "z" }, `
..........A.A.
..........aaa.
..........aaan
.........aac..
.eaaaaaaaaa...
eeaaaaaaaaA...
.aaaaaaaaAA...
..cccccccA....`)
sprite("_deer_body_graze", { outline: "z" }, `
..............
..............
..............
.eaaaaaaaaaa..
eeaaaaaaaaAaa.
.aaaaaaaaAA.aa
..cccccccA..An`)
const LEGS = {
  walk: [
    "..A.A...A.A...\n..A.A...A.A...\n..m.m...m.m...",
    "..A..A..A..A..\n.A....A.A....A\n.m....m.m....m",
    "...AA....AA...\n...AA....AA...\n...mm....mm...",
    "..A..A..A..A..\n..A...A..A..A.\n..m...m..m..m.",
  ],
  run: [
    ".A.......A....\nA..A....A.A...\nm...m..m...m..",
    "...AA...AA....\n..A..A.A..A...\n.m....m....m..",
  ],
}
const deer = (body, legs) => [stamp(body, 0, 0), grid(1, 9, legs)]
anim("deer_walk", { w: 16, h: 12, fps: 6 }, ...LEGS.walk.map((l) => frame(...deer("_deer_body", l))))
anim("deer_graze", { w: 16, h: 12, fps: 2 },
  frame({ hold: 3 }, ...deer("_deer_body_graze", LEGS.walk[0])),
  frame(...deer("_deer_body_graze", LEGS.walk[0]), px(14, 8, "z")))
anim("deer_run", { w: 16, h: 12, fps: 10 }, ...LEGS.run.map((l) => frame(...deer("_deer_body", l))))

const GOOSE_STAND = `
.....zz.
.....zZ.
.....z..
..uuuz..
.uuuuuU.
uuUUUU..
..ZZZ...`
anim("goose_idle", { w: 8, h: 9, fps: 2, outline: "z" },
  grid(0, 0, GOOSE_STAND), grid(2, 7, "i.i\ni.i"),
  frame({ hold: 3 }),
  frame(grid(0, 0, "........\n........\n........\n..uuu...\n.uuuuuzz\nuuUUUUzZ\n..ZZZ..."), grid(2, 7, "i.i\ni.i")))
anim("goose_fly", { w: 12, h: 8, fps: 8, outline: "z" },
  frame(grid(0, 0, "...uu.......\n...uuu......\n..uuuuuuzz..\nuuUUUUuuzZ..\n...ZZZ......")),
  frame(grid(0, 0, "............\n............\n..uuuuuuzz..\nuuUUUUuuzZ..\n..uuuZ......\n...uu.......")))

sheet("wildlife", ["deer_walk", "deer_graze", "deer_run", "goose_idle", "goose_fly", "groundhog"], { cols: 6, pad: 1 })

// ------------------------------------------------------------------ more ground
pal({ 5: "#4e505a", 6: "#464852", 7: "#969aa6", 8: "#e8e0b0", 9: "#1e4624", M: "#1a3e1e", N: "#2a5430" })
sprite("road", { w: N, h: N }, rect(0, 0, N, N, "5"), (c) => {
  const rnd = c.rng(17)
  for (let i = 0; i < 14; i++) wpx(c, Math.floor(rnd() * N), Math.floor(rnd() * N), "6")
  for (let i = 0; i < 4; i++) wpx(c, Math.floor(rnd() * N), Math.floor(rnd() * N), "7")
})
// Out of bounds: shaded woods floor (moss, leaf litter).
sprite("ob", { w: N, h: N }, rect(0, 0, N, N, "9"), (c) => {
  const rnd = c.rng(19)
  for (let i = 0; i < 10; i++) { const x = Math.floor(rnd() * N), y = Math.floor(rnd() * N); wpx(c, x, y, "M"); wpx(c, x + 1, y, "M") }
  for (let i = 0; i < 6; i++) wpx(c, Math.floor(rnd() * N), Math.floor(rnd() * N), "N")
  for (let i = 0; i < 4; i++) wpx(c, Math.floor(rnd() * N), Math.floor(rnd() * N), ["l", "L", "y", "B"][i])
})
sheet("ground2", ["road", "ob"], { cols: 2, pad: 0 })

// ------------------------------------------------------------------ buildings
// Small seamless textures; the game builds each building at any size from them.
const ROOFS = { slate: ["#4a4c58", "#5d5f6b", "#7c7f8c"], shingle: ["#55301f", "#6b3b2b", "#8a5442"], copper: ["#2f5a3a", "#3f6e4a", "#5b8c62"] }
for (const [name, [d0, d1, d2]] of Object.entries(ROOFS)) {
  sprite(`roof_${name}`, { w: 8, h: 4 }, rect(0, 0, 8, 4, d1), hline(0, 3, 8, d0), (c) => { c.px(3, 0, d0); c.px(3, 1, d0); c.px(7, 2, d0); c.px(0, 0, d2); c.px(4, 2, d2) })
}
const WALLS = { brick: ["#743626", "#9c4a35", "#b8664c", "#c8b8a0"], tan: ["#8a5636", "#b5794e", "#c8925e", "#d8c8a8"] }
for (const [name, [d0, d1, d2, mortar]] of Object.entries(WALLS)) {
  sprite(`wall_${name}`, { w: 8, h: 4 }, rect(0, 0, 8, 4, d1), hline(0, 1, 8, mortar), hline(0, 3, 8, mortar),
    px(3, 0, mortar), px(7, 2, mortar), px(1, 0, d2), px(5, 2, d2), px(6, 0, d0), px(2, 2, d0))
}
sprite("wall_siding", { w: 8, h: 4 }, rect(0, 0, 8, 4, "#e8e0cc"), hline(0, 1, 8, "#bdb39a"), hline(0, 3, 8, "#bdb39a"))
pal({ "!": "#2a3a5a", "?": "#a0c0e0", "*": "#f3e3a0", "=": "#3a2a1a", "+": "#5a4030" })
sprite("window", `
=====
=!?*=
=!!?=
=====`)
sprite("door", `
=====
=+++=
=+++=
=++y=
=+++=`)
sheet("buildings", ["roof_slate", "roof_shingle", "roof_copper", "wall_brick", "wall_tan", "wall_siding", "window", "door"], { cols: 8, pad: 1 })

// ------------------------------------------------------------------ flag, ball, cup, tee markers
pal({ "^": "#e4383c", "~": "#a82428", "@": "#ff7a6a", "%": "#f4f4f4", "&": "#c8ccd8", "$": "#8a90a0", "<": "#101010", ">": "#303030" })
// Flag cloth waving (attached at its left edge to the pole the game draws).
anim("flag", { w: 8, h: 6, fps: 6 },
  frame(grid(0, 0, "^^^^^^..\n^^@^^^^.\n^^^^^^^^\n^^^^^^~.\n~~~~~...")),
  frame(grid(0, 0, "^^^^^...\n^^@^^^^^\n^^^^^^^.\n^^^^~~..\n~~~~....")),
  frame(grid(0, 0, "^^^^^^^.\n^^@^^^^.\n^^^^^^..\n^^^^^^~~\n~~~~~~..")))
sprite("ball", ".%%.\n%%%&\n%%&$\n.&$.".replace(/\./g, "."))
sprite("ball_small", "%&\n&$")
sprite("cup", ".<<<.\n<>>><\n.<<<.")
sprite("tee_marker", ".%.\n^^^\n~~~")
sheet("props", ["flag", "ball", "ball_small", "cup", "tee_marker"], { cols: 8, pad: 1 })

// ------------------------------------------------------------------ groundhog
pal({ "(": "#a07850", ")": "#7a5838", "[": "#6a4a2a", "]": "#3a2818", "{": "#f0d8b0" })
anim("groundhog", { w: 9, h: 8, fps: 4 },
  frame({ hold: 2 }, grid(0, 0, "........\n........\n........\n........\n........\n.]]]]]].\n][[[[[[]\n.]]]]]].")),
  frame(grid(0, 0, "........\n........\n........\n...((...\n..((((..\n.]((()].\n][[[[[[]\n.]]]]]].")),
  frame({ hold: 4 }, grid(0, 0, "..(..(..\n.((((((.\n.(<(<()(\n.(({{()(\n..(()(..\n.]((()].\n][[[[[[]\n.]]]]]].")))

// ------------------------------------------------------------------ pines (Beekman, Baird)
// Tiered conifer, lit from the top-left. pal index 4 in the game = pine.
const PINE_PALS = { pine: ["#0e2a1c", "#1c4a2c", "#2e6a3a", "#4a8a4a"], spruce: ["#0e2228", "#1a3e44", "#2a5e5a", "#4a8070"] }
const PINES = { xs: { R: 4, H: 12 }, t: { R: 5, H: 15 }, s: { R: 6, H: 18 }, m: { R: 8, H: 23 }, l: { R: 10, H: 28 } }
for (const [size, P] of Object.entries(PINES)) {
  for (const [variety, [d0, d1, d2, d3]] of Object.entries(PINE_PALS)) {
    const W = P.R * 2 + 1, H = P.H + 3, cx = P.R
    sprite(`${variety}_${size}`, { w: W, h: H, outline: "B" }, (c) => {
      c.rect(cx - 1, P.H - 1, 2, 4, "b")
      const tiers = size === "xs" ? 2 : size === "t" ? 3 : 4
      for (let t = 0; t < tiers; t++) {
        const top = Math.round((P.H - 2) * t / (tiers + 0.6)), bot = Math.round((P.H - 2) * (t + 1.6) / (tiers + 0.6))
        const half = Math.round(P.R * (0.55 + 0.45 * (t + 1) / tiers))
        c.poly([cx + 0.5, top, cx + half + 1, bot, cx - half, bot], d1)
        // lit left face, shaded right edge, dark underside
        c.poly([cx + 0.5, top + 1, cx, bot, cx - half + 1, bot], d2)
        c.line(cx - 1, top + 3, cx - Math.max(1, half - 2), bot - 1, d3)
        c.hline(cx - half, bot - 1, half * 2 + 1, d0)
      }
    })
  }
}
sheet("pines", Object.keys(PINES).flatMap((z) => [`pine_${z}`, `spruce_${z}`]), { cols: 2, pad: 1 })

// ------------------------------------------------------------------ more building textures
sprite("wall_barn", { w: 8, h: 4 }, rect(0, 0, 8, 4, "#a8322a"), vline(0, 0, 4, "#7a2018"), vline(4, 0, 4, "#7a2018"), px(2, 1, "#c04a3a"), px(6, 2, "#c04a3a"))
sprite("wall_stone", { w: 8, h: 4 }, rect(0, 0, 8, 4, "#e6dcc4"), hline(0, 3, 8, "#c4b89c"), px(3, 1, "#c4b89c"), px(7, 0, "#f4ecd8"), px(1, 2, "#f4ecd8"))
sprite("roof_tin", { w: 8, h: 4 }, rect(0, 0, 8, 4, "#8a929e"), vline(1, 0, 4, "#b4bcc8"), vline(5, 0, 4, "#b4bcc8"), vline(3, 0, 4, "#6a727e"), vline(7, 0, 4, "#6a727e"))
sheet("buildings2", ["wall_barn", "wall_stone", "roof_tin"], { cols: 3, pad: 1 })

// ------------------------------------------------------------------ links fescue, apple trees, boulders
// Fescue: the golden wispy tall grass of a links course (Union Vale), used in place of deep rough.
pal({ "a": "#b8a050", "A": "#9a8440", "c": "#d4c070", "C": "#7a6a34", "e": "#8aa050" })
sprite("fescue", { w: N, h: N }, rect(0, 0, N, N, "a"), (c) => {
  const rnd = c.rng(23)
  for (let i = 0; i < 16; i++) { const x = Math.floor(rnd() * N), y = Math.floor(rnd() * N); wpx(c, x, y, "A"); wpx(c, x, y - 1, "c"); wpx(c, x + 1, y - 2, "c") }
  for (let i = 0; i < 6; i++) { const x = Math.floor(rnd() * N), y = Math.floor(rnd() * N); wpx(c, x, y, "C"); wpx(c, x - 1, y - 1, "A") }
  for (let i = 0; i < 5; i++) wpx(c, Math.floor(rnd() * N), Math.floor(rnd() * N), "e")
})

// Apple trees: a rounder, lower orchard canopy with red apples; 3 sizes.
pal({ 1: "#14381e", 2: "#2c6a34", 3: "#3f8a44", 4: "#62ad58" })
for (const [size, R, trunk] of [["xs", 4, 3], ["t", 5, 3], ["s", 6, 4]]) {
  const W = R * 2 + 3, H = R * 2 + trunk + 1, cx = R + 1, cy = R + 1
  sprite(`apple_${size}`, { w: W, h: H, outline: "B" }, (c) => {
    c.rect(cx - 1, cy + R - 2, 2, trunk + 2, "b")
    c.ellipse(cx, cy, R, R - 1, "2")
    c.ellipse(cx - 1, cy - 1, R - 1, R - 2, "3")
    c.circ(cx - 2, cy - 2, Math.max(1, R - 4), "4")
    // apples spaced around the canopy, each a red fruit with a light glint
    const n = R + 1
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + R, rr = (R - 1.6) * (i % 2 ? 0.55 : 0.9)
      const X = Math.round(cx + Math.cos(a) * rr), Y = Math.round(cy - 0.5 + Math.sin(a) * rr * 0.8)
      if (c.is(X, Y, "234")) { c.px(X, Y, "#c81e28"); if (c.is(X, Y - 1, "234")) c.px(X, Y - 1, "#3f8a44") }
    }
  })
}

// Boulders: granite outcroppings (Centennial); low, so only low shots hit them.
pal({ "g": "#5a5e66", "G": "#3c4048", "h": "#7e828c", "H": "#a4a8b0" })
for (const [size, w, h] of [["xs", 6, 4], ["t", 8, 5], ["s", 11, 7]]) {
  sprite(`rock_${size}`, { w: w + 1, h: h + 1, outline: "G" }, (c) => {
    c.ellipse(Math.floor(w / 2), Math.floor(h / 2) + 1, Math.floor(w / 2), Math.floor(h / 2), "g")
    c.ellipse(Math.floor(w / 2) - 1, Math.floor(h / 2), Math.floor(w / 2) - 1, Math.floor(h / 2) - 1, "h")
    c.px(Math.floor(w / 3), 1, "H"); c.px(Math.floor(w / 3) + 1, 1, "H"); c.px(Math.floor(w / 3) - 1, 2, "H")
    c.hline(1, h, w - 1, "G")
    if (w > 7) c.line(Math.floor(w / 2) + 1, 2, Math.floor(w / 2) + 3, Math.floor(h / 2) + 1, "g")
  })
}
sheet("extras", ["fescue", "apple_xs", "apple_t", "apple_s", "rock_xs", "rock_t", "rock_s"], { cols: 7, pad: 1 })
