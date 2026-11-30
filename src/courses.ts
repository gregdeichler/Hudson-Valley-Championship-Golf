// More Hudson Valley courses. Pars, yardages and handicaps are from the real scorecards
// (front nines); hole shapes are generated from a short description of each hole and are
// inspired by, not surveyed from, the real layouts.
import type { HoleDef, Course, Ell, Building, Line } from './holes';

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
const back = (st: Style): Style => ({ ...st, seed: st.seed + 50 });

// Casperkill: Robert Trent Jones Sr., 1944, the old IBM Country Club. Rolling, tough greens,
// par 3s over water, the Casper Kill winding through, geese everywhere.
const CASPER_ST: Style = { seed: 400, width: 32, slope: 1.45, trees: { rough: 0.1, clearance: 8, scale: 1.3, autumn: 0.45 } };
const CASPERKILL = course('casperkill', 'CASPERKILL - FRONT 9', 'CASPERKILL FRONT 9', 'POUGHKEEPSIE', CASPER_ST, [
    { name: 'SOUTH ROAD', par: 5, yards: 508, hcp: 11, shape: 'RL', fb: 2, build: [{ kind: 'clubhouse', at: 'tee', side: 'L', w: 46, h: 28 }] },
    { name: 'BIG BLUE', par: 4, yards: 416, hcp: 1, shape: 'L', turn: 24, haz: ['creek'], forest: 'corner', gb: 3 },
    { name: 'OVER THE KILL', par: 3, yards: 204, hcp: 9, haz: ['carry'], gb: 2 },
    { name: 'THE TERRACE', par: 4, yards: 331, hcp: 13, shape: 'R', turn: 20 },
    { name: 'TRENT\'S RIDGE', par: 5, yards: 536, hcp: 15, shape: 'LR', fb: 2, haz: ['creekSide'] },
    { name: 'SHORT FOUR', par: 4, yards: 338, hcp: 17, gb: 3 },
    { name: 'THE GAUNTLET', par: 4, yards: 396, hcp: 3, shape: 'R', turn: 30, forest: 'corner', fb: 2 },
    { name: 'GOOSE POND', par: 3, yards: 179, hcp: 7, haz: ['carry'], gb: 1 },
    { name: 'HOMEWARD', par: 4, yards: 353, hcp: 5, shape: 'L', haz: ['pondRight'], build: [{ kind: 'clubhouse', at: 'green', side: 'R', w: 46, h: 28 }] },
  ]);

// McCann Memorial: municipal parkland off Wilbur Blvd (W. F. Mitchell, 1972).
const MCCANN_ST: Style = { seed: 500, width: 34, slope: 1.1, trees: { rough: 0.12, clearance: 9, scale: 1.25, autumn: 0.5 } };
const MCCANN = course('mccann', 'MCCANN MEMORIAL - FRONT 9', 'MCCANN FRONT 9', 'POUGHKEEPSIE', MCCANN_ST, [
    { name: 'WILBUR BLVD', par: 4, yards: 388, hcp: 9, shape: 'R', turn: 18, build: [{ kind: 'clubhouse', at: 'tee', side: 'L', w: 50, h: 30 }] },
    { name: 'THE TRUST', par: 5, yards: 499, hcp: 15, shape: 'LR', fb: 2 },
    { name: 'MITCHELL', par: 4, yards: 429, hcp: 1, shape: 'L', turn: 26, haz: ['pondLeft'], forest: 'corner' },
    { name: 'LONG HAUL', par: 5, yards: 491, hcp: 13, shape: 'R', fb: 2, haz: ['creek'] },
    { name: 'THE POND', par: 3, yards: 184, hcp: 3, haz: ['carry'], gb: 2 },
    { name: 'SPACKENKILL', par: 4, yards: 317, hcp: 5, shape: 'L', turn: 34, forest: 'corner', gb: 3 },
    { name: 'MAPLES', par: 4, yards: 333, hcp: 11, specimens: 3 },
    { name: 'SHORT STUFF', par: 3, yards: 149, hcp: 17, gb: 3 },
    { name: 'NINTH', par: 4, yards: 393, hcp: 7, shape: 'R', haz: ['pondRight'], build: [{ kind: 'clubhouse', at: 'green', side: 'L', w: 50, h: 30 }] },
  ]);

