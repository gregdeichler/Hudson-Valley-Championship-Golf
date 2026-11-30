import { MORE_COURSES } from './courses';
// Course + hole definitions. Units are yards; 1 yard = 1 pixel at normal zoom.
// x grows to the right (toward the green on most holes), y grows downward.

export interface Pt { x: number; y: number }
export interface Ell { x: number; y: number; rx: number; ry: number }
export interface Bump { x: number; y: number; r: number; h: number }
export interface Line { pts: [number, number][]; width: number }
export interface Building { x: number; y: number; w: number; h: number; kind: 'brick' | 'fieldhouse' | 'house' | 'clubhouse' | 'barn' | 'silo' | 'mansion' }

export interface HoleDef {
  name: string;
  par: number;
  /** Scorecard yardage (shown in the game). Geometry is built to roughly match. */
  yards?: number;
  /** Scorecard handicap (1 = hardest). */
  hcp?: number;
  w: number;
  h: number;
  seed: number;
  tee: Pt;
  /** Fairway centerlines with their width. */
  fairway: Line[];
  green: Ell;
  pins: Pt[];
  bunkers: Ell[];
  water: Ell[];
  /** Streams: polylines of water. */
  creeks?: Line[];
  /** Roads are out of bounds. */
  roads?: Line[];
  /** Buildings are out of bounds. */
  buildings?: Building[];
  /** Cart paths (visual only). */
  paths?: Line[];
  /** Areas packed with trees. */
  forests: Ell[];
  /** Hand-placed specimen trees: [x, y, canopy radius]. */
  specimens?: [number, number, number][];
  /** Tree generation tuning. */
  trees?: { rough?: number; clearance?: number; scale?: number; autumn?: number; pines?: number; apples?: number; rocks?: number };
  /** Course look: 'fescue' paints deep rough as golden links fescue. */
  look?: { deep?: 'fescue' };
  /** Green contour: plane tilt (rise per yard) plus humps/hollows (h in yards). */
  slope: { gx: number; gy: number; bumps: Bump[] };
  /** A river beyond the out-of-bounds line along one edge (scenery). */
  river?: 'top' | 'bottom';
}

export interface Course {
  id: string;
  name: string;
  short: string;
  town: string;
  holes: HoleDef[];
  /** Number of the first hole (10 for a back nine). */
  first?: number;
}

// ---------------------------------------------------------------------------
// Vassar Golf Course, Poughkeepsie. Real pars and white-tee yardages
// (par 34, 2,514 yds). Hole shapes are "inspired by" (not surveyed): a short,
// tree-lined parkland nine on the Vassar College campus beside Walker Field House.
// ---------------------------------------------------------------------------
const VASSAR_TREES = { rough: 0.12, clearance: 6, scale: 1.3, autumn: 0.3 };

