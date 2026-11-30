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

// ---------------------------------------------------------------- Wave 2 (procedural until surveyed)

// Apple Greens, Highland: family-run since 1995; the One nine winds through apple orchards
// on flat land, with lots of doglegs to the left.
const APPLE_GREENS = course('applegreens', 'APPLE GREENS - ONE NINE', 'APPLE GREENS', 'HIGHLAND',
  { seed: 1100, width: 32, slope: 1.0, trees: { rough: 0.16, clearance: 8, scale: 1.0, autumn: 0.35, apples: 0.6 } }, [
  { name: 'SOUTH STREET', par: 4, yards: 401, hcp: 11, shape: 'L', turn: 18, build: [{ kind: 'clubhouse', at: 'tee', side: 'R', w: 48, h: 28 }, { kind: 'barn', at: 'green', side: 'L', w: 30, h: 24 }] },
  { name: 'MACINTOSH', par: 4, yards: 360, hcp: 9, shape: 'L', turn: 24, forest: 'corner' },
  { name: 'CORTLAND', par: 3, yards: 185, hcp: 15, gb: 2 },
  { name: 'THE LONG ROW', par: 5, yards: 610, hcp: 1, shape: 'LR', fb: 3 },
  { name: 'EMPIRE', par: 3, yards: 156, hcp: 17, haz: ['pondFront'] },
  { name: 'HONEYCRISP', par: 5, yards: 538, hcp: 5, shape: 'L', turn: 20, fb: 2 },
  { name: 'CIDER MILL', par: 4, yards: 350, hcp: 13, shape: 'R', turn: 18 },
  { name: 'THE PICKERS', par: 4, yards: 364, hcp: 7, shape: 'L', turn: 26, forest: 'corner' },
  { name: 'FARM STAND', par: 4, yards: 445, hcp: 3, shape: 'L', turn: 16, fb: 2, build: [{ kind: 'barn', at: 'green', side: 'R', w: 34, h: 28 }] },
]);

// Wiltwyck, Kingston: Robert Trent Jones Sr., 1954; once private, now open to the public.
// Big bunkers, rolling parkland, the Catskills behind.
const WILTWYCK = course('wiltwyck', 'WILTWYCK GOLF CLUB', 'WILTWYCK', 'KINGSTON',
  { seed: 1200, width: 32, slope: 1.35, trees: { rough: 0.12, clearance: 8, scale: 1.3, autumn: 0.5, pines: 0.15 } }, [
  { name: 'STEWARD LANE', par: 4, yards: 415, hcp: 5, shape: 'R', turn: 14, fb: 2, build: [{ kind: 'clubhouse', at: 'tee', side: 'L', w: 52, h: 30 }] },
  { name: 'THE REACH', par: 5, yards: 502, hcp: 17, shape: 'LR', fb: 2 },
  { name: 'ESOPUS', par: 4, yards: 394, hcp: 9, haz: ['creek'] },
  { name: 'RTJ', par: 4, yards: 395, hcp: 1, shape: 'L', turn: 24, forest: 'corner', fb: 2, gb: 3 },
  { name: 'LONG THREE', par: 3, yards: 210, hcp: 11, gb: 3 },
  { name: 'CATSKILL', par: 4, yards: 362, hcp: 13, shape: 'R', turn: 20 },
  { name: 'THE MARATHON', par: 5, yards: 572, hcp: 7, shape: 'RL', fb: 3, haz: ['pondRight'] },
  { name: 'SHORT HOLE', par: 3, yards: 181, hcp: 15, haz: ['carry'] },
  { name: 'HOMEWARD', par: 4, yards: 440, hcp: 3, shape: 'L', turn: 18, fb: 2, build: [{ kind: 'clubhouse', at: 'green', side: 'R', w: 52, h: 30 }] },
]);

// Centennial, Carmel: Larry Nelson, 1998, 27 holes; rolling hills, ponds and natural rock
// outcroppings. This is the Fairways nine.
const CENTENNIAL = course('centennial', 'CENTENNIAL - FAIRWAYS NINE', 'CENTENNIAL', 'CARMEL',
  { seed: 1300, width: 30, slope: 1.35, trees: { rough: 0.13, clearance: 7, scale: 1.3, autumn: 0.5, rocks: 0.18 } }, [
  { name: 'SIMPSON ROAD', par: 4, yards: 366, hcp: 9, shape: 'L', turn: 16, build: [{ kind: 'clubhouse', at: 'tee', side: 'R', w: 52, h: 30 }] },
  { name: 'OUTCROP', par: 5, yards: 512, hcp: 3, shape: 'RL', fb: 2, forest: 'corner' },
  { name: 'NELSON', par: 4, yards: 414, hcp: 1, shape: 'R', turn: 24, haz: ['pondRight'] },
  { name: 'GRANITE', par: 4, yards: 325, hcp: 15, shape: 'L', turn: 30 },
  { name: 'THE LEDGE', par: 3, yards: 194, hcp: 11, haz: ['carry'] },
  { name: 'PUTNAM', par: 4, yards: 387, hcp: 7, haz: ['creek'] },
  { name: 'STONE WALL', par: 3, yards: 169, hcp: 17, gb: 3 },
  { name: 'THE HILLS', par: 5, yards: 458, hcp: 13, shape: 'LR', fb: 2 },
  { name: 'LAST POND', par: 4, yards: 407, hcp: 5, shape: 'R', turn: 18, haz: ['pondFront'], build: [{ kind: 'clubhouse', at: 'green', side: 'L', w: 52, h: 30 }] },
]);