// James Baird State Park: Robert Trent Jones Sr., 1948, laid out on flat old farmland.
// Wide and open, long par 5s, barns and a silo, rows of pines.
const BAIRD_ST: Style = { seed: 600, width: 40, slope: 0.9, trees: { rough: 0.05, clearance: 14, scale: 1.25, autumn: 0.35, pines: 0.4 } };
const BAIRD = course('baird', 'JAMES BAIRD PARK - FRONT 9', 'BAIRD FRONT 9', 'PLEASANT VALLEY', BAIRD_ST, [
    { name: 'FREEDOM ROAD', par: 4, yards: 402, hcp: 12, build: [{ kind: 'clubhouse', at: 'tee', side: 'L', w: 48, h: 28 }] },
    { name: 'THE FARM', par: 5, yards: 500, hcp: 8, shape: 'R', turn: 18, fb: 2, build: [{ kind: 'barn', at: 'green', side: 'R', w: 34, h: 28 }, { kind: 'silo', at: 'green', side: 'L', w: 12, h: 26 }] },
    { name: 'SHORT HOP', par: 3, yards: 126, hcp: 18, gb: 3 },
    { name: 'THE LONG ONE', par: 5, yards: 552, hcp: 4, shape: 'L', turn: 16, fb: 3 },
    { name: 'LONG IRON', par: 3, yards: 229, hcp: 10, gb: 2 },
    { name: 'HAYFIELD', par: 4, yards: 430, hcp: 6, shape: 'R', turn: 22, haz: ['pondRight'], build: [{ kind: 'barn', at: 'tee', side: 'R', w: 30, h: 24 }] },
    { name: 'JONES\'S TEST', par: 4, yards: 461, hcp: 2, shape: 'L', turn: 20, fb: 2, forest: 'corner' },
    { name: 'PINE ROW', par: 3, yards: 159, hcp: 16, haz: ['pondFront'] },
    { name: 'BACK TO BARN', par: 4, yards: 361, hcp: 14, shape: 'R', build: [{ kind: 'silo', at: 'green', side: 'R', w: 12, h: 26 }] },
  ]);

// Beekman, Taconic nine: in the Taconic foothills; narrow fairways and tricky water
// (the 6th has water in front of the green). Pines and dogwoods.
const BEEKMAN_ST: Style = { seed: 700, width: 26, slope: 1.2, trees: { rough: 0.16, clearance: 6, scale: 1.25, autumn: 0.4, pines: 0.3 } };
const BEEKMAN = course('beekman', 'BEEKMAN - TACONIC NINE', 'BEEKMAN TACONIC', 'HOPEWELL JUNCTION', BEEKMAN_ST, [
    { name: 'STORMVILLE', par: 3, yards: 168, hcp: 5, gb: 2, build: [{ kind: 'clubhouse', at: 'tee', side: 'L', w: 48, h: 28 }] },
    { name: 'TACONIC', par: 5, yards: 454, hcp: 15, shape: 'RL', fb: 2, forest: 'both' },
    { name: 'THE NARROWS', par: 4, yards: 386, hcp: 7, width: 22, forest: 'both', haz: ['creek'] },
    { name: 'DOGWOOD', par: 3, yards: 165, hcp: 13, haz: ['carry'] },
    { name: 'THE CLIMB', par: 4, yards: 430, hcp: 1, shape: 'L', turn: 26, forest: 'corner', fb: 2 },
    { name: 'THE MOAT', par: 5, yards: 466, hcp: 11, shape: 'R', turn: 20, haz: ['pondFront'], fb: 2 },
    { name: 'HOPEWELL', par: 4, yards: 312, hcp: 9, shape: 'R', turn: 36, forest: 'corner' },
    { name: 'BERKSHIRE', par: 4, yards: 353, hcp: 17, haz: ['pondLeft'] },
    { name: 'LAST CALL', par: 4, yards: 391, hcp: 3, shape: 'L', haz: ['creekSide'], build: [{ kind: 'clubhouse', at: 'green', side: 'R', w: 48, h: 28 }] },
  ]);

