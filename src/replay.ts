// Deterministic 2x pixel-art Shot Replay GIF recorder & encoder using gifenc.
import { GIFEncoder, quantize, applyPalette } from 'gifenc';
import { drawText, textWidth } from './font';

export interface ReplayCam {
  x: number;
  y: number;
  z: number;
}

export interface TracerPoint {
  x: number;
  y: number;
  z: number;
  air: boolean;
}

export interface ShotTelemetry {
  apexFt: number;
  carryYds: number;
  totalYds: number;
  gold: boolean;
  isPutt: boolean;
}

export interface ReplayClip {
  w: number;
  h: number;
  fps: number;
  frames: Uint8ClampedArray[];
  label: string;
  priority: number;
  telemetry?: ShotTelemetry;
}

const MAX_FRAMES = 75; // ~5 seconds at 15 fps (circular buffer keeps the exciting finish)
const CAPTURE_FPS = 15;
const CAPTURE_STEP = 1 / CAPTURE_FPS;
const LIFT = 0.55;

export class ReplayRecorder {
  private active = false;
  private accum = 0;
  private frames: Uint8ClampedArray[] = [];
  private frameCams: ReplayCam[] = [];
  private framePtCounts: number[] = [];
  private shotPts: TracerPoint[] = [];
  private preRoll: Uint8ClampedArray[] = [];
  private preRollCams: ReplayCam[] = [];
  lastClip: ReplayClip | null = null;
  bestClip: ReplayClip | null = null;

  resetRound(): void {
    this.active = false;
    this.frames = [];
    this.frameCams = [];
    this.framePtCounts = [];
    this.shotPts = [];
    this.preRoll = [];
    this.preRollCams = [];
    this.lastClip = null;
    this.bestClip = null;
  }

  /** Keep a tiny ~0.35s pre-roll while aiming/swinging so the backswing is included in the replay. */
  tickPreRoll(dt: number, ctx: CanvasRenderingContext2D, w: number, h: number, cam?: ReplayCam): void {
    if (this.active) return;
    this.accum += dt;
    if (this.accum < CAPTURE_STEP) return;
    this.accum %= CAPTURE_STEP;
    const snap = new Uint8ClampedArray(ctx.getImageData(0, 0, w, h).data);
    this.preRoll.push(snap);
    this.preRollCams.push(cam ? { ...cam } : { x: w / 2, y: h / 2, z: 1 });
    if (this.preRoll.length > 5) {
      this.preRoll.shift();
      this.preRollCams.shift();
    }
  }

  /** Begin recording a shot right at impact. */
  startShot(ctx: CanvasRenderingContext2D, w: number, h: number, cam?: ReplayCam, startPt?: TracerPoint): void {
    this.active = true;
    this.accum = 0;
    this.shotPts = startPt ? [{ ...startPt }] : [];
    const preCount = this.preRoll.length;
    this.frames = [...this.preRoll, new Uint8ClampedArray(ctx.getImageData(0, 0, w, h).data)];
    this.frameCams = [...this.preRollCams, cam ? { ...cam } : { x: w / 2, y: h / 2, z: 1 }];
    this.framePtCounts = [...new Array(preCount).fill(0), this.shotPts.length];
    this.preRoll = [];
    this.preRollCams = [];
  }

  /** Record a live flight sample for the broadcast shot tracer (called at frame rate). */
  recordPoint(pt: TracerPoint): void {
    if (!this.active) return;
    const last = this.shotPts[this.shotPts.length - 1];
    if (!last || Math.hypot(pt.x - last.x, pt.y - last.y, pt.z - last.z) >= 0.45) {
      this.shotPts.push({ ...pt });
    }
  }

  /** Capture a frame during ball flight, bounce, roll, and sink/celebration. */
  tick(dt: number, ctx: CanvasRenderingContext2D, w: number, h: number, cam?: ReplayCam): void {
    if (!this.active) return;
    this.accum += dt;
    if (this.accum < CAPTURE_STEP) return;
    this.accum %= CAPTURE_STEP;
    this.frames.push(new Uint8ClampedArray(ctx.getImageData(0, 0, w, h).data));
    this.frameCams.push(cam ? { ...cam } : { x: w / 2, y: h / 2, z: 1 });
    this.framePtCounts.push(this.shotPts.length);
    if (this.frames.length > MAX_FRAMES) {
      this.frames.shift();
      this.frameCams.shift();
      this.framePtCounts.shift();
    }
  }

  /** Finalize the current shot clip, composite the broadcast tracer, and promote to highlight if notable. */
  finishShot(w: number, h: number, label: string, priority: number, telemetry?: ShotTelemetry): void {
    if (!this.active || this.frames.length < 4) {
      this.active = false;
      this.shotPts = [];
      return;
    }
    this.active = false;
    if (telemetry && this.shotPts.length >= 2) {
      this.compositeBroadcastTracer(w, h, telemetry);
    }
    const clip: ReplayClip = { w, h, fps: CAPTURE_FPS, frames: this.frames, label, priority, telemetry };
    this.frames = [];
    this.frameCams = [];
    this.framePtCounts = [];
    this.shotPts = [];
    this.lastClip = clip;
    if (!this.bestClip || priority >= this.bestClip.priority) {
      this.bestClip = clip;
    }
  }