const VASSAR: HoleDef[] = [
  {
    name: 'FIELD HOUSE', par: 4, yards: 277, hcp: 13, w: 372, h: 210, seed: 101,
    tee: { x: 44, y: 118 },
    fairway: [{ pts: [[76, 118], [150, 112], [212, 120], [264, 134]], width: 30 }],
    green: { x: 316, y: 138, rx: 13, ry: 11 },
    pins: [{ x: 320, y: 134 }, { x: 310, y: 143 }, { x: 323, y: 142 }],
    bunkers: [{ x: 298, y: 124, rx: 6, ry: 4 }, { x: 310, y: 155, rx: 8, ry: 4 }, { x: 334, y: 140, rx: 4, ry: 6 }],
    water: [],
    buildings: [{ x: 4, y: 36, w: 30, h: 52, kind: 'fieldhouse' }],
    paths: [{ pts: [[50, 128], [110, 142], [210, 148], [296, 168], [346, 168]], width: 2 }],
    forests: [],
    specimens: [[196, 92, 6], [246, 158, 5]],
    trees: VASSAR_TREES,
    slope: { gx: 0.012, gy: -0.006, bumps: [{ x: 321, y: 134, r: 5, h: 0.15 }] },
  },
  {
    name: 'RAYMOND AVE', par: 4, yards: 269, hcp: 17, w: 350, h: 210, seed: 102,
    tee: { x: 38, y: 108 },
    fairway: [{ pts: [[70, 108], [180, 104], [266, 102]], width: 36 }],
    green: { x: 296, y: 102, rx: 14, ry: 12 },
    pins: [{ x: 300, y: 98 }, { x: 290, y: 107 }, { x: 304, y: 106 }],
    bunkers: [{ x: 252, y: 124, rx: 9, ry: 4 }, { x: 314, y: 89, rx: 5, ry: 5 }],
    water: [],
    roads: [{ pts: [[0, 12], [350, 10]], width: 12 }],
    buildings: [],
    paths: [{ pts: [[44, 118], [140, 138], [240, 140], [320, 124]], width: 2 }],
    forests: [],
    specimens: [[150, 80, 6]],
    trees: VASSAR_TREES,
    slope: { gx: -0.01, gy: 0.01, bumps: [{ x: 292, y: 98, r: 5, h: 0.12 }] },
  },
  {
    name: 'THE KILL', par: 3, yards: 117, hcp: 15, w: 320, h: 190, seed: 103,
    tee: { x: 72, y: 98 },
    fairway: [{ pts: [[160, 96], [172, 95]], width: 16 }],
    green: { x: 188, y: 94, rx: 11, ry: 9 },
    pins: [{ x: 191, y: 91 }, { x: 184, y: 98 }, { x: 194, y: 98 }],
    bunkers: [{ x: 178, y: 107, rx: 7, ry: 3 }, { x: 201, y: 84, rx: 4, ry: 4 }],
    water: [],
    creeks: [{ pts: [[122, 0], [130, 50], [125, 100], [134, 145], [128, 190]], width: 6 }],
    paths: [{ pts: [[78, 108], [124, 116], [170, 116], [210, 112]], width: 2 }],
    forests: [],
    trees: VASSAR_TREES,
    slope: { gx: 0.014, gy: 0.01, bumps: [{ x: 192, y: 92, r: 4, h: -0.12 }] },
  },
  {
    name: 'WING FARM', par: 4, yards: 377, hcp: 5, w: 440, h: 280, seed: 104,
    tee: { x: 38, y: 232 },
    fairway: [{ pts: [[70, 230], [188, 222], [258, 198], [318, 152], [352, 116]], width: 32 }],
    green: { x: 380, y: 98, rx: 14, ry: 11 },
    pins: [{ x: 384, y: 94 }, { x: 374, y: 102 }, { x: 388, y: 103 }],
    bunkers: [{ x: 360, y: 114, rx: 6, ry: 4 }, { x: 396, y: 82, rx: 6, ry: 4 }],
    water: [],
    creeks: [{ pts: [[330, 280], [285, 204], [255, 152], [230, 110]], width: 6 }],
    paths: [{ pts: [[46, 242], [190, 246], [300, 224], [366, 150], [410, 120]], width: 2 }],
    forests: [{ x: 210, y: 120, rx: 56, ry: 38 }],
    trees: VASSAR_TREES,
    slope: { gx: 0.01, gy: 0.012, bumps: [{ x: 380, y: 96, r: 6, h: 0.18 }] },
  },
  {
    name: 'BLODGETT', par: 4, yards: 313, hcp: 9, w: 410, h: 236, seed: 105,
    tee: { x: 38, y: 92 },
    fairway: [{ pts: [[70, 94], [168, 100], [236, 120], [292, 144]], width: 30 }],
    green: { x: 336, y: 156, rx: 13, ry: 11 },
    pins: [{ x: 340, y: 152 }, { x: 330, y: 160 }, { x: 342, y: 161 }],
    bunkers: [{ x: 204, y: 86, rx: 9, ry: 4 }, { x: 232, y: 142, rx: 8, ry: 4 }, { x: 320, y: 172, rx: 7, ry: 3 }, { x: 353, y: 146, rx: 4, ry: 5 }],
    water: [],
    buildings: [{ x: 34, y: 202, w: 64, h: 30, kind: 'brick' }, { x: 118, y: 206, w: 40, h: 26, kind: 'brick' }],
    paths: [{ pts: [[44, 82], [140, 74], [250, 92], [360, 128]], width: 2 }],
    forests: [],
    specimens: [[150, 124, 6]],
    trees: VASSAR_TREES,
    slope: { gx: -0.012, gy: -0.012, bumps: [{ x: 332, y: 158, r: 5, h: 0.14 }] },
  },
  {
    name: 'SKATING POND', par: 3, yards: 161, hcp: 7, w: 330, h: 200, seed: 106,
    tee: { x: 50, y: 110 },
    fairway: [{ pts: [[180, 104], [194, 102]], width: 18 }],
    green: { x: 210, y: 100, rx: 13, ry: 11 },
    pins: [{ x: 214, y: 96 }, { x: 204, y: 104 }, { x: 217, y: 105 }],
    bunkers: [{ x: 226, y: 114, rx: 5, ry: 4 }, { x: 208, y: 84, rx: 8, ry: 3 }],
    water: [{ x: 168, y: 124, rx: 24, ry: 15 }],
    paths: [{ pts: [[56, 120], [110, 150], [190, 150], [240, 128]], width: 2 }],
    forests: [],
    trees: VASSAR_TREES,
    slope: { gx: 0.012, gy: 0, bumps: [{ x: 206, y: 102, r: 5, h: -0.14 }] },
  },
  {
    name: 'THE OAKS', par: 4, yards: 300, hcp: 11, w: 380, h: 210, seed: 107,
    tee: { x: 38, y: 104 },
    fairway: [{ pts: [[70, 104], [300, 104]], width: 26 }],
    green: { x: 330, y: 104, rx: 12, ry: 10 },
    pins: [{ x: 334, y: 100 }, { x: 325, y: 108 }, { x: 337, y: 108 }],
    bunkers: [{ x: 312, y: 118, rx: 6, ry: 3 }, { x: 346, y: 92, rx: 4, ry: 4 }],
    water: [],
    paths: [{ pts: [[44, 114], [160, 130], [280, 130], [350, 118]], width: 2 }],
    forests: [],
    specimens: [[176, 85, 6], [238, 124, 6], [120, 124, 5]],
    trees: { ...VASSAR_TREES, rough: 0.2, clearance: 4 },
    slope: { gx: 0.014, gy: -0.01, bumps: [{ x: 334, y: 102, r: 4, h: 0.12 }] },
  },
  {
    name: 'KENYON', par: 4, yards: 331, hcp: 3, w: 400, h: 270, seed: 108,
    tee: { x: 38, y: 74 },
    fairway: [{ pts: [[70, 76], [168, 80], [226, 96], [264, 132], [288, 176], [300, 196]], width: 28 }],
    green: { x: 314, y: 220, rx: 13, ry: 11 },
    pins: [{ x: 318, y: 216 }, { x: 308, y: 224 }, { x: 320, y: 225 }],
    bunkers: [{ x: 252, y: 92, rx: 9, ry: 4 }, { x: 298, y: 224, rx: 5, ry: 4 }, { x: 330, y: 236, rx: 6, ry: 3 }],
    water: [],
    buildings: [{ x: 296, y: 6, w: 72, h: 28, kind: 'brick' }],
    paths: [{ pts: [[44, 64], [170, 62], [270, 90], [318, 150], [346, 210]], width: 2 }],
    forests: [{ x: 196, y: 168, rx: 52, ry: 40 }],
    specimens: [[234, 128, 6]],
    trees: VASSAR_TREES,
    slope: { gx: -0.01, gy: 0.014, bumps: [{ x: 316, y: 218, r: 5, h: 0.16 }] },
  },
  {
    name: 'HOMEWARD', par: 4, yards: 369, hcp: 1, w: 420, h: 280, seed: 109,
    tee: { x: 38, y: 222 },
    fairway: [{ pts: [[70, 222], [170, 218], [236, 206], [280, 172], [306, 128], [318, 92]], width: 30 }],
    green: { x: 326, y: 66, rx: 15, ry: 12 },
    pins: [{ x: 330, y: 62 }, { x: 320, y: 70 }, { x: 334, y: 71 }],
    bunkers: [{ x: 266, y: 228, rx: 9, ry: 4 }, { x: 310, y: 54, rx: 6, ry: 4 }, { x: 344, y: 78, rx: 5, ry: 4 }],
    water: [],
    creeks: [{ pts: [[150, 280], [156, 236], [148, 190], [158, 140], [150, 90]], width: 6 }],
    buildings: [{ x: 360, y: 22, w: 46, h: 60, kind: 'fieldhouse' }],
    paths: [{ pts: [[44, 234], [170, 240], [262, 232], [312, 186], [346, 120], [352, 92]], width: 2 }],
    forests: [{ x: 216, y: 118, rx: 50, ry: 42 }],
    specimens: [[268, 140, 6]],
    trees: VASSAR_TREES,
    slope: { gx: 0.012, gy: 0.01, bumps: [{ x: 330, y: 62, r: 6, h: 0.2 }] },
  },
];

