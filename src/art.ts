// Pixel art from the pxl sources in art/ (packed into atlas.ts by art/pack.py).
import { ATLAS_PNG, FRAMES } from './atlas';
import { CUSTOM_PORTRAITS } from './customize';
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

export type Pose = 'address' | 'takeaway' | 'half' | 'top' | 'downswing' | 'impact' | 'follow1' | 'follow2' | 'finish';
export const FRAME_W = 30, FRAME_H = 32, FEET_X = 15, FEET_Y = 28;
const FLOW_W = 56, FLOW_H = 48, FLOW_FEET_X = 28, FLOW_FEET_Y = 44;
const FLOW_SWING_IDX: Record<Pose, number> = {
  address: 0, takeaway: 1, half: 2, top: 3, downswing: 4, impact: 5, follow1: 6, follow2: 7, finish: 8,
};
const FLOW_PUTT_IDX: Record<Pose, number> = {
  address: 0, takeaway: 1, half: 1, top: 1, downswing: 2, impact: 2, follow1: 3, follow2: 4, finish: 4,
};
const LEGACY_POSE: Record<Pose, 'address' | 'half' | 'top' | 'impact' | 'finish'> = {
  address: 'address', takeaway: 'half', half: 'half', top: 'top', downswing: 'impact',
  impact: 'impact', follow1: 'finish', follow2: 'finish', finish: 'finish',
};
const BODY_AT = [7, 7];
/** Hands (grip) in body pixels; club-head end in frame pixels. */
const GRIP: Record<'address' | 'half' | 'top' | 'impact' | 'finish', [number, number]> = {
  address: [6, 14], half: [0, 12], top: [0, 4], impact: [8, 14], finish: [11, 2],
};
const CLUB: Record<'address' | 'half' | 'top' | 'impact' | 'finish', { tip: [number, number]; behind: boolean }> = {
  address: { tip: [26, 30], behind: false },
  half: { tip: [5, 4], behind: false },
  top: { tip: [28, 7], behind: true },
  impact: { tip: [26, 30], behind: false },
  finish: { tip: [2, 15], behind: true },
};
/** Where the club head rests at address, relative to the feet (for placing the golfer by the ball). */
export function clubReach(putter: boolean): [number, number] {
  if (has('flow_m_0')) return [1, 1];
  const grip = [BODY_AT[0] + 1 + GRIP.address[0], BODY_AT[1] + 1 + GRIP.address[1]];
  const k = putter ? 0.55 : 1;
  const tip = CLUB.address.tip;
  return [Math.round(grip[0] + (tip[0] - grip[0]) * k) - FEET_X, Math.round(grip[1] + (tip[1] - grip[1]) * k) - FEET_Y];
}

/** Atlas sprite name for a Tour or custom gallery bust portrait, if bundled. */
export function golferPortraitName(g: Golfer): string | null {
  if (g.custom) {
    const fallbackIdx = g.look.hairStyle === 'ponytail' || g.look.hairStyle === 'bun' || g.look.hairStyle === 'long' ? 1 : 0;
    const idx = typeof g.look.portrait === 'number' ? Math.max(0, Math.min(11, Math.round(g.look.portrait))) : fallbackIdx;
    const ck = `portrait_custom_${idx}`;
    return has(ck) ? ck : null;
  }
  const k = `portrait_${g.name.toLowerCase()}`;
  return has(k) ? k : null;
}

const golferCache = new Map<string, HTMLCanvasElement>();
const portraitCache = new Map<string, HTMLCanvasElement>();

function sampleRamp(r: RGB[], gv: number, minPos = 0.58): RGB {
  const pos = minPos + ((gv - 64) / 191) * (3 - minPos);
  const i0 = Math.min(2, pos | 0), f = pos - i0;
  const c0 = r[i0] ?? r[2], c1 = r[i0 + 1] ?? c0;
  return [
    Math.round(c0[0] + (c1[0] - c0[0]) * f),
    Math.round(c0[1] + (c1[1] - c0[1]) * f),
    Math.round(c0[2] + (c1[2] - c0[2]) * f),
  ];
}

