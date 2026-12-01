import { drawText, textWidth } from './font';
import { COURSES, Course, HoleDef, holeLength, Pt, DRIVE_RANGE, PUTT_GREEN } from './holes';
import { Terrain, Season, renderTerrain, renderWaterFrames, drawTreeCanopy, WaterAnim, S, SURF_NAME, pixelCircle } from './terrain';
import { Ball, CLUBS, launch, newBall, step, TurfCondition, SPIN, SPIN_NAME, SURF, PUTT_MAX, StepEvent } from './physics';
import { GOLFERS, Golfer, golferMods, skillOf, GENERIC_LINES } from './golfers';
import { drawGolfer, Pose } from './sprites';
import { drawSpr, frameSize, clubReach, spriteCanvas, has, drawGolferPortrait } from './art';
import { sfx, HitKind } from './audio';
import { shareImage, shareReplayGif } from './share';
import { ReplayRecorder, ReplayClip, ShotTelemetry, encodeReplayGif } from './replay';
import { addLocal, localTop, globalTop, submitOnline, online, today, shortDate, ScoreEntry, playerName, setPlayerName } from './scores';
import { mulberry32 } from './rng';
import {
  SKINS, CLOTH, BUILDS, TOWNS, QUIPS, CUSTOM_PORTRAITS, STAT_MIN, STAT_MAX, MAX_CUSTOM,
  newDraft, pointsLeft, loadCustom, saveCustom, sanitizeGolfer, askName,
} from './customize';

export const W = 320;
export const H = 180;
const TIME_SCALE = 1.7;   // game-speed multiplier for ball physics
const LIFT = 0.55;        // how far up the screen 1 yard of height draws (fake 3/4 view)
const PHYS_DT = 1 / 240;
const METER_LO = -0.15;   // meter runs from METER_LO (miss) through 0 (impact) up to 1 (full power)

type State = 'title' | 'create' | 'intro' | 'aim' | 'meter' | 'flight' | 'wait' | 'holed' | 'card';
interface Rect { x: number; y: number; w: number; h: number }

const BTN = {
  clubPrev: { x: 1, y: 152, w: 14, h: 27 },
  club: { x: 15, y: 152, w: 44, h: 27 },
  clubNext: { x: 59, y: 152, w: 14, h: 27 },
  spin: { x: 74, y: 152, w: 27, h: 27 },
  swing: { x: 251, y: 152, w: 68, h: 27 },
  map: { x: 274, y: 24, w: 44, h: 11 },
  sound: { x: 274, y: 37, w: 44, h: 11 },
  power: { x: 274, y: 50, w: 44, h: 12 },
  drop: { x: 274, y: 64, w: 44, h: 13 },
  menu: { x: 2, y: 25, w: 34, h: 11 },
  cancel: { x: 2, y: 25, w: 44, h: 11 },
  card: { x: 38, y: 25, w: 48, h: 11 },
};
type Mini = 'ctp' | 'drive' | 'putt';
const MINI_INFO: Record<Mini, { name: string; board: string; how: string; balls: number }> = {
  ctp: { name: 'CLOSEST TO THE PIN', board: 'mini-ctp', how: '3 BALLS ON A PAR 3. CLOSEST ONE COUNTS.', balls: 3 },
  drive: { name: 'LONG DRIVE', board: 'mini-drive', how: '3 DRIVES. LONGEST IN THE FAIRWAY WINS.', balls: 3 },
  putt: { name: 'PUTTING CHALLENGE', board: 'mini-putt', how: '10 PUTTS, 2 MINUTES. SINK AS MANY AS YOU CAN.', balls: 10 },
};
const MINI_BTN: Record<Mini, Rect> = {
  ctp: { x: 70, y: 46, w: 180, h: 22 },
  drive: { x: 70, y: 76, w: 180, h: 22 },
  putt: { x: 70, y: 106, w: 180, h: 22 },
};
/** Higher-is-better minis are stored negated so every board sorts low-to-high. */
function fmtBoard(id: string, score: number): string {
  if (id === 'mini-ctp') return score === 0 ? 'ACE!' : `${score} FT`;
  if (id === 'mini-drive') return `${-score} YDS`;
  if (id === 'mini-putt') return `${Math.floor(-score / 1000)}/10`;
  return `${score}`;
}
type CritterKind = 'deer' | 'goose' | 'hog' | 'fox';
interface Critter { kind: CritterKind; x: number; y: number; z: number; vx: number; vy: number; vz: number; t: number; state: 'idle' | 'walk' | 'flee' | 'hide' | 'up'; dir: number; timer: number }

const CARD_BTN = {
  share: { x: 14, y: 152, w: 70, h: 18 },
  again: { x: 88, y: 152, w: 70, h: 18 },
  scores: { x: 162, y: 152, w: 70, h: 18 },
  title: { x: 236, y: 152, w: 70, h: 18 },
  playoff: { x: 14, y: 135, w: 144, h: 14 },
  replay: { x: 162, y: 135, w: 144, h: 14 },
  replayCenter: { x: 96, y: 135, w: 128, h: 14 },
};
const HOLED_BTN = {
  replay: { x: 64, y: 132, w: 84, h: 14 },
  next: { x: 154, y: 132, w: 102, h: 14 },
};
const STATS_BTN = {
  overview: { x: 38, y: 26, w: 118, h: 12 },
  courses: { x: 164, y: 26, w: 118, h: 12 },
  prev: { x: 14, y: 154, w: 68, h: 12 },
  next: { x: 86, y: 154, w: 56, h: 12 },
  close: { x: 254, y: 154, w: 52, h: 12 },
};
const COURSES_BTN = {
  prev: { x: 10, y: 154, w: 68, h: 12 },
  next: { x: 82, y: 154, w: 56, h: 12 },
  close: { x: 256, y: 154, w: 54, h: 12 },
};
/** Subtle per-course atmosphere tint to give each Hudson Valley course distinct lighting. */
const COURSE_MOOD: Record<string, string> = {
  vassar: 'rgba(255,175,70,0.045)',
  casperkill: 'rgba(255,215,120,0.035)',
  'casperkill-back': 'rgba(255,165,90,0.05)',
  mccann: 'rgba(130,220,160,0.03)',
  'mccann-back': 'rgba(255,195,110,0.04)',
  baird: 'rgba(120,200,255,0.035)',
  'baird-back': 'rgba(140,190,240,0.04)',
  unionvale: 'rgba(255,200,90,0.065)',
  'unionvale-back': 'rgba(255,200,90,0.065)',
  dinsmore: 'rgba(150,205,245,0.055)',
  'dinsmore-back': 'rgba(180,210,245,0.05)',
  beekman: 'rgba(155,215,155,0.04)',
  'beekman-valley': 'rgba(165,215,160,0.045)',
  'beekman-highland': 'rgba(135,195,230,0.045)',
  redhook: 'rgba(255,160,85,0.05)',
  'redhook-back': 'rgba(245,170,95,0.05)',
  powelton: 'rgba(200,180,255,0.05)',
  applegreens: 'rgba(255,155,75,0.055)',
  'applegreens-back': 'rgba(255,165,85,0.05)',
  wiltwyck: 'rgba(120,195,150,0.04)',
  'wiltwyck-back': 'rgba(130,190,160,0.045)',
  centennial: 'rgba(255,180,120,0.05)',
  'centennial-meadows': 'rgba(245,195,125,0.045)',
  'centennial-lakes': 'rgba(130,195,245,0.045)',
  trumphv: 'rgba(255,210,130,0.05)',
  'trumphv-back': 'rgba(255,195,115,0.05)',
  stonyford: 'rgba(160,215,155,0.035)',
  'stonyford-back': 'rgba(155,205,150,0.04)',
  dutchess: 'rgba(245,185,110,0.05)',
  'dutchess-back': 'rgba(235,175,105,0.05)',
  cronins: 'rgba(120,190,220,0.045)',
  'cronins-back': 'rgba(135,195,215,0.045)',
};
const SCORES_BTN = {
  prev: { x: 10, y: 25, w: 150, h: 13 },
  next: { x: 160, y: 25, w: 150, h: 13 },
  local: { x: 58, y: 40, w: 100, h: 12 },
  global: { x: 162, y: 40, w: 100, h: 12 },
  close: { x: 252, y: 156, w: 52, h: 12 },
  rename: { x: 12, y: 154, w: 230, h: 14 },
};
const MENU_BTN = {
  resume: { x: 96, y: 36, w: 128, h: 13 },
  replay: { x: 96, y: 51, w: 128, h: 13 },
  turf: { x: 96, y: 66, w: 128, h: 13 },
  season: { x: 96, y: 81, w: 128, h: 13 },
  cb: { x: 96, y: 96, w: 128, h: 13 },
  tracer: { x: 96, y: 111, w: 128, h: 13 },
  help: { x: 96, y: 126, w: 128, h: 13 },
  quit: { x: 96, y: 141, w: 128, h: 13 },
};
const SAVE = 'hvgolf.';
function load(key: string): string | null { try { return localStorage.getItem(SAVE + key); } catch { return null; } }
function save(key: string, v: string): void { try { localStorage.setItem(SAVE + key, v); } catch { /* storage unavailable */ } }
const METER = { x: 104, y: 156, w: 144, h: 9 };
const TITLE_BTN = {
  prev: { x: 62, y: 54, w: 22, h: 66 }, next: { x: 236, y: 54, w: 22, h: 66 },
  coursePrev: { x: 74, y: 122, w: 18, h: 19 }, coursePick: { x: 92, y: 122, w: 136, h: 19 }, courseNext: { x: 228, y: 122, w: 18, h: 19 },
  play: { x: 106, y: 144, w: 108, h: 17 },
  mode: { x: 2, y: 2, w: 60, h: 12 },
  turf: { x: 2, y: 16, w: 60, h: 12 },
  season: { x: 2, y: 30, w: 60, h: 12 },
  help: { x: 258, y: 2, w: 60, h: 12 },
  a11y: { x: 258, y: 16, w: 60, h: 12 },
  sound: { x: 258, y: 30, w: 60, h: 12 },
  stats: { x: 4, y: 165, w: 74, h: 12 },
  scores: { x: 83, y: 165, w: 74, h: 12 },
  minis: { x: 162, y: 165, w: 74, h: 12 },
  daily: { x: 242, y: 165, w: 74, h: 12 },
  edit: { x: 196, y: 107, w: 36, h: 11 },
};
const CREATE_BTN = {
  tabs: [{ x: 120, y: 24, w: 60, h: 12 }, { x: 184, y: 24, w: 60, h: 12 }, { x: 248, y: 24, w: 60, h: 12 }],
  save: { x: 120, y: 160, w: 58, h: 13 },
  cancel: { x: 182, y: 160, w: 58, h: 13 },
  del: { x: 244, y: 160, w: 64, h: 13 },
};
interface CreateRow { label: string; value?: () => string; swatch?: () => string | null; bar?: () => number; change?: (d: number) => void; tap?: () => void }
const cyc = <T,>(arr: readonly T[], cur: T, d: number): T => arr[(Math.max(0, arr.indexOf(cur)) + d + arr.length) % arr.length];
interface RoundStats { fir: number; firCh: number; gir: number; scrambles: number; scrambleCh: number; putts: number; longDrive: number; chipIns: number }
interface Career {
  rounds: number; wins: number; holes: number; toPar: number; aces: number; eagles: number; birdies: number; pars: number; bogeys: number;
  fir: number; firCh: number; gir: number; scrambles: number; scrambleCh: number; putts: number; longDrive: number; chipIns: number; dailies: number;
}
const NEW_CAREER = (): Career => ({ rounds: 0, wins: 0, holes: 0, toPar: 0, aces: 0, eagles: 0, birdies: 0, pars: 0, bogeys: 0, fir: 0, firCh: 0, gir: 0, scrambles: 0, scrambleCh: 0, putts: 0, longDrive: 0, chipIns: 0, dailies: 0 });
function loadCareer(): Career {
  try { const raw = localStorage.getItem('hvgolf.career'); if (raw) return { ...NEW_CAREER(), ...JSON.parse(raw) }; } catch { /* ignore */ }
  return NEW_CAREER();
}
const dateSeed = (d: string) => [...d].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 7);
const vibrate = (ms: number) => { try { navigator.vibrate?.(ms); } catch { /* unsupported */ } };

const inR = (r: Rect, x: number, y: number) => x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

interface Toast { text: string; color: string; t: number; dur: number; scale: number; y: number }
interface Particle { x: number; y: number; life: number; max: number }
interface Fx { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; color: string; size: number }
interface Opponent { g: Golfer; scores: (number | null)[] }

export class Game {
  private t = 0;
  state: State = 'title';

  // course
  holeIdx = 0;
  hole!: HoleDef;
  terrain!: Terrain;
  private tcv!: HTMLCanvasElement;
  private water: WaterAnim | null = null;
  private cache = new Map<string, { terrain: Terrain; cv: HTMLCanvasElement; water: WaterAnim | null }>();
  pin: Pt = { x: 0, y: 0 };
  wind = { x: 0, y: 0, mph: 0, ang: 0 };

  // golfer + score
  golferIdx = 0;
  strokes = 0;
  scores: (number | null)[] = [];

  // shot
  ball: Ball = newBall(0, 0);
  shotFrom: Pt = { x: 0, y: 0 };
  lie: number = S.TEE;
  aim = 0;
  clubIdx = 0;
  spin = 0;
  mapView = false;
  private mapPin: Pt | null = null;
  meter = { phase: 0, pos: 0, power: 0 };
  private meterTickStep = 0;
  private hitT = -10;
  private preview: { x: number; y: number; z: number }[] = [];
  private rollPreview: Pt[] = [];
  private landing: (Pt & { tree: boolean }) | null = null;
  private flightT = 0;
  private reachedGreen = false;
  blocked = false;
  private chipGhost = 0;
  private chipDirty = false;
  private chipCalcT = 0;
  private pickedUp = false;
  private lastSwingFrom: Pt = { x: 0, y: 0 };
  powerLeft = 3;
  powerShot = false;
  private lastPower = false;

  // swing juice (hitstop, shake, sinking, flag wobble, reactions)
  private hitstopT = 0;
  private shakeT = 0;
  private shakeMag = 0;
  private sinkT = 0;
  private flagWobbleT = 0;
  private reaction: { kind: 'good' | 'bad'; t: number } | null = null;
  private rivalNote = '';
  private playoff = false;
  private playoffHole = 0;
  private playoffWinner: string | null = null;

  // camera
  cam = { x: 160, y: 90, z: 1 };
  camT = { x: 160, y: 90, z: 1 };

  // ui
  private toasts: Toast[] = [];
  private waitT = 0;
  private waitNext: (() => void) | null = null;
  private stateT = 0;
  private particles: Particle[] = [];
  private drag: { sx: number; sy: number; lx: number; moved: number; t0: number } | null = null;
  keys = new Set<string>();
  private titleCam = 0;
  private pinZoneCache: { key: string; zone: 'red' | 'white' | 'blue' } | null = null;
  private fx: Fx[] = [];
  private trail: { x: number; y: number; z: number; color: string }[] = [];
  opponents: Opponent[] = [];
  pro = false;
  turf: TurfCondition = 'normal';
  season: Season = 'autumn';
  colorblind = false;
  liveTracer = true;
  private maxApex = 0;
  private firstBounce: Pt | null = null;
  overlay: null | 'menu' | 'help' | 'card' | 'scores' | 'stats' | 'minis' | 'courses' = null;
  private statsTab: 'overview' | 'courses' = 'overview';
  private statsPage = 0;
  private coursesPage = 0;
  private clouds: { x: number; y: number; rx: number; ry: number; sp: number }[] = [];
  private replay = new ReplayRecorder();
  private lastDt = 1 / 60;
  mini: Mini | null = null;
  private courseOverride: Course | null = null;
  private miniResults: (number | null)[] = [];
  private miniMarks: (Pt & { label: string })[] = [];
  private miniTime = 0;
  private miniLeft = 0;
  private miniScore: number | null = null;
  private critters: Critter[] = [];
  private bubble: { text: string; t: number } | null = null;
  daily = false;
  custom: Golfer[] = [];
  private draft: Golfer = newDraft();
  private editIdx = -1;
  private createTab = 0;
  private createRow = 0;
  private rng: () => number = Math.random;
  private lastErr = 0;
  private lastPerfect = false;
  private rs: RoundStats = { fir: 0, firCh: 0, gir: 0, scrambles: 0, scrambleCh: 0, putts: 0, longDrive: 0, chipIns: 0 };
  private teePending = false;
  private teeClub = '';
  private girDone = false;
  private scoresCourse = 0;
  private scoresTab: 'local' | 'global' = 'local';
  private localRank = 0;
  private roundEntry: ScoreEntry | null = null;
  private helpReturn: null | 'menu' = null;
  private leaves: { x: number; y: number; ph: number; c: string }[] = [];
  private sparkles: Pt[] = [];
  private sinking = false;
  private perfectFlash = -10;

  constructor(private ctx: CanvasRenderingContext2D) {
    this.pro = load('pro') === '1';
    const tf = load('turf');
    if (tf === 'soft' || tf === 'normal' || tf === 'firm') this.turf = tf;
    const sn = load('season');
    if (sn === 'spring' || sn === 'summer' || sn === 'autumn') this.season = sn;
    this.colorblind = load('cb') === '1';
    this.liveTracer = load('tracer') !== '0';
    this.custom = loadCustom();
    const gi = Number(load('golfer')), ci = Number(load('course'));
    if (gi >= 0 && gi < this.roster.length) this.golferIdx = gi;
    if (ci >= 0 && ci < COURSES.length) this.courseIdx = ci;
    this.loadHole(0);
    if (load('seenHelp') !== '1') this.overlay = 'help';
    const cols = ['#e8722a', '#c23a2e', '#dcb432', '#a8401a'];
    for (let i = 0; i < 16; i++) this.leaves.push({ x: Math.random() * W, y: Math.random() * H, ph: Math.random() * 6, c: cols[i % 4] });
    for (let i = 0; i < 4; i++) this.clouds.push({ x: Math.random() * 480, y: 20 + i * 55 + Math.random() * 20, rx: 34 + Math.random() * 28, ry: 12 + Math.random() * 9, sp: 0.7 + Math.random() * 0.5 });
  }

  get roster(): Golfer[] { return [...this.custom, ...GOLFERS]; }
  /** The extra "create a golfer" card after the last golfer on the title screen. */
  get onNewCard(): boolean { return this.golferIdx >= this.roster.length; }
  get golfer(): Golfer { const r = this.roster; return r[Math.min(this.golferIdx, r.length - 1)]; }
  get hand(): number { return this.golfer.lefty ? -1 : 1; }
  get mods() { return golferMods(this.golfer, this.pro); }
  get club() { return CLUBS[this.clubIdx]; }
  courseIdx = 0;
  get course(): Course { return this.courseOverride ?? COURSES[this.courseIdx]; }

  // ---------------------------------------------------------------- setup

  private loadHole(i: number): void {
    this.holeIdx = i;
    this.hole = this.course.holes[i];
    const key = `${this.course.id}:${i}:${this.season}`;
    let c = this.cache.get(key);
    if (!c) {
      const terrain = new Terrain(this.hole, this.season);
      c = { terrain, cv: renderTerrain(terrain, true, this.course.id), water: renderWaterFrames(terrain) };
      this.cache.set(key, c);
    }
    this.terrain = c.terrain;
    this.tcv = c.cv;
    this.water = c.water;
    if ((this.state === 'title' || this.state === 'create') && this.hole.pins.length) {
      this.pin = { ...this.hole.pins[0] };
    }
    this.sparkles = [];
    const T = this.terrain;
    for (let k = 0; k < 4000 && this.sparkles.length < 260; k++) {
      const x = Math.random() * T.w, y = Math.random() * T.h;
      if (T.at(x, y) === S.WATER) this.sparkles.push({ x: Math.floor(x), y: Math.floor(y) });
    }
  }

  private startRound(): void {
    this.mini = null;
    this.courseOverride = null;
    this.replay.resetRound();
    this.playoff = false;
    this.playoffHole = 0;
    this.playoffWinner = null;
    this.powerLeft = 3;
    this.powerShot = false;
    this.rng = this.daily ? mulberry32(dateSeed(today())) : Math.random;
    this.rs = { fir: 0, firCh: 0, gir: 0, scrambles: 0, scrambleCh: 0, putts: 0, longDrive: 0, chipIns: 0 };
    this.scores = this.course.holes.map(() => null);
    const pool = GOLFERS.filter((g) => g !== this.golfer && g.name !== this.golfer.name).map((g) => ({ g, k: this.rng() })).sort((a, b) => a.k - b.k);
    const others = pool.slice(0, 3).map((o) => o.g);
    this.opponents = others.map((g) => ({ g, scores: this.course.holes.map(() => null) }));
    save('golfer', String(this.golferIdx));
    save('course', String(this.courseIdx));
    this.startHole(0);
  }

  private startPlayoff(): void {
    const f = this.finalSummary();
    const tiedRivals = f.rows.filter((r) => !r.you && r.toPar === f.me.toPar).map((r) => this.opponents[r.oi].g);
    if (!tiedRivals.length) return;
    this.playoff = true;
    this.playoffHole = 1;
    this.playoffWinner = null;
    this.powerLeft = 1;
    this.powerShot = false;
    this.opponents = tiedRivals.map((g) => ({ g, scores: [null] }));
    this.startHole(0);
  }

  /** Simulated CPU score for one hole, from overall skill and hole difficulty. */
  private simScore(g: Golfer, h: HoleDef): number {
    const sk = skillOf(g);
    const diff = h.hcp ? (18 - h.hcp) / 17 : 0.5;
    const mean = h.par + (this.pro ? 0.5 : 0.95) - sk * 1.15 + (diff - 0.5) * 0.6;
    const gauss = (this.rng() + this.rng() + this.rng() - 1.5) * 1.15;
    return clamp(Math.round(mean + gauss * 0.75), Math.max(2, h.par - 2), h.par + 3);
  }

  /** Leaderboard rows sorted by score to par. */
  private standings() {
    const holes = this.course.holes;
    const toPar = (sc: (number | null)[]) => sc.reduce<number>((a, v, i) => a + (v === null ? 0 : v - holes[i].par), 0);
    const thru = (sc: (number | null)[]) => sc.filter((v) => v !== null).length;
    const rows = [
      { name: this.golfer.name, you: true, oi: -1, toPar: toPar(this.scores), thru: thru(this.scores), total: this.scores.reduce<number>((a, v) => a + (v ?? 0), 0) },
      ...this.opponents.map((o, oi) => ({ name: o.g.name, you: false, oi, toPar: toPar(o.scores), thru: thru(o.scores), total: o.scores.reduce<number>((a, v) => a + (v ?? 0), 0) })),
    ];
    rows.sort((a, b) => a.toPar - b.toPar || (a.you ? -1 : b.you ? 1 : 0));
    return rows.map((r) => ({ ...r, pos: rows.findIndex((q) => q.toPar === r.toPar) + 1, tied: rows.filter((q) => q.toPar === r.toPar).length > 1 }));
  }

  private startHole(i: number): void {
    this.loadHole(i);
    const h = this.hole;
    this.pin = { ...h.pins[Math.floor(this.rng() * h.pins.length)] };
    const mph = this.mini === 'putt' ? 0 : Math.round(this.rng() * 14);
    const ang = this.rng() * Math.PI * 2;
    this.teePending = false;
    this.girDone = false;
    this.pickedUp = false;
    this.bubble = null;
    this.spawnCritters();
    if (h.par >= 4 && !this.playoff) this.rs.firCh++;
    this.wind = { mph, ang, x: Math.cos(ang) * mph, y: Math.sin(ang) * mph };
    sfx.setWind(mph);
    this.strokes = 0;
    this.ball = newBall(h.tee.x, h.tee.y);
    this.shotFrom = { ...h.tee };
    this.lastSwingFrom = { ...h.tee };
    this.blocked = false;
    this.reachedGreen = false;
    this.powerShot = false;
    this.rivalNote = '';
    this.reaction = null;
    this.toasts = [];
    this.fx = [];
    this.trail = [];
    this.setState('intro');
    this.cam = { x: this.pin.x, y: this.pin.y, z: 1 };
    this.camT = { ...this.cam };
    sfx.select();
  }

  private setState(s: State): void {
    this.state = s;
    this.stateT = 0;
    if (s === 'title' || s === 'create') {
      sfx.setMusicTheme('title');
      sfx.setMusicDuck(false);
    } else if (s === 'card') {
      sfx.setMusicTheme('card');
      sfx.setMusicDuck(false);
    } else {
      sfx.setMusicTheme('course');
      const duck = s === 'meter' || (s === 'aim' && !!this.club?.putter);
      sfx.setMusicDuck(duck);
    }
  }

  private lieCapFor(clubIdx: number, lie: number): number {
    const P = SURF[lie] ?? SURF[S.FAIRWAY];
    let cap = P.cap;
    if (lie === S.SAND && CLUBS[clubIdx].id === 'SW') cap = 0.85;
    return Math.min(1, cap + (1 - cap) * this.mods.lieHelp);
  }

  private fullCarryFor(clubIdx: number, lie: number = this.lie): number {
    const c = CLUBS[clubIdx];
    if (c.putter) return PUTT_MAX;
    if (c.chip) return c.carry * this.lieCapFor(clubIdx, lie);
    const pwr = this.powerShot && clubIdx === this.clubIdx ? 1.12 : 1;
    return c.carry * this.mods.powerMult * this.lieCapFor(clubIdx, lie) * pwr;
  }

  private fullCarry(): number {
    return this.fullCarryFor(this.clubIdx);
  }

  private prepareShot(): void {
    this.lie = this.terrain.at(this.ball.x, this.ball.y);
    this.ball.z = this.terrain.elevationAt(this.ball.x, this.ball.y);
    this.ball.vx = 0; this.ball.vy = 0; this.ball.vz = 0; this.ball.phase = 'stop';
    this.shotFrom = { x: this.ball.x, y: this.ball.y };
    this.mapView = false;
    this.mapPin = null;
    this.spin = SPIN.NONE;
    this.powerShot = false;
    this.hitT = -10;
    this.trail = [];
    this.autoClub();
    this.autoAim();
    this.computePreview();
    if (!this.club.putter && this.landing?.tree) this.escapeAim();
    this.camT.z = this.zoomForClub();
    if (this.club.putter || (this.club.chip && dist(this.ball, this.pin) < 60)) this.spawnParticles(); else this.particles = [];
    this.blocked = !this.club.putter && !this.mini && this.isBlocked(this.ball.x, this.ball.y, this.lie);
    if (this.strokes === 0 && !this.mini && this.wind.mph >= 10 && Math.random() < 0.6) this.say('CADDIE', this.wind.mph >= 12 ? "WIND'S HOWLING. CLUB UP." : "WIND'S UP. AIM OFF IT.");
    if (this.blocked) this.toast('BLOCKED! TAP DROP FOR +1', '#ffa300', 2.4, 1, 62);
    this.setState('aim');
  }

  private zoomForClub(): number {
    const d = dist(this.ball, this.pin);
    if (this.club.putter) return d < 26 ? 3 : 2;
    if (this.club.chip && d < 60) return 2;
    return 1;
  }