// Dinsmore (Mills-Norrie State Park): one of the oldest courses in the country, 1890s.
// No water hazards; big old trees, the Hudson beyond the boundary and the Staatsburgh mansion.
const DINSMORE_ST: Style = { seed: 800, width: 34, slope: 1.0, river: 'top', trees: { rough: 0.06, clearance: 10, scale: 1.35, autumn: 0.5 } };
const DINSMORE = course('dinsmore', 'DINSMORE - FRONT 9', 'DINSMORE FRONT 9', 'STAATSBURG', DINSMORE_ST, [
    { name: 'ALBANY POST', par: 5, yards: 462, hcp: 11, shape: 'R', turn: 16, specimens: 2, build: [{ kind: 'clubhouse', at: 'tee', side: 'R', w: 44, h: 26 }] },
    { name: 'HUDSON VIEW', par: 3, yards: 138, hcp: 15, gb: 2 },
    { name: 'THE MANSION', par: 4, yards: 372, hcp: 5, shape: 'L', turn: 20, specimens: 2, build: [{ kind: 'mansion', at: 'green', side: 'R', w: 72, h: 36 }] },
    { name: 'CATSKILLS', par: 3, yards: 120, hcp: 13, gb: 3 },
    { name: 'OLD COURSE', par: 4, yards: 301, hcp: 7, shape: 'R', turn: 24, specimens: 3 },
    { name: 'WEE ONE', par: 3, yards: 84, hcp: 17, gb: 2 },
    { name: 'NORRIE', par: 5, yards: 460, hcp: 9, shape: 'LR', fb: 2, specimens: 2 },
    { name: 'GILDED AGE', par: 3, yards: 181, hcp: 3, gb: 3 },
    { name: 'STAATSBURG', par: 4, yards: 372, hcp: 1, shape: 'R', turn: 22, forest: 'corner', specimens: 2, build: [{ kind: 'clubhouse', at: 'green', side: 'L', w: 44, h: 26 }] },
  ]);

// ---------------------------------------------------------------- back nines

// Casperkill holes 10-18 (blue tees). 18's yardage is the course total minus the other 17.
const CASPERKILL_B = course('casperkill-back', 'CASPERKILL - BACK 9', 'CASPERKILL BACK 9', 'POUGHKEEPSIE', back(CASPER_ST), [
  { name: 'THE TURN', par: 5, yards: 511, hcp: 6, shape: 'LR', fb: 2, build: [{ kind: 'clubhouse', at: 'tee', side: 'R', w: 46, h: 28 }] },
  { name: 'MONSTER', par: 4, yards: 445, hcp: 2, shape: 'R', turn: 22, forest: 'corner', haz: ['creek'] },
  { name: 'ISLAND VIEW', par: 3, yards: 208, hcp: 14, haz: ['carry'] },
  { name: 'UPHILL', par: 4, yards: 417, hcp: 8, shape: 'L', turn: 18, fb: 2 },
  { name: 'GEESE CROSSING', par: 4, yards: 357, hcp: 16, haz: ['pondLeft'] },
  { name: 'THE BOWL', par: 4, yards: 393, hcp: 12, shape: 'R', turn: 26 },
  { name: 'SHORT IRON', par: 3, yards: 182, hcp: 18, haz: ['pondFront'] },
  { name: 'THE KILL AGAIN', par: 4, yards: 425, hcp: 4, shape: 'L', turn: 24, haz: ['creekSide'], forest: 'corner' },
  { name: 'FINISHING FIVE', par: 5, yards: 491, hcp: 10, shape: 'RL', fb: 2, build: [{ kind: 'clubhouse', at: 'green', side: 'L', w: 46, h: 28 }] },
], 10);

