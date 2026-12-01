import { S, Terrain } from './terrain';

export const G = 14;            // arcade gravity, yards / s^2
export const DRAG = 0.16;       // horizontal air drag, 1/s
export const WIND_ACCEL = 0.12; // yards/s^2 per mph
export const SLOPE_K = 1.5;     // how strongly green slope pulls the ball
export const CUP_R = 0.32;      // capture radius in yards (generous, arcade)
export const PUTT_MAX = 30;     // yards a full-power putt rolls on a flat green

export interface Club { id: string; carry: number; angle: number; putter?: boolean; chip?: boolean }

export const CLUBS: Club[] = [
  { id: 'DR', carry: 245, angle: 15 },
  { id: '3W', carry: 222, angle: 17 },
  { id: '5I', carry: 188, angle: 22 },
  { id: '7I', carry: 162, angle: 28 },
  { id: '9I', carry: 136, angle: 35 },
  { id: 'PW', carry: 112, angle: 41 },
  { id: 'SW', carry: 82, angle: 50 },
  // Chip: a low, rolling shot for anything inside 72 yards (60 carry + roll). Max carry is fixed (not boosted by power).
  { id: 'CH', carry: 60, angle: 24, chip: true },
  { id: 'PT', carry: PUTT_MAX, angle: 0, putter: true },
];

export const SPIN = { NONE: 0, TOP: 1, BACK: 2, DRAW: 3, FADE: 4 } as const;
export const SPIN_NAME = ['NO SPIN', 'TOPSPIN', 'BACKSPIN', 'DRAW', 'FADE'];

/** rest = vertical bounce, keep = horizontal speed kept per bounce, fric = rolling decel (yd/s^2). */
export const SURF: Record<number, { rest: number; keep: number; fric: number; cap: number; noise: number }> = {
  [S.TEE]: { rest: 0.28, keep: 0.42, fric: 6.5, cap: 1, noise: 0 },
  [S.FAIRWAY]: { rest: 0.28, keep: 0.42, fric: 6.5, cap: 1, noise: 0 },
  [S.FRINGE]: { rest: 0.2, keep: 0.38, fric: 7, cap: 0.95, noise: 0.03 },
  [S.GREEN]: { rest: 0.16, keep: 0.4, fric: 2.6, cap: 1, noise: 0 },
  [S.ROUGH]: { rest: 0.14, keep: 0.42, fric: 9, cap: 0.85, noise: 0.18 },
  [S.DEEP]: { rest: 0.08, keep: 0.28, fric: 16, cap: 0.68, noise: 0.35 },
  [S.SAND]: { rest: 0.03, keep: 0.12, fric: 30, cap: 0.62, noise: 0.25 },
  [S.WATER]: { rest: 0, keep: 0, fric: 99, cap: 1, noise: 0 },
  [S.OB]: { rest: 0, keep: 0, fric: 99, cap: 1, noise: 0 },
  [S.ROAD]: { rest: 0.55, keep: 0.72, fric: 3.2, cap: 1, noise: 0 },
};

export interface Ball {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  ax: number; ay: number;          // curve (lateral) acceleration while airborne
  phase: 'air' | 'roll' | 'stop';
  spin: number;
  spinMult: number;
  bounces: number;
  lastDryX: number; lastDryY: number;
  hitTrees: Set<number>;
  lipCooldown: number;
  maxZ: number;
  keepBoost: number;
}

export function newBall(x: number, y: number): Ball {
  return {
    x, y, z: 0, vx: 0, vy: 0, vz: 0, ax: 0, ay: 0, phase: 'stop', spin: 0, spinMult: 1,
    bounces: 0, lastDryX: x, lastDryY: y, hitTrees: new Set(), lipCooldown: 0, maxZ: 0, keepBoost: 1,
  };
}

const speedCache = new Map<string, number>();

function simCarry(v0: number, angDeg: number): number {
  const a = (angDeg * Math.PI) / 180;
  let vx = v0 * Math.cos(a), vz = v0 * Math.sin(a), x = 0, z = 0;
  const dt = 1 / 240;
  for (let i = 0; i < 20000; i++) {
    vz -= G * dt;
    vx *= Math.exp(-DRAG * dt);
    x += vx * dt; z += vz * dt;
    if (z <= 0) return x;
  }
  return x;
}

/** Launch speed that carries `carry` yards (no wind) at the given launch angle. */
export function launchSpeed(carry: number, angDeg: number): number {
  const key = `${Math.round(carry * 4)}:${angDeg}`;
  const hit = speedCache.get(key);
  if (hit !== undefined) return hit;
  let lo = 0.5, hi = 250;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (simCarry(mid, angDeg) < carry) lo = mid; else hi = mid;
  }
  const v = (lo + hi) / 2;
  speedCache.set(key, v);
  return v;
}