// Trump National Hudson Valley, Hopewell Junction (formerly Branton Woods): a former bison farm
// with three lakes and lots of bunkers.
const TRUMP_HV = course('trumphv', 'TRUMP NATIONAL HUDSON VALLEY', 'TRUMP NATIONAL', 'HOPEWELL JUNCTION',
  { seed: 1400, width: 34, slope: 1.3, trees: { rough: 0.08, clearance: 10, scale: 1.3, autumn: 0.45 } }, [
  { name: 'STORMVILLE RD', par: 4, yards: 406, hcp: 5, fb: 2, gb: 3, build: [{ kind: 'clubhouse', at: 'tee', side: 'L', w: 56, h: 32 }] },
  { name: 'BISON FARM', par: 5, yards: 562, hcp: 1, shape: 'LR', fb: 3, haz: ['pondLeft'] },
  { name: 'FIRST LAKE', par: 3, yards: 156, hcp: 17, haz: ['carry'], gb: 2 },
  { name: 'THE VALLEY', par: 5, yards: 514, hcp: 9, shape: 'R', turn: 16, fb: 3 },
  { name: 'MEADOW', par: 4, yards: 365, hcp: 7, shape: 'L', turn: 20, fb: 2 },
  { name: 'SECOND LAKE', par: 4, yards: 376, hcp: 3, shape: 'R', turn: 22, haz: ['pondRight'], gb: 3 },
  { name: 'FOOTHILLS', par: 3, yards: 171, hcp: 13, gb: 4 },
  { name: 'THE STREAM', par: 4, yards: 318, hcp: 15, haz: ['creek'], fb: 2 },
  { name: 'THIRD LAKE', par: 4, yards: 364, hcp: 11, shape: 'L', turn: 18, haz: ['pondFront'], build: [{ kind: 'clubhouse', at: 'green', side: 'R', w: 56, h: 32 }] },
]);

// Stony Ford, Montgomery: Orange County's course, Hal Purdy 1968; lots of doglegs,
// tight neighboring fairways and solid par 3s.
const STONY_FORD = course('stonyford', 'STONY FORD GOLF COURSE', 'STONY FORD', 'MONTGOMERY',
  { seed: 1500, width: 30, slope: 1.1, trees: { rough: 0.15, clearance: 6, scale: 1.25, autumn: 0.5 } }, [
  { name: 'ROUTE 416', par: 5, yards: 489, hcp: 3, shape: 'R', turn: 16, fb: 2, build: [{ kind: 'clubhouse', at: 'tee', side: 'L', w: 48, h: 28 }] },
  { name: 'DOGLEG ONE', par: 4, yards: 357, hcp: 5, shape: 'L', turn: 28, forest: 'corner' },
  { name: 'THE HARD ONE', par: 4, yards: 421, hcp: 1, shape: 'R', turn: 26, forest: 'corner', fb: 2 },
  { name: 'BIG THREE', par: 3, yards: 230, hcp: 17, gb: 2 },
  { name: 'DOGLEG TWO', par: 4, yards: 362, hcp: 11, shape: 'R', turn: 30, forest: 'corner' },
  { name: 'WALLKILL', par: 4, yards: 425, hcp: 9, shape: 'L', turn: 20, haz: ['creek'] },
  { name: 'OVER THE POND', par: 3, yards: 208, hcp: 13, haz: ['carry'] },
  { name: 'NEIGHBORS', par: 4, yards: 363, hcp: 15, shape: 'L', turn: 24, forest: 'both' },
  { name: 'COUNTY LINE', par: 5, yards: 475, hcp: 7, shape: 'RL', fb: 2, build: [{ kind: 'clubhouse', at: 'green', side: 'R', w: 48, h: 28 }] },
]);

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
  UNION_VALE, UNION_VALE_B, RED_HOOK, RED_HOOK_B, APPLE_GREENS, WILTWYCK, CENTENNIAL, TRUMP_HV, STONY_FORD, POWELTON];