// McCann holes 10-18 (blue tees). 18's yardage is the course total minus the other 17.
const MCCANN_B = course('mccann-back', 'MCCANN MEMORIAL - BACK 9', 'MCCANN BACK 9', 'POUGHKEEPSIE', back(MCCANN_ST), [
  { name: 'BACK OUT', par: 4, yards: 401, hcp: 2, shape: 'L', turn: 22, forest: 'corner', build: [{ kind: 'clubhouse', at: 'tee', side: 'R', w: 50, h: 30 }] },
  { name: 'OAK ALLEY', par: 4, yards: 399, hcp: 6, forest: 'both', specimens: 2 },
  { name: 'POND SHOT', par: 3, yards: 188, hcp: 14, haz: ['carry'] },
  { name: 'DOGLEG', par: 4, yards: 411, hcp: 10, shape: 'R', turn: 30, forest: 'corner' },
  { name: 'THE LONGEST', par: 5, yards: 548, hcp: 12, shape: 'LR', fb: 3 },
  { name: 'LITTLE ONE', par: 3, yards: 143, hcp: 18, gb: 3 },
  { name: 'CREEKSIDE', par: 4, yards: 353, hcp: 8, haz: ['creekSide'] },
  { name: 'GO FOR IT', par: 5, yards: 475, hcp: 16, shape: 'R', haz: ['pondFront'] },
  { name: 'HOME HOLE', par: 4, yards: 423, hcp: 4, shape: 'L', fb: 2, build: [{ kind: 'clubhouse', at: 'green', side: 'R', w: 50, h: 30 }] },
], 10);

// James Baird holes 10-18 (blue tees); the par-5 13th is the course's hardest hole.
const BAIRD_B = course('baird-back', 'JAMES BAIRD PARK - BACK 9', 'BAIRD BACK 9', 'PLEASANT VALLEY', back(BAIRD_ST), [
  { name: 'SILO VIEW', par: 5, yards: 537, hcp: 7, shape: 'R', turn: 16, fb: 2, build: [{ kind: 'silo', at: 'tee', side: 'L', w: 12, h: 26 }] },
  { name: 'CORNFIELD', par: 4, yards: 398, hcp: 11, shape: 'L', turn: 18 },
  { name: 'LONG THREE', par: 3, yards: 216, hcp: 5, gb: 3 },
  { name: 'THE BEAST', par: 5, yards: 560, hcp: 1, shape: 'LR', turn: 24, fb: 3, haz: ['creek'], forest: 'corner' },
  { name: 'PASTURE', par: 4, yards: 360, hcp: 15, build: [{ kind: 'barn', at: 'green', side: 'R', w: 34, h: 28 }] },
  { name: 'PINE GAP', par: 3, yards: 214, hcp: 9, gb: 2 },
  { name: 'EASY FIVE', par: 5, yards: 487, hcp: 17, shape: 'R', fb: 2 },
  { name: 'FENCE LINE', par: 4, yards: 397, hcp: 13, shape: 'L', turn: 20, haz: ['pondLeft'] },
  { name: 'BARN DOOR', par: 4, yards: 389, hcp: 3, shape: 'R', turn: 22, fb: 2, build: [{ kind: 'clubhouse', at: 'green', side: 'L', w: 48, h: 28 }] },
], 10);

// Beekman's Valley nine: rolling, with one of the country's largest oak trees on the 6th.
const BEEKMAN_V = course('beekman-valley', 'BEEKMAN - VALLEY NINE', 'BEEKMAN VALLEY', 'HOPEWELL JUNCTION', { ...BEEKMAN_ST, seed: 720, width: 30 }, [
  { name: 'VALLEY ROAD', par: 4, yards: 384, hcp: 5, shape: 'R', turn: 18, build: [{ kind: 'clubhouse', at: 'tee', side: 'L', w: 48, h: 28 }] },
  { name: 'LONG CARRY', par: 3, yards: 217, hcp: 13, haz: ['carry'] },
  { name: 'ROLLER', par: 5, yards: 473, hcp: 11, shape: 'LR', fb: 2 },
  { name: 'SIDEHILL', par: 4, yards: 340, hcp: 7, shape: 'L', turn: 22 },
  { name: 'DIP', par: 3, yards: 182, hcp: 17, gb: 3 },
  { name: 'THE BIG OAK', par: 5, yards: 457, hcp: 15, shape: 'R', turn: 18, bigTree: true, fb: 2 },
  { name: 'MEADOW', par: 4, yards: 402, hcp: 9, haz: ['creek'] },
  { name: 'NARROW GATE', par: 4, yards: 340, hcp: 1, width: 24, forest: 'both', shape: 'L', turn: 16 },
  { name: 'BACK HOME', par: 3, yards: 187, hcp: 3, haz: ['pondFront'] },
]);