export interface ShotParams {
  aim: number;       // radians, screen space
  carry: number;     // intended carry in yards (already includes power, lie, golfer)
  club: Club;
  spin: number;
  err: number;       // -1..1 accuracy error (negative = hook/left, positive = slice/right)
  shapeCurve: number;
  /** 1 = right-handed, -1 = left-handed (mirrors all curve directions). */
  hand?: number;
  spinMult: number;
}

export function launch(b: Ball, p: ShotParams, t?: Terrain): void {
  b.spin = p.spin;
  b.spinMult = p.spinMult;
  b.bounces = 0;
  b.hitTrees = new Set();
  b.lastDryX = b.x; b.lastDryY = b.y;
  b.maxZ = 0;
  b.keepBoost = p.club.chip ? 1.7 : 1;
  const groundZ = t ? t.elevationAt(b.x, b.y) : 0;
  b.z = groundZ;
  const hand = p.hand ?? 1;
  const dirA = p.aim + p.err * 0.045 * hand;
  const dx = Math.cos(dirA), dy = Math.sin(dirA);
  if (p.club.putter) {
    const v0 = Math.sqrt(2 * SURF[S.GREEN].fric * Math.max(0.05, p.carry));
    b.vx = dx * v0; b.vy = dy * v0; b.vz = 0;
    b.ax = 0; b.ay = 0;
    b.phase = 'roll';
    return;
  }
  let angle = p.club.angle;
  let carry = p.carry;
  if (p.spin === SPIN.TOP) angle -= 3;
  if (p.spin === SPIN.BACK) { angle += 4; carry *= 0.95; }
  let sideNudge = 0;
  if (t) {
    const lie = t.at(b.x, b.y);
    if (lie === S.TEE || lie === S.FAIRWAY || lie === S.FRINGE || lie === S.ROUGH || lie === S.DEEP) {
      const [gx, gy] = t.groundSlope(b.x, b.y);
      const alongSlope = gx * dx + gy * dy;
      const sideSlope = gx * (-dy) + gy * dx;
      angle = Math.max(4, Math.min(62, angle + Math.max(-3.5, Math.min(4.5, alongSlope * 28))));
      sideNudge = Math.max(-1.2, Math.min(1.2, -sideSlope * 10));
    }
  }
  const v0 = launchSpeed(carry, angle);
  const a = (angle * Math.PI) / 180;
  const vh = v0 * Math.cos(a);
  b.vx = dx * vh; b.vy = dy * vh; b.vz = v0 * Math.sin(a);
  // Lateral curve: positive = to the golfer's right (fade/slice).
  let lat = p.shapeCurve + p.err * 7;
  if (p.spin === SPIN.DRAW) lat -= 2.6 * p.spinMult;
  if (p.spin === SPIN.FADE) lat += 2.6 * p.spinMult;
  lat *= hand;
  // Right-hand perpendicular in screen coordinates (y down)
  b.ax = -dy * (lat + sideNudge); b.ay = dx * (lat + sideNudge);
  b.phase = 'air';
}

export type TurfCondition = 'soft' | 'normal' | 'firm';
export type StepEvent = null | 'bounce' | 'tree' | 'water' | 'ob' | 'holed' | 'stop' | 'lip';