// Greybox "feel" holes from the first prototype.
const PRACTICE: HoleDef[] = [
  {
    name: 'THE OPENER', par: 4, w: 450, h: 210, seed: 11,
    tee: { x: 34, y: 112 },
    fairway: [{ pts: [[72, 112], [170, 104], [262, 98], [350, 104], [384, 106]], width: 34 }],
    green: { x: 404, y: 102, rx: 15, ry: 12 },
    pins: [{ x: 408, y: 98 }, { x: 398, y: 107 }, { x: 411, y: 106 }],
    bunkers: [{ x: 280, y: 124, rx: 12, ry: 6 }, { x: 384, y: 116, rx: 6, ry: 5 }, { x: 420, y: 89, rx: 5, ry: 6 }],
    water: [{ x: 214, y: 72, rx: 28, ry: 13 }],
    forests: [{ x: 150, y: 150, rx: 30, ry: 14 }],
    slope: { gx: 0.016, gy: -0.008, bumps: [{ x: 410, y: 96, r: 6, h: 0.22 }] },
  },
  {
    name: 'OVER THE POND', par: 3, w: 330, h: 190, seed: 23,
    tee: { x: 44, y: 98 },
    fairway: [{ pts: [[168, 98], [190, 96]], width: 22 }],
    green: { x: 210, y: 94, rx: 13, ry: 11 },
    pins: [{ x: 212, y: 90 }, { x: 205, y: 99 }, { x: 217, y: 98 }],
    bunkers: [{ x: 196, y: 109, rx: 8, ry: 4 }, { x: 226, y: 82, rx: 5, ry: 6 }, { x: 226, y: 106, rx: 4, ry: 4 }],
    water: [{ x: 118, y: 100, rx: 40, ry: 30 }],
    forests: [],
    slope: { gx: -0.012, gy: 0.014, bumps: [{ x: 203, y: 90, r: 5, h: 0.18 }] },
  },
  {
    name: 'THE LONG BEND', par: 5, w: 540, h: 310, seed: 37,
    tee: { x: 34, y: 258 },
    fairway: [{ pts: [[66, 256], [180, 248], [272, 222], [332, 168], [384, 116], [446, 86], [470, 80]], width: 36 }],
    green: { x: 490, y: 74, rx: 16, ry: 13 },
    pins: [{ x: 494, y: 70 }, { x: 484, y: 80 }, { x: 498, y: 79 }],
    bunkers: [{ x: 348, y: 196, rx: 9, ry: 5 }, { x: 462, y: 92, rx: 6, ry: 4 }, { x: 480, y: 56, rx: 9, ry: 4 }, { x: 210, y: 270, rx: 10, ry: 5 }],
    water: [{ x: 518, y: 108, rx: 14, ry: 18 }],
    forests: [{ x: 236, y: 150, rx: 58, ry: 44 }, { x: 120, y: 190, rx: 40, ry: 18 }],
    slope: { gx: -0.01, gy: -0.012, bumps: [{ x: 496, y: 78, r: 7, h: -0.25 }] },
  },
];

