import { tileRGB, drawSpr, frameSize, spriteCanvas, atlas, has } from './art';
import { FRAMES } from './atlas';
import { HoleDef, Ell, Poly, BuildingPoly } from './holes';
import { hash2, mulberry32, valueNoise } from './rng';

// Surface types
export const S = {
  OB: 0,
  DEEP: 1,
  ROUGH: 2,
  FAIRWAY: 3,
  FRINGE: 4,
  GREEN: 5,
  SAND: 6,
  WATER: 7,
  TEE: 8,
  ROAD: 9,
} as const;
export type Surf = (typeof S)[keyof typeof S];

export const SURF_NAME: Record<number, string> = {
  0: 'OUT OF BOUNDS', 1: 'DEEP ROUGH', 2: 'ROUGH', 3: 'FAIRWAY', 4: 'FRINGE',
  5: 'GREEN', 6: 'BUNKER', 7: 'WATER', 8: 'TEE', 9: 'ROAD',
};

export type Season = 'spring' | 'summer' | 'autumn';
export interface Tree { id: number; x: number; y: number; r: number; h: number; pal: number }

/** Decor mask values (visual + tree exclusion). */
export const M = { NONE: 0, ROAD: 1, BUILDING: 2, PATH: 3, RIVER: 4 } as const;

export function distToSeg(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

export function distToPolyline(px: number, py: number, pts: [number, number][]): number {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    best = Math.min(best, distToSeg(px, py, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]));
  }
  if (pts.length === 1) best = Math.hypot(px - pts[0][0], py - pts[0][1]);
  return best;
}

function inEll(e: Ell, x: number, y: number, wobble: number, seed: number, grow = 0): boolean {
  const dx = (x - e.x) / (e.rx + grow), dy = (y - e.y) / (e.ry + grow);
  return dx * dx + dy * dy < 1 + wobble * (valueNoise(x, y, seed, 5) - 0.5);
}

interface PolyBox { pts: Poly; minX: number; maxX: number; minY: number; maxY: number }

function makePolyBox(pts: Poly): PolyBox {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [x, y] of pts) {
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  return { pts, minX, maxX, minY, maxY };
}

function inPoly(pb: PolyBox, x: number, y: number): boolean {
  if (x < pb.minX || x > pb.maxX || y < pb.minY || y > pb.maxY) return false;
  const pts = pb.pts;
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1];
    if (((yi > y) !== (yj > y)) && (x < ((xj - xi) * (y - yi)) / (yj - yi) + xi)) inside = !inside;
  }
  return inside;
}

function nearPoly(pb: PolyBox, x: number, y: number, pad: number): boolean {
  if (x < pb.minX - pad || x > pb.maxX + pad || y < pb.minY - pad || y > pb.maxY + pad) return false;
  if (inPoly(pb, x, y)) return true;
  const pts = pb.pts;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    if (distToSeg(x, y, pts[j][0], pts[j][1], pts[i][0], pts[i][1]) <= pad) return true;
  }
  return false;
}

export class Terrain {
  readonly w: number;
  readonly h: number;
  readonly surf: Uint8Array;
  readonly mask: Uint8Array;
  readonly trees: Tree[] = [];
  /** Centerline from tee through the fairway to the green; used for tree clearance and auto-aim. */
  readonly path: [number, number][];
  private treeGrid = new Map<number, Tree[]>();

  constructor(public readonly hole: HoleDef, public readonly season: Season = 'autumn') {
    this.w = hole.w;
    this.h = hole.h;
    this.surf = new Uint8Array(this.w * this.h);
    this.mask = new Uint8Array(this.w * this.h);
    this.path = [[hole.tee.x, hole.tee.y]];
    for (const f of hole.fairway) this.path.push(...f.pts);
    this.path.push([hole.green.x, hole.green.y]);
    this.buildSurface();
    this.buildTrees();
  }

  at(x: number, y: number): number {
    const xi = Math.floor(x), yi = Math.floor(y);
    if (xi < 0 || yi < 0 || xi >= this.w || yi >= this.h) return S.OB;
    return this.surf[yi * this.w + xi];
  }

  /** Height of the green surface in yards (0 elsewhere). */
  greenHeight(x: number, y: number): number {
    const g = this.hole.green, sl = this.hole.slope;
    let h = sl.gx * (x - g.x) + sl.gy * (y - g.y);
    for (const b of sl.bumps) {
      const d2 = ((x - b.x) ** 2 + (y - b.y) ** 2) / (b.r * b.r);
      h += b.h * Math.exp(-d2);
    }
    return h;
  }