  /** Composite TV-style shot tracer arc + bottom-left telemetry pill onto captured replay frames. */
  private compositeBroadcastTracer(w: number, h: number, tel: ShotTelemetry): void {
    if (typeof document === 'undefined') return;
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    const img = ctx.createImageData(w, h);
    const arcColor = tel.gold ? '#ffec27' : '#6ce5ff';
    const pillText = tel.isPutt
      ? `PUTT - ${Math.max(1, Math.round(tel.totalYds * 3))}FT`
      : `APEX ${tel.apexFt}FT - CARRY ${tel.carryYds}Y`;
    const pillW = textWidth(pillText) + 10;

    for (let fi = 0; fi < this.frames.length; fi++) {
      img.data.set(this.frames[fi]);
      ctx.putImageData(img, 0, 0);

      const cam = this.frameCams[fi];
      const count = this.framePtCounts[fi];
      if (count >= 2) {
        // Project world-space tracer points into this frame's camera
        let prevX = 0;
        let prevY = 0;
        let hasPrev = false;
        for (let i = 0; i < count; i++) {
          const p = this.shotPts[i];
          const sx = Math.round((p.x - cam.x) * cam.z + w / 2);
          const sy = Math.round((p.y - cam.y) * cam.z + h / 2 - p.z * LIFT * cam.z);
          if (hasPrev) {
            drawPixelLine(ctx, prevX, prevY + 1, sx, sy + 1, 'rgba(11,16,32,0.55)');
            drawPixelLine(ctx, prevX, prevY, sx, sy, p.air ? arcColor : '#9cf27a');
          }
          prevX = sx;
          prevY = sy;
          hasPrev = true;
        }
      }

      // Broadcast telemetry pill (bottom-left)
      const px = 4;
      const py = h - 14;
      ctx.fillStyle = '#0b1020';
      ctx.fillRect(px - 1, py - 1, pillW + 2, 11);
      ctx.fillStyle = 'rgba(20,33,61,0.92)';
      ctx.fillRect(px, py, pillW, 9);
      ctx.fillStyle = tel.gold ? '#ffec27' : '#29adff';
      ctx.fillRect(px, py, 2, 9);
      drawText(ctx, pillText, px + 5, py + 2, '#fff1e8');

      this.frames[fi] = new Uint8ClampedArray(ctx.getImageData(0, 0, w, h).data);
    }
  }

  cancel(): void {
    this.active = false;
    this.frames = [];
    this.frameCams = [];
    this.framePtCounts = [];
    this.shotPts = [];
  }
}

function drawPixelLine(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, color: string): void {
  ctx.fillStyle = color;
  let ax = Math.round(x0);
  let ay = Math.round(y0);
  const bx = Math.round(x1);
  const by = Math.round(y1);
  const dx = Math.abs(bx - ax);
  const dy = -Math.abs(by - ay);
  const sx = ax < bx ? 1 : -1;
  const sy = ay < by ? 1 : -1;
  let err = dx + dy;
  for (let i = 0; i < 400; i++) {
    ctx.fillRect(ax, ay, 1, 1);
    if (ax === bx && ay === by) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; ax += sx; }
    if (e2 <= dx) { err += dx; ay += sy; }
  }
}

/** Upscale RGBA buffer 2x nearest-neighbor so messaging apps keep crisp 16-bit pixels. */
function scale2x(src: Uint8ClampedArray, w: number, h: number, dst: Uint8ClampedArray): void {
  const dw = w * 2;
  for (let y = 0; y < h; y++) {
    const sy = y * w;
    const dy0 = (y * 2) * dw;
    const dy1 = dy0 + dw;
    for (let x = 0; x < w; x++) {
      const si = (sy + x) * 4;
      const r = src[si], g = src[si + 1], b = src[si + 2];
      const o0 = (dy0 + x * 2) * 4;
      const o1 = (dy1 + x * 2) * 4;
      dst[o0] = r; dst[o0 + 1] = g; dst[o0 + 2] = b; dst[o0 + 3] = 255;
      dst[o0 + 4] = r; dst[o0 + 5] = g; dst[o0 + 6] = b; dst[o0 + 7] = 255;
      dst[o1] = r; dst[o1 + 1] = g; dst[o1 + 2] = b; dst[o1 + 3] = 255;
      dst[o1 + 4] = r; dst[o1 + 5] = g; dst[o1 + 6] = b; dst[o1 + 7] = 255;
    }
  }
}

/** Encode a captured ReplayClip to an animated 2x (640x360) GIF with a shared 256-color palette. */
export function encodeReplayGif(clip: ReplayClip): Blob {
  const { w, h, fps, frames } = clip;
  const dw = w * 2, dh = h * 2;
  const gif = GIFEncoder();
  const delay = Math.round(1000 / fps);

  // Build one shared 256-color palette from first, middle, and last frames (fast + zero flicker).
  const sampleIdx = [...new Set([0, Math.floor(frames.length / 3), Math.floor((frames.length * 2) / 3), frames.length - 1])];
  const sample = new Uint8ClampedArray(sampleIdx.length * w * h * 4);
  sampleIdx.forEach((fi, k) => sample.set(frames[fi], k * w * h * 4));
  const palette = quantize(sample, 256, { format: 'rgb565' });

  const buf2x = new Uint8ClampedArray(dw * dh * 4);
  for (let i = 0; i < frames.length; i++) {
    scale2x(frames[i], w, h, buf2x);
    const index = applyPalette(buf2x, palette, 'rgb565');
    const isFirst = i === 0;
    const isLast = i === frames.length - 1;
    gif.writeFrame(index, dw, dh, {
      palette: isFirst ? palette : undefined,
      delay: isLast ? 1100 : delay,
      repeat: isFirst ? 0 : undefined,
    });
  }

  gif.finish();
  const bytes = gif.bytes();
  return new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], { type: 'image/gif' });
}
