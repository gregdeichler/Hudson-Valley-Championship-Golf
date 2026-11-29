// Pixel art from the pxl sources in art/ (packed into atlas.ts by art/pack.py).
import { ATLAS_PNG, FRAMES } from './atlas';
import type { Golfer } from './golfers';

export const atlas = new Image();
let pixels: Uint8ClampedArray | null = null;
let atlasW = 0;

export const artReady: Promise<void> = new Promise((resolve) => {
  atlas.onload = () => {
    const cv = document.createElement('canvas');
    cv.width = atlas.width; cv.height = atlas.height;
    const c = cv.getContext('2d')!;
    c.drawImage(atlas, 0, 0);
    pixels = c.getImageData(0, 0, cv.width, cv.height).data;
    atlasW = cv.width;
    resolve();
  };
  atlas.onerror = () => resolve();
  atlas.src = ATLAS_PNG;
});

export function has(name: string): boolean { return name in FRAMES; }
export function frameSize(name: string): [number, number] { const f = FRAMES[name]; return f ? [f[2], f[3]] : [0, 0]; }

/** Draw a sprite with its top-left at (x, y). */
export function drawSpr(ctx: CanvasRenderingContext2D, name: string, x: number, y: number, flip = false, scale = 1): void {
  const f = FRAMES[name];
  if (!f) return;
  const [sx, sy, w, h] = f;
  if (!flip) { ctx.drawImage(atlas, sx, sy, w, h, Math.round(x), Math.round(y), w * scale, h * scale); return; }
  ctx.save();
  ctx.translate(Math.round(x) + w * scale, Math.round(y));
  ctx.scale(-1, 1);
  ctx.drawImage(atlas, sx, sy, w, h, 0, 0, w * scale, h * scale);
  ctx.restore();
}

/** Pixel of a 16x16 ground tile, wrapping (for terrain rendering). */
export function tileRGB(name: string, x: number, y: number): [number, number, number] {
  const f = FRAMES[name];
  if (!f || !pixels) return [255, 0, 255];
  const tx = f[0] + (((x % f[2]) + f[2]) % f[2]), ty = f[1] + (((y % f[3]) + f[3]) % f[3]);
  const i = (ty * atlasW + tx) * 4;
  return [pixels[i], pixels[i + 1], pixels[i + 2]];
}

const tileCanvases = new Map<string, HTMLCanvasElement>();
/** A small canvas holding one sprite, for createPattern(). */
export function spriteCanvas(name: string): HTMLCanvasElement {
  let cv = tileCanvases.get(name);
  if (cv) return cv;
  cv = document.createElement('canvas');
  const [w, h] = frameSize(name);
  cv.width = Math.max(1, w); cv.height = Math.max(1, h);
  drawSpr(cv.getContext('2d')!, name, 0, 0);
  tileCanvases.set(name, cv);
  return cv;
}

// ---------------------------------------------------------------- color ramps

type RGB = [number, number, number];
function hex(h: string): RGB {
  const n = parseInt(h.replace('#', '').padEnd(6, '0').slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function rgbToHls([r, g, b]: RGB): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  if (mx === mn) return [0, l, 0];
  const d = mx - mn;
  const s = l <= 0.5 ? d / (mx + mn) : d / (2 - mx - mn);
  let h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, l, s];
}
function hlsToRgb(h: number, l: number, s: number): RGB {
  h = ((h % 360) + 360) % 360 / 360; l = Math.max(0, Math.min(1, l)); s = Math.max(0, Math.min(1, s));
  if (s === 0) { const v = Math.round(l * 255); return [v, v, v]; }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (t: number) => {
    t = (t + 1) % 1;
    const v = t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p;
    return Math.round(v * 255);
  };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)];
}
function toward(h: number, target: number, amt: number): number {
  const d = ((target - h + 540) % 360) - 180;
  return h + Math.sign(d) * Math.min(Math.abs(d), amt);
}
/** Hue-shifted 4-step ramp: outline-dark, shadow, base, light (cool shadows, warm lights). */
function ramp(base: string): RGB[] {
  const [h, l, s] = rgbToHls(hex(base));
  return [hlsToRgb(toward(h, 250, 18), l * 0.42, s * 1.1), hlsToRgb(toward(h, 250, 9), l * 0.72, s * 1.05), hex(base), hlsToRgb(toward(h, 60, 8), l + (1 - l) * 0.3, s * 0.9)];
}
/** Skin shades toward warm brown instead of blue, so outlines don't look sunburned. */
function skinRamp(base: string): RGB[] {
  const [h, l, s] = rgbToHls(hex(base));
  return [hlsToRgb(toward(h, 10, 6), l * 0.45, s * 0.55), hlsToRgb(toward(h, 10, 4), l * 0.8, s * 0.95), hex(base), hlsToRgb(h, l + (1 - l) * 0.35, s * 0.85)];
}

// ---------------------------------------------------------------- golfers

