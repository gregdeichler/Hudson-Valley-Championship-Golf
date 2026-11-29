"""Stress test: plays many rounds of sloppy, random golf at high speed inside the page
(random aim, clubs, spin, power and timing, plus drops) and reports errors or stuck states."""
import sys, json
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
ROUNDS = int(sys.argv[1]) if len(sys.argv) > 1 else 6

DRIVER = r"""
(rounds) => {
  const g = window.__game;
  g.overlay = null;
  const R = Math.random;
  const report = { rounds: 0, shots: 0, drops: 0, water: 0, stuck: [], maxStrokes: 0, scores: [], states: {} };
  let target = null, last = '', lastChange = 0, t = 0;
  const startRound = () => {
    g.golferIdx = Math.floor(R() * g.roster.length);
    g.courseIdx = Math.floor(R() * 21);
    g.pro = R() < 0.5;
    const r = R();
    if (r < 0.25) g.startMini(['ctp', 'drive', 'putt'][Math.floor(R() * 3)]);
    else if (r < 0.45) g.startDaily(); else { g.daily = false; g.startRound(); }
  };
  startRound();
  for (let i = 0; i < 4000000 && report.rounds < rounds; i++) {
    g.update(0.05); t += 0.05;
    const key = g.state + ':' + g.holeIdx + ':' + g.strokes;
    if (key !== last) { last = key; lastChange = t; }
    if (t - lastChange > 90 && !report.stuck.includes(key)) report.stuck.push(key);
    report.states[g.state] = (report.states[g.state] || 0) + 1;
    switch (g.state) {
      case 'intro': if (g.stateT > 0.3) g.onPointerDown(160, 90); break;
      case 'aim': {
        if (g.blocked && R() < 0.8) { g.onKeyDown('KeyD'); g.onKeyUp('KeyD'); report.drops++; break; }
        if (R() < 0.3) { g.aim += (R() - 0.5) * 0.6; }
        if (R() < 0.15) g.onKeyDown(R() < 0.5 ? 'ArrowUp' : 'ArrowDown');
        if (R() < 0.2) g.onKeyDown('KeyS');
        const d = Math.hypot(g.ball.x - g.pin.x, g.ball.y - g.pin.y);
        let pw;
        if (g.club.putter) pw = Math.min(1, d / 30) * (0.85 + R() * 0.3);
        else if (g.club.chip) pw = g.chipGhost * (0.8 + R() * 0.4);
        else pw = Math.min(1, d / g.fullCarry()) * (0.8 + R() * 0.3);
        target = { p: Math.max(0.03, Math.min(1, pw)), a: (R() - 0.5) * 0.24 };
        g.onKeyDown('Space'); report.shots++;
        break;
      }
      case 'meter': {
        const m = g.meter;
        if (m.phase === 1 && m.pos >= target.p) g.onKeyDown('Space');
        else if (m.phase === 2 && m.pos <= target.a) g.onKeyDown('Space');
        break;
      }
      case 'holed': if (g.stateT > 1.2) g.onPointerDown(160, 90); break;
      case 'card': {
        report.rounds++;
        report.scores.push(g.mini ? [g.mini, g.miniScore] : g.scores.slice());
        report.maxStrokes = Math.max(report.maxStrokes, ...g.scores.map((v) => v || 0));
        startRound();
        break;
      }
    }
  }
  return report;
}
"""

errors = []
with sync_playwright() as p:
    b = p.chromium.launch()
    page = b.new_page(viewport={'width': 960, 'height': 540})
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    page.goto((ROOT / 'dist' / 'index.html').as_uri())
    page.wait_for_timeout(500)
    rep = page.evaluate(DRIVER, ROUNDS)
    b.close()
print(json.dumps({k: v for k, v in rep.items() if k != 'states'}, indent=None))
print('ERRORS:', errors[:10])