  private autoClub(): void {
    if (this.mini === 'drive') { this.clubIdx = 0; return; }
    if (this.mini === 'putt') { this.clubIdx = CLUBS.length - 1; return; }
    const D = dist(this.ball, this.pin);
    const putterIdx = CLUBS.length - 1;
    const chipIdx = CLUBS.findIndex((c) => c.chip);
    // Putter only once you're on the green; anywhere else inside 72 yards gets the chip (except bunkers).
    if (this.lie === S.GREEN) { this.clubIdx = putterIdx; return; }
    if (D <= 72 && this.lie !== S.SAND) { this.clubIdx = chipIdx; return; }
    const longest = this.lie === S.TEE ? 0 : 1;
    let pick = longest;
    for (let i = putterIdx - 1; i >= longest; i--) {
      if (CLUBS[i].chip) continue;
      this.clubIdx = i;
      if (this.fullCarry() * 1.06 >= D) { pick = i; break; }
    }
    this.clubIdx = pick;
  }

  /** Simulates a full-power, no-wind shot and returns where it first comes down (or hits a tree), plus optional roll-out points. */
  private simShot(x: number, y: number, clubIdx: number, aim: number, lie: number, spin: number, keepPts: boolean) {
    const pts: { x: number; y: number; z: number }[] = [];
    const rollPts: Pt[] = [];
    const club = CLUBS[clubIdx];
    if (club.putter) return { pts, rollPts, landing: null };
    const b = newBall(x, y);
    const m = this.mods;
    launch(b, { aim, carry: this.fullCarryFor(clubIdx, lie), club, spin, err: 0, shapeCurve: m.shapeCurve, spinMult: m.spinMult, hand: this.hand }, this.terrain);
    let landing: (Pt & { tree: boolean }) | null = null;
    for (let i = 0; i < 2000; i++) {
      const e = step(b, 1 / 60, this.terrain, { x: 0, y: 0 }, null, () => 0.5, this.turf);
      if (keepPts && i % 2 === 0) pts.push({ x: b.x, y: b.y, z: Math.max(0, b.z - this.terrain.elevationAt(b.x, b.y)) });
      if (e === 'tree') return { pts, rollPts, landing: { x: b.x, y: b.y, tree: true } };
      if (e === 'bounce' || e === 'water' || e === 'ob' || e === 'stop' || b.phase !== 'air') {
        landing = { x: b.x, y: b.y, tree: false };
        if (keepPts && e === 'bounce') {
          for (let j = 0; j < 140; j++) {
            const er = step(b, 1 / 60, this.terrain, { x: 0, y: 0 }, null, () => 0.5, this.turf);
            if (j % 4 === 0) rollPts.push({ x: b.x, y: b.y });
            if (er === 'stop' || er === 'water' || er === 'ob' || er === 'tree') {
              rollPts.push({ x: b.x, y: b.y });
              break;
            }
          }
        }
        return { pts, rollPts, landing };
      }
    }
    return { pts, rollPts, landing };
  }

  /** When the suggested shot hits a tree, look for the best club + angle that gets out cleanly. */
  private escapeAim(): void {
    const b = this.ball;
    const base = Math.atan2(this.pin.y - b.y, this.pin.x - b.x);
    let best: { ci: number; aim: number; score: number } | null = null;
    const clubs = CLUBS.map((_, i) => i).filter((i) => !CLUBS[i].putter && (i !== 0 || this.lie === S.TEE));
    for (const ci of clubs) {
      for (let k = -12; k <= 12; k++) {
        const aim = base + k * 0.13;
        const L = this.simShot(b.x, b.y, ci, aim, this.lie, SPIN.NONE, false).landing;
        if (!L || L.tree) continue;
        const s = this.terrain.at(L.x, L.y);
        if (s === S.WATER || s === S.OB || s === S.ROAD) continue;
        const score = dist(L, this.pin) + (s === S.DEEP ? 25 : s === S.SAND ? 15 : 0);
        if (!best || score < best.score) best = { ci, aim, score };
      }
    }
    if (best) { this.clubIdx = best.ci; this.aim = best.aim; this.computePreview(); }
  }

  /** True when no reasonable club/aim toward the hole gets out without hitting a tree. */
  private isBlocked(x: number, y: number, lie: number): boolean {
    const base = Math.atan2(this.pin.y - y, this.pin.x - x);
    const swIdx = CLUBS.findIndex((c) => c.id === 'SW');
    const chipIdx = CLUBS.findIndex((c) => c.chip);
    const clubs = [...new Set([this.clubIdx, swIdx, chipIdx, 4])].filter((i) => !CLUBS[i].putter);
    const offsets = [0, 0.26, -0.26, 0.52, -0.52, 0.79, -0.79, 1.05, -1.05];
    for (const ci of clubs) {
      for (const da of offsets) {
        const L = this.simShot(x, y, ci, base + da, lie, SPIN.NONE, false).landing;
        if (L && !L.tree) return false;
      }
    }
    return true;
  }

  /** Unplayable-lie relief: one-stroke penalty, nearest clear spot not nearer the hole. */
  private takeDrop(): void {
    const b = this.ball;
    const D0 = dist(b, this.pin);
    const pref: Record<number, number> = { [S.FAIRWAY]: 0, [S.FRINGE]: 1, [S.ROUGH]: 2, [S.DEEP]: 3 };
    let spot: Pt | null = null;
    for (let r = 3; r <= 48 && !spot; r += 3) {
      const ring: { p: Pt; s: number }[] = [];
      for (let k = 0; k < 20; k++) {
        const a = (k / 20) * Math.PI * 2;
        const p = { x: b.x + Math.cos(a) * r, y: b.y + Math.sin(a) * r };
        const s = this.terrain.at(p.x, p.y);
        if (pref[s] === undefined) continue;
        if (dist(p, this.pin) < D0 - 2) continue;
        if (this.terrain.treesNear(p.x, p.y).some((t) => Math.hypot(p.x - t.x, p.y - t.y) < t.r + 1.5)) continue;
        ring.push({ p, s });
      }
      ring.sort((a, c) => pref[a.s] - pref[c.s]);
      for (const { p, s } of ring) {
        if (!this.isBlocked(p.x, p.y, s)) { spot = p; break; }
      }
    }
    if (!spot) spot = { ...this.lastSwingFrom }; // stroke and distance
    this.strokes++;
    this.blocked = false;
    sfx.lip();
    this.toast('DROP', '#fff1e8', 1.4, 2, 44);
    this.toast('+1 STROKE', '#ff8a8a', 1.4, 1, 62);
    this.wait(0.9, () => { this.ball.x = spot!.x; this.ball.y = spot!.y; this.prepareShot(); });
  }

  /** Pick an aim point (and drop to a shorter club if needed) so the full-power shot lands somewhere safe. */
  private autoAim(): void {
    const b = this.ball;
    const D = dist(b, this.pin);
    if (this.club.putter) { this.aim = Math.atan2(this.pin.y - b.y, this.pin.x - b.x); return; }
    const g = this.hole.green;
    const dBallGreen = Math.hypot(b.x - g.x, b.y - g.y);
    const path = this.terrain.path;
    const samples: Pt[] = [];
    for (let i = 1; i < path.length; i++) {
      const [ax, ay] = path[i - 1], [bx, by] = path[i];
      const len = Math.hypot(bx - ax, by - ay);
      for (let s = 0; s <= len; s += 3) {
        const p = { x: ax + ((bx - ax) * s) / len, y: ay + ((by - ay) * s) / len };
        if (Math.hypot(p.x - g.x, p.y - g.y) < dBallGreen - 5) samples.push(p);
      }
    }
    const startClub = this.clubIdx;
    let fallback: { club: number; aim: number } | null = null;
    const lastClub = Math.max(startClub, 5);
    for (let ci = startClub; ci <= lastClub; ci++) {
      this.clubIdx = ci;
      const c = this.fullCarry();
      if (c >= D * 0.92) { this.aim = Math.atan2(this.pin.y - b.y, this.pin.x - b.x); return; }
      const cands = samples
        .map((p) => ({ p, sc: Math.abs(dist(b, p) - c) }))
        .filter((o) => o.sc < c * 0.3)
        .sort((x, y) => x.sc - y.sc)
        .slice(0, 16);
      for (const { p } of cands) {
        this.aim = Math.atan2(p.y - b.y, p.x - b.x);
        this.computePreview();
        const L = this.landing;
        if (!L || L.tree) continue;
        const s = this.terrain.at(L.x, L.y);
        if (s === S.WATER || s === S.OB || s === S.ROAD) continue;
        if (s === S.FAIRWAY || s === S.GREEN || s === S.FRINGE) return;
        if (!fallback && s !== S.DEEP && s !== S.SAND) fallback = { club: ci, aim: this.aim };
      }
    }
    if (fallback) { this.clubIdx = fallback.club; this.aim = fallback.aim; return; }
    this.clubIdx = startClub;
    this.aim = Math.atan2(this.pin.y - b.y, this.pin.x - b.x);
  }

  private computePreview(ghostNow = true): void {
    const r = this.simShot(this.ball.x, this.ball.y, this.clubIdx, this.aim, this.lie, this.club.putter ? 0 : this.spin, true);
    this.preview = r.pts;
    this.rollPreview = r.rollPts;
    this.landing = r.landing;
    if (!this.club.chip) this.chipGhost = 0;
    else if (ghostNow) { this.chipGhost = this.solveChipPower(); this.chipDirty = false; }
    else this.chipDirty = true;
  }

  /** Power at which a straight, windless chip comes to rest about pin-distance away (the blue assist tick). */
  private solveChipPower(): number {
    const D = dist(this.ball, this.pin);
    const m = this.mods;
    const restDist = (power: number) => {
      const b = newBall(this.ball.x, this.ball.y);
      launch(b, { aim: this.aim, carry: this.fullCarry() * power, club: this.club, spin: this.spin, err: 0, shapeCurve: m.shapeCurve, spinMult: m.spinMult, hand: this.hand }, this.terrain);
      for (let i = 0; i < 3000; i++) {
        const e = step(b, 1 / 60, this.terrain, { x: 0, y: 0 }, null, () => 0.5, this.turf);
        if (e === 'stop' || e === 'water' || e === 'ob' || e === 'tree') break;
      }
      return dist(b, this.ball);
    };
    let lo = 0.02, hi = 1;
    if (restDist(hi) < D) return 1;
    for (let i = 0; i < 12; i++) {
      const mid = (lo + hi) / 2;
      if (restDist(mid) < D) lo = mid; else hi = mid;
    }
    return (lo + hi) / 2;
  }

  private shotParams(power: number, err: number) {
    const m = this.mods;
    return {
      aim: this.aim,
      carry: this.fullCarry() * power,
      club: this.club,
      spin: this.club.putter ? 0 : this.spin,
      err,
      shapeCurve: this.club.putter ? 0 : m.shapeCurve,
      hand: this.hand,
      spinMult: m.spinMult,
    };
  }

  private spawnParticles(): void {
    this.particles = [];
    for (let i = 0; i < 110; i++) this.particles.push(this.newParticle(true));
  }

  private newParticle(randomAge: boolean): Particle {
    const g = this.hole.green;
    for (let k = 0; k < 30; k++) {
      const x = g.x + (Math.random() * 2 - 1) * g.rx;
      const y = g.y + (Math.random() * 2 - 1) * g.ry;
      if (this.terrain.at(x, y) === S.GREEN) {
        const max = 1 + Math.random() * 1.4;
        return { x, y, max, life: randomAge ? Math.random() * max : max };
      }
    }
    return { x: g.x, y: g.y, life: 0, max: 1 };
  }

  // ---------------------------------------------------------------- input

  onPointerDown(x: number, y: number): void {
    if (this.overlay === 'help') return this.closeHelp();
    if (this.overlay === 'card') { this.overlay = null; sfx.select(); return; }
    if (this.overlay === 'stats') {
      if (inR(STATS_BTN.overview, x, y)) { this.statsTab = 'overview'; sfx.select(); return; }
      if (inR(STATS_BTN.courses, x, y)) { this.statsTab = 'courses'; sfx.select(); return; }
      if (this.statsTab === 'courses') {
        const pages = Math.ceil(COURSES.filter((k) => k.id !== 'practice').length / 10);
        if (inR(STATS_BTN.prev, x, y)) { this.statsPage = (this.statsPage + pages - 1) % pages; sfx.select(); return; }
        if (inR(STATS_BTN.next, x, y)) { this.statsPage = (this.statsPage + 1) % pages; sfx.select(); return; }
      }
      if (inR(STATS_BTN.close, x, y) || x < 8 || x > 312 || y < 10 || y > 170) { this.overlay = null; sfx.select(); return; }
      return;
    }
    if (this.overlay === 'courses') {
      const perPage = 12;
      const pages = Math.ceil(COURSES.length / perPage);
      if (inR(COURSES_BTN.prev, x, y)) { this.coursesPage = (this.coursesPage + pages - 1) % pages; sfx.select(); return; }
      if (inR(COURSES_BTN.next, x, y)) { this.coursesPage = (this.coursesPage + 1) % pages; sfx.select(); return; }
      if (inR(COURSES_BTN.close, x, y) || x < 6 || x > 314 || y < 8 || y > 172) { this.overlay = null; sfx.select(); return; }
      const start = this.coursesPage * perPage;
      for (let slot = 0; slot < perPage; slot++) {
        const ci = start + slot;
        if (ci >= COURSES.length) break;
        const col = slot < 6 ? 0 : 1;
        const row = slot % 6;
        const rx = col === 0 ? 10 : 162;
        const ry = 30 + row * 20;
        if (x >= rx && x < rx + 148 && y >= ry && y < ry + 18) {
          this.courseIdx = ci;
          this.titleCam = 0;
          this.loadHole(0);
          this.overlay = null;
          sfx.select();
          return;
        }
      }
      return;
    }
    if (this.overlay === 'minis') {
      for (const m of Object.keys(MINI_BTN) as Mini[]) if (inR(MINI_BTN[m], x, y)) { this.overlay = null; return this.startMini(m); }
      this.overlay = null; sfx.select(); return;
    }
    if (this.overlay === 'scores') {
      const nb = this.boardList().length;
      if (inR(SCORES_BTN.prev, x, y)) this.scoresCourse = (this.scoresCourse + nb - 1) % nb;
      else if (inR(SCORES_BTN.next, x, y)) this.scoresCourse = (this.scoresCourse + 1) % nb;
      else if (inR(SCORES_BTN.local, x, y)) this.scoresTab = 'local';
      else if (inR(SCORES_BTN.global, x, y) && online.status !== 'off') this.scoresTab = 'global';
      else if (inR(SCORES_BTN.rename, x, y) && this.scoresTab === 'global' && online.mode === 'server') {
        askName(playerName(), (n) => { if (n) { setPlayerName(n); this.nameDeclined = false; } }, 'Your name for the EVERYONE leaderboard (up to 10 letters)', 10);
      }
      else if (inR(SCORES_BTN.close, x, y) || y > 150) this.overlay = null;
      sfx.select();
      return;
    }
    if (this.overlay === 'menu') {
      if (inR(MENU_BTN.resume, x, y)) { this.overlay = null; sfx.select(); }
      else if (this.replay.lastClip && inR(MENU_BTN.replay, x, y)) { sfx.select(); this.openReplay(this.replay.lastClip); }
      else if (inR(MENU_BTN.turf, x, y)) { this.cycleTurf(); }
      else if (inR(MENU_BTN.season, x, y)) { this.cycleSeason(); }
      else if (inR(MENU_BTN.cb, x, y)) { this.toggleColorblind(); }
      else if (inR(MENU_BTN.tracer, x, y)) { this.toggleTracer(); }
      else if (inR(MENU_BTN.help, x, y)) { this.helpReturn = 'menu'; this.overlay = 'help'; sfx.select(); }
      else if (inR(MENU_BTN.quit, x, y)) { this.overlay = null; this.setState('title'); sfx.select(); }
      return;
    }
    switch (this.state) {
      case 'title':
        if (inR(TITLE_BTN.prev, x, y)) return this.cycleGolfer(-1);
        if (inR(TITLE_BTN.next, x, y)) return this.cycleGolfer(1);
        if (inR(TITLE_BTN.coursePrev, x, y)) return this.cycleCourse(-1);
        if (inR(TITLE_BTN.courseNext, x, y)) return this.cycleCourse(1);
        if (inR(TITLE_BTN.coursePick, x, y)) { this.coursesPage = Math.floor(this.courseIdx / 12); this.overlay = 'courses'; sfx.select(); return; }
        if (inR(TITLE_BTN.mode, x, y)) return this.toggleMode();
        if (inR(TITLE_BTN.turf, x, y)) return this.cycleTurf();
        if (inR(TITLE_BTN.season, x, y)) return this.cycleSeason();
        if (inR(TITLE_BTN.help, x, y)) { this.helpReturn = null; this.overlay = 'help'; sfx.select(); return; }
        if (inR(TITLE_BTN.a11y, x, y)) return this.toggleColorblind();
        if (inR(TITLE_BTN.sound, x, y)) { sfx.cycleSound(); return; }
        if (inR(TITLE_BTN.scores, x, y)) { this.daily = false; this.openScores(); sfx.select(); return; }
        if (inR(TITLE_BTN.stats, x, y)) { this.statsTab = 'overview'; this.overlay = 'stats'; sfx.select(); return; }
        if (inR(TITLE_BTN.minis, x, y)) { if (this.onNewCard) return this.openCreator(-1); this.overlay = 'minis'; sfx.select(); return; }
        if (inR(TITLE_BTN.daily, x, y)) { if (this.onNewCard) return this.openCreator(-1); sfx.select(); return this.startDaily(); }
        if (this.golfer.custom && !this.onNewCard && inR(TITLE_BTN.edit, x, y)) return this.openCreator(this.golferIdx);
        if (inR(TITLE_BTN.play, x, y)) {
          if (this.onNewCard) return this.openCreator(-1);
          this.daily = false;
          return this.startRound();
        }
        if (this.onNewCard && x >= 84 && x < 236 && y >= 54 && y < 120) return this.openCreator(-1);
        return;
      case 'create':
        return this.createTap(x, y);
      case 'intro':
        if (this.stateT > 0.25) this.prepareShot();
        return;
      case 'aim':
        if (inR(BTN.swing, x, y)) return this.startSwing();
        if (inR(BTN.clubPrev, x, y)) return this.changeClub(-1);
        if (inR(BTN.clubNext, x, y) || inR(BTN.club, x, y)) return this.changeClub(1);
        if (inR(BTN.spin, x, y)) return this.cycleSpin();
        if (inR(BTN.map, x, y)) return this.toggleMap();
        if (inR(BTN.sound, x, y)) { sfx.cycleSound(); return; }
        if (this.canPowerShot() && inR(BTN.power, x, y)) return this.togglePower();
        if (inR(BTN.menu, x, y)) { this.overlay = 'menu'; sfx.select(); return; }
        if (inR(BTN.card, x, y) && !this.mini && !this.playoff) { this.overlay = 'card'; sfx.select(); return; }
        if (this.blocked && inR(BTN.drop, x, y)) return this.takeDrop();
        if (y < 150) this.drag = { sx: x, sy: y, lx: x, moved: 0, t0: this.t };
        return;
      case 'meter':
        if (this.meter.phase === 1 && inR(BTN.cancel, x, y)) return this.cancelSwing();
        return this.meterTap();
      case 'holed':
        if (this.stateT > 1.0) {
          if (this.replay.lastClip && inR(HOLED_BTN.replay, x, y)) { sfx.select(); this.openReplay(this.replay.lastClip); return; }
          this.nextHole();
        }
        return;
      case 'card': {
        if (this.stateT < 0.6) return;
        const playoffAvail = !this.mini && this.canPlayoff();
        if (playoffAvail && inR(CARD_BTN.playoff, x, y)) { sfx.select(); return this.startPlayoff(); }
        const replayBtn = playoffAvail ? CARD_BTN.replay : CARD_BTN.replayCenter;
        if (this.replay.bestClip && inR(replayBtn, x, y)) { sfx.select(); this.openReplay(this.replay.bestClip); return; }
        if (inR(CARD_BTN.share, x, y) && !this.mini) { sfx.select(); void this.shareCard(); return; }
        if (inR(CARD_BTN.again, x, y)) { sfx.select(); if (this.mini) this.startMini(this.mini); else this.startRound(); return; }
        if (inR(CARD_BTN.title, x, y)) { sfx.select(); this.setState('title'); return; }
        if (inR(CARD_BTN.scores, x, y)) { sfx.select(); this.openScores(); return; }
        return;
      }
    }
  }

  onPointerMove(x: number, y: number): void {
    if (!this.drag || this.state !== 'aim') return;
    const dx = x - this.drag.lx;
    this.drag.lx = x;
    this.drag.moved += Math.abs(dx) + Math.abs(y - this.drag.sy) * 0.1;
    if (this.drag.moved > 3) {
      this.aim += dx * (this.club.putter ? 0.004 : 0.008);
      this.computePreview(false);
    }
  }

  onPointerUp(x: number, y: number): void {
    const d = this.drag;
    this.drag = null;
    if (!d || this.state !== 'aim') return;
    if (d.moved <= 3 && this.t - d.t0 < 0.4) {
      // Tap on the course = aim at that spot (and place yardage crosshair in MAP mode)
      const p = this.screenToWorld(x, y);
      if (this.mapView) this.mapPin = p;
      if (dist(p, this.ball) > 2) {
        this.aim = Math.atan2(p.y - this.ball.y, p.x - this.ball.x);
        this.computePreview();
        sfx.select();
      }
    }
  }

  onKeyDown(code: string): void {
    this.keys.add(code);
    if (this.overlay === 'help') { this.closeHelp(); return; }
    if (this.overlay === 'card') { this.overlay = null; return; }
    if (this.overlay === 'stats') {
      if (code === 'Tab') { this.statsTab = this.statsTab === 'overview' ? 'courses' : 'overview'; sfx.select(); }
      else if ((code === 'ArrowLeft' || code === 'ArrowRight') && this.statsTab === 'courses') {
        const pages = Math.ceil(COURSES.filter((k) => k.id !== 'practice').length / 10);
        this.statsPage = (this.statsPage + (code === 'ArrowRight' ? 1 : pages - 1)) % pages;
        sfx.select();
      } else if (code === 'ArrowLeft' || code === 'ArrowRight') {
        this.statsTab = this.statsTab === 'overview' ? 'courses' : 'overview'; sfx.select();
      } else this.overlay = null;
      return;
    }
    if (this.overlay === 'courses') {
      const pages = Math.ceil(COURSES.length / 12);
      if (code === 'ArrowLeft') { this.coursesPage = (this.coursesPage + pages - 1) % pages; sfx.select(); }
      else if (code === 'ArrowRight') { this.coursesPage = (this.coursesPage + 1) % pages; sfx.select(); }
      else if (code === 'Escape') { this.overlay = null; sfx.select(); }
      return;
    }
    if (this.overlay === 'minis') {
      const map: Record<string, Mini> = { Digit1: 'ctp', Digit2: 'drive', Digit3: 'putt' };
      this.overlay = null;
      if (map[code]) this.startMini(map[code]);
      return;
    }
    if (this.overlay === 'scores') {
      const nb = this.boardList().length;
      if (code === 'ArrowLeft') this.scoresCourse = (this.scoresCourse + nb - 1) % nb;
      else if (code === 'ArrowRight') this.scoresCourse = (this.scoresCourse + 1) % nb;
      else if (code === 'Tab' || code === 'ArrowUp' || code === 'ArrowDown') this.scoresTab = this.scoresTab === 'local' && online.status !== 'off' ? 'global' : 'local';
      else this.overlay = null;
      return;
    }
    if (code === 'KeyT' && (this.state === 'title' || this.state === 'card')) { this.openScores(); return; }
    if (code === 'KeyC' && (this.state === 'aim' || this.state === 'intro' || this.state === 'holed') && this.opponents.length && !this.playoff) { this.overlay = 'card'; return; }
    if (this.overlay === 'menu') {
      if (code === 'Escape' || code === 'Space' || code === 'Enter') this.overlay = null;
      else if (code === 'KeyQ') { this.overlay = null; this.setState('title'); }
      else if (code === 'KeyH') { this.helpReturn = 'menu'; this.overlay = 'help'; }
      return;
    }
    if (code === 'Escape' && (this.state === 'aim' || this.state === 'intro')) { this.overlay = 'menu'; return; }
    if (code === 'KeyH' && this.state === 'title') { this.helpReturn = null; this.overlay = 'help'; return; }
    const go = code === 'Space' || code === 'Enter' || code === 'KeyZ';
    switch (this.state) {
      case 'title':
        if (code === 'ArrowLeft') this.cycleGolfer(-1);
        else if (code === 'ArrowRight') this.cycleGolfer(1);
        else if (code === 'ArrowUp') this.cycleCourse(-1);
        else if (code === 'ArrowDown') this.cycleCourse(1);
        else if (code === 'KeyC') { this.coursesPage = Math.floor(this.courseIdx / 12); this.overlay = 'courses'; sfx.select(); }
        else if (code === 'KeyP') this.toggleMode();
        else if (code === 'KeyN') sfx.cycleSound();
        else if (code === 'KeyD' && !this.onNewCard) this.startDaily();
        else if (code === 'KeyI') { this.statsTab = 'overview'; this.overlay = 'stats'; }
        else if (code === 'KeyG' && !this.onNewCard) this.overlay = 'minis';
        else if (code === 'KeyE' && this.golfer.custom && !this.onNewCard) this.openCreator(this.golferIdx);
        else if (go && this.onNewCard) this.openCreator(-1);
        else if (go) { this.daily = false; this.startRound(); }
        return;
      case 'create':
        this.createKey(code);
        return;
      case 'intro':
        if (go && this.stateT > 0.25) this.prepareShot();
        return;
      case 'aim':
        if (go) this.startSwing();
        else if (code === 'ArrowUp') this.changeClub(-1);
        else if (code === 'ArrowDown') this.changeClub(1);
        else if (code === 'KeyS' || code === 'KeyX') this.cycleSpin();
        else if ((code === 'KeyF' || code === 'ShiftLeft' || code === 'ShiftRight') && this.canPowerShot()) this.togglePower();
        else if (code === 'KeyM' || code === 'Tab') this.toggleMap();
        else if (code === 'KeyN') sfx.cycleSound();
        else if (code === 'KeyD' && this.blocked) this.takeDrop();
        return;
      case 'meter':
        if ((code === 'Escape' || code === 'Backspace') && this.meter.phase === 1) this.cancelSwing();
        else if (go) this.meterTap();
        return;
      case 'holed':
        if (code === 'KeyR' && this.stateT > 1.0 && this.replay.lastClip) this.openReplay(this.replay.lastClip);
        else if (go && this.stateT > 1.0) this.nextHole();
        return;
      case 'card':
        if (this.stateT < 0.6) return;
        if (code === 'KeyR' && this.replay.bestClip) this.openReplay(this.replay.bestClip);
        else if (code === 'KeyP' && !this.mini && this.canPlayoff()) this.startPlayoff();
        else if (code === 'KeyS' && !this.mini) void this.shareCard();
        else if (go) { if (this.mini) this.startMini(this.mini); else this.startRound(); }
        else if (code === 'Escape') this.setState('title');
        return;
    }
  }