export type Pose = 'address' | 'half' | 'top' | 'impact' | 'finish';
export const FRAME_W = 30, FRAME_H = 32, FEET_X = 15, FEET_Y = 28;
const BODY_AT = [7, 7];
/** Hands (grip) in body pixels; club-head end in frame pixels. */
const GRIP: Record<Pose, [number, number]> = { address: [6, 14], half: [0, 12], top: [0, 4], impact: [8, 14], finish: [11, 2] };
const CLUB: Record<Pose, { tip: [number, number]; behind: boolean }> = {
  address: { tip: [26, 30], behind: false },
  half: { tip: [5, 4], behind: false },
  top: { tip: [28, 7], behind: true },
  impact: { tip: [26, 30], behind: false },
  finish: { tip: [2, 15], behind: true },
};
/** Where the club head rests at address, relative to the feet (for placing the golfer by the ball). */
export function clubReach(putter: boolean): [number, number] {
  const grip = [BODY_AT[0] + 1 + GRIP.address[0], BODY_AT[1] + 1 + GRIP.address[1]];
  const k = putter ? 0.55 : 1;
  const tip = CLUB.address.tip;
  return [Math.round(grip[0] + (tip[0] - grip[0]) * k) - FEET_X, Math.round(grip[1] + (tip[1] - grip[1]) * k) - FEET_Y];
}

const golferCache = new Map<string, HTMLCanvasElement>();

function line(c: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, col: string): void {
  const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
  c.fillStyle = col;
  for (let i = 0; i <= n; i++) c.fillRect(Math.round(x0 + ((x1 - x0) * i) / n), Math.round(y0 + ((y1 - y0) * i) / n), 1, 1);
}

/** The golfer's frame for a pose, recolored to their look (cached). */
export function golferFrame(g: Golfer, pose: Pose, putter = false): HTMLCanvasElement {
  const L = g.look;
  const key = JSON.stringify(L) + pose + (putter ? 'p' : '');
  let cv = golferCache.get(key);
  if (cv) return cv;
  cv = document.createElement('canvas');
  cv.width = FRAME_W; cv.height = FRAME_H;
  const c = cv.getContext('2d')!;
  const hat = L.hat?.style ?? 'none';
  const head = `head_${L.hairStyle}_${L.facial}_${hat}_${pose === 'finish' ? 't' : 'f'}`;
  const body = `body_${L.build}_${pose}`;
  const C = CLUB[pose];
  const gp = GRIP[pose];
  const grip: [number, number] = [BODY_AT[0] + 1 + gp[0], BODY_AT[1] + 1 + gp[1]];
  let tip = C.tip;
  if (putter) tip = [grip[0] + Math.round((tip[0] - grip[0]) * 0.55), grip[1] + Math.round((tip[1] - grip[1]) * 0.55)];
  const club = () => { line(c, grip[0], grip[1], tip[0], tip[1], '#c2c3c7'); c.fillStyle = putter ? '#8b9bb4' : '#eef0f6'; c.fillRect(tip[0], tip[1], 1, 1); };
  if (C.behind) club();
  drawSpr(c, body, BODY_AT[0], BODY_AT[1]);
  drawSpr(c, head, BODY_AT[0], BODY_AT[1] - 2);
  if (pose === 'top') {
    const f = FRAMES[body];
    if (f) c.drawImage(atlas, f[0], f[1], f[2], 8, BODY_AT[0], BODY_AT[1], f[2], 8);
  }
  if (!C.behind) club();

  // Swap placeholder colors (#F{material}{step*16}A5) for this golfer's ramps.
  const ramps: Record<number, RGB[]> = {
    1: skinRamp(L.skin), 2: ramp(L.shirt), 3: ramp(L.pants), 4: ramp(L.hair), 5: ramp(L.hat?.color ?? L.shirt),
  };
  const collar = L.collar ? hex(L.collar) : ramps[2][3];
  const img = c.getImageData(0, 0, FRAME_W, FRAME_H);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0 || d[i + 2] !== 0xa5 || d[i] < 0xf1 || d[i] > 0xf6) continue;
    const m = d[i] - 0xf0, step = d[i + 1] >> 4;
    let col: RGB = m === 6 ? collar : ramps[m][step] ?? ramps[m][2];
    const p = i / 4, x = p % FRAME_W, y = Math.floor(p / FRAME_W);
    if (m === 3 && L.plaid && step === 2 && (x + y) % 2 === 0) col = ramps[3][1];
    d[i] = col[0]; d[i + 1] = col[1]; d[i + 2] = col[2];
  }
  c.putImageData(img, 0, 0);
  if (golferCache.size > 400) golferCache.clear();
  golferCache.set(key, cv);
  return cv;
}

/** Draw a golfer with the feet's bottom-center at (x, y). Lefties are mirrored. */
export function drawGolferArt(ctx: CanvasRenderingContext2D, g: Golfer, x: number, y: number, pose: Pose, scale: number, shadow: boolean, putter: boolean): void {
  const cv = golferFrame(g, pose, putter);
  const s = Math.max(1, Math.round(scale));
  if (shadow) { ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.fillRect(Math.round(x) - 5 * s, Math.round(y) + s, 11 * s, s); }
  const top = Math.round(y) - (FEET_Y + 1) * s;
  if (!g.lefty) { ctx.drawImage(cv, Math.round(x) - FEET_X * s, top, FRAME_W * s, FRAME_H * s); return; }
  ctx.save();
  ctx.translate(Math.round(x) + (FEET_X + 1) * s, top);
  ctx.scale(-1, 1);
  ctx.drawImage(cv, 0, 0, FRAME_W * s, FRAME_H * s);
  ctx.restore();
}