  grad(x: number, y: number): [number, number] {
    const e = 0.25;
    return [
      (this.greenHeight(x + e, y) - this.greenHeight(x - e, y)) / (2 * e),
      (this.greenHeight(x, y + e) - this.greenHeight(x, y - e)) / (2 * e),
    ];
  }

  /** Ground elevation in yards relative to hole.tee (0 when no DEM grid is present). */
  elevationAt(x: number, y: number): number {
    const el = this.hole.elev;
    if (!el || !el.data.length) return 0;
    const { cols, rows, data } = el;
    const u = Math.max(0, Math.min(cols - 1, (x / this.w) * (cols - 1)));
    const v = Math.max(0, Math.min(rows - 1, (y / this.h) * (rows - 1)));
    const c0 = Math.floor(u), r0 = Math.floor(v);
    const c1 = Math.min(cols - 1, c0 + 1), r1 = Math.min(rows - 1, r0 + 1);
    const fu = u - c0, fv = v - r0;
    return (
      data[r0 * cols + c0] * (1 - fu) * (1 - fv)
      + data[r0 * cols + c1] * fu * (1 - fv)
      + data[r1 * cols + c0] * (1 - fu) * fv
      + data[r1 * cols + c1] * fu * fv
    );
  }

  /** Finite-difference terrain slope [dz/dx, dz/dy] in yd/yd. */
  groundSlope(x: number, y: number): [number, number] {
    if (!this.hole.elev) return [0, 0];
    const e = 2;
    return [
      (this.elevationAt(x + e, y) - this.elevationAt(x - e, y)) / (2 * e),
      (this.elevationAt(x, y + e) - this.elevationAt(x, y - e)) / (2 * e),
    ];
  }

  treesNear(x: number, y: number): Tree[] {
    const out: Tree[] = [];
    const cx = Math.floor(x / 16), cy = Math.floor(y / 16);
    for (let gy = cy - 1; gy <= cy + 1; gy++)
      for (let gx = cx - 1; gx <= cx + 1; gx++) {
        const list = this.treeGrid.get(gy * 1000 + gx);
        if (list) out.push(...list);
      }
    return out;
  }

