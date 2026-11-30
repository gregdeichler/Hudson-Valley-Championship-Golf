"""Headless playtest: loads the built game, plays shots with scripted taps, saves screenshots."""
import sys, json, time
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else '/tmp/shots')
OUT.mkdir(parents=True, exist_ok=True)

HELPER = """
window.autoSwing = (power, acc) => new Promise((res) => {
  const g = window.__game;
  g.onKeyDown('Space'); g.onKeyUp('Space');
  const tick = () => {
    const m = g.meter;
    if (g.state !== 'meter') return res(g.state);
    if (m.phase === 1 && m.pos >= power) { g.onKeyDown('Space'); g.onKeyUp('Space'); }
    else if (m.phase === 2 && m.pos <= acc) { g.onKeyDown('Space'); g.onKeyUp('Space'); }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
});
window.waitState = (states, timeout=30000) => new Promise((res) => {
  const t0 = performance.now();
  const tick = () => {
    const g = window.__game;
    if (states.includes(g.state) || performance.now() - t0 > timeout) return res(g.state);
    requestAnimationFrame(tick);
  };
  tick();
});
window.info = () => { const g = window.__game; return {state: g.state, hole: g.holeIdx, strokes: g.strokes, lie: g.lie, club: g.club.id,
  ball: [Math.round(g.ball.x), Math.round(g.ball.y)], pin: [g.pin.x, g.pin.y], dist: Math.round(Math.hypot(g.ball.x-g.pin.x, g.ball.y-g.pin.y)), scores: g.scores}; };
"""

errors = []
with sync_playwright() as p:
    b = p.chromium.launch()
    page = b.new_page(viewport={'width': 960, 'height': 540})
    page.on('console', lambda m: errors.append(f'console {m.type}: {m.text}') if m.type in ('error', 'warning') else None)
    page.on('pageerror', lambda e: errors.append(f'pageerror: {e}'))
    page.goto((ROOT / 'dist' / 'index.html').as_uri())
    page.wait_for_timeout(500)
    page.evaluate(HELPER)
    shot = lambda name: page.screenshot(path=str(OUT / f'{name}.png'))
    shot('00_help')
    page.evaluate("__game.overlay = null")
    page.wait_for_timeout(200)
    shot('01_title')
    golfer = int(sys.argv[2]) if len(sys.argv) > 2 else 0
    course = int(sys.argv[3]) if len(sys.argv) > 3 else 0
    page.evaluate(f"(() => {{ __game.golferIdx = {golfer}; __game.courseIdx = {course}; }})()")
    page.wait_for_timeout(200)
    shot('02_title_pick')
    page.keyboard.press('Space')
    page.wait_for_timeout(1200)
    shot('03_intro')
    for hole in range(18):
        for s in range(14):
            st = page.evaluate("waitState(['aim','holed','card'])")
            if st != 'aim':
                break
            page.wait_for_timeout(300)
            inf = page.evaluate('info()')
            if inf['club'] == 'PT':
                power = min(1.0, inf['dist'] / 30 * 1.05)
            elif inf['club'] == 'CH':
                power = page.evaluate('__game.chipGhost')
            else:
                full = page.evaluate('__game.fullCarry()')
                power = min(1.0, max(0.15, inf['dist'] / full * 0.97))
            page.evaluate(f'autoSwing({power}, 0)')
            if s == 0:
                page.wait_for_timeout(500)
                shot(f'h{hole+1}_s1')
            page.evaluate("waitState(['aim','holed','card'])")
            print(hole + 1, s + 1, inf['club'], inf['dist'], '->', page.evaluate('info()')['dist'], page.evaluate('info()')['state'])
        page.wait_for_timeout(1200)
        if page.evaluate('__game.state') == 'holed':
            shot(f'h{hole+1}_holed')
        if page.evaluate('__game.state') == 'card':
            break
        page.keyboard.press('Space')
        page.wait_for_timeout(600)
        if page.evaluate('__game.state') == 'card':
            break
    shot('99_end')
    print('final', page.evaluate('info()'))
    b.close()
print('ERRORS:', json.dumps(errors, indent=1))