  onKeyUp(code: string): void { this.keys.delete(code); }

  private cycleGolfer(d: number): void {
    const n = this.roster.length + 1;
    this.golferIdx = (this.golferIdx + d + n) % n;
    sfx.select();
  }

  private get boardKey(): string { return this.mini ? MINI_INFO[this.mini].board : this.daily ? `daily-${today()}` : this.course.id; }

  private boardList(): { id: string; name: string }[] {
    return [
      ...COURSES.map((c) => ({ id: c.id, name: c.name })),
      { id: `daily-${today()}`, name: `DAILY CHALLENGE ${shortDate(today())}` },
      ...(Object.keys(MINI_INFO) as Mini[]).map((m) => ({ id: MINI_INFO[m].board, name: MINI_INFO[m].name })),
    ];
  }

  private openScores(): void {
    const list = this.boardList();
    this.scoresCourse = Math.max(0, list.findIndex((b) => b.id === this.boardKey));
    this.overlay = 'scores';
  }

  /** Today's challenge: rotates through the real courses; same pins, wind and opponents for everyone. */
  private startDaily(): void {
    const real = COURSES.map((c, i) => ({ c, i })).filter((o) => o.c.id !== 'practice');
    const d = today();
    const dayNum = Math.floor(Date.parse(d + 'T12:00:00Z') / 86400000);
    this.courseIdx = real[dayNum % real.length].i;
    this.daily = true;
    this.startRound();
  }

  private closeHelp(): void {
    save('seenHelp', '1');
    this.overlay = this.helpReturn;
    this.helpReturn = null;
    sfx.select();
  }

  private toggleMode(): void {
    this.pro = !this.pro;
    save('pro', this.pro ? '1' : '0');
    sfx.select();
  }

  private cycleTurf(): void {
    const order: TurfCondition[] = ['soft', 'normal', 'firm'];
    this.turf = order[(order.indexOf(this.turf) + 1) % order.length];
    save('turf', this.turf);
    sfx.select();
    if (this.state === 'aim') this.computePreview();
  }

  private cycleSeason(): void {
    const order: Season[] = ['spring', 'summer', 'autumn'];
    this.season = order[(order.indexOf(this.season) + 1) % order.length];
    save('season', this.season);
    this.loadHole(this.holeIdx);
    sfx.select();
  }

  private toggleColorblind(): void {
    this.colorblind = !this.colorblind;
    save('cb', this.colorblind ? '1' : '0');
    sfx.select();
  }

  private toggleTracer(): void {
    this.liveTracer = !this.liveTracer;
    save('tracer', this.liveTracer ? '1' : '0');
    sfx.select();
  }

  private shotTelemetry(isPutt: boolean): ShotTelemetry {
    const totalYds = Math.round(dist(this.ball, this.lastSwingFrom));
    const carryYds = this.firstBounce ? Math.round(dist(this.firstBounce, this.lastSwingFrom)) : totalYds;
    return {
      apexFt: Math.round(this.maxApex * 3),
      carryYds,
      totalYds,
      gold: this.lastPower || this.lastPerfect,
      isPutt,
    };
  }

  private cycleCourse(d: number): void {
    this.courseIdx = (this.courseIdx + d + COURSES.length) % COURSES.length;
    this.titleCam = 0;
    this.loadHole(0);
    sfx.select();
  }

  private canPowerShot(): boolean {
    return !this.club.putter && !this.club.chip && (this.powerLeft > 0 || this.powerShot);
  }

  private togglePower(): void {
    if (!this.canPowerShot()) return;
    this.powerShot = !this.powerShot;
    sfx.powerToggle(this.powerShot);
    this.computePreview();
    if (this.powerShot) this.toast('POWER SHOT (+12%)', '#ffa300', 1.0, 1, 66);
  }

  private changeClub(d: number): void {
    const n = CLUBS.length;
    this.clubIdx = (this.clubIdx + d + n) % n;
    if (this.clubIdx === 0 && this.lie !== S.TEE && d !== 0) {
      // Driver only off the tee in this prototype
      this.clubIdx = (this.clubIdx + d + n) % n;
    }
    if (this.club.putter || this.club.chip) this.powerShot = false;
    if (this.club.putter) { this.spin = 0; this.spawnParticles(); }
    else if (this.club.chip && dist(this.ball, this.pin) < 60) this.spawnParticles();
    else this.particles = [];
    sfx.setMusicDuck(!!this.club.putter);
    this.camT.z = this.zoomForClub();
    this.computePreview();
    sfx.select();
  }

  private cycleSpin(): void {
    if (this.club.putter) return;
    this.spin = (this.spin + 1) % SPIN_NAME.length;
    this.computePreview();
    sfx.select();
  }

  private toggleMap(): void {
    this.mapView = !this.mapView;
    if (!this.mapView) this.mapPin = null;
    sfx.select();
  }

  private startSwing(): void {
    this.mapView = false;
    this.mapPin = null;
    this.meter = { phase: 1, pos: 0, power: 0 };
    this.meterTickStep = 0;
    this.setState('meter');
    sfx.tick();
  }

  private cancelSwing(): void {
    if (this.state !== 'meter' || this.meter.phase !== 1) return;
    this.meter = { phase: 0, pos: 0, power: 0 };
    sfx.cancel();
    this.setState('aim');
  }

  private meterTap(): void {
    if (this.meter.phase === 1) {
      this.meter.power = clamp(this.meter.pos, 0.02, 1);
      sfx.set();
      if (this.club.putter) return this.hitBall(this.meter.power, 0);
      this.meter.phase = 2;
    } else if (this.meter.phase === 2) {
      this.hitBall(this.meter.power, this.meter.pos);
    }
  }

  // ---------------------------------------------------------------- shot

  private hitBall(power: number, acc: number): void {
    const m = this.mods;
    const isPower = this.powerShot && !this.club.putter && !this.club.chip;
    const sweet = m.sweet * (isPower ? 0.72 : 1);
    let err = 0;
    let perfect = false;
    if (!this.club.putter) {
      const a = Math.abs(acc);
      if (a <= sweet) perfect = true;
      else err = Math.sign(acc) * Math.min(1, (a - sweet) / (-METER_LO - sweet)) * m.errScale;
      const noise = (SURF[this.lie]?.noise ?? 0) * (1 - m.lieHelp);
      err += (Math.random() - 0.5) * 2 * noise;
    }
    this.meter.phase = 3;
    this.lastErr = err;
    this.lastPerfect = perfect;
    this.lastPower = isPower;
    if (isPower) this.powerLeft = Math.max(0, this.powerLeft - 1);
    this.strokes++;
    if (this.club.putter && !this.playoff) this.rs.putts++;
    this.teePending = this.strokes === 1 && this.hole.par >= 4 && !this.playoff;
    this.teeClub = this.club.id;
    this.shotFrom = { x: this.ball.x, y: this.ball.y };
    this.lastSwingFrom = { ...this.shotFrom };
    this.maxApex = 0;
    this.firstBounce = null;
    launch(this.ball, this.shotParams(power, err), this.terrain);
    this.replay.startShot(this.ctx, W, H, this.cam, { x: this.ball.x, y: this.ball.y, z: 0, air: !this.club.putter });
    this.powerShot = false;
    this.hitT = this.t;
    this.trail = [];
    this.particles = [];
    this.flightT = 0;

    // Swing juice: club/surface-specific SFX, launch particles, hitstop & micro screen shake
    if (this.club.putter) {
      sfx.putt();
    } else {
      const hitKind: HitKind = this.lie === S.SAND ? 'sand'
        : this.lie === S.DEEP ? 'rough'
        : this.club.chip ? 'chip'
        : (this.club.id === 'DR' || this.club.id === '3W') ? 'wood'
        : 'iron';
      sfx.swingHit(hitKind, perfect, isPower);
      vibrate(perfect || isPower ? 24 : 14);
      this.spawnLaunchFx(hitKind, perfect, isPower);
      if (perfect || isPower) {
        this.hitstopT = isPower ? 0.042 : 0.032;
        this.shakeT = isPower ? 0.16 : 0.12;
        this.shakeMag = isPower ? 1.8 : 1.2;
      }
    }
    if (!this.club.putter) {
      if (perfect) this.perfectFlash = this.t;
      if (isPower && perfect) this.toast('POWER PURE!!', '#ffa300', 1.3, 2, 46);
      else if (perfect && power > 0.97) this.toast('NICE SHOT!', '#ffec27', 1.2, 2, 48);
      else if (perfect) this.toast('PURE!', '#ffec27', 0.9, 1, 66);
      else if (err < -0.6) this.toast('HOOK!', '#ff8a8a', 1.0, 2, 48);
      else if (err > 0.6) this.toast('SLICE!', '#ff8a8a', 1.0, 2, 48);
      else if (Math.abs(err) > 0.2) this.toast(`${err < 0 ? 'PULLED' : 'PUSHED'} ${err * this.hand < 0 ? 'LEFT' : 'RIGHT'}`, '#ffb0a0', 0.9, 1, 66);
    }
    this.setState('flight');
  }

  private spawnLaunchFx(kind: HitKind, pure: boolean, power: boolean): void {
    const x = this.shotFrom.x, y = this.shotFrom.y;
    const dx = Math.cos(this.aim), dy = Math.sin(this.aim);
    const spray = (n: number, cols: string[], spd: number, up: number) => {
      for (let i = 0; i < n; i++) {
        const a = this.aim + (Math.random() - 0.5) * 1.1;
        const v = spd * (0.4 + Math.random() * 0.8);
        this.fx.push({ x: x + dx * 1.5, y: y + dy * 1.5, z: 0.5, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.65, vz: up * (0.6 + Math.random() * 0.8), life: 0, max: 0.4 + Math.random() * 0.35, color: cols[i % cols.length], size: 1 });
      }
    };
    if (kind === 'sand') spray(18, ['#f2dc9e', '#dfc580', '#fff2cc'], 16, 13);
    else if (kind === 'rough') spray(11, ['#3f8a44', '#2c6a34', '#62ad58'], 12, 10);
    else if (kind === 'wood') spray(7, ['#ffffff', '#ffec27', '#c8f29c'], 13, 8);
    else spray(9, ['#6cc24a', '#4f9a4a', '#7c6244'], 11, 9);
    if (pure || power) {
      this.burst(x, y, power ? 14 : 9, power ? '#ffa300' : '#ffec27', power ? 14 : 10);
    }
  }

  private trailColor(): string {
    if (this.lastPower) return '#ffa300';
    if (this.lastPerfect) return '#ffec27';
    if (this.spin === SPIN.TOP) return '#ff9944';
    if (this.spin === SPIN.BACK) return '#6ce5ff';
    if (this.spin === SPIN.DRAW || this.spin === SPIN.FADE) return '#ff88d8';
    return '#ffffff';
  }

  private updateFlight(dt: number): void {
    this.flightT += dt;
    let sim = dt * TIME_SCALE;
    while (sim > 0) {
      const h = Math.min(PHYS_DT, sim);
      sim -= h;
      const e: StepEvent = step(this.ball, h, this.terrain, this.wind, this.pin, Math.random, this.turf);
      const stepAgl = Math.max(0, this.ball.z - this.terrain.elevationAt(this.ball.x, this.ball.y));
      if (stepAgl > this.maxApex) this.maxApex = stepAgl;
      if (!e) continue;
      if (this.critters.length) this.critterCheck(e);
      if (e === 'bounce' && this.ball.bounces === 1) {
        this.firstBounce = { x: this.ball.x, y: this.ball.y };
        const s = this.terrain.at(this.ball.x, this.ball.y);
        sfx.land(s === S.SAND);
        const col = s === S.SAND ? '#ead49a' : s === S.GREEN ? '#b8f08a' : s === S.FAIRWAY ? '#9ed86a' : s === S.ROAD ? '#c2c3c7' : '#5fa04a';
        this.burst(this.ball.x, this.ball.y, s === S.SAND ? 16 : 8, col, s === S.SAND ? 10 : 6);
      }
      if (e === 'tree') {
        sfx.tree();
        this.shakeT = 0.16; this.shakeMag = 2.0;
        this.burst(this.ball.x, this.ball.y, 12, '#d8662a', 9);
        this.burst(this.ball.x, this.ball.y, 8, '#3f8a44', 7);
        this.toast('TIMBER!', '#ffa300', 0.9, 1, 66);
      }
      if (e === 'lip') { sfx.lip(); this.toast('LIP OUT!', '#fff1e8', 1.0, 2, 48); }
      if (e === 'water') return this.penalty('water');
      if (e === 'ob') return this.penalty('ob');
      if (e === 'holed') return this.holed();
      if (e === 'stop') return this.onStop();
    }
    if (this.flightT > 25) this.onStop();
    const b = this.ball;
    const agl = Math.max(0, b.z - this.terrain.elevationAt(b.x, b.y));
    if (b.phase === 'air' || Math.hypot(b.vx, b.vy) > 1.5) {
      this.replay.recordPoint({ x: b.x, y: b.y, z: agl, air: b.phase === 'air' });
    }
    if (b.phase === 'air' || Math.hypot(b.vx, b.vy) > 3) {
      const col = this.trailColor();
      this.trail.push({ x: b.x, y: b.y, z: agl, color: col });
      if (this.trail.length > (this.liveTracer ? 64 : 20)) this.trail.shift();
      if (b.phase === 'air' && (this.lastPerfect || this.lastPower) && Math.random() < 0.45) {
        this.fx.push({ x: b.x, y: b.y, z: agl, vx: (Math.random() - 0.5) * 4, vy: (Math.random() - 0.5) * 4, vz: 1 + Math.random() * 2, life: 0, max: 0.28, color: this.lastPower ? '#ffa300' : '#ffec27', size: 1 });
      }
    } else if (!this.liveTracer && this.trail.length) this.trail.shift();
    this.camT.x = b.x + b.vx * 0.3;
    this.camT.y = b.y + b.vy * 0.3 - agl * LIFT * 0.5;
  }

  private onStop(): void {
    this.ball.phase = 'stop';
    if (this.mini) return this.miniShotDone('stop');
    const lie = this.terrain.at(this.ball.x, this.ball.y);
    if (lie === S.ROAD) return this.freeDrop();
    this.banter(lie);
    if (this.teePending) {
      this.teePending = false;
      if (lie === S.FAIRWAY || lie === S.GREEN || lie === S.FRINGE) this.rs.fir++;
      if (this.teeClub === 'DR' || this.teeClub === '3W') {
        const d = Math.round(dist(this.ball, this.lastSwingFrom));
        if (d > this.rs.longDrive) { this.rs.longDrive = d; if (d >= 250) this.toast('BOMB!', '#ffa300', 1.2, 2, 48); }
      }
    }
    if (lie === S.GREEN && !this.girDone) { this.girDone = true; if (this.strokes <= this.hole.par - 2) this.rs.gir++; }
    if (this.strokes >= this.hole.par + 6) {
      this.pickedUp = true;
      this.finishHole(this.hole.par + 6);
      return;
    }
    if (this.club.putter) {
      const left = dist(this.ball, this.pin);
      if (left < 0.9) this.toast('SO CLOSE!', '#fff1e8', 1.0, 2, 48);
    }
    if (lie === S.GREEN && !this.reachedGreen) {
      this.reachedGreen = true;
      const pinD = dist(this.ball, this.pin);
      if (pinD < 3.5 && !this.club.putter) {
        sfx.crowdCheer(false);
        this.reaction = { kind: 'good', t: 1.4 };
        this.toast('STUFFED IT!', '#ffec27', 1.2, 2, 48);
      } else {
        this.toast('ON THE GREEN', '#9cf27a', 1.1, 1, 62);
      }
    } else if (lie === S.SAND) {
      this.reaction = { kind: 'bad', t: 1.0 };
      this.toast('BUNKER', '#ead49a', 1.1, 1, 62);
    }
    const shotYds = Math.round(dist(this.ball, this.lastSwingFrom));
    if (!this.club.putter) {
      if (shotYds >= 3) this.toast(`${shotYds} YDS`, '#fff1e8', 1.2, 1, 72);
    }
    const holeNum = this.holeIdx + (this.course.first ?? 1);
    const pinD = dist(this.ball, this.pin);
    const prio = !this.club.putter && lie === S.GREEN && pinD < 3.5 ? 25 : shotYds >= 250 ? 20 : 10;
    const clipLabel = `${this.golfer.name} - Hole ${holeNum} at ${this.course.name} (${this.club.putter ? 'Putt' : `${shotYds} yards`})`;
    const tel = this.shotTelemetry(!!this.club.putter);
    this.trail = [];
    this.wait(0.7, () => {
      this.replay.finishShot(W, H, clipLabel, prio, tel);
      this.prepareShot();
    });
  }

  /** Cart-path / road relief: free drop (no penalty) at nearest playable non-tree spot not nearer the hole. */
  private freeDrop(): void {
    const b = this.ball;
    const shotYds = Math.round(dist(b, this.lastSwingFrom));
    if (this.teePending) {
      this.teePending = false;
      if (this.teeClub === 'DR' || this.teeClub === '3W') {
        if (shotYds > this.rs.longDrive) { this.rs.longDrive = shotYds; if (shotYds >= 250) this.toast('BOMB!', '#ffa300', 1.2, 2, 48); }
      }
    }
    const D0 = dist(b, this.pin);
    const pref: Record<number, number> = { [S.FAIRWAY]: 0, [S.FRINGE]: 1, [S.ROUGH]: 2, [S.DEEP]: 3 };
    let spot: Pt | null = null;
    let fallbackSpot: Pt | null = null;
    for (let r = 2; r <= 40 && !spot; r += 2) {
      const ring: { p: Pt; s: number }[] = [];
      for (let k = 0; k < 24; k++) {
        const a = (k / 24) * Math.PI * 2;
        const p = { x: b.x + Math.cos(a) * r, y: b.y + Math.sin(a) * r };
        const s = this.terrain.at(p.x, p.y);
        if (pref[s] === undefined) continue;
        if (dist(p, this.pin) < D0 - 1) continue;
        if (this.terrain.treesNear(p.x, p.y).some((t) => Math.hypot(p.x - t.x, p.y - t.y) < t.r + 1.5)) continue;
        ring.push({ p, s });
      }
      ring.sort((a, c) => pref[a.s] - pref[c.s]);
      if (!fallbackSpot && ring.length) fallbackSpot = ring[0].p;
      for (const { p, s } of ring) {
        if (!this.isBlocked(p.x, p.y, s)) { spot = p; break; }
      }
    }
    if (!spot) spot = fallbackSpot ?? { x: b.lastDryX, y: b.lastDryY };
    this.trail = [];
    sfx.lip();
    this.toast('FREE DROP', '#9cf27a', 1.4, 2, 44);
    this.toast('NO PENALTY', '#fff1e8', 1.4, 1, 62);
    if (!this.club.putter && shotYds >= 3) this.toast(`${shotYds} YDS`, '#fff1e8', 1.2, 1, 74);
    const holeNum = this.holeIdx + (this.course.first ?? 1);
    const clipLabel = `${this.golfer.name} - Road Free Drop on Hole ${holeNum} at ${this.course.name}`;
    const tel = this.shotTelemetry(!!this.club.putter);
    this.wait(1.1, () => {
      this.replay.finishShot(W, H, clipLabel, 12, tel);
      this.ball.x = spot!.x;
      this.ball.y = spot!.y;
      this.prepareShot();
    });
  }

  private penalty(kind: 'water' | 'ob'): void {
    if (this.mini) { this.ball.phase = 'stop'; if (kind === 'water') { sfx.splash(); this.burst(this.ball.x, this.ball.y, 18, '#bfe4ff', 12); } return this.miniShotDone(kind); }
    this.reaction = { kind: 'bad', t: 1.4 };
    if (Math.random() < (this.golfer.talk ?? 0.35) + 0.2) this.say(this.golfer.name, this.pickLine(false));
    this.teePending = false;
    this.strokes++;
    this.ball.phase = 'stop';
    this.trail = [];
    if (kind === 'water') {
      sfx.splash();
      this.burst(this.ball.x, this.ball.y, 18, '#bfe4ff', 12);
      this.toast('SPLASH!', '#29adff', 1.6, 3, 40);
    } else {
      sfx.lip();
      this.toast('OUT OF BOUNDS', '#fff1e8', 1.6, 2, 42);
    }
    this.toast('+1 STROKE', '#ff8a8a', 1.6, 1, 62);
    const holeNum = this.holeIdx + (this.course.first ?? 1);
    const clipLabel = `${this.golfer.name} - ${kind === 'water' ? 'Splash!' : 'Out of Bounds'} on Hole ${holeNum} at ${this.course.name}`;
    const tel = this.shotTelemetry(!!this.club.putter);
    this.wait(1.5, () => {
      this.replay.finishShot(W, H, clipLabel, 15, tel);
      if (kind === 'water') {
        // Drop at the last dry spot, pulled back toward where the shot came from until dry.
        let x = this.ball.lastDryX, y = this.ball.lastDryY;
        for (let i = 0; i < 400; i++) {
          const s = this.terrain.at(x, y);
          if (s !== S.WATER && s !== S.OB) break;
          const d = dist({ x, y }, this.shotFrom) || 1;
          x += ((this.shotFrom.x - x) / d) * 1;
          y += ((this.shotFrom.y - y) / d) * 1;
        }
        // Step one more yard away from the water.
        this.ball.x = x; this.ball.y = y;
      } else {
        this.ball.x = this.shotFrom.x; this.ball.y = this.shotFrom.y;
      }
      this.prepareShot();
    });
  }

  private holed(): void {
    if (this.mini) {
      this.ball.x = this.pin.x; this.ball.y = this.pin.y; this.ball.phase = 'stop';
      sfx.cup(); vibrate(40);
      return this.miniShotDone('holed');
    }
    this.ball.x = this.pin.x; this.ball.y = this.pin.y; this.ball.z = this.terrain.elevationAt(this.pin.x, this.pin.y);
    this.ball.phase = 'stop';
    this.trail = [];
    sfx.cup();
    vibrate(40);
    const putt = !!this.club.putter;
    const off = this.lie !== S.GREEN;
    if (!this.girDone && !this.playoff) { this.girDone = true; if (this.strokes - 1 <= this.hole.par - 2) this.rs.gir++; }
    if (!putt && !this.playoff) this.rs.chipIns++;
    if (!putt) sfx.crowdCheer(true);
    if (this.strokes === 1) { this.shakeT = 0.26; this.shakeMag = 2.2; }
    const label = this.strokes === 1 ? 'HOLE IN ONE!!' : putt ? (off ? 'IN FROM THE FRINGE!' : 'IN THE HOLE!') : this.club.chip ? 'CHIP-IN!' : 'HOLED OUT!';
    this.toast(label, putt ? '#fff1e8' : '#ffec27', 1.2, 2, 48);
    this.burst(this.pin.x, this.pin.y, 12, '#ffec27', 8);
    this.sinking = true;
    this.sinkT = 0;
    this.flagWobbleT = 0.55;
    this.reaction = { kind: 'good', t: 1.4 };
    const score = this.strokes;
    const diff = score - this.hole.par;
    const holeNum = this.holeIdx + (this.course.first ?? 1);
    const clipPrio = score === 1 ? 100 : diff <= -3 ? 90 : diff <= -2 ? 80 : !putt ? 75 : diff === -1 ? 60 : 40;
    const clipTitle = score === 1 ? 'Hole in One!!' : !putt ? (this.club.chip ? 'Chip-In!' : 'Holed Out!') : diff <= -2 ? 'Eagle!' : diff === -1 ? 'Birdie!' : diff === 0 ? 'Par' : 'In the Hole!';
    const clipLabel = `${this.golfer.name}: ${clipTitle} on Hole ${holeNum} at ${this.course.name}`;
    const tel = this.shotTelemetry(putt);
    this.wait(1.0, () => {
      this.replay.finishShot(W, H, clipLabel, clipPrio, tel);
      this.sinking = false;
      this.finishHole(score);
    });
  }