function swapRamps(c: CanvasRenderingContext2D, fw: number, fh: number, L: Golfer['look'], hatFallback: string, useSkinRampForHat = false): void {
  const ramps: Record<number, RGB[]> = {
    1: skinRamp(L.skin),
    2: ramp(L.shirt),
    3: ramp(L.pants),
    4: ramp(L.hair),
    5: L.hat ? ramp(L.hat.color) : useSkinRampForHat ? skinRamp(hatFallback) : ramp(hatFallback),
  };
  const collar = L.collar ? hex(L.collar) : ramps[2][3];
  const img = c.getImageData(0, 0, fw, fh);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0 || d[i + 2] !== 0xa5 || d[i] < 0xf1 || d[i] > 0xf6) continue;
    const m = d[i] - 0xf0, gv = d[i + 1];
    let col: RGB;
    if (m === 6) {
      col = collar;
    } else if (gv >= 64) {
      col = sampleRamp(ramps[m], gv);
      const p = i / 4, x = p % fw, y = Math.floor(p / fw);
      if (m === 3 && L.plaid && (x + y) % 2 === 0) {
        col = [Math.round(col[0] * 0.82), Math.round(col[1] * 0.82), Math.round(col[2] * 0.82)];
      }
    } else {
      const step = gv >> 4;
      col = ramps[m][step] ?? ramps[m][2];
      const p = i / 4, x = p % fw, y = Math.floor(p / fw);
      if (m === 3 && L.plaid && step === 2 && (x + y) % 2 === 0) col = ramps[3][1];
    }
    d[i] = col[0]; d[i + 1] = col[1]; d[i + 2] = col[2];
  }
  c.putImageData(img, 0, 0);
}

/** Return a live-tinted offscreen canvas when a custom portrait's skin, shirt, or hat diverges from its base look. */
function customPortraitCanvas(idx: number, L: Golfer['look']): HTMLCanvasElement | null {
  const def = CUSTOM_PORTRAITS[idx];
  if (!def || !pixels) return null;
  const hatCol = L.hat?.color ?? def.hatColor;
  const tintSkin = L.skin.toLowerCase() !== def.skin.toLowerCase();
  const tintShirt = L.shirt.toLowerCase() !== def.shirt.toLowerCase();
  const tintHat = hatCol.toLowerCase() !== def.hatColor.toLowerCase();
  if (!tintSkin && !tintShirt && !tintHat) return null;

  const pk = `portrait_custom_${idx}`, mf = FRAMES[pk ? `pmask_${idx}` : ''], pf = FRAMES[pk];
  if (!mf || !pf) return null;
  const key = `${idx}|${tintSkin ? L.skin : ''}|${tintShirt ? L.shirt : ''}|${tintHat ? hatCol : ''}`;
  const hit = portraitCache.get(key);
  if (hit) return hit;

  const [fw, fh] = [pf[2], pf[3]];
  const cv = document.createElement('canvas');
  cv.width = fw; cv.height = fh;
  const c = cv.getContext('2d', { willReadFrequently: true })!;
  c.drawImage(atlas, pf[0], pf[1], fw, fh, 0, 0, fw, fh);
  const img = c.getImageData(0, 0, fw, fh);
  const d = img.data;
  const rSkin = tintSkin ? skinRamp(L.skin) : null;
  const rShirt = tintShirt ? ramp(L.shirt) : null;
  const rHat = tintHat ? ramp(hatCol) : null;
  for (let y = 0; y < fh && y < mf[3]; y++) {
    for (let x = 0; x < fw && x < mf[2]; x++) {
      const mi = ((mf[1] + y) * atlasW + (mf[0] + x)) * 4;
      const ma = pixels[mi + 3];
      if (ma === 0 || pixels[mi + 2] !== 0xa5) continue;
      const mr = pixels[mi];
      if (mr < 0xf1 || mr > 0xf5) continue;
      const m = mr - 0xf0;
      const r = m === 1 ? rSkin : m === 2 ? rShirt : m === 5 ? rHat : null;
      if (!r) continue;
      const col = sampleRamp(r, pixels[mi + 1], 0.28);
      const di = (y * fw + x) * 4;
      d[di] = col[0]; d[di + 1] = col[1]; d[di + 2] = col[2];
    }
  }
  c.putImageData(img, 0, 0);
  if (portraitCache.size > 120) portraitCache.clear();
  portraitCache.set(key, cv);
  return cv;
}

