// More Hudson Valley courses. Pars, yardages and handicaps are from the real scorecards
// (front nines); hole shapes are generated from a short description of each hole and are
// inspired by, not surveyed from, the real layouts.
import type { HoleDef, Course, Ell, Building, Line } from './holes';
import { CASPERKILL_FRONT_OSM, CASPERKILL_BACK_OSM } from './osm/casperkill_osm';
import { MCCANN_FRONT_OSM, MCCANN_BACK_OSM } from './osm/mccann_osm';
import { BAIRD_FRONT_OSM, BAIRD_BACK_OSM } from './osm/baird_osm';
import { BEEKMAN_TACONIC_OSM, BEEKMAN_VALLEY_OSM, BEEKMAN_HIGHLAND_OSM } from './osm/beekman_osm';
import { DINSMORE_FRONT_OSM, DINSMORE_BACK_OSM } from './osm/dinsmore_osm';
import { UNIONVALE_FRONT_OSM, UNIONVALE_BACK_OSM } from './osm/unionvale_osm';
import { REDHOOK_FRONT_OSM, REDHOOK_BACK_OSM } from './osm/redhook_osm';
import { APPLEGREENS_ONE_OSM, APPLEGREENS_TWO_OSM } from './osm/applegreens_osm';
import { WILTWYCK_FRONT_OSM, WILTWYCK_BACK_OSM } from './osm/wiltwyck_osm';
import { CENTENNIAL_FAIRWAYS_OSM, CENTENNIAL_MEADOWS_OSM, CENTENNIAL_LAKES_OSM } from './osm/centennial_osm';
import { TRUMPHV_FRONT_OSM, TRUMPHV_BACK_OSM } from './osm/trumphv_osm';
import { STONYFORD_FRONT_OSM, STONYFORD_BACK_OSM } from './osm/stonyford_osm';
import { DUTCHESS_FRONT_OSM, DUTCHESS_BACK_OSM } from './osm/dutchess_osm';
import { CRONINS_FRONT_OSM, CRONINS_BACK_OSM } from './osm/cronins_osm';

type Shape = 'S' | 'L' | 'R' | 'LR' | 'RL';
type Haz = 'creek' | 'pondFront' | 'pondLeft' | 'pondRight' | 'carry' | 'creekSide' | 'pondMid';
interface Spec {
  name: string; par: number; yards: number; hcp: number;
  /** S straight, L/R dogleg, LR/RL double dogleg (par 5s). */
  shape?: Shape;
  /** Turn per bend in degrees (default 28). */
  turn?: number;
  /** Where the (first) bend is, as a fraction of the hole (default 0.58; 0.42 for double doglegs). */
  bend?: number;
  width?: number;
  haz?: Haz[];
  /** Fairway bunkers (default 1 on par 4/5). */
  fb?: number;
  /** Greenside bunkers (default 2). */
  gb?: number;
  forest?: 'corner' | 'left' | 'right' | 'both';
  build?: { kind: Building['kind']; at: 'tee' | 'green'; side: 'L' | 'R'; w: number; h: number }[];
  specimens?: number;
  /** One huge specimen tree beside the landing area. */
  bigTree?: boolean;
}
interface Style { seed: number; trees: HoleDef['trees']; width: number; slope: number; river?: 'top' | 'bottom'; look?: HoleDef['look'] }

