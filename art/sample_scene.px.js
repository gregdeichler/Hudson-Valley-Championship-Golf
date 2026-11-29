// HV Championship Golf: mock 320x180 game screen built only from the new sample art.
include("course.px.js")
include("sample_golfers.px.js")

// Ground ramps (dark -> light) so shadow layers darken whatever they fall on.
pal({ Q: "#327228", R: "#408632", r: "#4a9238", q: "#5aa244",
      E: "#204e20", D: "#2a6028", d: "#326c2e", F: "#3e7a36",
      j: "#5aae3e", g: "#66ba44", f: "#72c64c", h: "#80d258", x: "#5aae40",
      I: "#70bc50", G: "#7cc85a", H: "#8ad466",
      T: "#c6ac6c", S: "#dac484", s: "#ead698", t: "#f6e8b8",
      W: "#2a5cb8", w: "#326cce", v: "#4886e2", V: "#a6d0f6",
      o: "#a89e84", P: "#beb498", p: "#cec4aa", K: "#1c3e1c" })
ramps("KEDdFQRrq", "jgfh", "IGH", "TSst", "Wwv", "oPp")

const W = 320, H = 180
const ell = (cx, cy, rx, ry) => (x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1
const wob = (x, y) => Math.sin(x * 0.21 + y * 0.13) * 1.6 + Math.sin(x * 0.07 - y * 0.29) * 1.2
// Fairway: a gentle S-curve from the tee to the green.
const fwY = (x) => 100 - x * 0.04 + Math.sin(x / 55) * 8
const inFw = (x, y) => x > 46 && x < 258 && Math.abs(y - fwY(x)) < (21 + wob(x, y)) * Math.sqrt(Math.min(1, (x - 46) / 18))
const inGreen = ell(276, 84, 25, 17)
const inFringe = ell(276, 84, 29, 21)
const inBunker1 = (x, y) => ell(249, 113, 13, 6)(x + wob(x, y) * 0.5, y)
const inBunker2 = (x, y) => ell(168, 66, 11, 5)(x + wob(x, y) * 0.5, y)
const inPond = (x, y) => ell(150, 140, 30, 13)(x + wob(x, y), y)
const inTee = (x, y) => x >= 18 && x < 44 && y >= 92 && y < 110
const inDeep = (x, y) => y < 18 + wob(x, y) * 2 || y > 168 + wob(x, y) * 2
const pathY = (x) => 158 - x * 0.05 + Math.sin(x / 40) * 3
const inPath = (x, y) => Math.abs(y - pathY(x)) < 2 && !inPond(x, y)
const stripe = (x, y) => Math.floor((x + y * 0.25) / 9) % 2 === 0

// Trees: [x of trunk base, y of trunk base, size, variety]
const TREES = [
  [12, 30, "l", "red"], [40, 22, "m", ""], [66, 34, "l", "yellow"], [96, 18, "m", "green"], [124, 30, "l", ""],
  [150, 16, "s", "red"], [176, 26, "m", "yellow"], [214, 20, "l", "red"], [244, 30, "m", "green"], [272, 16, "m", ""],
  [304, 34, "l", "yellow"], [314, 70, "m", "red"], [312, 130, "l", ""], [8, 140, "m", "yellow"], [30, 164, "l", ""],
  [70, 150, "m", "red"], [100, 176, "l", "green"], [196, 176, "l", "red"], [224, 158, "m", "yellow"], [262, 176, "l", ""],
  [292, 162, "m", "green"], [100, 52, "s", "yellow"], [198, 134, "s", ""],
]
const SIZES = { s: [15, 19], m: [19, 24], l: [25, 32] } // sprite w, h (with outline)
const treeName = ([, , size, v]) => `tree_${size}${v ? "_" + v : ""}`

scene("vassar_mock", { w: W, h: H, bg: "r" },
  layer("ground",
    pattern("rough", 0, 0, W, H),
    clip(inDeep, pattern("deep_rough", 0, 0, W, H)),
    clip(inPath, pattern("path", 0, 0, W, H)),
    clip((x, y) => inFw(x, y) && stripe(x, y), pattern("fairway_a", 0, 0, W, H)),
    clip((x, y) => inFw(x, y) && !stripe(x, y), pattern("fairway_b", 0, 0, W, H)),
    clip(inTee, pattern("tee", 0, 0, W, H)),
    clip(inFringe, pattern("fringe", 0, 0, W, H)),
    clip(inGreen, pattern("green", 0, 0, W, H)),
    clip(inBunker1, pattern("sand", 0, 0, W, H)),
    clip(inBunker2, pattern("sand", 0, 0, W, H)),
    clip(inPond, pattern("water", 0, 0, W, H)),
    // bunker lips and pond banks: a darker rim on the inside edge
    (c) => {
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const edge = (f) => f(x, y) && (!f(x - 1, y) || !f(x + 1, y) || !f(x, y - 1) || !f(x, y + 1))
        if (edge(inBunker1) || edge(inBunker2)) c.px(x, y, "T")
        else if (edge(inPond)) c.px(x, y, "V")
        else if (edge(inTee)) c.px(x, y, "g")
      }
    }),
  // tee markers
  layer("markers", px(22, 96, "#f4f4f4"), px(22, 97, "#c8102e"), px(40, 96, "#f4f4f4"), px(40, 97, "#c8102e")),
  // cast shadows from the trees, toward the lower right
  layer("shadows", { shade: 2 }, (c) => {
    for (const t of TREES) {
      const [x, y, size] = t, r = { s: 6, m: 8, l: 11 }[size]
      c.ellipse(x + 3, y + 1, r, Math.max(2, Math.round(r * 0.4)), "K")
    }
  }),
  layer("objects",
    // flagstick on the green
    vline(281, 66, 14, "#f4f4f4"), rect(282, 66, 6, 4, "#e4383c"), rect(282, 69, 6, 1, "#a82428"), px(281, 80, "#101010"),
    // geese on the pond bank, deer at the edge of the trees
    stamp("goose_idle", 116, 124, { frame: 0 }), stamp("goose_idle", 124, 127, { frame: 1 }),
    stamp("goose_idle", 108, 129, { frame: 0, flip: "x" }), stamp("goose_fly", 176, 118, { frame: 0 }),
    stamp("deer_walk", 226, 36, { frame: 1 }), stamp("deer_graze", 246, 40, { frame: 0, flip: "x" }),
    // trees back to front
    ...[...TREES].sort((a, b) => a[1] - b[1]).map((t) => {
      const [w, h] = SIZES[t[2]]
      return stamp(treeName(t), t[0] - Math.floor(w / 2), t[1] - h + 1)
    }),
    // golfer on the tee with the ball
    stamp("mike_address", 33 - 15, 104 - 28),
    px(43, 104, "#ffffff"), px(43, 105, "#9aa0aa")),
)