  private buildSurface(): void {
    const hole = this.hole, seed = hole.seed;
    const fringe: Ell = { ...hole.green };
    const fwPolys = (hole.fairwayPolys ?? []).map(makePolyBox);
    const grPoly = hole.greenPoly ? makePolyBox(hole.greenPoly) : null;
    const bkPolys = (hole.bunkerPolys ?? []).map(makePolyBox);
    const wtPolys = (hole.waterPolys ?? []).map(makePolyBox);
    const teePolys = (hole.teePolys ?? []).map(makePolyBox);
    const bldPolys = (hole.buildingPolys ?? []).map((b) => ({ pb: makePolyBox(b.poly), kind: b.kind }));
    const hasExactTee = teePolys.length > 0;
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        const edge = Math.min(x, y, this.w - 1 - x, this.h - 1 - y);
        const n = valueNoise(x, y, seed, 9);
        let s: number = S.ROUGH;
        if (edge < 22 + n * 8) s = S.DEEP;
        for (const f of hole.fairway) {
          if (f.width <= 0) continue;
          const d = distToPolyline(x, y, f.pts);
          if (d < f.width / 2 + (valueNoise(x, y, seed + 1, 7) - 0.5) * 5) s = S.FAIRWAY;
        }
        for (const pb of fwPolys) if (inPoly(pb, x + 0.5, y + 0.5)) { s = S.FAIRWAY; break; }
        if (grPoly) {
          if (nearPoly(grPoly, x + 0.5, y + 0.5, 3)) s = S.FRINGE;
          if (inPoly(grPoly, x + 0.5, y + 0.5)) s = S.GREEN;
        } else {
          if (inEll(fringe, x, y, 0.15, seed + 2, 3)) s = S.FRINGE;
          if (inEll(hole.green, x, y, 0.12, seed + 3)) s = S.GREEN;
        }
        for (const b of hole.bunkers) if (inEll(b, x, y, 0.35, seed + 4)) s = S.SAND;
        for (const pb of bkPolys) if (inPoly(pb, x + 0.5, y + 0.5)) { s = S.SAND; break; }
        for (const wt of hole.water) if (inEll(wt, x, y, 0.3, seed + 5)) s = S.WATER;
        for (const pb of wtPolys) if (inPoly(pb, x + 0.5, y + 0.5)) { s = S.WATER; break; }
        for (const c of hole.creeks ?? []) {
          if (distToPolyline(x, y, c.pts) < c.width / 2 + (valueNoise(x, y, seed + 6, 4) - 0.5) * 2.5) s = S.WATER;
        }
        if (hasExactTee) {
          for (const pb of teePolys) if (inPoly(pb, x + 0.5, y + 0.5)) { s = S.TEE; break; }
          if (Math.abs(x - hole.tee.x) <= 4 && Math.abs(y - hole.tee.y) <= 3) s = S.TEE;
        } else if (Math.abs(x - hole.tee.x) <= 6 && Math.abs(y - hole.tee.y) <= 4) s = S.TEE;
        if (edge < 8) s = S.OB;
        let m: number = M.NONE;
        if (hole.river) {
          const d = hole.river === 'top' ? y : this.h - 1 - y;
          if (d < 16 + n * 4) { s = S.OB; m = M.RIVER; }
        }
        for (const p of hole.paths ?? []) {
          if ((s === S.ROUGH || s === S.DEEP) && distToPolyline(x, y, p.pts) < p.width / 2 + 0.2) m = M.PATH;
        }
        for (const r of hole.roads ?? []) {
          if (distToPolyline(x, y, r.pts) < r.width / 2) {
            if (r.freeDrop) {
              if (s !== S.GREEN && s !== S.FRINGE && s !== S.TEE && s !== S.WATER && s !== S.OB) {
                s = S.ROAD; m = M.ROAD;
              }
            } else if (s === S.ROUGH || s === S.DEEP || s === S.OB) {
              s = S.OB; m = M.ROAD;
            }
          }
        }
        for (const b of hole.buildings ?? []) {
          if (x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h) { s = S.OB; m = M.BUILDING; }
        }
        for (const bp of bldPolys) {
          if (inPoly(bp.pb, x + 0.5, y + 0.5)) { s = S.OB; m = M.BUILDING; break; }
        }
        this.surf[y * this.w + x] = s;
        this.mask[y * this.w + x] = m;
      }
    }
  }

  private buildTrees(): void {
    const hole = this.hole;
    const rng = mulberry32(hole.seed * 977);
    const fwHalf = Math.max(12, ...hole.fairway.map((f) => f.width / 2));
    const cfg = { rough: 0.04, clearance: 12, scale: 1, autumn: 0, pines: 0, apples: 0, rocks: 0, ...(hole.trees ?? {}) };
    const fPolys = (hole.forestPolys ?? []).map(makePolyBox);
    const bkPolys = (hole.bunkerPolys ?? []).map(makePolyBox);
    const wtPolys = (hole.waterPolys ?? []).map(makePolyBox);
    const grPoly = hole.greenPoly ? makePolyBox(hole.greenPoly) : null;
    const autumnProb = this.season === 'spring' ? 0 : this.season === 'summer' ? cfg.autumn * 0.15 : cfg.autumn;
    // 0 summer green, 1-3 autumn (orange, red, yellow), 4 pine, 5 spruce, 6 apple, 7 boulder
    const pal = () => (rng() < cfg.rocks ? 7 : rng() < cfg.apples ? 6 : rng() < cfg.pines ? 4 + (rng() < 0.35 ? 1 : 0) : rng() < autumnProb ? 1 + Math.floor(rng() * 3) : 0);
    const maskAt = (x: number, y: number) => {
      const xi = Math.floor(x), yi = Math.floor(y);
      return xi < 0 || yi < 0 || xi >= this.w || yi >= this.h ? 0 : this.mask[yi * this.w + xi];
    };
    let id = 0;
    const add = (t: Tree) => {
      this.trees.push(t);
      const key = Math.floor(t.y / 16) * 1000 + Math.floor(t.x / 16);
      if (!this.treeGrid.has(key)) this.treeGrid.set(key, []);
      this.treeGrid.get(key)!.push(t);
    };
    for (const [x, y, r] of hole.specimens ?? []) add({ id: id++, x, y, r, h: r * 2.8, pal: pal() });
    const step = 6;
    for (let gy = 0; gy < this.h; gy += step) {
      for (let gx = 0; gx < this.w; gx += step) {
        const x = gx + (rng() - 0.5) * 5, y = gy + (rng() - 0.5) * 5;
        const s = this.at(x, y);
        if (s === S.WATER || s === S.SAND || s === S.GREEN || s === S.FRINGE || s === S.TEE || s === S.FAIRWAY) continue;
        if (maskAt(x, y) || maskAt(x - 4, y) || maskAt(x + 4, y) || maskAt(x, y - 4) || maskAt(x, y + 4)) continue;
        let nearCreek = false;
        for (const c of hole.creeks ?? []) if (distToPolyline(x, y, c.pts) < c.width / 2 + 3) nearCreek = true;
        if (nearCreek) continue;
        if (grPoly ? nearPoly(grPoly, x, y, 10) : Math.hypot(x - hole.green.x, y - hole.green.y) < hole.green.rx + 12) continue;
        if (Math.hypot(x - hole.tee.x, y - hole.tee.y) < 16) continue;
        let near = false;
        for (const wt of hole.water) if (inEll(wt, x, y, 0, 0, 5)) near = true;
        for (const pb of wtPolys) if (nearPoly(pb, x, y, 5)) near = true;
        for (const b of hole.bunkers) if (inEll(b, x, y, 0, 0, 3)) near = true;
        for (const pb of bkPolys) if (nearPoly(pb, x, y, 3)) near = true;
        if (near) continue;
        const inForest = hole.forests.some((f) => inEll(f, x, y, 0.3, hole.seed + 9)) || fPolys.some((pb) => inPoly(pb, x, y));
        const clearance = distToPolyline(x, y, this.path);
        if (!inForest && clearance < fwHalf + cfg.clearance && s !== S.OB) continue;
        let p = cfg.rough;
        if (s === S.OB) p = 0.85;
        else if (s === S.DEEP) p = hole.look?.deep === 'fescue' ? 0.06 : 0.5;
        if (inForest) p = 0.72;
        if (rng() > p) continue;
        const kind = pal();
        let r = (3 + rng() * 2.5) * (s === S.OB ? 1 : cfg.scale);
        let h = (9 + rng() * 7) * (s === S.OB ? 1 : cfg.scale);
        if (kind === 6) { r = Math.min(r, 5.5); h = Math.min(h, 9); }
        if (kind === 7) { r = 2.2 + rng() * 2; h = 3; }
        add({ id: id++, x, y, r, h, pal: kind });
      }
    }
    this.trees.sort((a, b) => a.y - b.y);
  }
}

