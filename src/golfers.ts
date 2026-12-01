// The HV Tour field. All golfers are fictional adults (25+) from around the Hudson Valley.

export type HairStyle = 'short' | 'buzz' | 'long' | 'bald' | 'bun' | 'ponytail' | 'afro';
export type Facial = 'none' | 'mustache' | 'beard' | 'goatee';
export type Build = 'slim' | 'avg' | 'stocky';

export interface Golfer {
  name: string;
  age: number;
  town: string;
  blurb: string;   // <= 36 chars
  quip: string;    // said after a birdie or better
  power: number;   // distance
  control: number; // meter speed + sweet spot size
  touch: number;   // spin + escaping bad lies
  putting: number; // putt meter speed
  shape: -1 | 0 | 1; // natural draw (-1), straight, fade (+1)
  custom?: boolean;  // made in the golfer creator
  lefty?: boolean;   // left-handed: mirrored stance, curves flip
  talk?: number;     // chance (0-1) of a comment after a notable shot
  lines?: { good: string[]; bad: string[] };
  look: {
    portrait?: number;
    skin: string;
    hair: string;
    hairStyle: HairStyle;
    facial: Facial;
    hat?: { style: 'cap' | 'visor'; color: string };
    shirt: string;
    collar?: string;
    pants: string;
    plaid?: boolean;
    build: Build;
  };
}

