import { Game, W, H } from './game';
import { unlockAudio, pauseAudio } from './audio';
import { drawGolfer } from './sprites';
import { GOLFERS } from './golfers';
import { initOnline } from './scores';
import { artReady } from './art';

const canvas = document.getElementById('screen') as HTMLCanvasElement;
const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
ctx.imageSmoothingEnabled = false;

// The game starts once the pixel-art atlas has decoded (it is inlined, so this is near-instant).
let game: Game = null as unknown as Game;
(window as any).__sprites = { drawGolfer, GOLFERS };
document.addEventListener('visibilitychange', () => pauseAudio(document.hidden));
void initOnline();

// Installable / offline play when self-hosted (not inside claude.ai or from a local file).
if ('serviceWorker' in navigator && location.protocol.startsWith('http') && !(window as unknown as { claude?: unknown }).claude) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => { /* no service worker here */ }); });
}

function resize(): void {
  const wrap = canvas.parentElement!;
  const cs = getComputedStyle(wrap);
  const availW = wrap.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const availH = wrap.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  const s = Math.min(availW / W, availH / H);
  // Whole-number scaling on big screens keeps pixels perfectly even; phones use every pixel they have.
  const k = s >= 3 ? Math.floor(s) : Math.max(1, s);
  canvas.style.width = `${Math.floor(W * k)}px`;
  canvas.style.height = `${Math.floor(H * k)}px`;
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => setTimeout(resize, 200));
resize();

function toInternal(e: PointerEvent): [number, number] {
  const r = canvas.getBoundingClientRect();
  return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H];
}

canvas.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  unlockAudio();
  canvas.setPointerCapture(e.pointerId);
  game?.onPointerDown(...toInternal(e));
});
canvas.addEventListener('pointermove', (e) => { e.preventDefault(); game?.onPointerMove(...toInternal(e)); });
canvas.addEventListener('pointerup', (e) => { e.preventDefault(); game?.onPointerUp(...toInternal(e)); });
canvas.addEventListener('pointercancel', (e) => { game?.onPointerUp(...toInternal(e)); });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

window.addEventListener('keydown', (e) => {
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
  unlockAudio();
  if (!e.repeat) game?.onKeyDown(e.code);
});
window.addEventListener('keyup', (e) => game?.onKeyUp(e.code));

let last = performance.now();
void artReady.then(() => {
  game = new Game(ctx);
  (window as any).__game = game; // handy for debugging/testing
  last = performance.now();
  requestAnimationFrame(frame);
});
function frame(now: number): void {
  const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
  last = now;
  game.update(dt);
  game.render();
  requestAnimationFrame(frame);
}