// Beekman's Highland nine climbs over 500 feet toward Stormville Mountain; the par-3 4th,
// lined with dogwoods, is the signature hole. Handicaps estimated (not on the sources found).
const BEEKMAN_H = course('beekman-highland', 'BEEKMAN - HIGHLAND NINE', 'BEEKMAN HIGHLAND', 'HOPEWELL JUNCTION', { ...BEEKMAN_ST, seed: 740, width: 28, trees: { rough: 0.14, clearance: 6, scale: 1.25, autumn: 0.5, pines: 0.25 } }, [
  { name: 'FIRST CLIMB', par: 4, yards: 343, hcp: 9, shape: 'L', turn: 18, build: [{ kind: 'clubhouse', at: 'tee', side: 'R', w: 48, h: 28 }] },
  { name: 'SWITCHBACK', par: 4, yards: 302, hcp: 13, shape: 'R', turn: 34, forest: 'corner' },
  { name: 'HIGH ROAD', par: 5, yards: 510, hcp: 5, shape: 'LR', fb: 2 },
  { name: 'THE DOGWOODS', par: 3, yards: 172, hcp: 15, haz: ['carry'], gb: 2 },
  { name: 'SUMMIT', par: 5, yards: 559, hcp: 1, shape: 'RL', fb: 3, forest: 'corner' },
  { name: 'LOOKOUT', par: 4, yards: 312, hcp: 11, shape: 'L', turn: 26 },
  { name: 'STORMVILLE MTN', par: 4, yards: 389, hcp: 3, forest: 'both' },
  { name: 'DOWNHILL THREE', par: 3, yards: 160, hcp: 17, gb: 3 },
  { name: 'THE DESCENT', par: 4, yards: 395, hcp: 7, shape: 'R', turn: 20, haz: ['pondRight'], build: [{ kind: 'clubhouse', at: 'green', side: 'L', w: 48, h: 28 }] },
]);

// Dinsmore holes 10-18: pars and handicaps from the scorecard; yardages approximate
// (the forward-tee yardages scaled to the regulation tees' back-nine total).
const DINSMORE_B = course('dinsmore-back', 'DINSMORE - BACK 9', 'DINSMORE BACK 9', 'STAATSBURG', back(DINSMORE_ST), [
  { name: 'RIVER ROAD', par: 4, yards: 408, hcp: 8, shape: 'L', turn: 16, specimens: 2 },
  { name: 'OLD ELM', par: 4, yards: 340, hcp: 6, specimens: 3 },
  { name: 'MILLS', par: 5, yards: 489, hcp: 12, shape: 'RL', fb: 2 },
  { name: 'PURDY', par: 4, yards: 374, hcp: 16, shape: 'R', turn: 20 },
  { name: 'THE PUNCHBOWL', par: 3, yards: 163, hcp: 18, gb: 3 },
  { name: 'WEST VIEW', par: 4, yards: 435, hcp: 2, shape: 'L', turn: 22, forest: 'corner' },
  { name: 'LONG WALK', par: 5, yards: 510, hcp: 10, shape: 'LR', fb: 2, specimens: 2 },
  { name: 'MANSION GATE', par: 3, yards: 197, hcp: 4, gb: 2, build: [{ kind: 'mansion', at: 'green', side: 'R', w: 72, h: 36 }] },
  { name: 'LAST ONE', par: 4, yards: 340, hcp: 14, shape: 'R', specimens: 2, build: [{ kind: 'clubhouse', at: 'green', side: 'L', w: 44, h: 26 }] },
], 10);

