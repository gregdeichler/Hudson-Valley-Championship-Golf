import { MORE_COURSES } from './courses';
import { VASSAR_OSM } from './vassar_osm';
// Course + hole definitions. Units are yards; 1 yard = 1 pixel at normal zoom.
// x grows to the right (toward the green on most holes), y grows downward.

export interface Pt { x: number; y: number }
export interface Ell { x: number; y: number; rx: number; ry: number }
export interface Bump { x: number; y: number; r: number; h: number }
export interface Line { pts: [number, number][]; width: number; freeDrop?: boolean }
export type Poly = [number, number][];
export interface Building { x: number; y: number; w: number; h: number; kind: 'brick' | 'fieldhouse' | 'house' | 'clubhouse' | 'barn' | 'silo' | 'mansion' }
export interface BuildingPoly { poly: Poly; kind: Building['kind'] }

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
  /** Optional 6x4 DEM elevation grid in yards relative to hole.tee (row-major). */
  elev?: { cols: number; rows: number; data: number[] };
  /** A river beyond the out-of-bounds line along one edge (scenery). */
  river?: 'top' | 'bottom';
  /** Optional exact surveyed polygon geometry (e.g. imported from OpenStreetMap). */
  fairwayPolys?: Poly[];
  greenPoly?: Poly;
  bunkerPolys?: Poly[];
  waterPolys?: Poly[];
  teePolys?: Poly[];
  forestPolys?: Poly[];
  buildingPolys?: BuildingPoly[];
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
// Vassar Golf Course, Poughkeepsie (surveyed OpenStreetMap geometry + real
// pars, white-tee yardages, handicaps, and DEM-derived green slopes).
// ---------------------------------------------------------------------------
const VASSAR: HoleDef[] = VASSAR_OSM;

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
