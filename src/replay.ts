// Deterministic 2x pixel-art Shot Replay GIF recorder & encoder using gifenc.
import { GIFEncoder, quantize, applyPalette } from 'gifenc';

export interface ReplayClip {
  w: number;
  h: number;
  fps: number;
  frames: Uint8ClampedArray[];
  label: string;
  priority: number;
}

const MAX_FRAMES = 75; // ~5 seconds at 15 fps (circular buffer keeps the exciting finish)
const CAPTURE_FPS = 15;
const CAPTURE_STEP = 1 / CAPTURE_FPS;

export class ReplayRecorder {
  private active = false;
  private accum = 0;
  private frames: Uint8ClampedArray[] = [];
  private preRoll: Uint8ClampedArray[] = [];
  lastClip: ReplayClip | null = null;
  bestClip: ReplayClip | null = null;

  resetRound(): void {
    this.active = false;
    this.frames = [];
    this.preRoll = [];
    this.lastClip = null;
    this.bestClip = null;
  }

  /** Keep a tiny ~0.35s pre-roll while aiming/swinging so the backswing is included in the replay. */
  tickPreRoll(dt: number, ctx: CanvasRenderingContext2D, w: number, h: number): void {
    if (this.active) return;
    this.accum += dt;
    if (this.accum < CAPTURE_STEP) return;
    this.accum %= CAPTURE_STEP;
    const snap = new Uint8ClampedArray(ctx.getImageData(0, 0, w, h).data);
    this.preRoll.push(snap);
    if (this.preRoll.length > 5) this.preRoll.shift();
  }

  /** Begin recording a shot right at impact. */
  startShot(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    this.active = true;
    this.accum = 0;
    this.frames = [...this.preRoll, new Uint8ClampedArray(ctx.getImageData(0, 0, w, h).data)];
    this.preRoll = [];
  }

  /** Capture a frame during ball flight, bounce, roll, and sink/celebration. */
  tick(dt: number, ctx: CanvasRenderingContext2D, w: number, h: number): void {
    if (!this.active) return;
    this.accum += dt;
    if (this.accum < CAPTURE_STEP) return;
    this.accum %= CAPTURE_STEP;
    this.frames.push(new Uint8ClampedArray(ctx.getImageData(0, 0, w, h).data));
    if (this.frames.length > MAX_FRAMES) this.frames.shift();
  }

  /** Finalize the current shot clip and promote it to round highlight if notable. */
  finishShot(w: number, h: number, label: string, priority: number): void {
    if (!this.active || this.frames.length < 4) {
      this.active = false;
      return;
    }
    this.active = false;
    const clip: ReplayClip = { w, h, fps: CAPTURE_FPS, frames: this.frames, label, priority };
    this.frames = [];
    this.lastClip = clip;
    if (!this.bestClip || priority >= this.bestClip.priority) {
      this.bestClip = clip;
    }
  }

  cancel(): void {
    this.active = false;
    this.frames = [];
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
