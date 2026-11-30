// HV Championship Golf: title logo and app icon (pxl).
pal({ k: "#1b1630", R: "#7a1020", r: "#c8102e", o: "#ff8a3a", y: "#ffd23a", Y: "#fff3a0",
      w: "#f4f4f4", W: "#c8ccd8", D: "#8a90a0", g: "#3f8a44", G: "#62ad58", h: "#2c6a34", f: "#e4383c", F: "#a82428", p: "#e8e8f0" })
ramps("kRroyY", "DWw", "hgG")

// "GOLF" in chunky letters; the O is a golf ball.
sprite("logo_golf", { w: 72, h: 26, outline: "k" },
  layer("shadow", { x: 2, y: 2 }, text(0, 0, "G", "R", { scale: 4 }), text(36, 0, "LF", "R", { scale: 4, gap: 1 }), circ(27, 9, 9, "R")),
  text(0, 0, "G", "y", { scale: 4 }), text(36, 0, "LF", "y", { scale: 4, gap: 1 }),
  // face shading: light top band, warm lower band, dark bottom
  recolor({ y: "Y" }, [0, 0, 72, 4]), recolor({ y: "o" }, [0, 13, 72, 4]), recolor({ y: "r" }, [0, 17, 72, 4]),
  // the ball
  circ(26, 9, 9, "w"), (c) => {
    for (let y = -9; y <= 9; y++) for (let x = -9; x <= 9; x++) {
      const d = Math.hypot(x, y); if (d > 9.4) continue
      if (x + y > 6 && d > 4) c.px(26 + x, 9 + y, "W")
      if (x + y > 11 && d > 7) c.px(26 + x, 9 + y, "D")
    }
    for (const [x, y] of [[-3, -4], [1, -5], [4, -2], [-5, 0], [-1, -1], [3, 2], [-3, 4], [1, 5], [5, 4], [-6, -3]]) c.px(26 + x, 9 + y, c.is(26 + x, 9 + y, "w") ? "W" : "D")
    c.px(22, 4, "w"); c.px(23, 3, "w")
  })

// App icon: pin flag and ball on a green.
sprite("icon", { w: 32, h: 32 },
  rect(0, 0, 32, 32, "h"), circ(16, 17, 14, "g"), ellipse(16, 23, 11, 5, "G"),
  ellipse(17, 24, 2, 1, "k"),
  vline(17, 5, 19, "p"), poly([18, 5, 28, 8, 18, 12], "f"), poly([18, 10, 28, 8, 18, 12], "F"),
  circ(10, 24, 2, "w"), px(11, 25, "W"), px(10, 26, "W"), px(12, 24, "W"))