// ---------------------------------------------------------------- more of the valley (front nines)

// The Links at Union Vale, LaGrangeville: Stephen Kay, 2000. A links on a nearly treeless
// site with views of the hills and Catskills: golden fescue, open, wide, windy.
const UNION_VALE = course('unionvale', 'LINKS AT UNION VALE', 'UNION VALE', 'LAGRANGEVILLE',
  { seed: 900, width: 40, slope: 1.2, look: { deep: 'fescue' }, trees: { rough: 0.006, clearance: 30, scale: 1.1, autumn: 0.5 } }, [
  { name: 'PARLIMAN', par: 4, yards: 407, hcp: 2, shape: 'R', turn: 14, fb: 2, build: [{ kind: 'clubhouse', at: 'tee', side: 'L', w: 50, h: 28 }] },
  { name: 'THE DUNES', par: 5, yards: 491, hcp: 4, shape: 'LR', fb: 3 },
  { name: 'FESCUE CARRY', par: 3, yards: 202, hcp: 16, gb: 3 },
  { name: 'LINKSLAND', par: 4, yards: 373, hcp: 8, shape: 'L', turn: 18, fb: 2 },
  { name: 'CATSKILL VIEW', par: 4, yards: 367, hcp: 6, fb: 2, haz: ['pondLeft'] },
  { name: 'POT BUNKERS', par: 4, yards: 364, hcp: 18, fb: 3, gb: 3 },
  { name: 'THE WIND', par: 3, yards: 180, hcp: 12, gb: 2 },
  { name: 'LONG GRASS', par: 5, yards: 472, hcp: 14, shape: 'R', turn: 18, fb: 3 },
  { name: 'HOME LINKS', par: 4, yards: 351, hcp: 10, shape: 'L', fb: 2, build: [{ kind: 'clubhouse', at: 'green', side: 'R', w: 50, h: 28 }] },
]);

// Red Hook Golf Club: semi-private, 1930s; undulating, double-tiered greens, and the par-5 3rd
// has a lake in the middle of the fairway.
const RED_HOOK = course('redhook', 'RED HOOK GOLF CLUB', 'RED HOOK', 'RED HOOK',
  { seed: 1000, width: 32, slope: 1.45, trees: { rough: 0.11, clearance: 8, scale: 1.3, autumn: 0.55 } }, [
  { name: 'ROUTE 199', par: 4, yards: 362, hcp: 7, shape: 'R', turn: 16, build: [{ kind: 'clubhouse', at: 'tee', side: 'L', w: 48, h: 28 }] },
  { name: 'THE SHORT ONE', par: 3, yards: 156, hcp: 17, gb: 3 },
  { name: 'THE LAKE', par: 5, yards: 511, hcp: 11, haz: ['pondMid'], fb: 1 },
  { name: 'TIERS', par: 4, yards: 372, hcp: 5, shape: 'L', turn: 20 },
  { name: 'ORCHARD ROAD', par: 5, yards: 454, hcp: 13, shape: 'RL', fb: 2 },
  { name: 'RHINEBECK', par: 3, yards: 135, hcp: 15, haz: ['pondFront'] },
  { name: 'THE TOUGHEST', par: 4, yards: 399, hcp: 1, shape: 'R', turn: 26, forest: 'corner', fb: 2 },
  { name: 'FARM FIELD', par: 4, yards: 358, hcp: 3, shape: 'L', turn: 22, haz: ['creek'] },
  { name: 'UP TO THE CLUB', par: 4, yards: 319, hcp: 9, build: [{ kind: 'clubhouse', at: 'green', side: 'R', w: 48, h: 28 }] },
]);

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
  UNION_VALE, RED_HOOK, APPLE_GREENS, WILTWYCK, CENTENNIAL, TRUMP_HV, STONY_FORD, POWELTON];