// Mini-game venues.
export const DRIVE_RANGE: HoleDef = {
  name: 'LONG DRIVE GRID', par: 4, w: 440, h: 200, seed: 301,
  tee: { x: 30, y: 100 },
  fairway: [{ pts: [[56, 100], [432, 100]], width: 44 }],
  green: { x: 424, y: 100, rx: 7, ry: 7 },
  pins: [{ x: 424, y: 100 }],
  bunkers: [], water: [], forests: [],
  paths: [{ pts: [[36, 128], [430, 130]], width: 2 }],
  trees: { rough: 0.05, clearance: 22, scale: 1.2, autumn: 0.3 },
  slope: { gx: 0, gy: 0, bumps: [] },
};

export const PUTT_GREEN: HoleDef = {
  name: 'PRACTICE GREEN', par: 2, w: 320, h: 180, seed: 302,
  tee: { x: 40, y: 90 },
  fairway: [{ pts: [[110, 92], [122, 92]], width: 10 }],
  green: { x: 170, y: 92, rx: 34, ry: 24 },
  pins: [{ x: 176, y: 88 }, { x: 160, y: 98 }, { x: 186, y: 100 }],
  bunkers: [{ x: 204, y: 120, rx: 10, ry: 4 }, { x: 134, y: 64, rx: 8, ry: 4 }],
  water: [], forests: [],
  trees: { rough: 0.08, clearance: 10, scale: 1.2, autumn: 0.3 },
  slope: { gx: 0.012, gy: -0.01, bumps: [{ x: 158, y: 98, r: 9, h: 0.25 }, { x: 190, y: 84, r: 7, h: -0.2 }] },
};

export const COURSES: Course[] = [
  { id: 'vassar', name: 'VASSAR GOLF COURSE', short: 'VASSAR GOLF', town: 'POUGHKEEPSIE', holes: VASSAR },
  ...MORE_COURSES,
  { id: 'practice', name: 'PRACTICE HOLES', short: 'PRACTICE', town: 'TEST RANGE', holes: PRACTICE },
];

/** Playing length shown to the player. */
export function holeLength(h: HoleDef): number {
  if (h.yards) return h.yards;
  return measuredLength(h);
}

/** Geometric length: tee -> along fairway -> green center (straight for par 3s). */
export function measuredLength(h: HoleDef): number {
  if (h.par === 3) return Math.round(Math.hypot(h.green.x - h.tee.x, h.green.y - h.tee.y));
  const pts: [number, number][] = [[h.tee.x, h.tee.y]];
  for (const f of h.fairway) pts.push(...f.pts);
  pts.push([h.green.x, h.green.y]);
  let d = 0;
  for (let i = 1; i < pts.length; i++) d += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return Math.round(d);
}