export function step(
  b: Ball,
  dt: number,
  t: Terrain,
  wind: { x: number; y: number },
  pin: { x: number; y: number } | null,
  rand: () => number,
  turf: TurfCondition = 'normal',
): StepEvent {
  if (b.phase === 'stop') return null;
  if (b.lipCooldown > 0) b.lipCooldown -= dt;

  const restMult = turf === 'soft' ? 0.72 : turf === 'firm' ? 1.28 : 1;
  const keepMult = turf === 'soft' ? 0.78 : turf === 'firm' ? 1.15 : 1;
  const fricMult = turf === 'soft' ? 1.25 : turf === 'firm' ? 0.78 : 1;

  if (b.phase === 'air') {
    b.vz -= G * dt;
    const k = Math.exp(-DRAG * dt);
    b.vx = b.vx * k + (b.ax + wind.x * WIND_ACCEL) * dt;
    b.vy = b.vy * k + (b.ay + wind.y * WIND_ACCEL) * dt;
    b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
    const groundZ = t.elevationAt(b.x, b.y);
    const agl = b.z - groundZ;
    b.maxZ = Math.max(b.maxZ, Math.max(0, agl));
    const sHere = t.at(b.x, b.y);
    if (sHere !== S.WATER && sHere !== S.OB && sHere !== S.ROAD) { b.lastDryX = b.x; b.lastDryY = b.y; }

    // Trees
    if (agl > 0.3) {
      for (const tr of t.treesNear(b.x, b.y)) {
        if (b.hitTrees.has(tr.id)) continue;
        const d2 = (b.x - tr.x) ** 2 + (b.y - tr.y) ** 2;
        if (d2 < tr.r * tr.r && agl < tr.h) {
          b.hitTrees.add(tr.id);
          const ang = rand() * Math.PI * 2;
          const sp = Math.hypot(b.vx, b.vy) * 0.18;
          b.vx = -b.vx * 0.15 + Math.cos(ang) * sp;
          b.vy = -b.vy * 0.15 + Math.sin(ang) * sp;
          b.vz = Math.min(b.vz, 0) * 0.2;
          b.ax = 0; b.ay = 0;
          return 'tree';
        }
      }
    }

    if (b.z <= groundZ && b.vz < 0) {
      b.z = groundZ;
      const s = t.at(b.x, b.y);
      if (s === S.WATER) return 'water';
      if (s === S.OB) return 'ob';
      const hs = Math.hypot(b.vx, b.vy);
      if (pin && s === S.GREEN && Math.hypot(b.x - pin.x, b.y - pin.y) < CUP_R * 1.3 && hs < 9) return 'holed';
      const P = SURF[s];
      b.vz = -b.vz * Math.min(0.45, P.rest * restMult);
      let keep = Math.min(0.88, P.keep * keepMult);
      if (b.bounces === 0) {
        keep = Math.min(0.85, keep * b.keepBoost);
        if (b.spin === SPIN.TOP) keep = Math.min(0.95, keep * (1 + 0.3 * b.spinMult));
        if (b.spin === SPIN.BACK) {
          if (s === S.GREEN || s === S.FRINGE) keep = -0.1 * b.spinMult * (turf === 'soft' ? 1.15 : turf === 'firm' ? 0.85 : 1); // bites and spins back
          else keep *= 0.45;
        }
      }
      b.vx *= keep; b.vy *= keep;
      b.ax = 0; b.ay = 0;
      b.bounces++;
      if (b.vz < 1.4) { b.vz = 0; b.phase = 'roll'; }
      return 'bounce';
    }
    return null;
  }

  // Rolling
  const s = t.at(b.x, b.y);
  if (s === S.WATER) return 'water';
  if (s === S.OB) return 'ob';
  if (s !== S.ROAD) { b.lastDryX = b.x; b.lastDryY = b.y; }
  const P = SURF[s];
  const turfRoll = s === S.GREEN || s === S.FRINGE || s === S.FAIRWAY || s === S.TEE ? fricMult : 1;
  const effFric = P.fric * turfRoll;
  let ax = 0, ay = 0;
  if (s === S.GREEN || s === S.FRINGE) {
    const [gx, gy] = t.grad(b.x, b.y);
    ax = -gx * G * SLOPE_K; ay = -gy * G * SLOPE_K;
  }
  b.vx += ax * dt; b.vy += ay * dt;
  const sp = Math.hypot(b.vx, b.vy);
  const dec = effFric * dt;
  if (sp <= dec) { b.vx = 0; b.vy = 0; } else { b.vx *= (sp - dec) / sp; b.vy *= (sp - dec) / sp; }
  b.x += b.vx * dt; b.y += b.vy * dt;
  b.z = t.elevationAt(b.x, b.y);

  if (pin) {
    const d = Math.hypot(b.x - pin.x, b.y - pin.y);
    if (d < CUP_R) {
      const sp2 = Math.hypot(b.vx, b.vy);
      if (sp2 < 2.8) return 'holed';
      if (sp2 < 4.6 && b.lipCooldown <= 0) {
        const turn = (rand() < 0.5 ? -1 : 1) * (0.5 + rand() * 0.5);
        const c = Math.cos(turn), sn = Math.sin(turn);
        const nvx = (b.vx * c - b.vy * sn) * 0.55, nvy = (b.vx * sn + b.vy * c) * 0.55;
        b.vx = nvx; b.vy = nvy;
        b.lipCooldown = 0.4;
        return 'lip';
      }
    }
  }

  const sp3 = Math.hypot(b.vx, b.vy);
  if (sp3 < 0.06 && Math.hypot(ax, ay) < P.fric * 0.8) {
    b.vx = 0; b.vy = 0; b.phase = 'stop';
    return 'stop';
  }
  return null;
}