// ---------- Rendering (browser only) ----------

type RGB = [number, number, number];
const C: Record<string, RGB> = {
  sandEdge: [176, 146, 88],
  waterEdge: [150, 198, 244],
  waterFoam: [204, 232, 255],
  curb: [150, 150, 158],
};

export interface WaterAnim {
  x: number;
  y: number;
  w: number;
  h: number;
  frames: HTMLCanvasElement[];
}

export function pixelCircle(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number): void {
  const R = Math.max(0, r);
  for (let dy = -Math.floor(R); dy <= Math.floor(R); dy++) {
    const half = Math.floor(Math.sqrt(Math.max(0, R * R - dy * dy)) + 0.5);
    ctx.fillRect(Math.round(cx) - half, Math.round(cy) + dy, half * 2 + 1, 1);
  }
}

/** Pre-render 4 animated water frames (using atlas water_0..3) cropped to the water bounding box. */
export function renderWaterFrames(t: Terrain): WaterAnim | null {
  let minX = t.w, minY = t.h, maxX = -1, maxY = -1;
  for (let y = 0; y < t.h; y++) {
    for (let x = 0; x < t.w; x++) {
      const i = y * t.w + x;
      if (t.surf[i] === S.WATER || t.mask[i] === M.RIVER) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX) return null;
  const w = maxX - minX + 1, h = maxY - minY + 1;
  const frames: HTMLCanvasElement[] = [];
  for (let f = 0; f < 4; f++) {
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d')!;
    const img = ctx.createImageData(w, h);
    const d = img.data;
    const tile = `water_${f}`;
    for (let y = 0; y < h; y++) {
      const wy = minY + y;
      for (let x = 0; x < w; x++) {
        const wx = minX + x;
        const idx = wy * t.w + wx;
        const isW = t.surf[idx] === S.WATER;
        const isR = t.mask[idx] === M.RIVER;
        if (!isW && !isR) continue;
        let c: RGB = isR ? tileRGB(tile, wx + f, wy + 3) : tileRGB(tile, wx, wy);
        if (isW) {
          const shore = t.at(wx + 1, wy) !== S.WATER || t.at(wx - 1, wy) !== S.WATER || t.at(wx, wy + 1) !== S.WATER || t.at(wx, wy - 1) !== S.WATER;
          if (shore) c = ((wx + wy + f) % 4 === 0) ? C.waterFoam : C.waterEdge;
        }
        const o = (y * w + x) * 4;
        d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    frames.push(cv);
  }
  return { x: minX, y: minY, w, h, frames };
}

/** Render the static ground canvas. When `includeTrees` is false, only tree ground shadows are baked so canopies can be Y-sorted live. */
export function renderTerrain(t: Terrain, includeTrees = false, courseId = ''): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = t.w;
  cv.height = t.h;
  const ctx = cv.getContext('2d')!;
  const img = ctx.createImageData(t.w, t.h);
  const d = img.data;
  const seed = t.hole.seed;

  let gMin = Infinity, gMax = -Infinity;
  for (let y = 0; y < t.h; y++)
    for (let x = 0; x < t.w; x++)
      if (t.surf[y * t.w + x] === S.GREEN) {
        const h = t.greenHeight(x + 0.5, y + 0.5);
        gMin = Math.min(gMin, h); gMax = Math.max(gMax, h);
      }
  const gRange = Math.max(0.01, gMax - gMin);

  for (let y = 0; y < t.h; y++) {
    for (let x = 0; x < t.w; x++) {
      const s = t.surf[y * t.w + x];
      const r = hash2(x, y, seed);
      const n = valueNoise(x, y, seed + 7, 4);
      const nb = (dx: number, dy: number) => t.at(x + dx, y + dy);
      const neighbors = [nb(1, 0), nb(-1, 0), nb(0, 1), nb(0, -1)];
      let c: RGB;
      const shade = (q: RGB, k: number): RGB => [q[0] * k, q[1] * k, q[2] * k];
      switch (s) {
        case S.OB: c = tileRGB('ob', x, y); break;
        case S.DEEP: c = tileRGB(t.hole.look?.deep ?? 'deep_rough', x, y); break;
        case S.ROUGH: {
          c = tileRGB('rough', x, y);
          if (neighbors.some((q) => q === S.FAIRWAY || q === S.FRINGE || q === S.TEE)) c = shade(c, 0.86);
          break;
        }
        case S.FAIRWAY: c = tileRGB(Math.floor((x + y * 0.25) / 8) % 2 === 0 ? 'fairway_a' : 'fairway_b', x, y); break;
        case S.FRINGE: c = tileRGB('fringe', x, y); break;
        case S.GREEN: {
          // checkerboard mowing, lightened on the high side so slopes stay readable
          const h = (t.greenHeight(x + 0.5, y + 0.5) - gMin) / gRange;
          c = shade(tileRGB('green', x, y), 0.9 + Math.round(h * 4) / 4 * 0.18);
          break;
        }
        case S.SAND: {
          c = tileRGB('sand', x, y);
          if (neighbors.some((q) => q !== S.SAND)) c = C.sandEdge;
          break;
        }
        case S.WATER: {
          c = tileRGB('water_0', x, y);
          if (neighbors.some((q) => q !== S.WATER)) c = C.waterEdge;
          break;
        }
        case S.TEE: c = tileRGB('tee', x, y); break;
        case S.ROAD: c = tileRGB('road', x, y); break;
        default: c = tileRGB('rough', x, y);
      }
      void r; void n;
      const mk = t.mask[y * t.w + x];
      if (mk === M.PATH) c = tileRGB('path', x, y);
      else if (mk === M.RIVER) c = tileRGB('water_0', x, y + 3);
      else if (mk === M.ROAD) {
        c = tileRGB('road', x, y);
        if ([t.mask[y * t.w + x + 1], t.mask[y * t.w + x - 1], t.mask[(y + 1) * t.w + x], t.mask[(y - 1) * t.w + x]].some((q) => q !== M.ROAD && q !== undefined)) c = C.curb;
      }
      const i = (y * t.w + x) * 4;
      d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Tee markers
  const tee = t.hole.tee;
  drawSpr(ctx, 'tee_marker', tee.x - 6, tee.y - 5);
  drawSpr(ctx, 'tee_marker', tee.x - 6, tee.y + 2);

  // OB stakes along the inner OB line
  ctx.fillStyle = '#f4f4f4';
  for (let x = 10; x < t.w - 10; x += 12) { ctx.fillRect(x, 8, 1, 2); ctx.fillRect(x, t.h - 10, 1, 2); }
  for (let y = 10; y < t.h - 10; y += 12) { ctx.fillRect(8, y, 1, 2); ctx.fillRect(t.w - 9, y, 1, 2); }

  // Road center lines (only on actual road pixels)
  ctx.fillStyle = '#e8c840';
  for (const r of t.hole.roads ?? []) {
    for (let i = 1; i < r.pts.length; i++) {
      const [ax, ay] = r.pts[i - 1], [bx, by] = r.pts[i];
      const len = Math.hypot(bx - ax, by - ay);
      for (let s = 0; s < len; s += 1) {
        if (Math.floor(s / 4) % 2) continue;
        const rx = Math.round(ax + ((bx - ax) * s) / len), ry = Math.round(ay + ((by - ay) * s) / len);
        if (rx >= 0 && ry >= 0 && rx < t.w && ry < t.h && t.mask[ry * t.w + rx] === M.ROAD) ctx.fillRect(rx, ry, 1, 1);
      }
    }
  }

  // Buildings, then tree ground shadows (and optionally canopies if baked)
  for (const b of t.hole.buildings ?? []) drawBuilding(ctx, b, courseId);
  for (const bp of t.hole.buildingPolys ?? []) drawBuildingPoly(ctx, bp, courseId);
  for (const tr of t.trees) {
    drawTreeShadow(ctx, tr);
    if (includeTrees) drawTreeCanopy(ctx, tr);
  }
  return cv;
}

function pickLandmark(courseId: string, kind: string, bw: number, bh: number): string | null {
  if (bw < 14 || bh < 10) return null;
  if (kind === 'barn') return bw >= 20 ? 'lm_applegreens_barn' : 'lm_cottage';
  if (kind === 'mansion') return 'lm_stone_manor';
  if (courseId.startsWith('vassar')) {
    if (kind === 'fieldhouse' && bw >= 30) return 'lm_vassar_fieldhouse';
    if (kind === 'brick' && bw >= 22) return 'lm_vassar_kenyon';
    if (kind === 'clubhouse') return 'lm_dutchess_clubhouse';
  }
  if (courseId.startsWith('cronins') && (kind === 'clubhouse' || (bw >= 24 && bh >= 16))) return 'lm_cronins_lodge';
  if ((courseId.startsWith('powelton') || courseId.startsWith('trumphv') || courseId.startsWith('dinsmore')) && (kind === 'clubhouse' || (bw >= 30 && bh >= 20))) {
    return 'lm_stone_manor';
  }
  if ((courseId.startsWith('applegreens') || courseId.startsWith('redhook') || courseId.startsWith('stonyford') || courseId.startsWith('beekman')) && bw >= 32 && bh >= 20) {
    return 'lm_applegreens_barn';
  }
  if (kind === 'clubhouse' || (bw >= 32 && bh >= 22)) return 'lm_dutchess_clubhouse';
  if (kind === 'house' || (bw >= 18 && bh >= 14)) return 'lm_cottage';
  return null;
}

function drawLandmark(ctx: CanvasRenderingContext2D, name: string, cx: number, cy: number, bw: number, bh: number): boolean {
  if (!has(name)) return false;
  const f = FRAMES[name];
  if (!f) return false;
  const [sx, sy, sw, sh] = f;
  const fit = Math.min(bw / sw, bh / sh);
  const scale = Math.max(0.55, Math.min(1.35, fit * 1.15));
  const dw = Math.round(sw * scale), dh = Math.round(sh * scale);
  const dx = Math.round(cx - dw / 2), dy = Math.round(cy - dh / 2);
  ctx.fillStyle = 'rgba(8,24,10,0.32)';
  ctx.beginPath();
  ctx.ellipse(Math.round(cx + 2), Math.round(cy + dh * 0.25), Math.round(dw * 0.42), Math.round(dh * 0.24), 0, 0, Math.PI * 2);
  ctx.fill();
  const prev = ctx.imageSmoothingEnabled;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(atlas, sx, sy, sw, sh, dx, dy, dw, dh);
  ctx.imageSmoothingEnabled = prev;
  return true;
}

function drawBuildingPoly(ctx: CanvasRenderingContext2D, bp: BuildingPoly, courseId = ''): void {
  if (bp.poly.length < 3) return;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [x, y] of bp.poly) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
  const lm = pickLandmark(courseId, bp.kind, maxX - minX, maxY - minY);
  if (lm && drawLandmark(ctx, lm, (minX + maxX) / 2, (minY + maxY) / 2, maxX - minX, maxY - minY)) return;
  const LOOKS: Record<string, { roof: string; edge: string }> = {
    fieldhouse: { roof: 'roof_copper', edge: '#24402b' },
    house: { roof: 'roof_shingle', edge: '#3a1f16' },
    clubhouse: { roof: 'roof_shingle', edge: '#3a1f16' },
    barn: { roof: 'roof_tin', edge: '#3a1410' },
    mansion: { roof: 'roof_slate', edge: '#2e2f36' },
    brick: { roof: 'roof_slate', edge: '#2e2f36' },
  };
  const look = LOOKS[bp.kind] ?? LOOKS.brick;
  const trace = (ox: number, oy: number) => {
    ctx.beginPath();
    bp.poly.forEach(([x, y], i) => { if (i === 0) ctx.moveTo(x + ox, y + oy); else ctx.lineTo(x + ox, y + oy); });
    ctx.closePath();
  };
  ctx.fillStyle = 'rgba(8,24,10,0.35)';
  trace(3, 3); ctx.fill();
  ctx.save();
  trace(0, 0); ctx.clip();
  const pat = ctx.createPattern(spriteCanvas(look.roof), 'repeat');
  ctx.fillStyle = pat ?? look.edge;
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.restore();
  ctx.strokeStyle = look.edge;
  ctx.lineWidth = 1.5;
  trace(0, 0); ctx.stroke();
}

function drawBuilding(ctx: CanvasRenderingContext2D, b: { x: number; y: number; w: number; h: number; kind: string }, courseId = ''): void {
  if (b.kind === 'silo') { drawSilo(ctx, b); return; }
  const lm = pickLandmark(courseId, b.kind, b.w, b.h);
  if (lm && drawLandmark(ctx, lm, b.x + b.w / 2, b.y + b.h / 2, b.w, b.h)) return;
  const LOOKS: Record<string, { roof: string; wall: string; edge: string; ridge: string }> = {
    fieldhouse: { roof: 'roof_copper', wall: 'wall_tan', edge: '#24402b', ridge: '#5b8c62' },
    house: { roof: 'roof_shingle', wall: 'wall_siding', edge: '#3a1f16', ridge: '#8a5442' },
    clubhouse: { roof: 'roof_shingle', wall: 'wall_siding', edge: '#3a1f16', ridge: '#8a5442' },
    barn: { roof: 'roof_tin', wall: 'wall_barn', edge: '#3a1410', ridge: '#c8ccd8' },
    mansion: { roof: 'roof_slate', wall: 'wall_stone', edge: '#2e2f36', ridge: '#9ca0ac' },
    brick: { roof: 'roof_slate', wall: 'wall_brick', edge: '#2e2f36', ridge: '#7c7f8c' },
  };
  const look = LOOKS[b.kind] ?? LOOKS.brick;
  const wallH = Math.min(8, Math.max(5, Math.floor(b.h / 3)));
  const roofH = b.h - wallH;
  ctx.fillStyle = 'rgba(8,24,10,0.35)';
  ctx.fillRect(b.x + 3, b.y + 3, b.w, b.h);
  ctx.fillStyle = look.edge;
  ctx.fillRect(b.x - 1, b.y - 1, b.w + 2, b.h + 2);
  const fill = (name: string, x: number, y: number, w: number, h: number) => {
    const pat = ctx.createPattern(spriteCanvas(name), 'repeat');
    if (!pat) return;
    ctx.save(); ctx.translate(x, y); ctx.fillStyle = pat; ctx.fillRect(0, 0, w, h); ctx.restore();
  };
  fill(look.roof, b.x, b.y, b.w, roofH);
  // ridge line and a lit top edge
  ctx.fillStyle = look.ridge;
  ctx.fillRect(b.x + 1, b.y + Math.floor(roofH / 2), b.w - 2, 1);
  ctx.fillStyle = 'rgba(255,255,255,0.15)';
  ctx.fillRect(b.x, b.y, b.w, 1);
  fill(look.wall, b.x, b.y + roofH, b.w, wallH);
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.fillRect(b.x, b.y + roofH, b.w, 1);
  const [ww, wh] = frameSize('window');
  const wy = b.y + roofH + Math.max(1, Math.floor((wallH - wh) / 2));
  const door = b.kind !== 'brick';
  const dx = b.x + Math.floor(b.w / 2) - 2;
  for (let x = b.x + 2; x + ww <= b.x + b.w - 2; x += ww + 3) {
    if (door && x + ww > dx - 1 && x < dx + 6) continue;
    drawSpr(ctx, 'window', x, wy);
  }
  if (door) { const [, dh] = frameSize('door'); drawSpr(ctx, 'door', dx, b.y + b.h - dh); }
  if (b.kind === 'mansion') {
    // portico columns across the front
    ctx.fillStyle = '#f8f2e2';
    for (let x = dx - 8; x <= dx + 12; x += 4) ctx.fillRect(x, b.y + roofH - 2, 1, wallH + 2);
    ctx.fillStyle = '#c4b89c'; ctx.fillRect(dx - 9, b.y + roofH - 3, 23, 2);
  }
  if (b.kind === 'barn') {
    // big white X doors
    ctx.fillStyle = '#f4ecd8';
    const bw = Math.min(10, b.w - 4), bx = b.x + Math.floor((b.w - bw) / 2), by = b.y + roofH + 1, bh = wallH - 1;
    ctx.fillRect(bx, by, bw, 1); ctx.fillRect(bx, by, 1, bh); ctx.fillRect(bx + bw - 1, by, 1, bh);
    for (let i = 0; i < bw; i++) { ctx.fillRect(bx + i, by + Math.round((i / bw) * (bh - 1)), 1, 1); ctx.fillRect(bx + bw - 1 - i, by + Math.round((i / bw) * (bh - 1)), 1, 1); }
  }
}

function drawSilo(ctx: CanvasRenderingContext2D, b: { x: number; y: number; w: number; h: number }): void {
  const r = Math.floor(b.w / 2), cx = b.x + r;
  ctx.fillStyle = 'rgba(8,24,10,0.35)';
  ctx.fillRect(b.x + 3, b.y + 3, b.w, b.h);
  for (let y = b.y + r; y < b.y + b.h; y++) {
    for (let x = b.x; x < b.x + b.w; x++) {
      const t = (x - b.x) / Math.max(1, b.w - 1);
      ctx.fillStyle = (y - b.y) % 4 === 0 ? '#7a7264' : t < 0.35 ? '#d8d2c4' : t < 0.75 ? '#b8b0a0' : '#8a8274';
      ctx.fillRect(x, y, 1, 1);
    }
  }
  ctx.fillStyle = '#5d5f6b';
  for (let dy = -r; dy <= r; dy++) {
    const half = Math.round(Math.sqrt(Math.max(0, r * r - dy * dy)));
    ctx.fillRect(cx - half, b.y + r + Math.round(dy * 0.6), half * 2 + 1, 1);
  }
  ctx.fillStyle = '#9ca0ac';
  ctx.fillRect(cx - Math.floor(r / 2), b.y + r - Math.floor(r * 0.4), Math.max(1, r - 1), 1);
}

const TREE_SIZES: [string, number][] = [['xs', 4], ['t', 5], ['s', 6], ['m', 8], ['l', 11]];
const TREE_VARIETY = ['_green', '', '_red', '_yellow'];

export function treeSpriteName(tr: Tree): string {
  const R = tr.r + 1;
  let size = TREE_SIZES[0];
  for (const z of TREE_SIZES) if (Math.abs(z[1] - R) < Math.abs(size[1] - R)) size = z;
  const small = (z: string) => (z === 'xs' || z === 't' ? z : 's');
  return tr.pal === 7 ? `rock_${tr.r < 2.9 ? 'xs' : tr.r < 3.6 ? 't' : 's'}`
    : tr.pal === 6 ? `apple_${small(size[0])}`
    : tr.pal >= 4 ? `${tr.pal === 5 ? 'spruce' : 'pine'}_${size[0]}` : `tree_${size[0]}${TREE_VARIETY[tr.pal] ?? '_green'}`;
}

export function drawTreeShadow(ctx: CanvasRenderingContext2D, tr: Tree): void {
  const cx = Math.round(tr.x), base = Math.round(tr.y);
  const R = tr.r + 1;
  ctx.fillStyle = 'rgba(8,28,12,0.35)';
  for (let dy = -2; dy <= 2; dy++) {
    const half = Math.round(Math.sqrt(Math.max(0, 1 - (dy / 2.5) ** 2)) * (tr.pal === 7 ? R * 0.7 : R + 1));
    ctx.fillRect(cx + 2 - half, base + dy, half * 2 + 1, 1);
  }
}

export function drawTreeCanopy(ctx: CanvasRenderingContext2D, tr: Tree, screenX?: number, screenY?: number, zoom = 1, alpha = 1): void {
  const name = treeSpriteName(tr);
  const [w, h] = frameSize(name);
  const cx = screenX ?? Math.round(tr.x);
  const base = screenY ?? Math.round(tr.y);
  const x = cx - Math.round((w * zoom) / 2);
  const y = base - Math.round((h - 2) * zoom);
  if (alpha < 1) ctx.globalAlpha = alpha;
  drawSpr(ctx, name, x, y, tr.id % 3 === 0, zoom);
  if (alpha < 1) ctx.globalAlpha = 1;
}