  private openReplay(clip: ReplayClip): void {
    try {
      const blob = encodeReplayGif(clip);
      const safe = clip.label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 36);
      shareReplayGif(blob, `${clip.label} — hvgolf.thedeichlers.com`, `hvgolf-${safe || 'replay'}.gif`);
    } catch {
      this.toast('REPLAY FAILED', '#ff8a8a', 1.4, 1, 66);
    }
  }

  private finishHole(score: number): void {
    if (this.playoff) {
      const oppScores = this.opponents.map((o) => ({ name: o.g.name, score: this.simScore(o.g, this.hole) }));
      const bestOpp = Math.min(...oppScores.map((o) => o.score));
      const beaters = oppScores.filter((o) => o.score < score);
      if (score < bestOpp) {
        this.playoffWinner = this.golfer.name;
        this.rivalNote = `YOU BEAT ${oppScores.map((o) => `${o.name} (${o.score})`).join(', ')}!`;
        for (let i = 0; i < 6; i++) setTimeout(() => this.confetti(), i * 160);
        setTimeout(() => sfx.fanfare('win'), 220);
      } else if (beaters.length) {
        this.playoffWinner = beaters[0].name;
        this.rivalNote = `${beaters[0].name} WINS PLAYOFF (${beaters[0].score} VS ${score})`;
        setTimeout(() => sfx.fanfare('bogey'), 220);
      } else {
        this.rivalNote = `ALL SQUARE (${score}) - ANOTHER PLAYOFF HOLE!`;
        setTimeout(() => sfx.fanfare('par'), 220);
      }
      this.toasts = [];
      this.setState('holed');
      return;
    }

    const prevLeader = this.holeIdx > 0 && this.opponents.length ? this.standings()[0]?.name : null;
    this.scores[this.holeIdx] = score;
    if (!this.girDone) {
      this.rs.scrambleCh++;
      if (score <= this.hole.par) this.rs.scrambles++;
    }
    const rivalHighlights: string[] = [];
    for (const o of this.opponents) {
      const os = this.simScore(o.g, this.hole);
      o.scores[this.holeIdx] = os;
      if (os <= this.hole.par - 2) rivalHighlights.push(`${o.g.name} EAGLED #${this.holeIdx + (this.course.first ?? 1)}!`);
      else if (os === this.hole.par - 1) rivalHighlights.push(`${o.g.name} BIRDIES #${this.holeIdx + (this.course.first ?? 1)}`);
    }
    const nowLeader = this.opponents.length ? this.standings()[0] : null;
    if (nowLeader && !nowLeader.you && prevLeader && nowLeader.name !== prevLeader) {
      this.rivalNote = `${nowLeader.name} TAKES THE LEAD (${this.toParText(nowLeader.toPar)})!`;
    } else if (rivalHighlights.length) {
      this.rivalNote = rivalHighlights[0];
    } else {
      this.rivalNote = '';
    }

    const diff = score - this.hole.par;
    if (diff < 0) {
      for (let i = 0; i < (diff <= -2 ? 6 : 4); i++) setTimeout(() => this.confetti(), i * 170);
    }
    const fanfare = score === 1 ? 'ace' : diff <= -2 ? 'eagle' : diff === -1 ? 'birdie' : diff === 0 ? 'par' : 'bogey';
    setTimeout(() => sfx.fanfare(fanfare), 240);
    this.toasts = [];
    this.setState('holed');
  }

  private canPlayoff(): boolean {
    if (this.mini || this.playoffWinner) return false;
    const f = this.finalSummary();
    return f.won && f.me.tied && this.opponents.length > 0;
  }

  private nextHole(): void {
    if (this.playoff) {
      if (this.playoffWinner) {
        this.playoff = false;
        this.setState('card');
        if (this.playoffWinner === this.golfer.name) {
          sfx.fanfare('win');
          for (let i = 0; i < 6; i++) setTimeout(() => this.confetti(), i * 200);
        }
        return;
      }
      this.playoffHole++;
      this.startHole((this.playoffHole - 1) % this.course.holes.length);
      return;
    }
    if (this.holeIdx + 1 < this.course.holes.length) this.startHole(this.holeIdx + 1);
    else {
      const total = this.scores.reduce<number>((a, v) => a + (v ?? 0), 0);
      const par = this.course.holes.reduce((a, h) => a + h.par, 0);
      const entry: ScoreEntry = { score: total, toPar: total - par, golfer: this.golfer.name, pro: this.pro, date: today(), won: this.standings()[0].you };
      this.roundEntry = entry;
      this.localRank = addLocal(this.boardKey, entry);
      this.newBest = this.localRank === 1;
      this.postOnline(this.boardKey, entry);
      this.saveCareer(entry);
      this.setState('card');
      sfx.fanfare(this.standings()[0].you ? 'win' : 'par');
      if (this.standings()[0].you) for (let i = 0; i < 6; i++) setTimeout(() => this.confetti(), i * 200);
    }
  }

  private newBest = false;

  private saveCareer(e: ScoreEntry): void {
    const c = loadCareer();
    const holes = this.course.holes;
    c.rounds++; if (e.won) c.wins++;
    if (this.daily) c.dailies++;
    c.holes += holes.length; c.toPar += e.toPar;
    this.scores.forEach((v, i) => {
      if (v === null) return;
      const d = v - holes[i].par;
      if (v === 1) c.aces++; else if (d <= -2) c.eagles++; else if (d === -1) c.birdies++; else if (d === 0) c.pars++; else c.bogeys++;
    });
    c.fir += this.rs.fir; c.firCh += this.rs.firCh; c.gir += this.rs.gir;
    c.scrambles += this.rs.scrambles; c.scrambleCh += this.rs.scrambleCh;
    c.putts += this.rs.putts; c.chipIns += this.rs.chipIns;
    c.longDrive = Math.max(c.longDrive, this.rs.longDrive);
    try { localStorage.setItem('hvgolf.career', JSON.stringify(c)); } catch { /* ignore */ }
  }

  private statsLine(): string {
    const r = this.rs, n = this.course.holes.length;
    return `FAIRWAYS ${r.fir}/${r.firCh}   GREENS ${r.gir}/${n}   PUTTS ${r.putts}${r.longDrive ? `   LONG DRIVE ${r.longDrive} YARDS` : ''}`;
  }

  private renderStats(): void {
    const ctx = this.ctx;
    const c = loadCareer();
    this.panel(8, 10, 304, 160);
    drawText(ctx, 'CAREER STATS', W / 2, 14, '#ffec27', 2, 'center');
    this.button(STATS_BTN.overview, 'OVERVIEW', this.statsTab === 'overview' ? '#008751' : '#1d2b53');
    this.button(STATS_BTN.courses, 'COURSE BESTS', this.statsTab === 'courses' ? '#008751' : '#1d2b53');
    if (this.statsTab === 'overview') {
      const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '-');
      const avg = c.rounds ? c.toPar / c.rounds : 0;
      const rows: [string, string][] = [
        ['ROUNDS PLAYED', `${c.rounds}`],
        ['WINS', `${c.wins}  (${pct(c.wins, c.rounds)})`],
        ['DAILY CHALLENGES', `${c.dailies}`],
        ['AVERAGE VS PAR', c.rounds ? `${avg > 0 ? '+' : ''}${avg.toFixed(1)}` : '-'],
        ['HOLES IN ONE / EAGLES', `${c.aces} / ${c.eagles}`],
        ['BIRDIES', `${c.birdies}`],
        ['PARS / BOGEYS+', `${c.pars} / ${c.bogeys}`],
        ['CHIP-INS + HOLE-OUTS', `${c.chipIns}`],
        ['FAIRWAYS HIT (FIR)', pct(c.fir, c.firCh)],
        ['GREENS IN REG (GIR)', pct(c.gir, c.holes)],
        ['SCRAMBLING %', pct(c.scrambles, c.scrambleCh)],
        ['AVG PUTTS / HOLE', c.holes ? (c.putts / c.holes).toFixed(2) : '-'],
        ['LONGEST DRIVE', c.longDrive ? `${c.longDrive} YARDS` : '-'],
      ];
      rows.forEach(([k, v], i) => {
        const yy = Math.round(42 + i * 8.5);
        drawText(ctx, k, 20, yy, '#8b9bb4');
        drawText(ctx, v, 300, yy, '#fff1e8', 1, 'right');
      });
    } else {
      const real = COURSES.filter((k) => k.id !== 'practice');
      const perPage = 10;
      const pages = Math.ceil(real.length / perPage);
      const start = this.statsPage * perPage;
      drawText(ctx, `PAGE ${this.statsPage + 1}/${pages}`, 304, 16, '#8b9bb4', 1, 'right');
      for (let i = 0; i < perPage; i++) {
        const k = real[start + i];
        if (!k) break;
        const yy = 44 + i * 10;
        if (i % 2 === 1) { ctx.fillStyle = 'rgba(255,255,255,0.04)'; ctx.fillRect(14, yy - 2, 292, 9); }
        const t = localTop(k.id)[0];
        drawText(ctx, k.name, 16, yy, '#fff1e8');
        if (t) {
          const val = `${t.score} (${this.toParText(t.toPar)})  ${t.golfer}`;
          drawText(ctx, val, 304, yy, t.toPar < 0 ? '#9cf27a' : '#ffec27', 1, 'right');
        } else {
          drawText(ctx, 'NO ROUNDS YET', 304, yy, '#5f6b8b', 1, 'right');
        }
      }
      this.button(STATS_BTN.prev, '< PREVIOUS', '#1d2b53');
      this.button(STATS_BTN.next, 'NEXT >', '#1d2b53');
    }
    this.button(STATS_BTN.close, 'CLOSE', '#be1e2d');
  }

  private hasCrown(courseId: string): boolean {
    if (online.status !== 'live') return false;
    const top = globalTop(courseId)[0];
    return !!top && top.me;
  }

  private renderCoursesModal(): void {
    const ctx = this.ctx;
    const perPage = 12;
    const pages = Math.ceil(COURSES.length / perPage);
    this.panel(6, 8, 308, 164);
    drawText(ctx, 'SELECT COURSE', W / 2, 12, '#ffec27', 2, 'center');
    drawText(ctx, `PAGE ${this.coursesPage + 1}/${pages}`, 308, 16, '#8b9bb4', 1, 'right');
    const start = this.coursesPage * perPage;
    for (let slot = 0; slot < perPage; slot++) {
      const ci = start + slot;
      if (ci >= COURSES.length) break;
      const c = COURSES[ci];
      const col = slot < 6 ? 0 : 1;
      const row = slot % 6;
      const rx = col === 0 ? 10 : 162;
      const ry = 30 + row * 20;
      const sel = ci === this.courseIdx;
      ctx.fillStyle = '#0b1020';
      ctx.fillRect(rx - 1, ry - 1, 150, 20);
      ctx.fillStyle = sel ? '#008751' : '#1d2b53';
      ctx.fillRect(rx, ry, 148, 18);
      if (sel) { ctx.fillStyle = '#ffec27'; ctx.fillRect(rx, ry, 2, 18); }
      const par = c.holes.reduce((a, h) => a + h.par, 0);
      const yds = c.holes.reduce((a, h) => a + holeLength(h), 0);
      const crown = this.hasCrown(c.id);
      const top = localTop(c.id)[0];
      drawText(ctx, c.name, rx + 4, ry + 3, sel ? '#ffec27' : '#fff1e8');
      if (top) {
        const badge = `${top.won ? '*' : ''}${this.toParText(top.toPar)}`;
        drawText(ctx, badge, rx + 144, ry + 3, top.toPar < 0 ? '#9cf27a' : '#ffec27', 1, 'right');
        if (crown) this.drawCrown(rx + 144 - textWidth(badge) - 9, ry + 3);
      } else if (crown) {
        this.drawCrown(rx + 137, ry + 3);
      }
      if (c.town) drawText(ctx, c.town, rx + 4, ry + 11, '#8b9bb4');
      drawText(ctx, `PAR ${par}  ${yds} YARDS`, rx + 144, ry + 11, '#c2c3c7', 1, 'right');
    }
    this.button(COURSES_BTN.prev, '< PREVIOUS', '#1d2b53');
    this.button(COURSES_BTN.next, 'NEXT >', '#1d2b53');
    this.button(COURSES_BTN.close, 'CLOSE', '#be1e2d');
  }

  private drawCrown(x: number, y: number): void {
    const ctx = this.ctx;
    ctx.fillStyle = '#ffec27';
    ctx.fillRect(x, y + 1, 1, 4);
    ctx.fillRect(x + 3, y, 1, 5);
    ctx.fillRect(x + 6, y + 1, 1, 4);
    ctx.fillRect(x, y + 3, 7, 2);
    ctx.fillStyle = '#ffa300';
    ctx.fillRect(x + 1, y + 4, 5, 1);
  }

  private burst(x: number, y: number, n: number, color: string, speed: number): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = speed * (0.4 + Math.random() * 0.6);
      this.fx.push({ x, y, z: 0, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.6, vz: 4 + Math.random() * speed, life: 0, max: 0.5 + Math.random() * 0.4, color, size: 1 });
    }
  }

  private confetti(): void {
    const cols = ['#ff004d', '#ffec27', '#29adff', '#00e436', '#ff77a8', '#ffa300'];
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * Math.PI * 2, v = 6 + Math.random() * 14;
      this.fx.push({ x: this.pin.x, y: this.pin.y, z: 2, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.5, vz: 14 + Math.random() * 16, life: 0, max: 1.4 + Math.random() * 0.8, color: cols[i % cols.length], size: 1 });
    }
  }

  private wait(sec: number, fn: () => void): void {
    this.waitT = sec;
    this.waitNext = fn;
    this.setState('wait');
  }

  private toast(text: string, color: string, dur: number, scale: number, y: number): void {
    this.toasts = this.toasts.filter((t) => t.y !== y);
    this.toasts.push({ text, color, t: 0, dur, scale, y });
  }

  // ---------------------------------------------------------------- update

  update(dt: number): void {
    this.lastDt = dt;
    this.t += dt;
    if (this.overlay) return;
    if (this.shakeT > 0) this.shakeT = Math.max(0, this.shakeT - dt);
    if (this.flagWobbleT > 0) this.flagWobbleT = Math.max(0, this.flagWobbleT - dt);
    if (this.sinking) this.sinkT += dt;
    if (this.reaction) { this.reaction.t -= dt; if (this.reaction.t <= 0) this.reaction = null; }
    if (this.hitstopT > 0) {
      this.hitstopT = Math.max(0, this.hitstopT - dt);
      return;
    }
    // drifting autumn leaves & cloud shadows (show the wind)
    const wx = this.state === 'title' ? 3 : this.wind.x, wy = this.state === 'title' ? 1 : this.wind.y;
    for (const l of this.leaves) {
      l.ph += dt * 2.5;
      l.x += (wx * 2.2 + Math.sin(l.ph) * 6) * dt;
      l.y += (wy * 2.2 + 5 + Math.cos(l.ph * 0.7) * 3) * dt;
      if (l.x < -4) l.x += W + 8; if (l.x > W + 4) l.x -= W + 8;
      if (l.y > H + 4) { l.y = -4; l.x = Math.random() * W; } if (l.y < -4) l.y += H + 8;
    }
    const cwx = (wx || 2.5) * 0.65, cwy = (wy || 0.8) * 0.4;
    for (const cl of this.clouds) {
      cl.x += cwx * cl.sp * dt;
      cl.y += cwy * cl.sp * dt;
      const bw = Math.max(W, this.hole.w) + cl.rx * 2;
      const bh = Math.max(H, this.hole.h) + cl.ry * 2;
      if (cl.x > bw) cl.x -= bw + cl.rx * 2;
      if (cl.x < -cl.rx * 2) cl.x += bw + cl.rx * 2;
      if (cl.y > bh) cl.y -= bh + cl.ry * 2;
      if (cl.y < -cl.ry * 2) cl.y += bh + cl.ry * 2;
    }
    this.stateT += dt;
    for (const tt of this.toasts) tt.t += dt;
    this.toasts = this.toasts.filter((tt) => tt.t < tt.dur);

    switch (this.state) {
      case 'title':
      case 'create': {
        this.loadHole(0);
        this.titleCam += dt * 14;
        const span = Math.max(0, this.hole.w - W);
        const ySpan = Math.max(0, this.hole.h - H);
        const px = span > 1 ? (Math.sin((this.titleCam / span) * 2) + 1) / 2 : 0.5;
        const py = span <= 1 && ySpan > 1 ? (Math.sin((this.titleCam / ySpan) * 2) + 1) / 2 : 0.5;
        this.cam = {
          x: span > 1 ? W / 2 + px * span : this.hole.w / 2,
          y: ySpan > 1 ? H / 2 + py * ySpan : this.hole.h / 2,
          z: 1,
        };
        return;
      }
      case 'intro': {
        const d = 2.4;
        const k = clamp(this.stateT / d, 0, 1);
        const e = k < 0.25 ? 0 : (k - 0.25) / 0.75;
        const ease = e * e * (3 - 2 * e);
        const tee = this.hole.tee;
        this.camT = { x: this.pin.x + (tee.x + 100 - this.pin.x) * ease, y: this.pin.y + (tee.y - this.pin.y) * ease, z: 1 };
        this.cam = this.clampCam({ ...this.camT });
        if (this.stateT > d + 0.8) this.prepareShot();
        return;
      }
      case 'aim': {
        if (this.mini === 'putt' && this.miniTime <= 0) { this.finishMini(); break; }
        const rate = this.club.putter ? 0.45 : 0.9;
        let turned = false;
        if (this.keys.has('ArrowLeft')) { this.aim -= rate * dt; turned = true; }
        if (this.keys.has('ArrowRight')) { this.aim += rate * dt; turned = true; }
        if (turned) this.computePreview(false);
        if (this.chipDirty && this.t - this.chipCalcT > 0.12) { this.chipCalcT = this.t; this.chipGhost = this.solveChipPower(); this.chipDirty = false; }
        this.aimCamera();
        break;
      }
      case 'meter': {
        const speed = this.club.putter ? this.mods.puttSpeed : this.mods.meterSpeed;
        if (this.meter.phase === 1) {
          this.meter.pos += speed * dt;
          const stepIdx = Math.floor(this.meter.pos * 8);
          if (stepIdx > this.meterTickStep && stepIdx <= 8) {
            this.meterTickStep = stepIdx;
            sfx.meterTick(this.meter.pos);
          }
          if (this.meter.pos >= 1) {
            this.meter.pos = 1;
            this.meter.power = 1;
            if (this.club.putter) this.hitBall(1, 0);
            else this.meter.phase = 2;
          }
        } else if (this.meter.phase === 2) {
          this.meter.pos -= speed * 1.1 * dt;
          if (this.meter.pos <= METER_LO) { this.meter.pos = METER_LO; this.hitBall(this.meter.power, METER_LO); }
        }
        this.aimCamera();
        break;
      }
      case 'flight':
        this.updateFlight(dt);
        break;
      case 'wait':
        this.waitT -= dt;
        if (this.waitT <= 0 && this.waitNext) { const f = this.waitNext; this.waitNext = null; f(); }
        break;
      case 'holed':
        this.camT.x = this.pin.x; this.camT.y = this.pin.y;
        break;
    }

    if (this.mini === 'putt' && ['aim', 'meter', 'flight', 'wait'].includes(this.state)) this.miniTime = Math.max(0, this.miniTime - dt);
    if (this.bubble) { this.bubble.t += dt; if (this.bubble.t > 2.6) this.bubble = null; }
    this.updateCritters(dt);
    // effects
    for (const f of this.fx) {
      f.life += dt;
      f.vz -= 30 * dt;
      f.x += f.vx * dt; f.y += f.vy * dt; f.z = Math.max(0, f.z + f.vz * dt);
      f.vx *= 0.97; f.vy *= 0.97;
    }
    this.fx = this.fx.filter((f) => f.life < f.max);

    // slope particles
    if (this.particles.length) {
      for (let i = 0; i < this.particles.length; i++) {
        const p = this.particles[i];
        const [gx, gy] = this.terrain.grad(p.x, p.y);
        p.x -= gx * 260 * dt; p.y -= gy * 260 * dt;
        p.life -= dt;
        if (p.life <= 0 || this.terrain.at(p.x, p.y) !== S.GREEN) this.particles[i] = this.newParticle(false);
      }
    }

    // camera easing
    const target = this.clampCam({ ...this.camT });
    const k = 1 - Math.exp(-dt * 5);
    this.cam.x += (target.x - this.cam.x) * k;
    this.cam.y += (target.y - this.cam.y) * k;
    const kz = 1 - Math.exp(-dt * 7);
    this.cam.z += (target.z - this.cam.z) * kz;
    if (Math.abs(this.cam.z - target.z) < 0.01) this.cam.z = target.z;
  }

  private aimCamera(): void {
    if (this.mapView) {
      const z = Math.min(W / this.hole.w, (H - 32) / this.hole.h);
      this.camT = { x: this.hole.w / 2, y: this.hole.h / 2 + 14 / z, z };
      return;
    }
    const b = this.ball;
    const z = this.zoomForClub();
    if (this.club.putter) {
      this.camT = { x: (b.x + this.pin.x) / 2, y: (b.y + this.pin.y) / 2 + 6 / z, z };
      return;
    }
    const L = this.club.chip && z > 1 ? this.pin : (this.landing ?? b);
    this.camT = { x: (b.x + L.x) / 2, y: (b.y + L.y) / 2 + 8 / z, z };
  }

  private clampCam(c: { x: number; y: number; z: number }) {
    const vw = W / c.z, vh = H / c.z;
    const w = this.hole.w, h = this.hole.h;
    c.x = vw >= w ? w / 2 : clamp(c.x, vw / 2, w - vw / 2);
    c.y = vh >= h ? h / 2 + (this.mapView ? 14 / c.z : 0) : clamp(c.y, vh / 2, h - vh / 2 + 28 / c.z);
    return c;
  }

  private worldToScreen(x: number, y: number): [number, number] {
    const z = this.cam.z;
    return [(x - this.cam.x) * z + W / 2, (y - this.cam.y) * z + H / 2];
  }

  private screenToWorld(x: number, y: number): Pt {
    const z = this.cam.z;
    return { x: (x - W / 2) / z + this.cam.x, y: (y - H / 2) / z + this.cam.y };
  }

  // ---------------------------------------------------------------- render

  render(): void {
    const ctx = this.ctx;
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#1e4624';
    ctx.fillRect(0, 0, W, H);

    // Subtle micro screen-shake during swing juice impacts
    const shakeX = this.shakeT > 0 ? Math.round((Math.random() - 0.5) * 2 * this.shakeMag * (this.shakeT / 0.16)) : 0;
    const shakeY = this.shakeT > 0 ? Math.round((Math.random() - 0.5) * 2 * this.shakeMag * (this.shakeT / 0.16)) : 0;
    ctx.save();
    if (shakeX || shakeY) ctx.translate(shakeX, shakeY);

    const z = this.cam.z;
    const [ox, oy] = this.worldToScreen(0, 0);
    ctx.drawImage(this.tcv, Math.round(ox), Math.round(oy), Math.round(this.hole.w * z), Math.round(this.hole.h * z));

    // Animated 4-frame water overlay (using atlas water_0..3)
    if (this.water) {
      const wf = this.water.frames[((Math.floor(this.t * 3.5) % 4) + 4) % 4];
      const [wx, wy] = this.worldToScreen(this.water.x, this.water.y);
      ctx.drawImage(wf, Math.round(wx), Math.round(wy), Math.round(this.water.w * z), Math.round(this.water.h * z));
    }

    this.renderSparkles();
    this.renderClouds();

    if (this.state === 'title' || this.state === 'create') {
      this.renderYEntities(true);
      this.renderCourseMood();
      this.renderLeaves();
      ctx.restore();
      if (this.state === 'title') this.renderTitle(); else this.renderCreate();
      for (const tt of this.toasts) {
        ctx.globalAlpha = clamp(tt.t > tt.dur - 0.25 ? (tt.dur - tt.t) / 0.25 : 1, 0, 1);
        this.panel(W / 2 - textWidth(tt.text) / 2 - 4, tt.y - 3, textWidth(tt.text) + 8, 11);
        drawText(ctx, tt.text, W / 2, tt.y, tt.color, 1, 'center');
        ctx.globalAlpha = 1;
      }
      this.renderOverlay();
      return;
    }

    this.renderGreenGrid();
    this.renderParticles();
    this.renderMiniMarks();
    if (this.state === 'aim' || this.state === 'meter') this.renderAim();
    if (this.mapView && (this.state === 'aim' || this.state === 'meter')) this.renderMapYardageBook();
    this.renderYEntities(false);
    // High airborne ball + trail draw cleanly over tree canopies
    this.renderTrail();
    const ballAGL = Math.max(0, this.ball.z - this.terrain.elevationAt(this.ball.x, this.ball.y));
    if (this.state !== 'holed' && ballAGL >= 3 && !(this.sinking && this.sinkT > 0.35)) this.renderBall();
    this.renderFx();
    this.renderCourseMood();
    this.renderLeaves();
    ctx.restore();

    if (this.state === 'intro') this.renderIntro();
    else if (this.state === 'holed') this.renderHoled();
    else if (this.state === 'card') this.renderCard();
    else this.renderHud();

    if (this.bubble && ['aim', 'meter', 'flight', 'wait'].includes(this.state)) {
      const b = this.bubble;
      ctx.globalAlpha = clamp(b.t < 0.15 ? b.t / 0.15 : b.t > 2.3 ? (2.6 - b.t) / 0.3 : 1, 0, 1);
      const w = textWidth(b.text) + 10;
      this.panel(4, 137, w, 11, 'rgba(244,236,216,0.96)');
      ctx.fillStyle = 'rgba(244,236,216,0.96)';
      ctx.fillRect(12, 148, 3, 2); ctx.fillRect(12, 150, 1, 1);
      drawText(ctx, b.text, 9, 140, '#1d2b53', 1, 'left', null);
      ctx.globalAlpha = 1;
    }
    for (const tt of this.toasts) {
      const a = tt.t < 0.12 ? tt.t / 0.12 : tt.t > tt.dur - 0.25 ? (tt.dur - tt.t) / 0.25 : 1;
      ctx.globalAlpha = clamp(a, 0, 1);
      const bob = tt.t < 0.2 ? (0.2 - tt.t) * 30 : 0;
      drawText(ctx, tt.text, W / 2, tt.y - bob, tt.color, tt.scale, 'center');
      ctx.globalAlpha = 1;
    }
    if (!this.overlay) {
      if (this.state === 'meter') this.replay.tickPreRoll(this.lastDt, ctx, W, H, this.cam);
      else if (this.state === 'flight' || this.state === 'wait') this.replay.tick(this.lastDt, ctx, W, H, this.cam);
    }
    this.renderOverlay();
  }

  private renderClouds(): void {
    const ctx = this.ctx;
    const z = this.cam.z;
    ctx.fillStyle = 'rgba(10,24,42,0.08)';
    for (const cl of this.clouds) {
      const [sx, sy] = this.worldToScreen(cl.x, cl.y);
      const rx = cl.rx * z, ry = cl.ry * z;
      if (sx + rx < 0 || sx - rx > W || sy + ry < 0 || sy - ry > H) continue;
      ctx.beginPath();
      ctx.ellipse(Math.round(sx), Math.round(sy), Math.max(4, rx), Math.max(2, ry), 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private renderCourseMood(): void {
    const tint = COURSE_MOOD[this.course.id];
    if (tint) {
      this.ctx.fillStyle = tint;
      this.ctx.fillRect(0, 0, W, H);
    }
    if (this.season === 'spring') {
      this.ctx.fillStyle = 'rgba(255,210,230,0.035)';
      this.ctx.fillRect(0, 0, W, H);
    } else if (this.season === 'summer') {
      this.ctx.fillStyle = 'rgba(120,220,140,0.03)';
      this.ctx.fillRect(0, 0, W, H);
    }
  }

  /** Y-sorted foreground pass: pin, critters, golfer, low ball, and nearby occluding translucent canopies. */
  private renderYEntities(treesOnly: boolean): void {
    if (treesOnly) return;
    const ctx = this.ctx;
    const z = this.cam.z;
    const showGolfer = (this.state === 'aim' || this.state === 'meter' || this.state === 'flight' || this.state === 'wait') && !this.mapView;
    const gp = this.state === 'flight' ? this.shotFrom : this.ball;
    const ballAGL = Math.max(0, this.ball.z - this.terrain.elevationAt(this.ball.x, this.ball.y));
    const showLowBall = this.state !== 'holed' && ballAGL < 3 && !(this.sinking && this.sinkT > 0.35);

    const drawables: { y: number; fn: () => void }[] = [];
    drawables.push({ y: this.pin.y, fn: () => this.renderPin() });
    for (const c of this.critters) {
      drawables.push({ y: c.y, fn: () => this.renderOneCritter(c) });
    }
    if (showGolfer) {
      drawables.push({
        y: gp.y + 0.1,
        fn: () => {
          const [gx, gy] = this.worldToScreen(gp.x, gp.y);
          const [rx, ry] = clubReach(!!this.club.putter);
          const idleBob = this.state === 'aim' ? (Math.sin(this.t * 3.2) > 0.6 ? -1 : 0) : 0;
          const reactBob = this.reaction?.kind === 'good' ? -Math.abs(Math.round(Math.sin(this.t * 14) * 3)) : this.reaction?.kind === 'bad' ? 1 : 0;
          drawGolfer(ctx, this.golfer, Math.round(gx) - (rx + 1) * this.hand, Math.round(gy) - ry + idleBob + reactBob, this.currentPose(), 1, false, !!this.club.putter);
        },
      });
    }
    if (showLowBall) {
      drawables.push({ y: this.ball.y + 0.2, fn: () => this.renderBall() });
    }

    // Only overdraw nearby trees whose canopy overlaps the golfer or low ball (static trees are baked in tcv)
    const seen = new Set<number>();
    const candTrees = [...this.terrain.treesNear(this.ball.x, this.ball.y)];
    if (showGolfer) candTrees.push(...this.terrain.treesNear(gp.x, gp.y));
    const pad = 40;
    for (const tr of candTrees) {
      if (seen.has(tr.id)) continue;
      seen.add(tr.id);
      if (tr.pal === 7) continue;
      const nearBall = showLowBall && Math.abs(this.ball.x - tr.x) < tr.r + 7 && this.ball.y < tr.y + 1 && this.ball.y > tr.y - tr.h * 1.1;
      const nearGolfer = showGolfer && Math.abs(gp.x - tr.x) < tr.r + 7 && gp.y < tr.y + 1 && gp.y > tr.y - tr.h * 1.1;
      if (!nearBall && !nearGolfer) continue;
      const [sx, sy] = this.worldToScreen(tr.x, tr.y);
      if (sx < -pad || sx > W + pad || sy < -pad || sy > H + pad + 20) continue;
      drawables.push({ y: tr.y, fn: () => drawTreeCanopy(ctx, tr, Math.round(sx), Math.round(sy), z, 0.42) });
    }

    drawables.sort((a, b) => a.y - b.y);
    for (const d of drawables) d.fn();
  }

  /** Subtle Mario Golf-style contour grid on the green when putting or zoomed-in chipping. */
  private renderGreenGrid(): void {
    if ((this.state !== 'aim' && this.state !== 'meter') || (!this.club.putter && !(this.club.chip && this.cam.z >= 1.7))) return;
    const ctx = this.ctx;
    const g = this.hole.green;
    const step = 3;
    const x0 = Math.floor((g.x - g.rx - 1) / step) * step;
    const x1 = Math.ceil((g.x + g.rx + 1) / step) * step;
    const y0 = Math.floor((g.y - g.ry - 1) / step) * step;
    const y1 = Math.ceil((g.y + g.ry + 1) / step) * step;
    ctx.fillStyle = this.colorblind ? 'rgba(255,255,255,0.28)' : 'rgba(255,255,255,0.13)';
    for (let gx = x0; gx <= x1; gx += step) {
      for (let gy = y0; gy <= y1; gy += 1) {
        if (this.terrain.at(gx, gy) !== S.GREEN) continue;
        const [sx, sy] = this.worldToScreen(gx, gy);
        ctx.fillRect(Math.round(sx), Math.round(sy), 1, 1);
      }
    }
    for (let gy = y0; gy <= y1; gy += step) {
      for (let gx = x0; gx <= x1; gx += 1) {
        if (this.terrain.at(gx, gy) !== S.GREEN) continue;
        const [sx, sy] = this.worldToScreen(gx, gy);
        ctx.fillRect(Math.round(sx), Math.round(sy), 1, 1);
      }
    }
  }

  private renderSparkles(): void {
    const ctx = this.ctx;
    for (let i = 0; i < this.sparkles.length; i++) {
      const v = Math.sin(this.t * 2.2 + i * 2.39);
      if (v < 0.93) continue;
      const p = this.sparkles[i];
      const [x, y] = this.worldToScreen(p.x + 0.5, p.y + 0.5);
      ctx.fillStyle = v > 0.98 ? '#ffffff' : 'rgba(220,240,255,0.7)';
      ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
      if (v > 0.985 && this.cam.z < 1.5) { ctx.fillRect(Math.round(x) - 1, Math.round(y), 3, 1); }
    }
  }

  private renderLeaves(): void {
    if (this.season !== 'autumn' || !(this.hole.trees?.autumn)) return;
    const ctx = this.ctx;
    for (const l of this.leaves) {
      ctx.fillStyle = l.c;
      const flip = Math.sin(l.ph * 1.6) > 0;
      ctx.fillRect(Math.round(l.x), Math.round(l.y), flip ? 2 : 1, 1);
      if (!flip) ctx.fillRect(Math.round(l.x), Math.round(l.y) + 1, 1, 1);
    }
  }

  private renderOverlay(): void {
    if (!this.overlay) return;
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(11,16,32,0.7)';
    ctx.fillRect(0, 0, W, H);
    if (this.overlay === 'card') { this.renderLiveCard(); return; }
    if (this.overlay === 'scores') { this.renderScores(); return; }
    if (this.overlay === 'stats') { this.renderStats(); return; }
    if (this.overlay === 'minis') { this.renderMinisMenu(); return; }
    if (this.overlay === 'courses') { this.renderCoursesModal(); return; }
    if (this.overlay === 'menu') {
      this.panel(84, 16, 152, 146);
      drawText(ctx, 'PAUSED', W / 2, 21, '#ffec27', 2, 'center');
      this.button(MENU_BTN.resume, 'RESUME', '#008751');
      this.button(MENU_BTN.replay, 'LAST SHOT GIF', this.replay.lastClip ? '#7e2553' : '#3b4a6b');
      this.button(MENU_BTN.turf, `TURF: ${this.turf.toUpperCase()}`, this.turf === 'firm' ? '#ab5236' : this.turf === 'soft' ? '#29adff' : '#1d2b53');
      this.button(MENU_BTN.season, `SEASON: ${this.season.toUpperCase()}`, this.season === 'spring' ? '#008751' : this.season === 'summer' ? '#29adff' : '#d27d2c');
      this.button(MENU_BTN.cb, `HI-CONTRAST: ${this.colorblind ? 'ON' : 'OFF'}`, this.colorblind ? '#008751' : '#1d2b53');
      this.button(MENU_BTN.tracer, `SHOT TRACER: ${this.liveTracer ? 'ON' : 'OFF'}`, this.liveTracer ? '#008751' : '#1d2b53');
      this.button(MENU_BTN.help, 'HOW TO PLAY', '#1d2b53');
      this.button(MENU_BTN.quit, 'QUIT ROUND', '#be1e2d');
      return;
    }
    // how to play
    this.panel(28, 10, 264, 160);
    drawText(ctx, 'HOW TO PLAY', W / 2, 16, '#ffec27', 2, 'center');
    const lines: [string, string][] = [
      ['AIM', 'DRAG LEFT/RIGHT, OR TAP A SPOT ON THE COURSE'],
      ['CLUB', 'TAP < > (THE CADDIE PICKS ONE FOR YOU)'],
      ['SPIN', 'TAP THE BALL: TOP, BACK, DRAW OR FADE'],
      ['SWING', 'TAP SWING - POWER - LINE (CANCEL TO BAIL)'],
      ['POWER', 'POWER (OR SHIFT): +12% CARRY, TIGHTER SWEET SPOT'],
      ['', 'EARLY = SLICE, LATE = HOOK (FLIPPED FOR LEFTIES)'],
      ['CHIP', 'INSIDE 72 YARDS: LOW SHOT THAT ROLLS OUT'],
      ['PUTT', 'TWO TAPS: START, THEN POWER'],
      ['', 'DOTS ON THE GREEN SHOW THE SLOPE'],
      ['HELP', 'BLUE TICK = SUGGESTED POWER (EASY MODE)'],
      ['WIND', 'THE ARROW AND THE LEAVES SHOW IT. AIM OFF!'],
      ['TREES', 'BLOCKED? TAP DROP (+1 STROKE)'],
      ['YOU', 'TAP < ON THE FIRST GOLFER TO CREATE YOUR OWN'],
      ['DAILY', 'SAME PINS AND WIND FOR EVERYONE, EVERY DAY'],
    ];
    lines.forEach(([k, v], i) => {
      const yy = 32 + i * 8.5;
      if (k) drawText(ctx, k, 36, yy, '#29adff');
      drawText(ctx, v, 72, yy, '#fff1e8');
    });
    if (Math.floor(this.t * 2) % 2 === 0) drawText(ctx, 'TAP TO CLOSE', W / 2, 160, '#ffec27', 1, 'center');
  }

  /** Swing frame: 9-frame backswing/impact/follow-through (5-frame putting stroke). */
  private currentPose(): Pose {
    if (this.state === 'meter') {
      if (this.meter.phase === 2) {
        const p = this.meter.pos;
        if (this.club.putter) return p < 0.08 ? 'impact' : 'takeaway';
        return p > 0.35 ? 'top' : p > 0.08 ? 'downswing' : 'impact';
      }
      const p = this.meter.pos;
      if (this.club.putter) return p > 0.25 ? 'takeaway' : 'address';
      return p < 0.2 ? 'address' : p < 0.48 ? 'takeaway' : p < 0.78 ? 'half' : 'top';
    }
    if (this.state === 'flight') {
      const dt = this.t - this.hitT;
      if (this.club.putter) return dt < 0.14 ? 'impact' : dt < 0.30 ? 'follow1' : dt < 0.58 ? 'finish' : 'address';
      return dt < 0.08 ? 'impact' : dt < 0.18 ? 'follow1' : dt < 0.32 ? 'follow2' : 'finish';
    }
    return 'address';
  }

  private renderTrail(): void {
    if (this.state !== 'flight' || this.trail.length < 2) return;
    const ctx = this.ctx;
    const z = this.cam.z;
    if (this.liveTracer) {
      for (let i = 1; i < this.trail.length; i++) {
        const a = this.trail[i - 1], b = this.trail[i];
        const [x0, y0] = this.worldToScreen(a.x, a.y);
        const [x1, y1] = this.worldToScreen(b.x, b.y);
        const sy0 = y0 - a.z * LIFT * z;
        const sy1 = y1 - b.z * LIFT * z;
        ctx.globalAlpha = clamp((i / this.trail.length) * 0.85, 0.18, 0.9);
        ctx.fillStyle = b.color;
        linePixels(ctx, x0, sy0, x1, sy1);
      }
      ctx.globalAlpha = 1;
      return;
    }
    this.trail.forEach((p, i) => {
      const [x, y] = this.worldToScreen(p.x, p.y);
      ctx.globalAlpha = clamp((i / this.trail.length) * 0.72, 0.08, 0.75);
      ctx.fillStyle = p.color;
      const sz = i > this.trail.length - 5 && (this.lastPower || this.lastPerfect) ? 2 : 1;
      ctx.fillRect(Math.round(x), Math.round(y - p.z * LIFT * z), sz, sz);
    });
    ctx.globalAlpha = 1;
  }

  private renderFx(): void {
    const ctx = this.ctx;
    const z = this.cam.z;
    for (const f of this.fx) {
      const [x, y] = this.worldToScreen(f.x, f.y);
      ctx.globalAlpha = clamp(1 - f.life / f.max, 0, 1);
      ctx.fillStyle = f.color;
      ctx.fillRect(Math.round(x), Math.round(y - f.z * LIFT * z), f.size, f.size);
    }
    ctx.globalAlpha = 1;
  }

  private renderParticles(): void {
    if (!this.particles.length || (this.state !== 'aim' && this.state !== 'meter')) return;
    const ctx = this.ctx;
    for (const p of this.particles) {
      const [x, y] = this.worldToScreen(p.x, p.y);
      const [gx, gy] = this.terrain.grad(p.x, p.y);
      const mag = Math.hypot(gx, gy);
      const a = Math.min(1, p.life / 0.35, (p.max - p.life) / 0.25);
      ctx.globalAlpha = clamp(0.85 * a, 0, 0.9);
      // Color-coded Mario Golf slope beads: orange-red = steep, yellow = moderate, mint-white = gentle
      ctx.fillStyle = this.colorblind
        ? (mag > 0.022 ? '#ffec27' : mag > 0.011 ? '#29adff' : '#ffffff')
        : (mag > 0.022 ? '#ff6b4a' : mag > 0.011 ? '#ffec27' : '#d8ffea');
      const rx = Math.round(x), ry = Math.round(y);
      ctx.fillRect(rx, ry, 1, 1);
      if (mag > 0.008) {
        const dx = Math.round((-gx / mag) * 1.4), dy = Math.round((-gy / mag) * 1.4);
        ctx.globalAlpha = clamp(0.42 * a, 0, 0.5);
        ctx.fillRect(rx - dx, ry - dy, 1, 1);
      }
    }
    ctx.globalAlpha = 1;
  }

  private renderPin(): void {
    const ctx = this.ctx;
    const [x0, y0] = this.worldToScreen(this.pin.x, this.pin.y);
    const x = Math.round(x0), y = Math.round(y0);
    const big = this.cam.z >= 1.8;
    const [cw, ch] = frameSize('cup');
    drawSpr(ctx, 'cup', x - Math.floor(cw / 2), y - Math.floor(ch / 2));
    const poleH = big ? 18 : 12;
    const wob = this.flagWobbleT > 0 ? Math.round(Math.sin(this.t * 42) * Math.min(1.5, this.flagWobbleT * 3)) : 0;
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillRect(x + 1, y, Math.round(poleH * 0.5), 1);
    ctx.fillStyle = '#f2f2f2';
    ctx.fillRect(x, y - Math.floor(poleH / 2), 1, Math.ceil(poleH / 2));
    ctx.fillRect(x + wob, y - poleH, 1, Math.floor(poleH / 2));
    ctx.fillStyle = '#c8ccd8';
    ctx.fillRect(x + wob, y - poleH + 1, 1, 1);
    // waving flag; red=front, white=middle, blue=back based on pin depth on the green
    const fps = 3 + this.wind.mph * 0.4 + (this.flagWobbleT > 0 ? 8 : 0);
    const fr = Math.floor(this.t * fps) % 3;
    const pz = this.pinZone();
    const prefix = pz === 'white' && has('flag_white_0') ? 'flag_white_' : pz === 'blue' && has('flag_blue_0') ? 'flag_blue_' : 'flag_';
    const flagName = `${prefix}${fr}`;
    const [fw] = frameSize(flagName);
    drawSpr(ctx, flagName, (this.wind.x >= 0 ? x + 1 : x - fw) + wob, y - poleH, this.wind.x < 0);
  }

  /** Pin depth along approach axis into the green: red (front), white (middle), blue (back). */
  private pinZone(): 'red' | 'white' | 'blue' {
    const key = `${this.hole.seed}:${this.pin.x}:${this.pin.y}`;
    if (this.pinZoneCache?.key === key) return this.pinZoneCache.zone;
    const g = this.hole.green;
    const path = this.terrain.path;
    let ax = this.hole.tee.x, ay = this.hole.tee.y;
    for (let i = path.length - 1; i >= 0; i--) {
      if (Math.hypot(g.x - path[i][0], g.y - path[i][1]) >= 12) {
        ax = path[i][0]; ay = path[i][1];
        break;
      }
    }
    const d = Math.hypot(g.x - ax, g.y - ay);
    const ux = d > 0.1 ? (g.x - ax) / d : 1;
    const uy = d > 0.1 ? (g.y - ay) / d : 0;
    let minT = Infinity, maxT = -Infinity;
    for (let t = -36; t <= 36; t += 1) {
      if (this.terrain.at(g.x + ux * t, g.y + uy * t) === S.GREEN) {
        if (t < minT) minT = t;
        if (t > maxT) maxT = t;
      }
    }
    if (!Number.isFinite(minT)) { minT = -g.rx; maxT = g.rx; }
    const pinT = (this.pin.x - g.x) * ux + (this.pin.y - g.y) * uy;
    const rel = (pinT - minT) / Math.max(1, maxT - minT);
    const zone: 'red' | 'white' | 'blue' = rel < 0.36 ? 'red' : rel > 0.64 ? 'blue' : 'white';
    this.pinZoneCache = { key, zone };
    return zone;
  }

  private renderAim(): void {
    const ctx = this.ctx;
    const z = this.cam.z;
    if (this.club.putter) {
      const D = dist(this.ball, this.pin);
      const len = Math.max(3, Math.min(PUTT_MAX, D));
      for (let s = 0.6; s < len; s += 0.6 / z * 2) {
        const px = this.ball.x + Math.cos(this.aim) * s, py = this.ball.y + Math.sin(this.aim) * s;
        const [x, y] = this.worldToScreen(px, py);
        const on = (Math.floor(s * z / 2 - this.t * 6) % 3 + 3) % 3 !== 0;
        if (on) { ctx.fillStyle = this.colorblind ? '#ffffff' : '#ffec27'; ctx.fillRect(Math.round(x), Math.round(y), 1, 1); }
      }
      return;
    }
    const pts = this.preview;
    for (let i = 0; i < pts.length; i++) {
      if ((i + Math.floor(this.t * 12)) % 4 !== 0) continue;
      const p = pts[i];
      const [x, y] = this.worldToScreen(p.x, p.y);
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
      ctx.fillStyle = this.colorblind
        ? (this.powerShot ? '#ffec27' : '#ffffff')
        : (this.powerShot ? '#ffa300' : '#ffffff');
      ctx.fillRect(Math.round(x), Math.round(y - p.z * LIFT * z), 1, 1);
    }
    // Windless roll-out ghost after first bounce (shows spin + chip roll!)
    if (this.rollPreview.length > 1 && this.landing && !this.landing.tree) {
      const col = this.colorblind
        ? (this.spin === SPIN.BACK ? '#29adff' : this.spin === SPIN.TOP ? '#ffec27' : '#ffffff')
        : (this.spin === SPIN.BACK ? '#6ce5ff' : this.spin === SPIN.TOP ? '#ff9944' : '#9cf27a');
      ctx.fillStyle = col;
      for (let i = 0; i < this.rollPreview.length; i++) {
        if ((i + Math.floor(this.t * 6)) % 2 !== 0 && i !== this.rollPreview.length - 1) continue;
        const rp = this.rollPreview[i];
        const [x, y] = this.worldToScreen(rp.x, rp.y);
        ctx.globalAlpha = i === this.rollPreview.length - 1 ? 0.9 : 0.6;
        ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
      }
      const end = this.rollPreview[this.rollPreview.length - 1];
      const [ex, ey] = this.worldToScreen(end.x, end.y);
      ctx.globalAlpha = 0.85;
      ctx.fillRect(Math.round(ex) - 1, Math.round(ey), 3, 1);
      ctx.fillRect(Math.round(ex), Math.round(ey) - 1, 1, 3);
      ctx.globalAlpha = 1;
    }
    if (this.landing) {
      const [x, y] = this.worldToScreen(this.landing.x, this.landing.y);
      const rx = Math.round(x), ry = Math.round(y);
      const blink = Math.floor(this.t * 3) % 2 === 0;
      if (this.landing.tree) {
        ctx.fillStyle = this.colorblind ? '#ffec27' : '#ff004d';
        for (let i = -2; i <= 2; i++) { ctx.fillRect(rx + i, ry + i, 1, 1); ctx.fillRect(rx + i, ry - i, 1, 1); }
      } else {
        ctx.fillStyle = this.colorblind
          ? (blink ? '#ffec27' : '#29adff')
          : (this.powerShot ? (blink ? '#ff004d' : '#ffa300') : (blink ? '#ffec27' : '#ffa300'));
        ringPixels(ctx, rx, ry, 4);
        ctx.fillRect(rx, ry, 1, 1);
      }
      const carry = Math.round(dist(this.ball, this.landing));
      drawText(ctx, `${carry}Y`, rx + 7, ry - 2, this.powerShot ? '#ffa300' : '#fff1e8');
      if (!this.landing.tree) {
        const dhFt = Math.round((this.terrain.elevationAt(this.landing.x, this.landing.y) - this.terrain.elevationAt(this.ball.x, this.ball.y)) * 3);
        if (Math.abs(dhFt) >= 3) {
          const eCol = this.colorblind
            ? (dhFt > 0 ? '#ffec27' : '#29adff')
            : (dhFt > 0 ? '#ffa300' : '#6ce5ff');
          drawText(ctx, dhFt > 0 ? `+${dhFt}FT UP` : `${dhFt}FT DN`, rx + 7, ry + 5, eCol);
        }
      }
    }
  }

  private greenFCB(): { front: number; center: number; back: number } {
    const g = this.hole.green;
    const dCenter = dist(this.ball, g);
    const ux = dCenter > 0.1 ? (g.x - this.ball.x) / dCenter : 1;
    const uy = dCenter > 0.1 ? (g.y - this.ball.y) / dCenter : 0;
    let minT = Infinity;
    let maxT = -Infinity;
    for (let t = -36; t <= 36; t += 1) {
      if (this.terrain.at(g.x + ux * t, g.y + uy * t) === S.GREEN) {
        if (t < minT) minT = t;
        if (t > maxT) maxT = t;
      }
    }
    if (!Number.isFinite(minT)) {
      minT = -g.rx;
      maxT = g.rx;
    }
    return {
      front: Math.max(1, Math.round(dCenter + minT)),
      center: Math.max(1, Math.round(dCenter)),
      back: Math.max(1, Math.round(dCenter + maxT)),
    };
  }

  private renderMapYardageBook(): void {
    const ctx = this.ctx;
    const ang = this.mapPin
      ? Math.atan2(this.mapPin.y - this.ball.y, this.mapPin.x - this.ball.x)
      : this.aim;
    const ux = Math.cos(ang), uy = Math.sin(ang);
    const placed: [number, number][] = [
      this.worldToScreen(this.ball.x, this.ball.y),
      this.worldToScreen(this.pin.x, this.pin.y),
    ];
    if (this.mapPin) placed.push(this.worldToScreen(this.mapPin.x, this.mapPin.y));

    const hazards: { x: number; y: number; r: number; kind: 'water' | 'bunk' }[] = [];
    for (const w of this.hole.water) hazards.push({ x: w.x, y: w.y, r: Math.max(w.rx, w.ry), kind: 'water' });
    for (const poly of this.hole.waterPolys ?? []) {
      if (!poly.length) continue;
      let sx = 0, sy = 0, minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const [x, y] of poly) {
        sx += x; sy += y;
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
      hazards.push({ x: sx / poly.length, y: sy / poly.length, r: Math.max(maxX - minX, maxY - minY) * 0.5, kind: 'water' });
    }
    for (const b of this.hole.bunkers) hazards.push({ x: b.x, y: b.y, r: Math.max(b.rx, b.ry), kind: 'bunk' });
    for (const poly of this.hole.bunkerPolys ?? []) {
      if (!poly.length) continue;
      let sx = 0, sy = 0, minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const [x, y] of poly) {
        sx += x; sy += y;
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
      hazards.push({ x: sx / poly.length, y: sy / poly.length, r: Math.max(maxX - minX, maxY - minY) * 0.5, kind: 'bunk' });
    }

    const candidates = hazards
      .map((h) => {
        const dx = h.x - this.ball.x, dy = h.y - this.ball.y;
        const proj = dx * ux + dy * uy;
        const perp = Math.abs(dx * -uy + dy * ux);
        return { h, proj, perp };
      })
      .filter((c) => c.proj > 16 && c.perp <= c.h.r + 28)
      .sort((a, b) => a.proj - b.proj);

    let shown = 0;
    for (const { h, proj } of candidates) {
      if (shown >= 3) break;
      const [sx, sy] = this.worldToScreen(h.x, h.y);
      if (sx < 14 || sx > W - 24 || sy < 24 || sy > 142) continue;
      if (placed.some(([px, py]) => Math.hypot(sx - px, sy - py) < 24)) continue;
      placed.push([sx, sy]);
      shown++;
      const carry = Math.round(proj + Math.min(h.r, 14));
      const tag = h.kind === 'water' ? `H2O ${carry}Y` : `BK ${carry}Y`;
      const tw = textWidth(tag) + 4;
      const rx = clamp(Math.round(sx - tw / 2), 2, W - tw - 2);
      const ry = clamp(Math.round(sy - 10), 20, 140);
      ctx.fillStyle = 'rgba(11,16,32,0.82)';
      ctx.fillRect(rx, ry, tw, 8);
      const col = h.kind === 'water'
        ? (this.colorblind ? '#ffec27' : '#6ce5ff')
        : (this.colorblind ? '#ffffff' : '#ead49a');
      ctx.fillStyle = col;
      ctx.fillRect(Math.round(sx), Math.round(sy), 1, 1);
      drawText(ctx, tag, rx + 2, ry + 1, col);
    }

    if (!this.mapPin) return;
    const [bx, by] = this.worldToScreen(this.ball.x, this.ball.y);
    const [mx, my] = this.worldToScreen(this.mapPin.x, this.mapPin.y);
    const [px, py] = this.worldToScreen(this.pin.x, this.pin.y);

    const drawDashed = (x0: number, y0: number, x1: number, y1: number, col: string) => {
      const len = Math.hypot(x1 - x0, y1 - y0);
      if (len < 2) return;
      ctx.fillStyle = col;
      for (let s = 2; s < len; s += 4) {
        const t = s / len;
        ctx.fillRect(Math.round(x0 + (x1 - x0) * t), Math.round(y0 + (y1 - y0) * t), 1, 1);
      }
    };

    drawDashed(bx, by, mx, my, this.colorblind ? '#ffffff' : '#ffec27');
    drawDashed(mx, my, px, py, this.colorblind ? '#ffec27' : '#29adff');

    // Yardage crosshair at mapPin
    const cx = Math.round(mx), cy = Math.round(my);
    ctx.fillStyle = '#0b1020';
    ctx.fillRect(cx - 4, cy - 1, 9, 3);
    ctx.fillRect(cx - 1, cy - 4, 3, 9);
    ctx.fillStyle = this.colorblind ? '#ffec27' : '#ff004d';
    ctx.fillRect(cx - 3, cy, 2, 1); ctx.fillRect(cx + 2, cy, 2, 1);
    ctx.fillRect(cx, cy - 3, 1, 2); ctx.fillRect(cx, cy + 2, 1, 2);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(cx, cy, 1, 1);

    // Ball -> Spot badge
    const d1 = Math.round(dist(this.ball, this.mapPin));
    const dh1 = Math.round((this.terrain.elevationAt(this.mapPin.x, this.mapPin.y) - this.terrain.elevationAt(this.ball.x, this.ball.y)) * 3);
    const lbl1 = Math.abs(dh1) >= 3 ? `${d1}Y ${dh1 > 0 ? '+' : ''}${dh1}FT` : `${d1}Y`;
    const w1 = textWidth(lbl1) + 4;
    const bx1 = clamp(Math.round((bx + mx) / 2 - w1 / 2), 2, W - w1 - 2);
    const by1 = clamp(Math.round((by + my) / 2 - 9), 20, 140);
    ctx.fillStyle = 'rgba(11,16,32,0.88)';
    ctx.fillRect(bx1, by1, w1, 8);
    drawText(ctx, lbl1, bx1 + 2, by1 + 1, this.colorblind ? '#ffffff' : '#ffec27');

    // Spot -> Pin badge
    const d2 = Math.round(dist(this.mapPin, this.pin));
    const lbl2 = `${d2}Y`;
    const w2 = textWidth(lbl2) + 4;
    const bx2 = clamp(Math.round((mx + px) / 2 - w2 / 2), 2, W - w2 - 2);
    const by2 = clamp(Math.round((my + py) / 2 + 3), 20, 140);
    ctx.fillStyle = 'rgba(11,16,32,0.88)';
    ctx.fillRect(bx2, by2, w2, 8);
    drawText(ctx, lbl2, bx2 + 2, by2 + 1, this.colorblind ? '#ffec27' : '#6ce5ff');
  }

  private renderBall(): void {
    const ctx = this.ctx;
    const b = this.ball;
    const z = this.cam.z;
    const [gx, gy] = this.worldToScreen(b.x, b.y);
    const x = Math.round(gx), y = Math.round(gy);
    if (this.sinking) {
      const p = clamp(this.sinkT / 0.35, 0, 1);
      const drop = Math.round(p * 3);
      ctx.globalAlpha = clamp(1 - p, 0, 1);
      const [sw, sh] = frameSize('ball_small');
      drawSpr(ctx, 'ball_small', x - Math.floor(sw / 2), y - Math.floor(sh / 2) + drop);
      ctx.globalAlpha = 1;
      return;
    }
    const agl = Math.max(0, b.z - this.terrain.elevationAt(b.x, b.y));
    const sprName = (agl > 12 && has('ball_lg')) ? 'ball_lg' : 'ball';
    const [bw, bh] = frameSize(sprName);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(x - Math.floor(bw / 2), y, bw, 1);
    const by = Math.round(gy - agl * LIFT * z) - Math.ceil(bh / 2) - 1;
    drawSpr(ctx, sprName, x - Math.floor(bw / 2), by);
  }

  private panel(x: number, y: number, w: number, h: number, fill = this.colorblind ? 'rgba(11,16,32,0.96)' : 'rgba(20,33,61,0.88)'): void {
    const ctx = this.ctx;
    ctx.fillStyle = '#0b1020';
    ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
    ctx.fillStyle = fill;
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fillRect(x, y, w, 1);
  }

  private renderHud(): void {
    const ctx = this.ctx;
    const hole = this.hole;
    const D = Math.round(dist(this.ball, this.pin));
    const lieName = SURF_NAME[this.lie] ?? '';

    // Top-left: hole info
    this.panel(2, 2, 126, 20);
    if (this.mini) { this.renderMiniHud(); }
    else {
    drawText(ctx, this.playoff ? `PLAYOFF #${this.playoffHole}  PAR ${hole.par}` : `HOLE ${this.holeIdx + (this.course.first ?? 1)}  PAR ${hole.par}  ${holeLength(hole)}Y`, 6, 5, this.playoff ? '#ffec27' : '#fff1e8');
    const tp = this.scores.reduce<number>((a, v, i) => a + (v === null ? 0 : v - this.course.holes[i].par), 0);
    const tpText = tp === 0 ? 'E' : tp > 0 ? `+${tp}` : `${tp}`;
    if (!this.playoff && this.holeIdx > 0 && this.opponents.length) {
      const me = this.standings().find((r) => r.you)!;
      drawText(ctx, `${me.tied ? 'T' : ''}${me.pos}`, 124, 5, '#ffec27', 1, 'right');
      drawText(ctx, tpText, 124 - textWidth(`${me.tied ? 'T' : ''}${me.pos}`) - 5, 5, tp < 0 ? '#ff6b6b' : tp === 0 ? '#fff1e8' : '#8bd3ff', 1, 'right');
    } else drawText(ctx, tpText, 124, 5, tp < 0 ? '#ff6b6b' : tp === 0 ? '#fff1e8' : '#8bd3ff', 1, 'right');
    const lieCol = this.lie === S.SAND ? '#ead49a' : this.lie === S.GREEN ? '#9cf27a' : this.lie === S.DEEP ? '#ffa300' : '#c2c3c7';
    const inFlight = this.state === 'flight' || this.state === 'wait';
    drawText(ctx, `SHOT ${inFlight ? Math.max(1, this.strokes) : this.strokes + 1}`, 6, 13, '#ffec27');
    const onGreen = !inFlight && this.club.putter && D < 30;
    if (onGreen) {
      const dhIn = Math.round((this.terrain.greenHeight(this.pin.x, this.pin.y) - this.terrain.greenHeight(this.ball.x, this.ball.y)) * 36);
      const elev = Math.abs(dhIn) < 2 ? 'FLAT' : dhIn > 0 ? `+${dhIn}" UP` : `${dhIn}" DOWN`;
      const elevCol = Math.abs(dhIn) < 2 ? '#9cf27a' : dhIn > 0 ? '#ffa300' : '#6ce5ff';
      drawText(ctx, elev, 42, 13, elevCol);
    } else if (!inFlight) {
      drawText(ctx, lieName, 42, 13, lieCol);
    }
    drawText(ctx, onGreen ? `${Math.max(1, Math.round(dist(this.ball, this.pin) * 3))}FT` : `${D}Y`, 124, 13, '#fff1e8', 1, 'right');
    }

    // Top-right: wind
    this.panel(274, 2, 44, 20);
    const cx = 284, cy = 12;
    ctx.fillStyle = '#29adff';
    if (this.wind.mph > 0) {
      const dx = Math.cos(this.wind.ang), dy = Math.sin(this.wind.ang);
      linePixels(ctx, cx - dx * 5, cy - dy * 5, cx + dx * 5, cy + dy * 5);
      const hx = cx + dx * 5, hy = cy + dy * 5;
      linePixels(ctx, hx, hy, hx - dx * 3 + dy * 2.5, hy - dy * 3 - dx * 2.5);
      linePixels(ctx, hx, hy, hx - dx * 3 - dy * 2.5, hy - dy * 3 + dx * 2.5);
    } else ctx.fillRect(cx, cy, 1, 1);
    drawText(ctx, `${this.wind.mph}`, 314, 5, '#fff1e8', 1, 'right');
    drawText(ctx, 'MPH', 315, 13, '#c2c3c7', 1, 'right');

    if (this.state === 'aim') {
      if (this.mapView && !this.mini) {
        const fcb = this.greenFCB();
        this.panel(131, 2, 140, 12);
        drawText(ctx, `GRN F${fcb.front} C${fcb.center} B${fcb.back}`, 201, 5, this.colorblind ? '#ffec27' : '#9cf27a', 1, 'center');
      }
      this.button(BTN.map, this.mapView ? 'BACK' : 'MAP', '#1d2b53');
      this.drawSoundButton();
      this.button(BTN.menu, 'MENU', '#1d2b53');
      if (!this.mini && !this.playoff) this.button(BTN.card, 'SCORECARD', '#1d2b53');
      if (this.canPowerShot()) {
        const pCol = this.powerShot ? (Math.floor(this.t * 4) % 2 ? '#ffa300' : '#ff6b00') : '#4a2b5e';
        this.button(BTN.power, `POWER ${this.powerLeft}`, pCol);
      }
      if (this.blocked) this.button(BTN.drop, 'DROP +1', Math.floor(this.t * 3) % 2 ? '#be1e2d' : '#ff004d');
    } else if (this.state === 'meter' && this.meter.phase === 1) {
      this.button(BTN.cancel, 'CANCEL', '#be1e2d');
    }

    // Bottom bar
    this.panel(0, 151, W, 29, 'rgba(20,33,61,0.94)');
    const club = this.club;
    drawText(ctx, '<', 5, 160, '#c2c3c7', 1);
    drawText(ctx, '>', 64, 160, '#c2c3c7', 1);
    drawText(ctx, club.id, 37, 154, this.powerShot ? '#ffa300' : '#ffec27', 2, 'center');
    drawText(ctx, club.putter ? `${PUTT_MAX}Y MAX` : `${Math.round(this.fullCarry())}Y`, 37, 170, this.powerShot ? '#ffec27' : '#fff1e8', 1, 'center');

    // Spin selector
    const sx = 87, sy = 162;
    if (has('ball_hud')) {
      drawSpr(ctx, club.putter ? 'ball_hud_dim' : 'ball_hud', sx - 7, sy - 7);
    } else {
      ctx.fillStyle = club.putter ? '#5f574f' : '#fff1e8';
      pixelCircle(ctx, sx, sy, 6);
      ctx.fillStyle = '#c2c3c7';
      ctx.fillRect(sx + 2, sy + 3, 2, 1);
    }
    const spinOff: Record<number, [number, number]> = { 1: [0, -4], 2: [0, 4], 3: [-4, 0], 4: [4, 0] };
    if (this.spin && spinOff[this.spin]) {
      ctx.fillStyle = '#ff004d';
      ctx.fillRect(sx + spinOff[this.spin][0] - 1, sy + spinOff[this.spin][1] - 1, 3, 3);
      ctx.fillStyle = '#fff1e8';
      ctx.fillRect(sx + spinOff[this.spin][0], sy + spinOff[this.spin][1], 1, 1);
    }
    drawText(ctx, 'SPIN', sx, 173, '#c2c3c7', 1, 'center');

    this.renderMeter();

    const label = this.state === 'meter' ? 'TAP!' : this.powerShot ? 'POWER' : club.putter ? 'PUTT' : 'SWING';
    const btnCol = this.state === 'meter' ? '#d27d2c' : this.state === 'aim' ? (this.powerShot ? '#e06010' : '#008751') : '#5f574f';
    this.button(BTN.swing, label, btnCol, 2);
  }

  private drawSoundButton(r: Rect = BTN.sound): void {
    const ctx = this.ctx;
    ctx.fillStyle = '#0b1020';
    ctx.fillRect(r.x, r.y, r.w, r.h);
    ctx.fillStyle = '#1d2b53';
    ctx.fillRect(r.x + 1, r.y + 1, r.w - 2, r.h - 2);
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fillRect(r.x + 1, r.y + 1, r.w - 2, 1);
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.fillRect(r.x + 1, r.y + r.h - 2, r.w - 2, 1);
    // Tiny pixel speaker icon on the left
    const ix = r.x + 4, iy = r.y + 3;
    const m = sfx.soundMode();
    ctx.fillStyle = m === 2 ? '#ff6b6b' : '#9cf27a';
    ctx.fillRect(ix, iy + 1, 2, 3);
    ctx.fillRect(ix + 2, iy, 1, 5);
    if (m === 0) {
      ctx.fillStyle = '#ffec27';
      ctx.fillRect(ix + 4, iy + 1, 1, 3);
      ctx.fillRect(ix + 6, iy, 1, 5);
    } else if (m === 1) {
      ctx.fillStyle = '#29adff';
      ctx.fillRect(ix + 4, iy + 1, 1, 3);
    } else {
      ctx.fillStyle = '#ff6b6b';
      ctx.fillRect(ix + 4, iy + 1, 1, 1); ctx.fillRect(ix + 6, iy + 1, 1, 1);
      ctx.fillRect(ix + 5, iy + 2, 1, 1);
      ctx.fillRect(ix + 4, iy + 3, 1, 1); ctx.fillRect(ix + 6, iy + 3, 1, 1);
    }
    drawText(ctx, sfx.soundLabel(), r.x + r.w - 3, r.y + 3, '#fff1e8', 1, 'right');
  }

  private button(r: Rect, label: string, color: string, scale = 1): void {
    const ctx = this.ctx;
    ctx.fillStyle = '#0b1020';
    ctx.fillRect(r.x, r.y, r.w, r.h);
    ctx.fillStyle = color;
    ctx.fillRect(r.x + 1, r.y + 1, r.w - 2, r.h - 2);
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    ctx.fillRect(r.x + 1, r.y + 1, r.w - 2, 1);
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.fillRect(r.x + 1, r.y + r.h - 2, r.w - 2, 1);
    drawText(ctx, label, r.x + r.w / 2, r.y + r.h / 2 - (5 * scale) / 2, '#fff1e8', scale, 'center');
  }

  private renderMeter(): void {
    const ctx = this.ctx;
    const { x, y, w, h } = METER;
    const ppu = w / (1 - METER_LO);
    const px = (v: number) => Math.round(x + (v - METER_LO) * ppu);
    const putter = this.club.putter;

    ctx.fillStyle = '#0b1020';
    ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
    ctx.fillStyle = '#3a2030';
    ctx.fillRect(x, y, px(0) - x, h);
    ctx.fillStyle = '#26324e';
    ctx.fillRect(px(0), y, x + w - px(0), h);
    // tick marks every 25%
    ctx.fillStyle = '#41527a';
    for (const v of [0.25, 0.5, 0.75]) ctx.fillRect(px(v), y, 1, h);

    const fillTo = this.state === 'meter' ? (this.meter.phase === 1 ? this.meter.pos : this.meter.power) : 0;
    if (fillTo > 0) {
      for (let v = 0; v < fillTo; v += 1 / ppu) {
        const c = this.colorblind
          ? (v < 0.6 ? '#29adff' : v < 0.85 ? '#ffec27' : '#ffffff')
          : this.powerShot
            ? (v < 0.5 ? '#ffec27' : v < 0.8 ? '#ffa300' : '#ff004d')
            : (v < 0.6 ? '#00e436' : v < 0.85 ? '#ffec27' : '#ff004d');
        ctx.fillStyle = c;
        ctx.fillRect(px(v), y + 1, 1, h - 2);
      }
    }
    // sweet zone (narrows during Power Shot)
    if (!putter) {
      const sw = this.mods.sweet * (this.powerShot ? 0.72 : 1);
      ctx.fillStyle = this.colorblind ? '#ffffff' : this.powerShot ? '#ffa300' : '#ffec27';
      ctx.fillRect(px(-sw), y - 2, Math.max(1, px(sw) - px(-sw) + 1), 1);
      ctx.fillRect(px(-sw), y + h + 1, Math.max(1, px(sw) - px(-sw) + 1), 1);
    }
    ctx.fillStyle = '#fff1e8';
    ctx.fillRect(px(0), y - 3, 1, h + 6);
    // putt assist: ghost marker for a flat putt to the cup
    if (this.club.chip && !this.pro) {
      const g = clamp(this.chipGhost, 0, 1);
      ctx.fillStyle = 'rgba(41,173,255,0.9)';
      ctx.fillRect(px(g), y - 2, 1, h + 4);
    }
    if (putter && !this.pro) {
      const g = clamp(dist(this.ball, this.pin) / PUTT_MAX, 0, 1);
      ctx.fillStyle = 'rgba(41,173,255,0.9)';
      ctx.fillRect(px(g), y - 2, 1, h + 4);
    }
    if (this.state === 'meter' && this.meter.phase === 2) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(px(this.meter.power), y - 2, 1, h + 4);
    }
    if (this.t - this.perfectFlash < 0.35) {
      ctx.fillStyle = `rgba(255,236,39,${(0.6 * (1 - (this.t - this.perfectFlash) / 0.35)).toFixed(2)})`;
      ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
    }
    if (this.state === 'meter') {
      const cx = px(this.meter.pos);
      ctx.fillStyle = '#0b1020';
      ctx.fillRect(cx - 1, y - 3, 3, h + 6);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(cx, y - 3, 1, h + 6);
    }

    let hint = '';
    if (this.state === 'aim') hint = this.mapView ? 'TAP MAP TO AIM' : 'DRAG OR TAP TO AIM';
    else if (this.state === 'meter') hint = this.meter.phase === 1 ? 'TAP TO SET POWER' : 'TAP ON THE LINE!';
    else if (this.state === 'flight' || this.state === 'wait') hint = '';
    const power = this.state === 'meter' ? Math.round((this.meter.phase === 1 ? this.meter.pos : this.meter.power) * 100) : 0;
    drawText(ctx, hint, x, 171, '#c2c3c7');
    if (this.state === 'meter') drawText(ctx, `${power}%`, x + w, 171, '#fff1e8', 1, 'right');
    else if (this.spin && !putter) drawText(ctx, SPIN_NAME[this.spin], x + w, 171, '#ff8a8a', 1, 'right');
  }

  private renderIntro(): void {
    const ctx = this.ctx;
    const h = this.hole;
    const a = clamp(this.stateT / 0.3, 0, 1);
    ctx.globalAlpha = a;
    this.panel(60, 40, 200, 84);
    if (this.mini) {
      const info = MINI_INFO[this.mini];
      drawText(ctx, 'MINI GAME', W / 2, 44, '#ff77a8', 1, 'center');
      drawText(ctx, info.name, W / 2, 56, '#ffec27', 2, 'center');
      drawText(ctx, info.how, W / 2, 74, '#fff1e8', 1, 'center');
      drawText(ctx, this.mini === 'ctp' ? `${h.name} - ${holeLength(h)} YARDS` : h.name, W / 2, 84, '#c2c3c7', 1, 'center');
      if (this.mini !== 'putt') drawText(ctx, `WIND ${this.wind.mph} MPH`, W / 2, 93, '#29adff', 1, 'center');
      const best = localTop(info.board)[0];
      if (best) drawText(ctx, `YOUR BEST: ${fmtBoard(info.board, best.score)}`, W / 2, 102, '#9cf27a', 1, 'center');
      if (Math.floor(this.t * 2) % 2 === 0) drawText(ctx, 'TAP TO START', W / 2, 112, '#fff1e8', 1, 'center');
      ctx.globalAlpha = 1;
      return;
    }
    drawText(ctx, this.playoff ? `SUDDEN-DEATH PLAYOFF - HOLE ${this.playoffHole}` : this.daily ? `DAILY CHALLENGE - ${this.course.short}` : this.course.name, W / 2, 44, this.playoff ? '#ffa300' : this.daily ? '#ff77a8' : '#29adff', 1, 'center');
    drawText(ctx, `HOLE ${this.holeIdx + (this.course.first ?? 1)}`, W / 2, 54, '#ffec27', 3, 'center');
    drawText(ctx, h.name, W / 2, 73, '#fff1e8', 1, 'center');
    drawText(ctx, `PAR ${h.par}  -  ${holeLength(h)} YARDS${h.hcp ? `  -  HCP ${h.hcp}` : ''}`, W / 2, 82, '#c2c3c7', 1, 'center');
    drawText(ctx, `WIND ${this.wind.mph} MPH`, W / 2, 91, '#29adff', 1, 'center');
    if (this.opponents.length) {
      const lead = this.holeIdx > 0 ? this.standings()[0] : null;
      const txt = lead ? `LEADER: ${lead.name} ${lead.toPar === 0 ? 'E' : lead.toPar > 0 ? '+' + lead.toPar : lead.toPar}` : `WITH ${this.opponents.map((o) => o.g.name).join(', ')}`;
      drawText(ctx, txt, W / 2, 100, '#9cf27a', 1, 'center');
    }
    if (Math.floor(this.t * 2) % 2 === 0) drawText(ctx, 'TAP TO START', W / 2, 112, '#fff1e8', 1, 'center');
    ctx.globalAlpha = 1;
  }

  private renderHoled(): void {
    const ctx = this.ctx;
    const score = this.playoff ? this.strokes : (this.scores[this.holeIdx] ?? this.strokes);
    const diff = score - this.hole.par;
    const names: Record<number, string> = { [-3]: 'ALBATROSS!', [-2]: 'EAGLE!', [-1]: 'BIRDIE!', 0: 'PAR', 1: 'BOGEY', 2: 'DOUBLE BOGEY', 3: 'TRIPLE BOGEY' };
    const name = this.pickedUp ? 'PICKED UP' : score === 1 ? 'HOLE IN ONE!' : names[diff] ?? `+${diff}`;
    const color = diff < 0 ? '#ffec27' : diff === 0 ? '#fff1e8' : '#c2c3c7';
    const pop = Math.min(1, this.stateT / 0.25);
    this.panel(54, 18, 212, 132);
    drawText(ctx, name, W / 2, 24 + (1 - pop) * 10, color, 3, 'center');
    drawText(ctx, `${score} STROKE${score === 1 ? '' : 'S'} ON A PAR ${this.hole.par}`, W / 2, 42, '#c2c3c7', 1, 'center');
    if (diff < 0) drawText(ctx, `${this.golfer.name}: "${this.golfer.quip}"`, W / 2, 51, '#9cf27a', 1, 'center');
    if (this.rivalNote) drawText(ctx, this.rivalNote, W / 2, diff < 0 ? 60 : 52, '#ffa300', 1, 'center');
    if (this.playoff) {
      drawText(ctx, this.playoffWinner ? (this.playoffWinner === this.golfer.name ? 'PLAYOFF CHAMPION!' : `${this.playoffWinner} TAKES THE TROPHY`) : 'SUDDEN DEATH CONTINUES!', W / 2, 86, '#ffec27', 1, 'center');
      if (this.stateT > 1) {
        if (this.replay.lastClip) this.button(HOLED_BTN.replay, 'REPLAY GIF', '#7e2553');
        this.button(this.replay.lastClip ? HOLED_BTN.next : { x: 100, y: 132, w: 120, h: 14 }, 'CONTINUE', '#008751');
      }
      return;
    }
    // leaderboard
    const rows = this.standings();
    const thru = this.holeIdx + 1;
    drawText(ctx, `LEADERBOARD - THRU ${thru}`, W / 2, 70, '#29adff', 1, 'center');
    rows.forEach((r, i) => {
      const yy = 80 + i * 10;
      if (r.you) { ctx.fillStyle = 'rgba(255,236,39,0.15)'; ctx.fillRect(68, yy - 2, 184, 9); }
      const col = r.you ? '#ffec27' : '#fff1e8';
      drawText(ctx, `${r.tied ? 'T' : ''}${r.pos}`, 84, yy, col, 1, 'right');
      drawText(ctx, r.name, 92, yy, col);
      const last = r.you ? this.scores[this.holeIdx] : this.opponents[r.oi]?.scores[this.holeIdx];
      if (last != null) drawText(ctx, `(${last})`, 186, yy, '#8b9bb4', 1, 'right');
      drawText(ctx, r.toPar === 0 ? 'E' : r.toPar > 0 ? `+${r.toPar}` : `${r.toPar}`, 246, yy, r.toPar < 0 ? '#ff6b6b' : col, 1, 'right');
    });
    if (this.stateT > 1) {
      if (this.replay.lastClip) this.button(HOLED_BTN.replay, 'REPLAY GIF', '#7e2553');
      this.button(this.replay.lastClip ? HOLED_BTN.next : { x: 100, y: 132, w: 120, h: 14 }, 'CONTINUE', '#008751');
    }
  }

  private toParText(n: number): string { return n === 0 ? 'E' : n > 0 ? `+${n}` : `${n}`; }

  private finalSummary() {
    const holes = this.course.holes;
    const par = holes.reduce((a, h) => a + h.par, 0);
    const tot = this.scores.reduce<number>((a, v) => a + (v ?? 0), 0);
    const rows = this.standings();
    const me = rows.find((r) => r.you)!;
    const ord = (n: number) => (n === 1 ? '1ST' : n === 2 ? '2ND' : n === 3 ? '3RD' : `${n}TH`);
    const won = this.playoffWinner ? this.playoffWinner === this.golfer.name : me.pos === 1;
    const headline = this.playoffWinner
      ? (this.playoffWinner === this.golfer.name ? 'PLAYOFF CHAMP!' : '2ND (PLAYOFF)')
      : won ? (me.tied ? 'TIED FOR THE WIN!' : 'CHAMPION!') : `${me.tied ? 'T-' : ''}${ord(me.pos)} PLACE`;
    return { par, tot, diff: tot - par, rows, me, won, headline, leader: rows[0] };
  }

  /** Scorecard grid for you + opponents. Fills in as holes are played. Returns the bottom y. */
  private drawScorecard(x0: number, y0: number, w: number): number {
    const ctx = this.ctx;
    const holes = this.course.holes;
    const n = holes.length;
    const nameW = 44, totW = 24, tpW = 24;
    const gridW = w - nameW - totW - tpW;
    const step = gridW / n;
    const colX = (i: number) => Math.round(x0 + nameW + step * (i + 0.5));
    const totX = Math.round(x0 + nameW + gridW + totW / 2);
    const tpX = Math.round(x0 + w - 3);
    const players = [
      { name: this.golfer.name, you: true, scores: this.scores },
      ...this.opponents.map((o) => ({ name: o.g.name, you: false, scores: o.scores })),
    ];
    const RH = 10;
    const rowsN = 2 + players.length;
    // backdrop + current-hole column
    ctx.fillStyle = '#f4ecd8';
    ctx.fillRect(x0, y0 - 3, w, rowsN * RH + 3);
    ctx.fillStyle = '#1d2b53';
    ctx.fillRect(x0, y0 - 3, w, RH);
    ctx.fillStyle = '#d8ceb2';
    ctx.fillRect(x0, y0 - 3 + RH, w, RH);
    const live = this.state !== 'card' && this.scores[this.holeIdx] === null;
    if (live) {
      ctx.fillStyle = 'rgba(41,173,255,0.25)';
      ctx.fillRect(Math.round(colX(this.holeIdx) - step / 2), y0 - 3, Math.round(step), rowsN * RH);
    }
    drawText(ctx, 'HOLE', x0 + 3, y0, '#fff1e8', 1, 'left', null);
    drawText(ctx, 'PAR', x0 + 3, y0 + RH, '#1d2b53', 1, 'left', null);
    let parTot = 0;
    holes.forEach((h, i) => {
      parTot += h.par;
      drawText(ctx, `${i + (this.course.first ?? 1)}`, colX(i), y0, '#fff1e8', 1, 'center', null);
      drawText(ctx, `${h.par}`, colX(i), y0 + RH, '#1d2b53', 1, 'center', null);
    });
    drawText(ctx, 'TOT', totX, y0, '#fff1e8', 1, 'center', null);
    drawText(ctx, `${parTot}`, totX, y0 + RH, '#1d2b53', 1, 'center', null);
    drawText(ctx, '+/-', tpX, y0, '#fff1e8', 1, 'right', null);
    players.forEach((p, r) => {
      const yy = y0 + (r + 2) * RH;
      if (p.you) { ctx.fillStyle = 'rgba(255,236,39,0.35)'; ctx.fillRect(x0, yy - 3, w, RH); }
      ctx.fillStyle = 'rgba(29,43,83,0.18)';
      ctx.fillRect(x0, yy + RH - 3, w, 1);
      drawText(ctx, p.name, x0 + 3, yy, p.you ? '#be1e2d' : '#1d2b53', 1, 'left', null);
      let tot = 0, tp = 0;
      p.scores.forEach((sc, i) => {
        if (sc === null) return;
        const d = sc - holes[i].par;
        tot += sc; tp += d;
        const cx = colX(i);
        if (d <= -1) { // circle for birdie, double for eagle
          ctx.fillStyle = d <= -2 ? '#be1e2d' : '#e4383c';
          ctx.fillRect(cx - 3, yy - 2, 7, 1); ctx.fillRect(cx - 3, yy + 5, 7, 1);
          ctx.fillRect(cx - 4, yy - 1, 1, 6); ctx.fillRect(cx + 4, yy - 1, 1, 6);
        } else if (d >= 1) { // square for bogey
          ctx.fillStyle = d >= 2 ? '#1d2b53' : '#5f6b8b';
          ctx.fillRect(cx - 4, yy - 2, 9, 1); ctx.fillRect(cx - 4, yy + 5, 9, 1);
          ctx.fillRect(cx - 4, yy - 2, 1, 8); ctx.fillRect(cx + 4, yy - 2, 1, 8);
        }
        drawText(ctx, `${sc}`, cx, yy, d < 0 ? '#be1e2d' : '#1d2b53', 1, 'center', null);
      });
      const played = p.scores.some((v) => v !== null);
      drawText(ctx, played ? `${tot}` : '-', totX, yy, '#1d2b53', 1, 'center', null);
      drawText(ctx, played ? this.toParText(tp) : '-', tpX, yy, tp < 0 ? '#be1e2d' : '#1d2b53', 1, 'right', null);
    });
    // vertical rules
    ctx.fillStyle = 'rgba(29,43,83,0.25)';
    ctx.fillRect(x0 + nameW - 2, y0 - 3, 1, rowsN * RH);
    ctx.fillRect(Math.round(x0 + nameW + gridW), y0 - 3, 1, rowsN * RH);
    ctx.fillStyle = '#0b1020';
    ctx.fillRect(x0 - 1, y0 - 4, w + 2, 1); ctx.fillRect(x0 - 1, y0 - 3 + rowsN * RH, w + 2, 1);
    ctx.fillRect(x0 - 1, y0 - 4, 1, rowsN * RH + 2); ctx.fillRect(x0 + w, y0 - 4, 1, rowsN * RH + 2);
    return y0 - 3 + rowsN * RH;
  }

  /** This round's position on the shared board (0 if not on it / not online). */
  /** Post to the shared board; on the self-hosted server, ask for a leaderboard name the first time. */
  private postOnline(board: string, entry: ScoreEntry): void {
    if (online.mode === 'server' && playerName().length < 2) {
      if (this.nameDeclined) return;
      setTimeout(() => askName('', (n) => {
        if (n) { setPlayerName(n); void submitOnline(board, entry); } else this.nameDeclined = true;
      }, 'Your name for the EVERYONE leaderboard (up to 10 letters)', 10), 900);
      return;
    }
    void submitOnline(board, entry);
  }

  private nameDeclined = false;

  private globalRank(): number {
    if (online.status !== 'live' || !this.roundEntry) return 0;
    const rows = globalTop(this.boardKey);
    const i = rows.findIndex((r) => r.me && r.score === this.roundEntry!.score);
    return i + 1;
  }

  private renderScores(): void {
    const ctx = this.ctx;
    const c = this.boardList()[this.scoresCourse] ?? this.boardList()[0];
    this.panel(10, 8, 300, 164);
    drawText(ctx, 'TOP SCORES', W / 2, 12, '#ffec27', 2, 'center');
    drawText(ctx, '<', 18, 28, '#ffec27');
    drawText(ctx, '>', 298, 28, '#ffec27');
    drawText(ctx, c.name, W / 2, 28, '#fff1e8', 1, 'center');
    const hasGlobal = online.status !== 'off';
    const tab = hasGlobal ? this.scoresTab : 'local';
    this.button(SCORES_BTN.local, 'THIS DEVICE', tab === 'local' ? '#008751' : '#1d2b53');
    if (hasGlobal) this.button(SCORES_BTN.global, 'EVERYONE', tab === 'global' ? '#008751' : '#1d2b53');
    else drawText(ctx, 'EVERYONE: NEEDS THE GAME SERVER', 164, 44, '#5f6b8b');
    const global = tab === 'global';
    const isMini = c.id.startsWith('mini-');
    const rows = global ? globalTop(c.id).slice(0, 10) : localTop(c.id).map((e) => ({ ...e, player: e.golfer, me: true }));
    const hy = 58;
    const col = '#8b9bb4';
    drawText(ctx, '#', 28, hy, col, 1, 'right');
    drawText(ctx, global ? 'PLAYER' : 'GOLFER', 36, hy, col);
    if (global) drawText(ctx, 'GOLFER', 102, hy, col);
    drawText(ctx, isMini ? 'RESULT' : 'SCORE', isMini ? 216 : 186, hy, col, 1, 'right');
    if (!isMini) drawText(ctx, '+/-', 216, hy, col, 1, 'right');
    drawText(ctx, 'MODE', 232, hy, col);
    drawText(ctx, 'DATE', 302, hy, col, 1, 'right');
    ctx.fillStyle = 'rgba(255,255,255,0.15)';
    ctx.fillRect(16, hy + 7, 288, 1);
    if (global && online.status === 'loading') drawText(ctx, 'LOADING THE BOARD...', W / 2, 96, '#c2c3c7', 1, 'center');
    else if (global && online.status === 'error') drawText(ctx, "CAN'T REACH THE BOARD RIGHT NOW", W / 2, 96, '#ff8a8a', 1, 'center');
    else if (!rows.length) drawText(ctx, 'NO SCORES YET - PLAY A ROUND!', W / 2, 96, '#c2c3c7', 1, 'center');
    rows.forEach((r, i) => {
      const yy = hy + 12 + i * 9;
      const hl = global ? r.me : this.state === 'card' && this.localRank === i + 1 && c.id === this.boardKey;
      if (hl) { ctx.fillStyle = 'rgba(255,236,39,0.18)'; ctx.fillRect(16, yy - 2, 288, 9); }
      const medal = i === 0 ? '#ffec27' : i === 1 ? '#c2c3c7' : i === 2 ? '#e8a060' : '#fff1e8';
      drawText(ctx, `${i + 1}`, 28, yy, medal, 1, 'right');
      drawText(ctx, r.player, 36, yy, '#fff1e8');
      if (global) drawText(ctx, r.golfer, 102, yy, '#c2c3c7');
      drawText(ctx, fmtBoard(c.id, r.score), isMini ? 216 : 186, yy, '#ffec27', 1, 'right');
      if (!isMini) drawText(ctx, this.toParText(r.toPar), 216, yy, r.toPar < 0 ? '#ff6b6b' : '#fff1e8', 1, 'right');
      drawText(ctx, r.pro ? 'PRO' : 'EASY', 232, yy, r.pro ? '#ff8a8a' : '#9cf27a');
      drawText(ctx, shortDate(r.date), 302, yy, '#8b9bb4', 1, 'right');
    });
    if (global && online.status === 'live' && !online.canPost) drawText(ctx, 'VIEW-ONLY ACCESS: YOUR SCORES ARE NOT POSTED', 16, 160, '#8b9bb4');
    else if (global && online.mode === 'server') drawText(ctx, playerName() ? `YOU ARE ${playerName()} - TAP TO CHANGE` : 'TAP HERE TO SET YOUR NAME', 16, 160, '#29adff');
    else if (global) drawText(ctx, isMini ? "EACH PLAYER'S BEST" : "EACH PLAYER'S BEST ROUND", 16, 160, '#8b9bb4');
    this.button(SCORES_BTN.close, 'CLOSE', '#be1e2d');
  }

  private renderLiveCard(): void {
    const ctx = this.ctx;
    const thru = this.scores.filter((v) => v !== null).length;
    this.panel(6, 30, 308, 104);
    drawText(ctx, `SCORECARD - ${this.course.short}`, W / 2, 36, '#ffec27', 1, 'center');
    drawText(ctx, thru ? `THRU ${thru}` : 'NO HOLES PLAYED YET', W / 2, 45, '#8b9bb4', 1, 'center');
    this.drawScorecard(12, 58, 296);
    drawText(ctx, 'O = BIRDIE   [] = BOGEY', 12, 122, '#8b9bb4');
    if (Math.floor(this.t * 2) % 2 === 0) drawText(ctx, 'TAP TO CLOSE', 308, 122, '#ffec27', 1, 'right');
  }

  private renderCard(): void {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(11,16,32,0.65)';
    ctx.fillRect(0, 0, W, H);
    if (this.mini) return this.renderMiniCard();
    const f = this.finalSummary();
    this.panel(6, 6, 308, 168);
    drawText(ctx, f.headline, W / 2, 11, f.won ? '#ffec27' : '#fff1e8', 2, 'center');
    drawText(ctx, this.daily ? `DAILY CHALLENGE ${shortDate(today())} - ${this.course.short} - ${this.turf.toUpperCase()} TURF` : `${this.course.name} CLASSIC - ${this.turf.toUpperCase()} TURF`, W / 2, 25, '#29adff', 1, 'center');
    const bottom = this.drawScorecard(12, 38, 296);
    const sc = f.diff === 0 ? 'EVEN PAR' : f.diff > 0 ? `${f.diff} OVER PAR` : `${-f.diff} UNDER PAR`;
    drawText(ctx, `${this.golfer.name} SHOT ${f.tot} (${sc})`, W / 2, bottom + 6, f.diff <= 0 ? '#00e436' : '#ff8a8a', 1, 'center');
    drawText(ctx, f.won ? (this.daily ? 'DAILY CHALLENGE CHAMP!' : `${this.course.short} CLASSIC CHAMP!`) : `WINNER: ${f.leader.name} ${this.toParText(f.leader.toPar)}`, W / 2, bottom + 14, '#fff1e8', 1, 'center');
    const lines: string[] = [];
    if (this.localRank === 1) lines.push('NEW COURSE RECORD ON THIS DEVICE!');
    else if (this.localRank > 1) lines.push(`#${this.localRank} ON YOUR TOP 10`);
    const gr = this.globalRank();
    if (gr) lines.push(`#${gr} ON THE EVERYONE BOARD`);
    if (lines.length) drawText(ctx, lines.join('  -  '), W / 2, bottom + 22, '#ff77a8', 1, 'center');
    drawText(ctx, this.statsLine(), W / 2, bottom + 30, '#c2c3c7', 1, 'center');
    if (this.stateT > 0.6) {
      const playoffAvail = this.canPlayoff();
      if (playoffAvail) this.button(CARD_BTN.playoff, 'SUDDEN-DEATH PLAYOFF!', '#d27d2c');
      if (this.replay.bestClip) this.button(playoffAvail ? CARD_BTN.replay : CARD_BTN.replayCenter, 'BEST SHOT REPLAY GIF', '#29adff');
      this.button(CARD_BTN.share, 'SHARE', '#008751');
      this.button(CARD_BTN.again, 'PLAY AGAIN', '#1d2b53');
      this.button(CARD_BTN.scores, 'TOP SCORES', '#7e2553');
      this.button(CARD_BTN.title, 'TITLE', '#5f574f');
    }
  }

  /** Draws the share image (320x180) onto the current ctx. */
  private drawShareCard(): void {
    const ctx = this.ctx;
    const f = this.finalSummary();
    ctx.fillStyle = '#14213d';
    ctx.fillRect(0, 0, W, H);
    // striped fairway band
    for (let x = 0; x < W; x += 8) { ctx.fillStyle = (x / 8) % 2 ? '#62b744' : '#6cc24a'; ctx.fillRect(x, 0, 8, 6); ctx.fillRect(x, H - 6, 8, 6); }
    drawText(ctx, 'HV CHAMPIONSHIP GOLF', W / 2, 10, '#ffec27', 2, 'center');
    const date = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).toUpperCase();
    drawText(ctx, `${this.course.name} - ${this.turf.toUpperCase()} TURF - ${date}`, W / 2, 24, '#8b9bb4', 1, 'center');
    ctx.fillStyle = '#263241';
    ctx.fillRect(10, 32, 30, 46);
    ctx.save(); ctx.beginPath(); ctx.rect(10, 32, 30, 46); ctx.clip();
    if (!drawGolferPortrait(ctx, this.golfer, 10, 32, 30, 46)) {
      this.grassStrip(10, 70, 30, 8);
      drawGolfer(ctx, this.golfer, 25, 75, f.won ? 'finish' : 'address', 2, true);
    }
    ctx.restore();
    drawText(ctx, this.golfer.name, 46, 34, '#fff1e8', 2);
    drawText(ctx, `${this.golfer.town}`, 46, 47, '#c2c3c7');
    drawText(ctx, f.headline, 46, 56, f.won ? '#ffec27' : '#fff1e8', 2);
    const gr = this.globalRank();
    if (gr > 0) drawText(ctx, `#${gr} ON EVERYONE BOARD`, 46, 70, '#ff77a8');
    const sc = f.diff === 0 ? 'EVEN' : this.toParText(f.diff);
    drawText(ctx, `${f.tot}`, 304, 34, '#ffec27', 3, 'right');
    drawText(ctx, `(${sc})`, 304, 52, f.diff <= 0 ? '#00e436' : '#ff8a8a', 1, 'right');
    const birdies = this.scores.filter((v, i) => v !== null && v < this.course.holes[i].par).length;
    drawText(ctx, `${birdies} BIRDIE${birdies === 1 ? '' : 'S'}`, 304, 62, '#c2c3c7', 1, 'right');
    drawText(ctx, f.won ? (this.daily ? 'DAILY CHALLENGE CHAMP' : `${this.course.short} CLASSIC CHAMP`) : `WINNER ${f.leader.name} ${this.toParText(f.leader.toPar)}`, 304, 71, '#9cf27a', 1, 'right');
    this.drawScorecard(10, 90, 300);
    drawText(ctx, this.statsLine(), W / 2, 153, '#c2c3c7', 1, 'center');
    const host = (typeof location !== 'undefined' && location.host && !location.host.startsWith('localhost') && !location.host.startsWith('127.'))
      ? location.host.toUpperCase()
      : 'HVGOLF.THEDEICHLERS.COM';
    drawText(ctx, this.daily ? `DAILY ${shortDate(today())} - ${host}` : `PLAY FREE AT ${host}`, W / 2, 163, '#ffec27', 1, 'center');
  }

  async shareCardForTest(): Promise<string> {
    const small = document.createElement('canvas');
    small.width = W; small.height = H;
    const old = this.ctx;
    this.ctx = small.getContext('2d')!;
    try { this.drawShareCard(); } finally { this.ctx = old; }
    return small.toDataURL();
  }

  private async shareCard(): Promise<void> {
    const small = document.createElement('canvas');
    small.width = W; small.height = H;
    const c = small.getContext('2d')!;
    c.imageSmoothingEnabled = false;
    const old = this.ctx;
    this.ctx = c;
    try { this.drawShareCard(); } finally { this.ctx = old; }
    const big = document.createElement('canvas');
    big.width = W * 4; big.height = H * 4;
    const b = big.getContext('2d')!;
    b.imageSmoothingEnabled = false;
    b.drawImage(small, 0, 0, big.width, big.height);
    const f = this.finalSummary();
    const sc = f.diff === 0 ? 'even par' : f.diff > 0 ? `${f.diff} over` : `${-f.diff} under`;
    const text = (this.daily ? `Daily Challenge ${shortDate(today())}: ` : '') + `I shot ${f.tot} (${sc}) at ${this.course.name.toLowerCase().replace(/\b\w/g, (m) => m.toUpperCase())} in HV Championship Golf` + (f.won ? ' and won the Classic!' : '!');
    await shareImage(big, text);
  }

  // ---------------------------------------------------------------- golfer creator

  private openCreator(idx: number): void {
    sfx.select();
    if (idx < 0 && this.custom.length >= MAX_CUSTOM) { this.toast(`ROSTER FULL (${MAX_CUSTOM}) - EDIT ONE`, '#ff8a8a', 1.6, 1, 150); return; }
    this.editIdx = idx;
    this.draft = idx >= 0 ? JSON.parse(JSON.stringify(this.custom[idx])) : newDraft();
    if (idx < 0) this.randomizeLook();
    this.createTab = 0;
    this.createRow = 0;
    this.setState('create');
  }

  private applyCustomPortrait(idx: number): void {
    const i = ((idx % CUSTOM_PORTRAITS.length) + CUSTOM_PORTRAITS.length) % CUSTOM_PORTRAITS.length;
    const p = CUSTOM_PORTRAITS[i];
    const L = this.draft.look;
    L.portrait = i;
    L.skin = p.skin;
    L.hair = p.hair;
    L.hairStyle = p.fem ? 'ponytail' : 'short';
    L.facial = 'none';
    L.hat = { style: p.fem ? 'visor' : 'cap', color: p.hatColor };
    L.shirt = p.shirt;
    L.pants = p.pants;
  }

  private randomizeLook(): void {
    const r = <T,>(a: readonly T[]) => a[Math.floor(Math.random() * a.length)];
    this.applyCustomPortrait(Math.floor(Math.random() * CUSTOM_PORTRAITS.length));
    const L = this.draft.look;
    L.build = r(BUILDS);
    L.shirt = r(CLOTH);
    L.pants = r(CLOTH);
    L.plaid = Math.random() < 0.25;
    if (L.hat) L.hat.color = r(CLOTH);
  }

  private createRows(): CreateRow[] {
    const g = this.draft, L = g.look;
    const pIdx = typeof L.portrait === 'number' ? Math.max(0, Math.min(CUSTOM_PORTRAITS.length - 1, Math.round(L.portrait))) : 0;
    const isPonytail = L.hairStyle === 'ponytail' || L.hairStyle === 'bun' || L.hairStyle === 'long';
    if (this.createTab === 0) {
      return [
        { label: 'PORTRAIT', value: () => `${pIdx + 1}/${CUSTOM_PORTRAITS.length} ${CUSTOM_PORTRAITS[pIdx].label}`, change: (d) => this.applyCustomPortrait(pIdx + d) },
        { label: 'SEX', value: () => (isPonytail ? 'FEMALE' : 'MALE'), change: () => { const fem = !isPonytail; L.hairStyle = fem ? 'ponytail' : 'short'; if (L.hat) L.hat.style = fem ? 'visor' : 'cap'; if (CUSTOM_PORTRAITS[pIdx]?.fem !== fem) L.portrait = pIdx ^ 1; } },
        { label: 'BUILD', value: () => ({ slim: 'SLIM', avg: 'AVERAGE', stocky: 'STOCKY' })[L.build], change: (d) => { L.build = cyc(BUILDS, L.build, d); } },
        { label: 'SKIN', swatch: () => L.skin, change: (d) => { L.skin = cyc(SKINS, L.skin, d); } },
        { label: 'HAT COLOR', swatch: () => L.hat?.color ?? CLOTH[0], change: (d) => { const c = cyc(CLOTH, L.hat?.color ?? CLOTH[0], d); L.hat = { style: isPonytail ? 'visor' : 'cap', color: c }; } },
        { label: 'SHIRT', swatch: () => L.shirt, change: (d) => { L.shirt = cyc(CLOTH, L.shirt, d); L.collar = undefined; } },
        { label: 'PANTS', swatch: () => L.pants, change: (d) => { L.pants = cyc(CLOTH, L.pants, d); } },
        { label: 'PATTERN', value: () => (L.plaid ? 'PLAID' : 'PLAIN'), change: () => { L.plaid = !L.plaid; } },
        { label: 'SURPRISE ME', value: () => 'RANDOM LOOK', tap: () => this.randomizeLook() },
      ];
    }
    if (this.createTab === 1) {
      const stat = (label: string, k: 'power' | 'control' | 'touch' | 'putting'): CreateRow => ({
        label, bar: () => g[k],
        change: (d) => { if (d > 0 && pointsLeft(g) > 0 && g[k] < STAT_MAX) g[k]++; else if (d < 0 && g[k] > STAT_MIN) g[k]--; },
      });
      return [
        stat('POWER', 'power'), stat('CONTROL', 'control'), stat('TOUCH', 'touch'), stat('PUTTING', 'putting'),
        { label: 'POINTS LEFT', value: () => `${pointsLeft(g)}` },
        { label: 'SHOT SHAPE', value: () => (g.shape < 0 ? 'DRAW' : g.shape > 0 ? 'FADE' : 'STRAIGHT'), change: (d) => { g.shape = cyc([-1, 0, 1] as const, g.shape, d); } },
      ];
    }
    return [
      { label: 'NAME', value: () => g.name, tap: () => askName(g.name, (n) => { if (n) g.name = n; }) },
      { label: 'AGE', value: () => `${g.age}`, change: (d) => { g.age = Math.max(25, Math.min(85, g.age + d)); } },
      { label: 'HOMETOWN', value: () => g.town, change: (d) => { g.town = cyc(TOWNS, g.town, d); } },
      { label: 'CATCHPHRASE', value: () => g.quip.slice(0, 20), change: (d) => { g.quip = cyc(QUIPS, g.quip, d); } },
      { label: 'PLAYS', value: () => (g.lefty ? 'LEFT-HANDED' : 'RIGHT-HANDED'), change: () => { g.lefty = !g.lefty; } },
    ];
  }

  private createTap(x: number, y: number): void {
    for (let i = 0; i < 3; i++) if (inR(CREATE_BTN.tabs[i], x, y)) { this.createTab = i; this.createRow = 0; sfx.select(); return; }
    if (inR(CREATE_BTN.save, x, y)) return this.saveDraft();
    if (inR(CREATE_BTN.cancel, x, y)) { sfx.select(); this.setState('title'); return; }
    if (this.editIdx >= 0 && inR(CREATE_BTN.del, x, y)) return this.deleteDraft();
    const rows = this.createRows();
    const i = Math.floor((y - 40) / 11);
    if (x >= 118 && i >= 0 && i < rows.length) {
      this.createRow = i;
      const r = rows[i];
      if (r.tap) r.tap(); else r.change?.(x < 252 ? -1 : 1);
      sfx.select();
    }
  }

  private createKey(code: string): void {
    const rows = this.createRows();
    if (code === 'ArrowUp') this.createRow = (this.createRow + rows.length - 1) % rows.length;
    else if (code === 'ArrowDown') this.createRow = (this.createRow + 1) % rows.length;
    else if (code === 'ArrowLeft') rows[this.createRow]?.change?.(-1);
    else if (code === 'ArrowRight') rows[this.createRow]?.change?.(1);
    else if (code === 'Tab' || code === 'KeyQ') { this.createTab = (this.createTab + 1) % 3; this.createRow = 0; }
    else if (code === 'Enter' || code === 'Space') { const r = rows[this.createRow]; if (r?.tap) r.tap(); else if (code === 'Enter') this.saveDraft(); }
    else if (code === 'Escape') this.setState('title');
    else return;
    sfx.select();
  }

  private saveDraft(): void {
    const g = sanitizeGolfer(this.draft);
    if (this.editIdx >= 0) this.custom[this.editIdx] = g;
    else this.custom.push(g);
    saveCustom(this.custom);
    this.golferIdx = this.editIdx >= 0 ? this.editIdx : this.custom.length - 1;
    save('golfer', String(this.golferIdx));
    sfx.jingle(true);
    this.setState('title');
    this.toast(`${g.name} IS READY TO PLAY!`, '#9cf27a', 1.8, 1, 150);
  }

  private deleteDraft(): void {
    this.custom.splice(this.editIdx, 1);
    saveCustom(this.custom);
    this.golferIdx = 0;
    sfx.lip();
    this.setState('title');
  }

  private renderCreate(): void {
    const ctx = this.ctx;
    const g = this.draft;
    ctx.fillStyle = 'rgba(11,16,32,0.7)';
    ctx.fillRect(0, 0, W, H);
    this.panel(4, 4, 312, 172);
    drawText(ctx, this.editIdx >= 0 ? 'EDIT GOLFER' : 'CREATE A GOLFER', W / 2, 9, '#ffec27', 2, 'center');
    // Upper showcase: crisp 1:1 42x46 Flow portrait gallery card + lower 1:1 live swing animation
    ctx.fillStyle = '#263241';
    ctx.fillRect(10, 24, 104, 58);
    ctx.save(); ctx.beginPath(); ctx.rect(10, 24, 104, 58); ctx.clip();
    drawGolferPortrait(ctx, g, 41, 30, 42, 46);
    ctx.restore();
    ctx.fillStyle = '#1d2b53';
    ctx.fillRect(10, 82, 104, 1);
    ctx.fillStyle = '#29486e';
    ctx.fillRect(10, 83, 104, 57);
    ctx.fillStyle = '#3f8a44';
    ctx.fillRect(10, 126, 104, 14);
    ctx.fillStyle = '#4f9a4a';
    for (let x = 10; x < 114; x += 8) ctx.fillRect(x, 126, 4, 14);
    const poses: Pose[] = ['address', 'address', 'address', 'takeaway', 'half', 'top', 'top', 'downswing', 'impact', 'follow1', 'follow2', 'finish', 'finish', 'finish'];
    ctx.save(); ctx.beginPath(); ctx.rect(10, 83, 104, 57); ctx.clip();
    drawGolfer(ctx, g, 62, 134, poses[Math.floor(this.t * 5.5) % poses.length], 1, false);
    ctx.restore();
    drawText(ctx, g.name, 62, 145, '#fff1e8', 2, 'center');
    drawText(ctx, `AGE ${g.age} - ${g.town}`, 62, 160, '#c2c3c7', 1, 'center');
    // tabs
    ['LOOK', 'STATS', 'INFO'].forEach((t, i) => this.button(CREATE_BTN.tabs[i], t, this.createTab === i ? '#008751' : '#1d2b53'));
    // rows
    const rows = this.createRows();
    rows.forEach((r, i) => {
      const yy = 42 + i * 11;
      if (i === this.createRow) { ctx.fillStyle = 'rgba(41,173,255,0.15)'; ctx.fillRect(118, yy - 2, 192, 10); }
      drawText(ctx, r.label, 122, yy, r.change || r.tap ? '#8b9bb4' : '#ffec27');
      const interactive = !!r.change;
      if (interactive) { drawText(ctx, '<', 206, yy, '#ffec27'); drawText(ctx, '>', 302, yy, '#ffec27'); }
      if (r.swatch) {
        const c = r.swatch();
        if (c) { ctx.fillStyle = '#0b1020'; ctx.fillRect(231, yy - 2, 42, 9); ctx.fillStyle = c; ctx.fillRect(232, yy - 1, 40, 7); }
        else drawText(ctx, '-', 252, yy, '#5f6b8b', 1, 'center');
      } else if (r.bar) {
        const v = r.bar();
        for (let k = 0; k < 10; k++) { ctx.fillStyle = k < v ? '#ffec27' : '#3b4a6b'; ctx.fillRect(214 + k * 8, yy, 7, 5); }
      } else if (r.value) {
        const col = r.tap ? '#29adff' : '#fff1e8';
        drawText(ctx, r.value(), interactive ? 252 : 302, yy, col, 1, interactive ? 'center' : 'right');
      }
    });
    if (this.createTab === 1) drawText(ctx, 'SPEND POINTS ON YOUR STRENGTHS', 122, 42 + 7 * 11, '#5f6b8b');
    if (this.createTab === 2) drawText(ctx, 'TAP NAME TO TYPE IT', 122, 42 + 6 * 11, '#5f6b8b');
    this.button(CREATE_BTN.save, 'SAVE', '#008751');
    this.button(CREATE_BTN.cancel, 'CANCEL', '#5f574f');
    if (this.editIdx >= 0) this.button(CREATE_BTN.del, 'DELETE', '#be1e2d');
  }

  private grassStrip(x: number, y: number, w: number, h: number): void {
    const pat = this.ctx.createPattern(spriteCanvas('fairway_a'), 'repeat');
    if (!pat) return;
    this.ctx.fillStyle = pat;
    this.ctx.fillRect(x, y, w, h);
    this.ctx.fillStyle = 'rgba(255,255,255,0.18)';
    this.ctx.fillRect(x, y, w, 1);
  }

  private renderNewCard(): void {
    const ctx = this.ctx;
    ctx.fillStyle = '#29486e';
    ctx.fillRect(90, 60, 34, 50);
    const pulse = Math.floor(this.t * 2) % 2;
    drawText(ctx, '+', 107, 75, pulse ? '#ffec27' : '#fff1e8', 4, 'center');
    drawText(ctx, 'CREATE', 130, 62, '#fff1e8', 2);
    drawText(ctx, 'YOUR OWN GOLFER', 130, 76, '#ffec27');
    drawText(ctx, 'PICK YOUR LOOK, STATS,', 130, 88, '#c2c3c7');
    drawText(ctx, 'NAME AND HOMETOWN.', 130, 95, '#c2c3c7');
    drawText(ctx, this.custom.length >= MAX_CUSTOM ? 'ROSTER FULL - EDIT ONE' : `${this.custom.length}/${MAX_CUSTOM} SLOTS USED`, 130, 106, '#8b9bb4');
  }

  // ---------------------------------------------------------------- mini games

  private startMini(m: Mini): void {
    sfx.select();
    this.mini = m;
    this.daily = false;
    this.replay.resetRound();
    this.playoff = false;
    this.powerLeft = m === 'putt' ? 0 : 1;
    this.powerShot = false;
    this.rng = Math.random;
    this.opponents = [];
    let hole: HoleDef;
    if (m === 'ctp') {
      const par3s = [...COURSES.flatMap((c) => c.holes.filter((h) => h.par === 3))];
      hole = par3s[Math.floor(Math.random() * par3s.length)];
    } else hole = m === 'drive' ? DRIVE_RANGE : PUTT_GREEN;
    this.courseOverride = { id: `mini-${m}`, name: MINI_INFO[m].name, short: MINI_INFO[m].name, town: '', holes: [hole] };
    this.scores = [null];
    this.miniResults = [];
    this.miniMarks = [];
    this.miniTime = 120;
    this.miniLeft = 0;
    this.miniScore = null;
    this.roundEntry = null;
    this.localRank = 0;
    this.startHole(0);
    if (m === 'putt') this.placePuttBall();
  }

  private placePuttBall(): void {
    for (let k = 0; k < 200; k++) {
      const a = Math.random() * Math.PI * 2, r = (5 + Math.random() * 35) / 3;
      const x = this.pin.x + Math.cos(a) * r, y = this.pin.y + Math.sin(a) * r;
      if (this.terrain.at(x, y) === S.GREEN) { this.ball = newBall(x, y); return; }
    }
    this.ball = newBall(this.pin.x - 4, this.pin.y);
  }

  private miniShotDone(kind: 'stop' | 'water' | 'ob' | 'holed'): void {
    const m = this.mini!;
    const b = this.ball;
    let res: number | null = null;
    let label = '';
    let col = '#fff1e8';
    if (m === 'ctp') {
      if (kind === 'holed') { res = 0; label = 'HOLE IN ONE!!'; col = '#ffec27'; for (let i = 0; i < 4; i++) setTimeout(() => this.confetti(), i * 180); }
      else if (kind === 'stop') { res = Math.max(1, Math.round(dist(b, this.pin) * 3)); label = `${res} FEET`; col = res <= 10 ? '#ffec27' : '#fff1e8'; }
      else label = kind === 'water' ? 'IN THE WATER - NO MARK' : 'OUT OF BOUNDS - NO MARK';
      if (res !== null) this.miniMarks.push({ x: b.x, y: b.y, label: res === 0 ? 'ACE' : `${res}FT` });
    } else if (m === 'drive') {
      if (kind === 'stop' && this.terrain.at(b.x, b.y) === S.FAIRWAY) {
        res = Math.round(dist(b, this.hole.tee)); label = `${res} YARDS!`; col = res >= 270 ? '#ffec27' : '#fff1e8';
        this.miniMarks.push({ x: b.x, y: b.y, label: `${res}` });
      } else label = kind === 'stop' ? 'MISSED THE FAIRWAY' : 'OUT OF BOUNDS';
    } else {
      if (kind === 'holed') { res = 1; label = 'DRAINED IT!'; col = '#ffec27'; }
      else { res = 0; const ft = Math.round(dist(b, this.pin) * 3); this.miniLeft += Math.min(99, ft); label = kind === 'stop' ? `MISSED - ${ft} FT LEFT` : 'OFF THE GREEN!'; }
    }
    this.miniResults.push(res);
    this.toast(label, col, 1.3, label.length > 14 ? 1 : 2, 48);
    const done = this.miniResults.length >= MINI_INFO[m].balls || (m === 'putt' && this.miniTime <= 0);
    const clipPrio = kind === 'holed' ? 95 : res !== null ? (m === 'ctp' ? Math.max(20, 80 - res) : m === 'drive' ? Math.min(80, Math.floor(res / 4)) : 30) : 10;
    const clipLabel = `${this.golfer.name} - ${MINI_INFO[m].name}: ${label}`;
    const tel = this.shotTelemetry(m === 'putt');
    this.wait(1.3, () => {
      this.replay.finishShot(W, H, clipLabel, clipPrio, tel);
      if (done) return this.finishMini();
      if (m === 'putt') this.placePuttBall(); else this.ball = newBall(this.hole.tee.x, this.hole.tee.y);
      this.prepareShot();
    });
  }

  private finishMini(): void {
    const m = this.mini!;
    const r = this.miniResults;
    let score: number | null = null;
    if (m === 'ctp') { const v = r.filter((x): x is number => x !== null); score = v.length ? Math.min(...v) : null; }
    else if (m === 'drive') { const v = r.filter((x): x is number => x !== null); score = v.length ? -Math.max(...v) : null; }
    else { const made = r.reduce<number>((a, x) => a + (x ?? 0), 0); score = -(made * 1000 + (999 - Math.min(999, this.miniLeft))); }
    this.miniScore = score;
    if (score !== null) {
      const entry: ScoreEntry = { score, toPar: 0, golfer: this.golfer.name, pro: this.pro, date: today() };
      this.roundEntry = entry;
      this.localRank = addLocal(MINI_INFO[m].board, entry);
      this.postOnline(MINI_INFO[m].board, entry);
    }
    sfx.jingle(score !== null);
    this.setState('card');
  }

  private renderMiniHud(): void {
    const ctx = this.ctx;
    const m = this.mini!;
    const info = MINI_INFO[m];
    drawText(ctx, info.name, 6, 5, '#ffec27');
    const n = Math.min(info.balls, this.miniResults.length + (this.state === 'wait' ? 0 : 1));
    if (m === 'putt') {
      const made = this.miniResults.reduce<number>((a, x) => a + (x ?? 0), 0);
      const s = Math.ceil(this.miniTime);
      drawText(ctx, `PUTT ${n}/10  MADE ${made}`, 6, 13, '#fff1e8');
      drawText(ctx, `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`, 124, 13, s <= 15 ? '#ff6b6b' : '#9cf27a', 1, 'right');
    } else {
      const v = this.miniResults.filter((x): x is number => x !== null);
      const best = v.length ? (m === 'ctp' ? `${Math.min(...v)} FT` : `${Math.max(...v)} YDS`) : '-';
      drawText(ctx, `BALL ${n}/${info.balls}  BEST ${best}`, 6, 13, '#fff1e8');
      if (m === 'ctp') drawText(ctx, `${Math.round(dist(this.ball, this.pin))}Y`, 124, 13, '#c2c3c7', 1, 'right');
    }
  }

  private renderMiniMarks(): void {
    if (!this.mini) return;
    const ctx = this.ctx;
    if (this.mini === 'drive') {
      // yardage posts every 50 yards
      const tee = this.hole.tee;
      for (let yd = 150; yd <= 400; yd += 50) {
        const [x, y] = this.worldToScreen(tee.x + yd, tee.y - 24);
        ctx.fillStyle = '#f4f4f4';
        ctx.fillRect(Math.round(x), Math.round(y) - 6, 1, 7);
        drawText(ctx, `${yd}`, Math.round(x) + 2, Math.round(y) - 6, '#fff1e8');
      }
    }
    this.miniMarks.forEach((mk, i) => {
      const [x, y] = this.worldToScreen(mk.x, mk.y);
      const rx = Math.round(x), ry = Math.round(y);
      ctx.fillStyle = ['#ff004d', '#29adff', '#ffec27'][i % 3];
      ctx.fillRect(rx - 1, ry - 1, 3, 3);
      ctx.fillStyle = '#0b1020';
      ctx.fillRect(rx, ry, 1, 1);
      drawText(ctx, mk.label, rx + 3, ry - 7, '#fff1e8');
    });
  }

  private renderMiniCard(): void {
    const ctx = this.ctx;
    const m = this.mini!;
    const info = MINI_INFO[m];
    this.panel(40, 14, 240, 132);
    drawText(ctx, info.name, W / 2, 20, '#ffec27', 2, 'center');
    drawText(ctx, `${this.golfer.name} - RESULTS`, W / 2, 34, '#8b9bb4', 1, 'center');
    if (m === 'putt') {
      const made = this.miniResults.reduce<number>((a, x) => a + (x ?? 0), 0);
      drawText(ctx, `${made} OF 10 MADE`, W / 2, 50, made >= 6 ? '#00e436' : '#fff1e8', 2, 'center');
      for (let i = 0; i < 10; i++) {
        const v = this.miniResults[i];
        ctx.fillStyle = v === 1 ? '#00e436' : v === 0 ? '#be1e2d' : '#3b4a6b';
        ctx.fillRect(86 + i * 15, 68, 11, 11);
      }
      if (this.miniTime <= 0 && this.miniResults.length < 10) drawText(ctx, "TIME'S UP!", W / 2, 84, '#ff8a8a', 1, 'center');
    } else {
      this.miniResults.forEach((v, i) => {
        const txt = v === null ? 'NO MARK' : m === 'ctp' ? (v === 0 ? 'HOLE IN ONE!' : `${v} FEET`) : `${v} YARDS`;
        drawText(ctx, `BALL ${i + 1}: ${txt}`, W / 2, 50 + i * 10, '#fff1e8', 1, 'center');
      });
    }
    const sc = this.miniScore;
    drawText(ctx, sc === null ? 'NO SCORE THIS TIME' : `BEST: ${fmtBoard(info.board, sc)}`, W / 2, 94, sc === null ? '#ff8a8a' : '#ffec27', 2, 'center');
    const lines: string[] = [];
    if (this.localRank === 1) lines.push('NEW RECORD ON THIS DEVICE!');
    else if (this.localRank > 1) lines.push(`#${this.localRank} ON YOUR TOP 10`);
    const gr = this.globalRank();
    if (gr) lines.push(`#${gr} ON THE EVERYONE BOARD`);
    if (lines.length) drawText(ctx, lines.join('  -  '), W / 2, 112, '#ff77a8', 1, 'center');
    if (this.stateT > 0.6) {
      if (this.replay.bestClip) this.button(CARD_BTN.replayCenter, 'BEST SHOT REPLAY GIF', '#29adff');
      this.button(CARD_BTN.again, 'PLAY AGAIN', '#008751');
      this.button(CARD_BTN.scores, 'TOP SCORES', '#7e2553');
      this.button(CARD_BTN.title, 'TITLE', '#5f574f');
    }
  }

  private renderMinisMenu(): void {
    const ctx = this.ctx;
    this.panel(56, 20, 208, 132);
    drawText(ctx, 'MINI GAMES', W / 2, 26, '#ffec27', 2, 'center');
    (Object.keys(MINI_INFO) as Mini[]).forEach((m) => {
      const r = MINI_BTN[m], info = MINI_INFO[m];
      this.button({ x: r.x, y: r.y, w: r.w, h: 12 }, info.name, '#008751');
      const best = localTop(info.board)[0];
      drawText(ctx, best ? `${info.how.split('.')[0]}.  BEST ${fmtBoard(info.board, best.score)}` : info.how, W / 2, r.y + 15, '#c2c3c7', 1, 'center');
    });
    drawText(ctx, 'TAP OUTSIDE TO CLOSE', W / 2, 140, '#8b9bb4', 1, 'center');
  }

  // ---------------------------------------------------------------- banter

  private say(who: string, text: string): void {
    this.bubble = { text: `${who}: ${text}`, t: 0 };
  }

  private pickLine(good: boolean): string {
    const pool = (good ? this.golfer.lines?.good : this.golfer.lines?.bad) ?? (good ? GENERIC_LINES.good : GENERIC_LINES.bad);
    return pool[Math.floor(Math.random() * pool.length)];
  }

  /** After a full shot comes to rest: maybe a comment in the golfer's voice. */
  private banter(lie: number): void {
    if (this.club.putter) return;
    const chance = this.golfer.talk ?? 0.35;
    const nearPin = dist(this.ball, this.pin) < 12 && (lie === S.GREEN || lie === S.FRINGE);
    const good = nearPin || (this.lastPerfect && (lie === S.FAIRWAY || lie === S.GREEN));
    const bad = lie === S.SAND || lie === S.DEEP || Math.abs(this.lastErr) > 0.6;
    if ((good || bad) && Math.random() < chance) this.say(this.golfer.name, this.pickLine(good));
  }

  // ---------------------------------------------------------------- wildlife

  private spawnCritters(): void {
    this.critters = [];
    if (this.mini === 'putt') return;
    const T = this.terrain, h = this.hole;
    const autumn = !!h.trees?.autumn;
    const path = T.path;
    const pathPt = (f: number) => {
      const i = Math.min(path.length - 2, Math.floor(f * (path.length - 1)));
      const [ax, ay] = path[i], [bx, by] = path[i + 1];
      const k = f * (path.length - 1) - i;
      return { x: ax + (bx - ax) * k, y: ay + (by - ay) * k };
    };
    // Deer wander across the fairway.
    if (autumn && Math.random() < 0.45 && h.par > 3) {
      const p = pathPt(0.45 + Math.random() * 0.35);
      const down = Math.random() < 0.5;
      this.critters.push({ kind: 'deer', x: p.x, y: down ? 14 : h.h - 14, z: 0, vx: 0, vy: down ? 2.2 : -2.2, vz: 0, t: Math.random() * 3, state: 'walk', dir: Math.random() < 0.5 ? 1 : -1, timer: 2 + Math.random() * 3 });
    }
    // Geese by the water.
    const shore: Pt[] = [];
    for (let k = 0; k < 3000 && shore.length < 30; k++) {
      const x = Math.random() * T.w, y = Math.random() * T.h;
      const s = T.at(x, y);
      if ((s === S.ROUGH || s === S.FAIRWAY || s === S.FRINGE) && (T.at(x + 3, y) === S.WATER || T.at(x - 3, y) === S.WATER || T.at(x, y + 3) === S.WATER || T.at(x, y - 3) === S.WATER)) shore.push({ x, y });
    }
    if (shore.length && Math.random() < 0.8) {
      const c = shore[Math.floor(Math.random() * shore.length)];
      const n = 3 + Math.floor(Math.random() * 3);
      for (let i = 0; i < n; i++) {
        const x = c.x + (Math.random() - 0.5) * 8, y = c.y + (Math.random() - 0.5) * 5;
        if (T.at(x, y) === S.WATER) continue;
        this.critters.push({ kind: 'goose', x, y, z: 0, vx: 0, vy: 0, vz: 0, t: Math.random() * 5, state: 'idle', dir: Math.random() < 0.5 ? 1 : -1, timer: 0 });
      }
    }
    // Red fox trotting along the rough/tree-line edge.
    if (Math.random() < 0.4) {
      for (let k = 0; k < 60; k++) {
        const p = pathPt(0.3 + Math.random() * 0.45);
        const a = Math.random() * Math.PI * 2, r = 16 + Math.random() * 14;
        const x = clamp(p.x + Math.cos(a) * r, 14, T.w - 14), y = clamp(p.y + Math.sin(a) * r, 14, T.h - 14);
        if (T.at(x, y) === S.ROUGH && !T.treesNear(x, y).some((t) => Math.hypot(t.x - x, t.y - y) < t.r + 2)) {
          const dir = Math.random() < 0.5 ? 1 : -1;
          this.critters.push({ kind: 'fox', x, y, z: 0, vx: dir * 3.2, vy: 0, vz: 0, t: Math.random() * 4, state: 'walk', dir, timer: 2 + Math.random() * 3 });
          break;
        }
      }
    }
    // A groundhog in the rough near the landing area.
    if (autumn && Math.random() < 0.5) {
      for (let k = 0; k < 60; k++) {
        const p = pathPt(0.35 + Math.random() * 0.4);
        const a = Math.random() * Math.PI * 2, r = 18 + Math.random() * 10;
        const x = p.x + Math.cos(a) * r, y = p.y + Math.sin(a) * r;
        if (T.at(x, y) === S.ROUGH && !T.treesNear(x, y).some((t) => Math.hypot(t.x - x, t.y - y) < t.r + 2)) {
          this.critters.push({ kind: 'hog', x, y, z: 0, vx: 0, vy: 0, vz: 0, t: 0, state: 'hide', dir: 1, timer: 2 + Math.random() * 4 });
          break;
        }
      }
    }
  }

  private updateCritters(dt: number): void {
    if (!this.critters.length) return;
    for (const c of this.critters) {
      c.t += dt;
      if (c.kind === 'deer' || c.kind === 'fox') {
        if (c.state === 'walk') {
          c.timer -= dt;
          if (c.timer <= 0) { c.state = 'idle'; c.timer = 1.2 + Math.random() * 2.2; }
        } else if (c.state === 'idle') {
          c.timer -= dt;
          if (c.timer <= 0) { c.state = 'walk'; c.timer = 2 + Math.random() * 3; }
        }
        if (c.state !== 'idle') { c.x += c.vx * dt; c.y += c.vy * dt; }
      } else if (c.kind === 'goose') {
        if (c.state === 'flee') { c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt; c.vz += 2 * dt; }
      } else {
        c.timer -= dt;
        if (c.timer <= 0) {
          if (c.state === 'hide') { c.state = 'up'; c.timer = 2.5 + Math.random() * 2; }
          else { c.state = 'hide'; c.timer = 3 + Math.random() * 5; }
        }
      }
    }
    this.critters = this.critters.filter((c) => c.x > -20 && c.y > -20 && c.x < this.hole.w + 20 && c.y < this.hole.h + 20 && c.z < 80);
  }

  /** Ball vs. wildlife during flight/roll. */
  private critterCheck(e: StepEvent): void {
    const b = this.ball;
    const agl = Math.max(0, b.z - this.terrain.elevationAt(b.x, b.y));
    for (const c of this.critters) {
      const d = Math.hypot(b.x - c.x, b.y - c.y);
      if (c.kind === 'deer' && c.state !== 'flee' && agl < 3 && d < 2.2) {
        b.vx *= -0.3; b.vy *= -0.3; b.vz = Math.min(b.vz, 0);
        this.fleeFrom(c, b.x, b.y, 14);
        sfx.tree();
        this.toast('OH, DEER!', '#ffa300', 1.2, 2, 48);
      } else if (e === 'bounce' && this.ball.bounces === 1) {
        if (c.kind === 'goose' && c.state !== 'flee' && d < 16) { this.fleeFrom(c, b.x, b.y, 10); if (!this.toasts.some((t) => t.text === 'HONK!')) { sfx.honk(); this.toast('HONK!', '#fff1e8', 0.9, 1, 66); } }
        if (c.kind === 'deer' && c.state !== 'flee' && d < 14) this.fleeFrom(c, b.x, b.y, 12);
        if (c.kind === 'fox' && c.state !== 'flee' && d < 14) { this.fleeFrom(c, b.x, b.y, 16); if (Math.random() < 0.6) this.toast('FOX!', '#ffa300', 0.9, 1, 66); }
        if (c.kind === 'hog' && d < 12) { c.state = 'up'; c.timer = 0.8; if (Math.random() < 0.5) this.toast('GROUNDHOG!', '#c8a070', 0.9, 1, 66); }
      }
    }
  }

  private fleeFrom(c: Critter, x: number, y: number, speed: number): void {
    const a = Math.atan2(c.y - y, c.x - x) + (Math.random() - 0.5) * 0.6;
    c.vx = Math.cos(a) * speed; c.vy = Math.sin(a) * speed;
    c.dir = c.vx >= 0 ? 1 : -1;
    c.state = 'flee';
    if (c.kind === 'goose') c.vz = 6 + Math.random() * 3;
  }

  private renderOneCritter(c: Critter): void {
    const ctx = this.ctx;
    const s = this.cam.z >= 1.8 ? 2 : 1;
    const [sx, sy] = this.worldToScreen(c.x, c.y);
    const x = Math.round(sx), y = Math.round(sy - c.z * LIFT * this.cam.z), gy = Math.round(sy);
    const dir = c.vx !== 0 ? (c.vx > 0 ? 1 : -1) : c.dir;
    let name: string;
    if (c.kind === 'deer') {
      if (c.state === 'flee') name = `deer_run_${Math.floor(c.t * 10) % 2}`;
      else if (c.state === 'idle') name = `deer_graze_${Math.floor(c.t * 0.7) % 3 === 0 ? 1 : 0}`;
      else name = `deer_walk_${Math.floor(c.t * 6) % 4}`;
    } else if (c.kind === 'fox') {
      name = c.state === 'idle' ? 'fox_0' : `fox_${Math.floor(c.t * (c.state === 'flee' ? 12 : 6)) % 4}`;
    } else if (c.kind === 'goose') {
      const gw = has('goose_walk_0') ? `goose_walk_${Math.floor(c.t * 5) % 4}` : `goose_idle_${Math.floor(c.t * 0.7) % 4 === 0 ? 1 : 0}`;
      name = c.state === 'flee' ? `goose_fly_${Math.floor(c.t * 8) % 2}` : c.state === 'walk' ? gw : `goose_idle_${Math.floor(c.t * 0.7) % 4 === 0 ? 1 : 0}`;
    } else {
      name = c.state === 'up' ? (c.timer > 2.2 ? 'groundhog_1' : 'groundhog_2') : 'groundhog_0';
    }
    const [w, h] = frameSize(name);
    if (c.kind !== 'hog' && c.z < 1) { ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(x - Math.floor(w * s / 2) + s, gy, (w - 2) * s, s); }
    drawSpr(ctx, name, x - Math.floor((w * s) / 2), y - h * s + (c.kind === 'hog' ? 2 * s : s), dir < 0, s);
  }

  private renderTitle(): void {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(11,16,32,0.55)';
    ctx.fillRect(0, 0, W, H);
    if (has('logo_flow')) {
      const [lw, lh] = frameSize('logo_flow');
      drawSpr(ctx, 'logo_flow', Math.round(W / 2 - lw / 2), 1);
      drawText(ctx, 'HUDSON VALLEY TOUR - V2.0', W / 2, Math.max(46, lh + 2), '#29adff', 1, 'center');
    } else {
      drawText(ctx, 'HV CHAMPIONSHIP', W / 2, 4, '#ffec27', 2, 'center');
      const [lw] = frameSize('logo_golf');
      drawSpr(ctx, 'logo_golf', Math.round(W / 2 - lw / 2), 17);
      drawText(ctx, 'HUDSON VALLEY TOUR - V2.0', W / 2, 46, '#29adff', 1, 'center');
    }

    const g = this.golfer;
    this.panel(84, 54, 152, 66);
    drawText(ctx, '<', TITLE_BTN.prev.x + 8, 80, '#ffec27', 2);
    drawText(ctx, '>', TITLE_BTN.next.x + 8, 80, '#ffec27', 2);
    drawText(ctx, this.onNewCard ? 'NEW' : `${this.golferIdx + 1}/${this.roster.length}`, 232, 57, '#8b9bb4', 1, 'right');
    if (this.onNewCard) this.renderNewCard();
    else {
    ctx.fillStyle = '#263241';
    ctx.fillRect(90, 59, 34, 48);
    ctx.save(); ctx.beginPath(); ctx.rect(90, 59, 34, 48); ctx.clip();
    if (!drawGolferPortrait(ctx, g, 90, 59, 34, 48)) {
      this.grassStrip(90, 97, 34, 10);
      drawGolfer(ctx, g, 107, 105, Math.floor(this.t * 0.8) % 2 ? 'finish' : 'address', 3, true);
    }
    ctx.restore();
    drawText(ctx, g.name, 130, 59, '#fff1e8', 2);
    drawText(ctx, `AGE ${g.age} - ${g.town}`, 130, 71, '#c2c3c7');
    const stats: [string, number][] = [['POWER', g.power], ['CONTROL', g.control], ['TOUCH', g.touch], ['PUTTING', g.putting]];
    stats.forEach(([n, v], i) => {
      const yy = 79 + i * 7;
      drawText(ctx, n, 130, yy, '#c2c3c7');
      for (let k = 0; k < 10; k++) {
        ctx.fillStyle = k < v ? '#ffec27' : '#3b4a6b';
        ctx.fillRect(168 + k * 6, yy, 5, 5);
      }
    });
    const shape = (g.lefty ? 'LEFTY - ' : '') + (g.shape < 0 ? 'NATURAL DRAW' : g.shape > 0 ? 'NATURAL FADE' : 'STRAIGHT HITTER');
    drawText(ctx, shape, 130, 107, '#ff8a8a');
    if (g.custom) {
      drawText(ctx, 'YOUR GOLFER', 90, 113, '#9cf27a');
      this.button(TITLE_BTN.edit, 'EDIT', '#7e2553');
    } else drawText(ctx, g.blurb.slice(0, 36), 90, 113, '#fff1e8');
    }

    // course picker (arrows step; center opens all-21 course browser)
    const c = this.course;
    const par = c.holes.reduce((a, h) => a + h.par, 0);
    const yds = c.holes.reduce((a, h) => a + holeLength(h), 0);
    this.panel(74, 122, 172, 19);
    drawText(ctx, '<', 79, 128, '#ffec27');
    drawText(ctx, '>', 238, 128, '#ffec27');
    const crown = this.hasCrown(c.id);
    drawText(ctx, c.name, W / 2 + (crown ? 4 : 0), 125, '#fff1e8', 1, 'center');
    if (crown) this.drawCrown(Math.round(W / 2 - textWidth(c.name) / 2) - 5, 125);
    const top = localTop(c.id)[0];
    const info = top && Math.floor(this.t / 2.5) % 2 ? `BEST ${top.score} (${top.golfer}) - PAR ${par}` : `${c.holes.length} HOLES - PAR ${par} - ${yds} YARDS`;
    drawText(ctx, info, W / 2, 133, '#9cf27a', 1, 'center');
    this.button(TITLE_BTN.mode, this.pro ? 'PRO MODE' : 'EASY MODE', this.pro ? '#be1e2d' : '#008751');
    this.button(TITLE_BTN.turf, `TURF ${this.turf.toUpperCase()}`, this.turf === 'firm' ? '#ab5236' : this.turf === 'soft' ? '#29adff' : '#1d2b53');
    this.button(TITLE_BTN.season, `${this.season.toUpperCase()}`, this.season === 'spring' ? '#008751' : this.season === 'summer' ? '#29adff' : '#d27d2c');
    this.button(TITLE_BTN.help, 'HOW TO PLAY', '#1d2b53');
    this.button(TITLE_BTN.a11y, this.colorblind ? 'HI-CONT ON' : 'HI-CONT OFF', this.colorblind ? '#008751' : '#1d2b53');
    this.drawSoundButton(TITLE_BTN.sound);

    // Explicit primary CTA button
    const pulse = Math.floor(this.t * 2) % 2;
    this.button(TITLE_BTN.play, this.onNewCard ? 'CREATE GOLFER' : 'TEE OFF!', pulse ? '#00a65a' : '#008751', this.onNewCard ? 1 : 2);
    this.button(TITLE_BTN.scores, 'TOP SCORES', '#7e2553');
    this.button(TITLE_BTN.stats, 'MY STATS', '#1d2b53');
    this.button(TITLE_BTN.minis, 'MINI GAMES', '#008751');
    this.button(TITLE_BTN.daily, 'DAILY', Math.floor(this.t * 2) % 2 ? '#ab5236' : '#d27d2c');
  }
}

// ---------------------------------------------------------------- pixel helpers

function linePixels(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number): void {
  let ax = Math.round(x0), ay = Math.round(y0);
  const bx = Math.round(x1), by = Math.round(y1);
  const dx = Math.abs(bx - ax), dy = -Math.abs(by - ay);
  const sx = ax < bx ? 1 : -1, sy = ay < by ? 1 : -1;
  let err = dx + dy;
  for (let i = 0; i < 400; i++) {
    ctx.fillRect(ax, ay, 1, 1);
    if (ax === bx && ay === by) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; ax += sx; }
    if (e2 <= dx) { err += dx; ay += sy; }
  }
}

function ringPixels(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number): void {
  for (let a = 0; a < 24; a++) {
    const t = (a / 24) * Math.PI * 2;
    ctx.fillRect(Math.round(cx + Math.cos(t) * r), Math.round(cy + Math.sin(t) * r * 0.75), 1, 1);
  }
}

export { textWidth };