const rad = (d: number) => (d * Math.PI) / 180;
const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
function rand(seed: number): () => number {
  let a = seed * 2654435761 >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function gen(sp: Spec, st: Style, idx: number): HoleDef {
  const seed = st.seed + idx;
  const R = rand(seed);
  const L = sp.yards;
  const par3 = sp.par === 3;
  const shape = par3 ? 'S' : sp.shape ?? 'S';
  const turn = rad(sp.turn ?? 28);
  const bends: { at: number; t: number }[] = [];
  const b1 = (sp.bend ?? (shape.length === 2 ? 0.42 : 0.58)) * L;
  if (shape === 'L' || shape === 'R') bends.push({ at: b1, t: shape === 'R' ? turn : -turn });
  if (shape === 'LR' || shape === 'RL') {
    const s1 = shape[0] === 'R' ? 1 : -1;
    bends.push({ at: b1, t: s1 * turn }, { at: Math.min(L - 90, b1 + L * 0.3), t: -s1 * turn });
  }
  // Par 3s tilt a little so they aren't all flat left-to-right.
  const h0 = par3 ? rad((R() - 0.5) * 24) : rad((R() - 0.5) * 10);
  const heading = (s: number) => bends.reduce((h, b) => h + b.t * smooth((s - b.at + 22) / 44), h0);
  // Walk the centerline in 2-yard steps.
  const pts: [number, number, number][] = [[0, 0, h0]];
  for (let s = 2; s <= L; s += 2) {
    const [x, y] = pts[pts.length - 1];
    const h = heading(s - 1);
    pts.push([x + Math.cos(h) * 2, y + Math.sin(h) * 2, heading(s)]);
  }
  const at = (s: number) => pts[Math.max(0, Math.min(pts.length - 1, Math.round(s / 2)))];
  const side = (s: number, off: number): [number, number] => { const [x, y, h] = at(s); return [x + Math.cos(h + Math.PI / 2) * off, y + Math.sin(h + Math.PI / 2) * off]; };

  // Canvas: fit the hole with room for rough, trees and out of bounds.
  const M = 74;
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const w = Math.max(320, Math.round(maxX - minX + M * 2));
  const h = Math.max(200, Math.round(maxY - minY + M * 2));
  const ox = M - minX + (w - (maxX - minX + M * 2)) / 2, oy = M - minY + (h - (maxY - minY + M * 2)) / 2;
  const P = (p: [number, number] | [number, number, number]): [number, number] => [Math.round(p[0] + ox), Math.round(p[1] + oy)];
  const E = (p: [number, number], rx: number, ry: number): Ell => { const [x, y] = P(p); return { x, y, rx, ry }; };
  // An ellipse stretched across (perpendicular to) the line of play at s.
  const across = (s: number, len: number, thick: number): [number, number] => {
    const hh = at(s)[2];
    const horiz = Math.abs(Math.cos(hh)) > 0.7;
    return horiz ? [thick, len] : [len, thick];
  };

  const width = (sp.width ?? st.width) + (par3 ? 0 : 0);
  const fwStart = par3 ? L - 34 : 32;
  const fwEnd = par3 ? L - 16 : L - 22;
  const fairway: Line[] = [];
  const fpts: [number, number][] = [];
  for (let s = fwStart; s < fwEnd; s += par3 ? 6 : 36) fpts.push(P(at(s)));
  fpts.push(P(at(fwEnd)));
  fairway.push({ pts: fpts, width: par3 ? 18 : width });

  const gr = par3 ? 12 + (L > 170 ? 2 : 0) : L > 450 ? 15 : L > 360 ? 14 : 13;
  const g = at(L);
  const green = E([g[0], g[1]], gr, Math.round(gr * 0.82));
  const pins = [[3, -3], [-5, 3], [6, 3]].map(([dx, dy]) => ({ x: green.x + dx, y: green.y + dy }));

  // Greenside bunkers left, right and back of the green (relative to the line of play).
  const bunkers: Ell[] = [];
  const gh = g[2];
  const gbSpots = [Math.PI / 2 + 0.3, -Math.PI / 2 - 0.2, 0.5, -0.6];
  const gbN = sp.gb ?? 2;
  for (let i = 0; i < gbN; i++) {
    const a = gh + gbSpots[(i + Math.floor(R() * 2)) % gbSpots.length];
    const d = gr + 6;
    bunkers.push(E([g[0] + Math.cos(a) * d, g[1] + Math.sin(a) * d], 5 + Math.round(R() * 3), 3 + Math.round(R() * 2)));
  }
  // Fairway bunkers in the landing zone, on the outside of a dogleg when there is one.
  const fbN = par3 ? 0 : sp.fb ?? 1;
  const outside = bends.length ? -Math.sign(bends[0].t) : R() < 0.5 ? 1 : -1;
  for (let i = 0; i < fbN; i++) {
    const s = Math.min(L - 70, 220 + i * 40 + R() * 20);
    const sd = i % 2 === 0 ? outside : -outside;
    bunkers.push(E(side(s, sd * (width / 2 + 7)), 8 + Math.round(R() * 3), 4));
  }

  const water: Ell[] = [];
  const creeks: Line[] = [];
  for (const hz of sp.haz ?? []) {
    if (hz === 'pondFront') { const [rx, ry] = across(L - 30, 24, 13); water.push(E(at(L - 30) as unknown as [number, number], rx, ry)); }
    if (hz === 'pondMid') { const [rx, ry] = across(L * 0.55, Math.round(width * 0.45), 18); water.push(E(at(L * 0.55) as unknown as [number, number], rx, ry)); }
    if (hz === 'carry') { const [rx, ry] = across(L * 0.5, 26, Math.min(40, L * 0.22)); water.push(E(at(L * 0.5) as unknown as [number, number], rx, ry)); }
    if (hz === 'pondLeft' || hz === 'pondRight') {
      const sd = hz === 'pondRight' ? 1 : -1;
      water.push(E(side(L * 0.56, sd * (width / 2 + 24)), 24, 13));
    }
    if (hz === 'creek') {
      // crosses the hole short of the layup / green
      const s = par3 ? L * 0.45 : L - 95 - R() * 30;
      const [x, y, hh] = at(s);
      const nx = Math.cos(hh + Math.PI / 2), ny = Math.sin(hh + Math.PI / 2);
      const cp: [number, number][] = [];
      for (let k = -6; k <= 6; k++) cp.push(P([x + nx * k * 40 + (k % 2) * 6, y + ny * k * 40 + (k % 3) * 4]));
      creeks.push({ pts: cp, width: 6 });
    }
    if (hz === 'creekSide') {
      const sd = outside;
      const cp: [number, number][] = [];
      for (let s = 0; s <= L; s += 40) cp.push(P(side(s, sd * (width / 2 + 34 + Math.sin(s / 50) * 6))));
      creeks.push({ pts: cp, width: 5 });
    }
  }

  const forests: Ell[] = [];
  if (sp.forest === 'corner' && bends.length) {
    const b = bends[0];
    forests.push(E(side(b.at, Math.sign(b.t) * (width / 2 + 44)), 42, 32));
  }
  if (sp.forest === 'left' || sp.forest === 'both') forests.push(E(side(L * 0.5, -(width / 2 + 48)), Math.round(L * 0.28), 20));
  if (sp.forest === 'right' || sp.forest === 'both') forests.push(E(side(L * 0.5, width / 2 + 48), Math.round(L * 0.28), 20));

  const buildings: Building[] = [];
  for (const bd of sp.build ?? []) {
    const s = bd.at === 'tee' ? 0 : L;
    const [x, y] = P(side(s, (bd.side === 'R' ? 1 : -1) * (bd.at === 'tee' ? 40 : gr + 34)));
    buildings.push({ kind: bd.kind, x: Math.max(10, Math.min(w - bd.w - 10, x - bd.w / 2)), y: Math.max(10, Math.min(h - bd.h - 10, y - bd.h / 2)), w: bd.w, h: bd.h });
  }

  const paths: Line[] = [];
  const pathSide = -outside;
  const pp: [number, number][] = [];
  for (let s = 6; s <= L + 10; s += 40) pp.push(P(side(Math.min(s, L), pathSide * (width / 2 + 16 + (s > L - 40 ? gr - 4 : 0)))));
  paths.push({ pts: pp, width: 2 });

  const specimens: [number, number, number][] = [];
  for (let i = 0; i < (sp.specimens ?? 0); i++) {
    const s = L * (0.3 + 0.4 * R());
    const [x, y] = P(side(s, (R() < 0.5 ? 1 : -1) * (width / 2 + 10 + R() * 10)));
    specimens.push([x, y, 5 + Math.round(R() * 2)]);
  }

  if (sp.bigTree) { const [x, y] = P(side(L * 0.55, -outside * (width / 2 + 12))); specimens.push([x, y, 10]); }

  const k = st.slope;
  const slope = {
    gx: Math.round((R() - 0.5) * 0.028 * k * 1000) / 1000,
    gy: Math.round((R() - 0.5) * 0.028 * k * 1000) / 1000,
    bumps: [{ x: pins[Math.floor(R() * 3)].x, y: pins[0].y, r: 5 + Math.round(R() * 2), h: Math.round((R() - 0.4) * 0.4 * k * 100) / 100 }],
  };

  const [tx, ty] = P([0, 0]);
  return {
    name: sp.name, par: sp.par, yards: L, hcp: sp.hcp, w, h, seed,
    tee: { x: tx, y: ty }, fairway, green, pins, bunkers, water, creeks, buildings, paths, forests, specimens,
    trees: st.trees, slope, river: st.river, look: st.look,
  };
}

const course = (id: string, name: string, short: string, town: string, st: Style, specs: Spec[], first = 1): Course =>
  ({ id, name, short, town, first, holes: specs.map((s, i) => gen(s, st, i)) });

// Dutchess County Wave 1: Surveyed OpenStreetMap + Open-Meteo DEM geometry.
const CASPERKILL: Course = { id: 'casperkill', name: 'CASPERKILL - FRONT 9', short: 'CASPERKILL FRONT 9', town: 'POUGHKEEPSIE', first: 1, holes: CASPERKILL_FRONT_OSM };
const CASPERKILL_B: Course = { id: 'casperkill-back', name: 'CASPERKILL - BACK 9', short: 'CASPERKILL BACK 9', town: 'POUGHKEEPSIE', first: 10, holes: CASPERKILL_BACK_OSM };

const MCCANN: Course = { id: 'mccann', name: 'MCCANN MEMORIAL - FRONT 9', short: 'MCCANN FRONT 9', town: 'POUGHKEEPSIE', first: 1, holes: MCCANN_FRONT_OSM };
const MCCANN_B: Course = { id: 'mccann-back', name: 'MCCANN MEMORIAL - BACK 9', short: 'MCCANN BACK 9', town: 'POUGHKEEPSIE', first: 10, holes: MCCANN_BACK_OSM };

const BAIRD: Course = { id: 'baird', name: 'JAMES BAIRD PARK - FRONT 9', short: 'BAIRD FRONT 9', town: 'PLEASANT VALLEY', first: 1, holes: BAIRD_FRONT_OSM };
const BAIRD_B: Course = { id: 'baird-back', name: 'JAMES BAIRD PARK - BACK 9', short: 'BAIRD BACK 9', town: 'PLEASANT VALLEY', first: 10, holes: BAIRD_BACK_OSM };

const BEEKMAN: Course = { id: 'beekman', name: 'BEEKMAN - TACONIC NINE', short: 'BEEKMAN TACONIC', town: 'HOPEWELL JUNCTION', first: 1, holes: BEEKMAN_TACONIC_OSM };
const BEEKMAN_V: Course = { id: 'beekman-valley', name: 'BEEKMAN - VALLEY NINE', short: 'BEEKMAN VALLEY', town: 'HOPEWELL JUNCTION', first: 1, holes: BEEKMAN_VALLEY_OSM };
const BEEKMAN_H: Course = { id: 'beekman-highland', name: 'BEEKMAN - HIGHLAND NINE', short: 'BEEKMAN HIGHLAND', town: 'HOPEWELL JUNCTION', first: 1, holes: BEEKMAN_HIGHLAND_OSM };

const DINSMORE: Course = { id: 'dinsmore', name: 'DINSMORE - FRONT 9', short: 'DINSMORE FRONT 9', town: 'STAATSBURG', first: 1, holes: DINSMORE_FRONT_OSM };
const DINSMORE_B: Course = { id: 'dinsmore-back', name: 'DINSMORE - BACK 9', short: 'DINSMORE BACK 9', town: 'STAATSBURG', first: 10, holes: DINSMORE_BACK_OSM };

const UNION_VALE: Course = { id: 'unionvale', name: 'LINKS AT UNION VALE', short: 'UNION VALE', town: 'LAGRANGEVILLE', first: 1, holes: UNIONVALE_FRONT_OSM };
const UNION_VALE_B: Course = { id: 'unionvale-back', name: 'LINKS AT UNION VALE - BACK 9', short: 'UNION VALE BACK 9', town: 'LAGRANGEVILLE', first: 10, holes: UNIONVALE_BACK_OSM };

const RED_HOOK: Course = { id: 'redhook', name: 'RED HOOK GOLF CLUB', short: 'RED HOOK', town: 'RED HOOK', first: 1, holes: REDHOOK_FRONT_OSM };
const RED_HOOK_B: Course = { id: 'redhook-back', name: 'RED HOOK GOLF CLUB - BACK 9', short: 'RED HOOK BACK 9', town: 'RED HOOK', first: 10, holes: REDHOOK_BACK_OSM };

// ---------------------------------------------------------------- Wave 2 (Surveyed OpenStreetMap + Open-Meteo DEM)
const APPLE_GREENS: Course = { id: 'applegreens', name: 'APPLE GREENS - ONE NINE', short: 'APPLE GREENS', town: 'HIGHLAND', first: 1, holes: APPLEGREENS_ONE_OSM };
const APPLE_GREENS_B: Course = { id: 'applegreens-back', name: 'APPLE GREENS - TWO NINE', short: 'APPLE GREENS TWO', town: 'HIGHLAND', first: 10, holes: APPLEGREENS_TWO_OSM };

const WILTWYCK: Course = { id: 'wiltwyck', name: 'WILTWYCK GOLF CLUB', short: 'WILTWYCK', town: 'KINGSTON', first: 1, holes: WILTWYCK_FRONT_OSM };
const WILTWYCK_B: Course = { id: 'wiltwyck-back', name: 'WILTWYCK - BACK 9', short: 'WILTWYCK BACK 9', town: 'KINGSTON', first: 10, holes: WILTWYCK_BACK_OSM };

const CENTENNIAL: Course = { id: 'centennial', name: 'CENTENNIAL - FAIRWAYS NINE', short: 'CENTENNIAL', town: 'CARMEL', first: 1, holes: CENTENNIAL_FAIRWAYS_OSM };
const CENTENNIAL_M: Course = { id: 'centennial-meadows', name: 'CENTENNIAL - MEADOWS NINE', short: 'CENTENNIAL MEADOWS', town: 'CARMEL', first: 1, holes: CENTENNIAL_MEADOWS_OSM };
const CENTENNIAL_L: Course = { id: 'centennial-lakes', name: 'CENTENNIAL - LAKES NINE', short: 'CENTENNIAL LAKES', town: 'CARMEL', first: 1, holes: CENTENNIAL_LAKES_OSM };

const TRUMP_HV: Course = { id: 'trumphv', name: 'TRUMP NATIONAL HUDSON VALLEY', short: 'TRUMP NATIONAL', town: 'HOPEWELL JUNCTION', first: 1, holes: TRUMPHV_FRONT_OSM };
const TRUMP_HV_B: Course = { id: 'trumphv-back', name: 'TRUMP NATIONAL - BACK 9', short: 'TRUMP HV BACK 9', town: 'HOPEWELL JUNCTION', first: 10, holes: TRUMPHV_BACK_OSM };

const STONY_FORD: Course = { id: 'stonyford', name: 'STONY FORD GOLF COURSE', short: 'STONY FORD', town: 'MONTGOMERY', first: 1, holes: STONYFORD_FRONT_OSM };
const STONY_FORD_B: Course = { id: 'stonyford-back', name: 'STONY FORD - BACK 9', short: 'STONY FORD BACK 9', town: 'MONTGOMERY', first: 10, holes: STONYFORD_BACK_OSM };

// ---------------------------------------------------------------- Heritage & Road Trip Courses
const DUTCHESS: Course = { id: 'dutchess', name: 'DUTCHESS (HERITAGE) - FRONT 9', short: 'DUTCHESS FRONT 9', town: 'POUGHKEEPSIE', first: 1, holes: DUTCHESS_FRONT_OSM };
const DUTCHESS_B: Course = { id: 'dutchess-back', name: 'DUTCHESS (HERITAGE) - BACK 9', short: 'DUTCHESS BACK 9', town: 'POUGHKEEPSIE', first: 10, holes: DUTCHESS_BACK_OSM };

const CRONINS: Course = { id: 'cronins', name: "CRONIN'S (ROAD TRIP) - FRONT 9", short: "CRONIN'S FRONT 9", town: 'WARRENSBURG', first: 1, holes: CRONINS_FRONT_OSM };
const CRONINS_B: Course = { id: 'cronins-back', name: "CRONIN'S (ROAD TRIP) - BACK 9", short: "CRONIN'S BACK 9", town: 'WARRENSBURG', first: 10, holes: CRONINS_BACK_OSM };

// The Powelton Club, Newburgh: founded 1892, private; Devereux Emmet greens that are wild and
// sloping, big old trees above the Hudson in Balmville.
const POWELTON = course('powelton', 'THE POWELTON CLUB', 'POWELTON', 'NEWBURGH',
  { seed: 1600, width: 30, slope: 1.6, river: 'top', trees: { rough: 0.1, clearance: 8, scale: 1.4, autumn: 0.55 } }, [
  { name: 'BALMVILLE', par: 4, yards: 347, hcp: 7, shape: 'R', turn: 16, specimens: 2, build: [{ kind: 'clubhouse', at: 'tee', side: 'L', w: 54, h: 30 }] },
  { name: 'SHORT FOUR', par: 4, yards: 236, hcp: 17, gb: 3 },
  { name: 'EMMET', par: 3, yards: 179, hcp: 11, gb: 3 },
  { name: 'THE LONG ONE', par: 5, yards: 421, hcp: 15, shape: 'L', turn: 18, fb: 2 },
  { name: 'RIVER VIEW', par: 4, yards: 376, hcp: 3, shape: 'R', turn: 22, specimens: 2 },
  { name: '1892', par: 4, yards: 327, hcp: 5, shape: 'L', turn: 20, forest: 'corner' },
  { name: 'PUNCHBOWL', par: 3, yards: 171, hcp: 9, gb: 3 },
  { name: 'OLD OAKS', par: 4, yards: 317, hcp: 13, specimens: 3 },
  { name: 'THE CLUBHOUSE', par: 4, yards: 393, hcp: 1, shape: 'R', turn: 18, fb: 2, build: [{ kind: 'clubhouse', at: 'green', side: 'L', w: 54, h: 30 }] },
]);

export const MORE_COURSES: Course[] = [CASPERKILL, CASPERKILL_B, MCCANN, MCCANN_B, BAIRD, BAIRD_B, BEEKMAN, BEEKMAN_V, BEEKMAN_H, DINSMORE, DINSMORE_B,
  UNION_VALE, UNION_VALE_B, RED_HOOK, RED_HOOK_B, APPLE_GREENS, APPLE_GREENS_B, WILTWYCK, WILTWYCK_B, CENTENNIAL, CENTENNIAL_M, CENTENNIAL_L,
  TRUMP_HV, TRUMP_HV_B, STONY_FORD, STONY_FORD_B, POWELTON, DUTCHESS, DUTCHESS_B, CRONINS, CRONINS_B];