export const GOLFERS: Golfer[] = [
  {
    name: 'MIKE', age: 29, town: 'BEACON', blurb: 'CONTRACTOR. BIG HITTER, WILD.', quip: 'GRIP IT AND RIP IT!',
    power: 9, control: 4, touch: 5, putting: 5, shape: -1,
    lines: { good: ["THAT'S HOW WE DO IT IN BEACON.", "BUILT THAT ONE TO CODE."], bad: ["NEED A BIGGER HAMMER.", "THAT'S A CHANGE ORDER."] },
    look: { skin: '#7a4a2e', hair: '#1a1210', hairStyle: 'short', facial: 'none', hat: { style: 'cap', color: '#1d2b53' }, shirt: '#e4383c', pants: '#2b2d42', build: 'avg' },
  },
  {
    name: 'BILL', age: 72, town: 'FISHKILL', blurb: 'RETIRED IBM ENGINEER. DEADLY PUTTER.', quip: 'PHYSICS, MY FRIEND.',
    power: 4, control: 8, touch: 7, putting: 9, shape: 0,
    lines: { good: ["CALCULATED.", "TEXTBOOK TRAJECTORY."], bad: ["BAD DATA.", "SHOULD HAVE RUN THE NUMBERS."] },
    look: { skin: '#f0c8a0', hair: '#e8e8e8', hairStyle: 'bald', facial: 'mustache', shirt: '#3a7bd5', collar: '#ffffff', pants: '#c8b48a', build: 'slim' },
  },
  {
    name: 'DEB', age: 34, town: 'NEWBURGH', blurb: 'LINE COOK. LOVES A BIG FADE.', quip: 'ORDER UP!',
    power: 7, control: 6, touch: 6, putting: 5, shape: 1,
    lines: { good: ["COOKED TO PERFECTION.", "ORDER UP, PIN HIGH!"], bad: ["86 THAT SHOT.", "BURNT IT."] },
    look: { skin: '#c68c5a', hair: '#2a1a12', hairStyle: 'ponytail', facial: 'none', hat: { style: 'visor', color: '#ffffff' }, shirt: '#f2c230', pants: '#3b3b58', build: 'slim' },
  },
  {
    name: 'PAM', age: 58, town: 'HIGHLAND', blurb: 'ORCHARD OWNER. STRAIGHT AS AN ARROW.', quip: 'APPLE OF MY EYE.',
    power: 5, control: 9, touch: 6, putting: 7, shape: 0,
    lines: { good: ["PICKED THAT ONE CLEAN.", "RIPE AND READY."], bad: ["BAD APPLE.", "FELL FAR FROM THE TREE."] },
    look: { skin: '#e2b48a', hair: '#9a9aa2', hairStyle: 'bun', facial: 'none', shirt: '#3aa655', collar: '#e8f8e0', pants: '#f0ece0', build: 'avg' },
  },
  {
    name: 'PETE', age: 45, town: 'KINGSTON', blurb: 'FIREFIGHTER. ALL GRIT.', quip: 'PUT THAT FIRE OUT!',
    power: 8, control: 5, touch: 5, putting: 6, shape: 1,
    lines: { good: ["SMOKIN'!", "ON THE SCENE!"], bad: ["CALL IT IN.", "THAT'S A FIVE-ALARMER."] },
    look: { skin: '#f2c6a8', hair: '#b5532a', hairStyle: 'short', facial: 'beard', hat: { style: 'cap', color: '#c8102e' }, shirt: '#23395d', pants: '#5f574f', build: 'stocky' },
  },
  {
    name: 'JOHN', age: 27, town: 'NEW PALTZ', blurb: 'GRAD STUDENT. SPIN WIZARD.', quip: 'SCIENCE!',
    power: 5, control: 6, touch: 9, putting: 6, shape: 0,
    lines: { good: ["PEER REVIEWED.", "HYPOTHESIS CONFIRMED."], bad: ["OUTLIER.", "BACK TO THE LAB."] },
    look: { skin: '#a8714a', hair: '#1a1210', hairStyle: 'short', facial: 'none', shirt: '#8e5bd6', pants: '#2b2d42', build: 'slim' },
  },
  {
    name: 'RAY', age: 61, town: 'PEEKSKILL', blurb: 'BUS DRIVER. NEVER STOPS TALKING.', quip: 'NEXT STOP: BIRDIE!',
    power: 6, control: 6, touch: 6, putting: 6, shape: -1,
    talk: 0.9,
    lines: { good: ["ALL ABOARD!", "RIGHT ON SCHEDULE.", "THAT'S MY STOP!", "SMOOTH RIDE, FOLKS."], bad: ["DETOUR!", "RUNNING LATE.", "WATCH THE GAP.", "MIND THE POTHOLE."] },
    look: { skin: '#5a3a24', hair: '#b8b8b8', hairStyle: 'buzz', facial: 'mustache', shirt: '#f07f2a', pants: '#3b3b58', build: 'stocky' },
  },
  {
    name: 'STEVE', age: 39, town: 'RHINEBECK', blurb: 'YOGA TEACHER. CALM HANDS.', quip: 'BREATHE... AND IN.',
    power: 4, control: 8, touch: 8, putting: 7, shape: 0,
    lines: { good: ["NAMASTE.", "PURE FLOW."], bad: ["LET IT GO.", "BREATHE IN. BREATHE OUT."] },
    look: { skin: '#f1d0b0', hair: '#8a5a2a', hairStyle: 'long', facial: 'goatee', shirt: '#2bb3a6', pants: '#f0ece0', build: 'slim' },
  },
  {
    name: 'TONY', age: 52, town: 'WAPPINGERS FALLS', blurb: 'MECHANIC. HITS IT A MILE.', quip: "THAT'S A TUNE-UP.",
    power: 9, control: 4, touch: 6, putting: 4, shape: -1,
    lines: { good: ["PURRS LIKE A V8.", "FULL THROTTLE!"], bad: ["CHECK ENGINE LIGHT.", "NEEDS A TUNE-UP."] },
    look: { skin: '#b07a4f', hair: '#1a1210', hairStyle: 'short', facial: 'mustache', hat: { style: 'cap', color: '#2a2a2a' }, shirt: '#4f8f3a', pants: '#5a4a3a', build: 'stocky' },
  },
  {
    name: 'DAVE', age: 31, town: 'POUGHKEEPSIE', blurb: 'ER NURSE. STEADY UNDER PRESSURE.', quip: 'VITALS LOOK GOOD.',
    power: 6, control: 7, touch: 5, putting: 8, shape: 1,
    lines: { good: ["VITALS STABLE.", "TEXTBOOK CARE."], bad: ["GET ME A DOCTOR.", "THAT ONE HURT."] },
    look: { skin: '#6b4228', hair: '#120c0a', hairStyle: 'buzz', facial: 'beard', shirt: '#5fb8d6', pants: '#2b2d42', build: 'avg' },
  },
  {
    name: 'FRANK', age: 66, town: 'HYDE PARK', blurb: 'RETIRED HISTORY TEACHER.', quip: 'FDR WOULD BE PROUD.',
    power: 3, control: 9, touch: 8, putting: 8, shape: 0,
    lines: { good: ["HISTORIC!", "ONE FOR THE BOOKS."], bad: ["A DARK CHAPTER.", "HISTORY REPEATS."] },
    look: { skin: '#f3d6c2', hair: '#f2f2f2', hairStyle: 'short', facial: 'none', hat: { style: 'cap', color: '#7a2e2e' }, shirt: '#a8c4e6', collar: '#ffffff', pants: '#c8b48a', build: 'slim' },
  },
  {
    name: 'JIM', age: 44, town: 'COLD SPRING', blurb: 'ARCHITECT. PLANS EVERY SHOT.', quip: 'RIGHT ON THE PLANS.',
    power: 6, control: 8, touch: 7, putting: 6, shape: 1,
    lines: { good: ["RIGHT ON THE BLUEPRINT.", "LOAD BEARING."], bad: ["BACK TO THE DRAWING BOARD.", "NOT UP TO CODE."] },
    look: { skin: '#3e2618', hair: '#0e0a08', hairStyle: 'short', facial: 'none', hat: { style: 'visor', color: '#f4f1e8' }, shirt: '#1d2b53', pants: '#c2c3c7', build: 'avg' },
  },
  {
    name: 'TOM', age: 48, town: 'LAGRANGE', blurb: 'HVAC GUY. NEVER MISSES A FAIRWAY.', quip: 'KEEPING IT COOL.',
    power: 6, control: 8, touch: 5, putting: 6, shape: 0,
    lines: { good: ["SMOOTH AIRFLOW.", "NICE AND COOL."], bad: ["FURNACE IS OUT.", "DUCT TAPE TIME."] },
    look: { skin: '#f0c2a0', hair: '#6a4422', hairStyle: 'short', facial: 'none', hat: { style: 'cap', color: '#8b9bb4' }, shirt: '#ffffff', collar: '#1d2b53', pants: '#2b2d42', build: 'avg' },
  },
  {
    name: 'GARY', age: 57, town: 'SAUGERTIES', blurb: 'DENTIST. ALWAYS IN PLAID PANTS.', quip: 'OPEN WIDE, CUP!',
    power: 5, control: 6, touch: 7, putting: 8, shape: 1,
    lines: { good: ["NOTHING BUT FLOSS.", "PAINLESS."], bad: ["NEEDS A ROOT CANAL.", "OUCH. NO NOVOCAINE."] },
    look: { skin: '#e8b896', hair: '#6a4a2a', hairStyle: 'bald', facial: 'mustache', shirt: '#fff1e8', collar: '#b22234', pants: '#b22234', plaid: true, build: 'avg' },
  },
  {
    name: 'RICK', age: 36, town: 'RED HOOK', blurb: 'BARTENDER. SWINGS FOR THE FENCES.', quip: "THIS ROUND'S ON ME!",
    power: 9, control: 3, touch: 5, putting: 5, shape: -1,
    lefty: true,
    lines: { good: ["THAT'S A DOUBLE!", "SHAKEN, NOT STIRRED."], bad: ["LAST CALL.", "CUT ME OFF."] },
    look: { skin: '#d9a066', hair: '#120c0a', hairStyle: 'short', facial: 'goatee', shirt: '#2a2a2a', pants: '#8b9bb4', build: 'slim' },
  },
  {
    name: 'DOUG', age: 63, town: 'MILLBROOK', blurb: 'RETIRED COP. SHORT GAME KING.', quip: "YOU'RE UNDER ARREST!",
    power: 4, control: 7, touch: 9, putting: 7, shape: 0,
    lines: { good: ["CASE CLOSED.", "BOOK 'EM."], bad: ["THAT'S A CITATION.", "RESISTING ARREST."] },
    look: { skin: '#c99a72', hair: '#a0a0a0', hairStyle: 'short', facial: 'mustache', hat: { style: 'cap', color: '#1d2b53' }, shirt: '#f4f4f4', collar: '#1d2b53', pants: '#2b2d42', build: 'stocky' },
  },
];

export function golferMods(g: Golfer, pro = false) {
  const p = pro ? 1.12 : 1;
  return {
    powerMult: 0.88 + g.power * 0.024,
    sweet: (0.03 + g.control * 0.005) / (pro ? 1.25 : 1), // half-width of perfect zone (meter units)
    meterSpeed: (1.3 - g.control * 0.04) * p,              // sweeps per second
    errScale: 1.35 - g.control * 0.065,
    lieHelp: g.touch * 0.035,                               // reduces rough/sand penalties
    spinMult: 0.7 + g.touch * 0.06,
    puttSpeed: (1.15 - g.putting * 0.045) * p,
    shapeCurve: g.shape * 0.9,
  };
}

export const GENERIC_LINES = {
  good: ['LOOK AT THAT!', 'STRIPED IT!', 'GET IN THERE!', 'OH, THAT FELT GOOD.'],
  bad: ['OH NO.', 'FORE!!', "WHERE'D THAT GO?", 'I MEANT TO DO THAT.'],
};

/** Overall skill 0..1, used to simulate CPU scores. */
export function skillOf(g: Golfer): number {
  return (g.power * 0.9 + g.control * 1.1 + g.touch + g.putting) / 40;
}