/** Draw a Tour or custom gallery bust portrait fitted and bottom-aligned inside (x, y, w, h). */
export function drawGolferPortrait(ctx: CanvasRenderingContext2D, g: Golfer, x: number, y: number, w: number, h: number): boolean {
  const pk = golferPortraitName(g);
  if (!pk) return false;
  const [pw, ph] = frameSize(pk);
  const sc = Math.min(w / pw, h / ph, 1.5);
  const dw = Math.round(pw * sc), dh = Math.round(ph * sc);
  const prev = ctx.imageSmoothingEnabled;
  ctx.imageSmoothingEnabled = false;
  const dx = Math.round(x + (w - dw) / 2), dy = Math.round(y + h - dh);
  const tinted = g.custom && pk.startsWith('portrait_custom_')
    ? customPortraitCanvas(parseInt(pk.slice('portrait_custom_'.length), 10), g.look)
    : null;
  if (tinted) {
    ctx.drawImage(tinted, 0, 0, tinted.width, tinted.height, dx, dy, dw, dh);
  } else {
    const f = FRAMES[pk];
    if (f) ctx.drawImage(atlas, f[0], f[1], f[2], f[3], dx, dy, dw, dh);
  }
  ctx.imageSmoothingEnabled = prev;
  return true;
}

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
  const isFem = L.hairStyle === 'ponytail' || L.hairStyle === 'bun' || L.hairStyle === 'long';
  const flowName = putter
    ? (isFem && has(`flow_fp_${FLOW_PUTT_IDX[pose]}`) ? `flow_fp_${FLOW_PUTT_IDX[pose]}` : `flow_p_${FLOW_PUTT_IDX[pose]}`)
    : `flow_${isFem ? 'f' : 'm'}_${FLOW_SWING_IDX[pose]}`;
  const useFlow = has(flowName);
  const fw = useFlow ? FLOW_W : FRAME_W;
  const fh = useFlow ? FLOW_H : FRAME_H;
  cv = document.createElement('canvas');
  cv.width = fw; cv.height = fh;
  const c = cv.getContext('2d')!;
  if (useFlow) {
    drawSpr(c, flowName, 0, 0);
  } else {
    const lp = LEGACY_POSE[pose];
    const hat = L.hat?.style ?? 'none';
    const head = `head_${L.hairStyle}_${L.facial}_${hat}_${lp === 'finish' ? 't' : 'f'}`;
    const body = `body_${L.build}_${lp}`;
    const C = CLUB[lp];
    const gp = GRIP[lp];
    const grip: [number, number] = [BODY_AT[0] + 1 + gp[0], BODY_AT[1] + 1 + gp[1]];
    let tip = C.tip;
    if (putter) tip = [grip[0] + Math.round((tip[0] - grip[0]) * 0.55), grip[1] + Math.round((tip[1] - grip[1]) * 0.55)];
    const club = () => { line(c, grip[0], grip[1], tip[0], tip[1], '#c2c3c7'); c.fillStyle = putter ? '#8b9bb4' : '#eef0f6'; c.fillRect(tip[0], tip[1], 1, 1); };
    if (C.behind) club();
    drawSpr(c, body, BODY_AT[0], BODY_AT[1]);
    drawSpr(c, head, BODY_AT[0], BODY_AT[1] - 2);
    if (lp === 'top') {
      const f = FRAMES[body];
      if (f) c.drawImage(atlas, f[0], f[1], f[2], 8, BODY_AT[0], BODY_AT[1], f[2], 8);
    }
    if (!C.behind) club();
  }

  const hatFallback = useFlow ? (L.hairStyle === 'bald' ? L.skin : L.hair) : L.shirt;
  swapRamps(c, fw, fh, L, hatFallback, useFlow && !L.hat && L.hairStyle === 'bald');
  if (golferCache.size > 400) golferCache.clear();
  golferCache.set(key, cv);
  return cv;
}

/** Draw a golfer with the feet's bottom-center at (x, y). Lefties are mirrored. */
export function drawGolferArt(ctx: CanvasRenderingContext2D, g: Golfer, x: number, y: number, pose: Pose, scale: number, shadow: boolean, putter: boolean): void {
  const cv = golferFrame(g, pose, putter);
  const s = Math.max(1, Math.round(scale));
  const fx = cv.width === FLOW_W ? FLOW_FEET_X : FEET_X;
  const fy = cv.width === FLOW_W ? FLOW_FEET_Y : FEET_Y;
  const bx = cv.width === FLOW_W ? (g.look.build === 'slim' ? 0.88 : g.look.build === 'stocky' ? 1.15 : 1) : 1;
  const dw = Math.round(cv.width * s * bx);
  const dfx = Math.round(fx * s * bx);
  if (shadow) { ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.fillRect(Math.round(x) - Math.round(5 * s * bx), Math.round(y) + s, Math.round(11 * s * bx), s); }
  const top = Math.round(y) - (fy + 1) * s;
  const prev = ctx.imageSmoothingEnabled;
  ctx.imageSmoothingEnabled = false;
  if (!g.lefty) {
    ctx.drawImage(cv, Math.round(x) - dfx, top, dw, cv.height * s);
    ctx.imageSmoothingEnabled = prev;
    return;
  }
  ctx.save();
  ctx.translate(Math.round(x) + dfx + s, top);
  ctx.scale(-1, 1);
  ctx.drawImage(cv, 0, 0, dw, cv.height * s);
  ctx.restore();
  ctx.imageSmoothingEnabled = prev;
}
