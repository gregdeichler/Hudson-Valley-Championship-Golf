// Chiptune sound effects, dynamic multi-track music, and ambient audio via WebAudio (no audio files needed).

export type HitKind = 'wood' | 'iron' | 'chip' | 'sand' | 'rough';
export type MusicTheme = 'title' | 'course' | 'card';
export type FanfareKind = 'ace' | 'eagle' | 'birdie' | 'par' | 'bogey' | 'win';

let ac: AudioContext | null = null;
let master: GainNode | null = null;
let sfxBus: GainNode | null = null;
let bgmBus: GainNode | null = null;
let ambBus: GainNode | null = null;
let windNode: AudioBufferSourceNode | null = null;
let windFilter: BiquadFilterNode | null = null;
let noiseBuf: AudioBuffer | null = null;

/** 0 = music + sfx, 1 = sfx + ambience only, 2 = muted */
let mode = 0;
try { const m = Number(localStorage.getItem('hvgolf.sound')); if (m === 1 || m === 2) mode = m; } catch { /* storage unavailable */ }
const muted = () => mode === 2;

let theme: MusicTheme = 'title';
let ducked = false;
let windMph = 0;
let birdTimer: number | null = null;

export function unlockAudio(): void {
  try {
    if (!ac) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      ac = new AC();
      master = ac.createGain();
      master.gain.value = 0.52;
      master.connect(ac.destination);

      sfxBus = ac.createGain();
      sfxBus.gain.value = 1.0;
      sfxBus.connect(master);

      bgmBus = ac.createGain();
      bgmBus.gain.value = ducked ? 0.36 : 1.0;
      bgmBus.connect(master);

      ambBus = ac.createGain();
      ambBus.gain.value = 0;
      ambBus.connect(master);

      noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

      startAmbience();
    }
    if (ac.state === 'suspended') void ac.resume();
    updateAmbienceGain();
    if (mode === 0) startMusic();
  } catch {
    /* audio unavailable */
  }
}

function tone(
  freq: number,
  dur: number,
  type: OscillatorType = 'square',
  vol = 0.1,
  to?: number,
  delay = 0,
  bus: GainNode | null = sfxBus,
): void {
  if (!ac || !bus || muted()) return;
  const t0 = ac.currentTime + Math.max(0, delay);
  const o = ac.createOscillator();
  const g = ac.createGain();
  o.type = type;
  o.frequency.setValueAtTime(Math.max(20, freq), t0);
  if (to) o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t0 + dur);
  g.gain.setValueAtTime(Math.max(0.0001, vol), t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g); g.connect(bus);
  o.start(t0); o.stop(t0 + dur + 0.025);
}

function noise(
  dur: number,
  vol: number,
  freq: number,
  delay = 0,
  filterType: BiquadFilterType = 'lowpass',
  q = 1,
  bus: GainNode | null = sfxBus,
): void {
  if (!ac || !bus || !noiseBuf || muted()) return;
  const t0 = ac.currentTime + Math.max(0, delay);
  const src = ac.createBufferSource();
  src.buffer = noiseBuf;
  const f = ac.createBiquadFilter();
  f.type = filterType;
  f.frequency.value = freq;
  f.Q.value = q;
  const g = ac.createGain();
  g.gain.setValueAtTime(Math.max(0.0001, vol), t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(f); f.connect(g); g.connect(bus);
  src.start(t0, Math.random() * 0.8);
  src.stop(t0 + dur + 0.03);
}

function startAmbience(): void {
  if (!ac || !ambBus || !noiseBuf || windNode) return;
  const src = ac.createBufferSource();
  src.buffer = noiseBuf;
  src.loop = true;
  const flt = ac.createBiquadFilter();
  flt.type = 'bandpass';
  flt.frequency.value = 340;
  flt.Q.value = 1.4;
  src.connect(flt);
  flt.connect(ambBus);
  src.start();
  windNode = src;
  windFilter = flt;

  // Occasional soft bird chirp when playing in SFX-only ambience mode.
  birdTimer = window.setInterval(() => {
    if (!ac || mode !== 1 || ac.state !== 'running') return;
    if (Math.random() > 0.38) return;
    const base = 2200 + Math.random() * 900;
    tone(base, 0.06, 'sine', 0.028, base * 1.28, 0, sfxBus);
    tone(base * 1.18, 0.08, 'sine', 0.024, base * 0.92, 0.08, sfxBus);
  }, 4500);
}

function updateAmbienceGain(): void {
  if (!ac || !ambBus || !windFilter) return;
  const target = mode === 1 ? Math.min(0.075, 0.012 + windMph * 0.0045) : 0;
  ambBus.gain.setTargetAtTime(target, ac.currentTime, 0.25);
  windFilter.frequency.setTargetAtTime(280 + windMph * 26, ac.currentTime, 0.3);
}

export const sfx = {
  tick: () => tone(660, 0.05, 'square', 0.06),
  set: () => { tone(988, 0.05, 'square', 0.065); tone(1318, 0.06, 'triangle', 0.05, undefined, 0.035); },
  select: () => tone(880, 0.04, 'square', 0.05),
  cancel: () => { tone(520, 0.05, 'triangle', 0.07, 320); },
  meterTick: (pos: number) => tone(440 + pos * 460, 0.028, 'triangle', 0.04),
  powerToggle: (on: boolean) => {
    if (on) {
      tone(523, 0.06, 'square', 0.06);
      tone(784, 0.06, 'square', 0.06, undefined, 0.045);
      tone(1046, 0.11, 'triangle', 0.08, undefined, 0.09);
    } else {
      tone(587, 0.05, 'triangle', 0.06, 392);
    }
  },
  hit: () => sfx.swingHit('iron', false, false),
  swingHit: (kind: HitKind, pure: boolean, powerShot = false) => {
    if (kind === 'wood') {
      // Crisp titanium driver ping + punchy thump
      noise(0.05, 0.42, 4200);
      tone(1420, 0.14, 'triangle', 0.14, 1180);
      tone(2840, 0.09, 'sine', 0.07, 2500);
      tone(175, 0.13, 'triangle', 0.26, 58);
    } else if (kind === 'sand') {
      // Bunker blast: wide sandy whoosh + soft thud
      noise(0.24, 0.52, 1300, 0, 'bandpass', 0.7);
      noise(0.16, 0.22, 3200, 0.03, 'highpass', 0.8);
      tone(130, 0.12, 'triangle', 0.16, 62);
    } else if (kind === 'rough') {
      // Muffled grassy hack
      noise(0.11, 0.36, 950);
      tone(155, 0.11, 'triangle', 0.2, 68);
    } else if (kind === 'chip') {
      // Crisp wedge click
      noise(0.035, 0.25, 3600);
      tone(340, 0.07, 'triangle', 0.16, 165);
    } else {
      // Iron turf thwack
      noise(0.065, 0.45, 2600, 0, 'bandpass', 0.9);
      tone(220, 0.11, 'triangle', 0.23, 82);
    }
    if (powerShot) {
      tone(110, 0.18, 'sine', 0.24, 46);
      noise(0.09, 0.25, 1800, 0.02);
    }
    if (pure) {
      // Classic arcade PURE! sparkle chime
      [1046, 1318, 1568, 2093].forEach((n, i) => tone(n, 0.11, 'triangle', 0.085, undefined, 0.02 + i * 0.028));
    }
  },
  putt: () => { tone(540, 0.055, 'triangle', 0.18, 310); noise(0.02, 0.08, 2200); },
  land: (sand = false) => {
    if (sand) { noise(0.14, 0.26, 900, 0, 'bandpass', 0.8); tone(100, 0.07, 'sine', 0.09, 55); }
    else noise(0.05, 0.18, 760);
  },
  tree: () => { noise(0.18, 0.42, 920); tone(135, 0.11, 'square', 0.065, 78); },
  splash: () => {
    noise(0.55, 0.5, 1450);
    tone(440, 0.3, 'sine', 0.09, 115);
    sfx.crowdAww();
  },
  cup: () => {
    tone(1046, 0.07, 'square', 0.08);
    tone(1318, 0.07, 'triangle', 0.07, undefined, 0.055);
    tone(1568, 0.18, 'square', 0.085, undefined, 0.1);
  },
  lip: () => {
    tone(330, 0.09, 'triangle', 0.16, 195);
    sfx.crowdAww();
  },
  honk: () => { tone(330, 0.1, 'square', 0.06, 260); tone(300, 0.12, 'square', 0.06, 230, 0.13); },
  crowdCheer: (big = false) => {
    const bursts = big ? 5 : 3;
    for (let i = 0; i < bursts; i++) {
      noise(0.32 + i * 0.06, big ? 0.14 : 0.09, 1300 + i * 240, i * 0.08, 'bandpass', 1.1);
    }
    if (big) {
      [523, 659, 784, 1046].forEach((n, i) => tone(n, 0.24, 'triangle', 0.05, undefined, 0.05 + i * 0.04));
    }
  },
  crowdAww: () => {
    noise(0.35, 0.09, 700, 0.08, 'bandpass', 2.2);
    tone(392, 0.28, 'triangle', 0.045, 277, 0.08);
  },
  fanfare: (kind: FanfareKind) => {
    if (kind === 'ace') {
      const notes = [523, 659, 784, 1046, 1318, 1568, 2093];
      notes.forEach((n, i) => tone(n, i === notes.length - 1 ? 0.4 : 0.11, 'square', 0.075, undefined, i * 0.075));
      sfx.crowdCheer(true);
    } else if (kind === 'eagle' || kind === 'win') {
      const notes = [523, 659, 784, 1046, 988, 1046, 1318];
      notes.forEach((n, i) => tone(n, i === notes.length - 1 ? 0.36 : 0.12, 'square', 0.075, undefined, i * 0.09));
      sfx.crowdCheer(true);
    } else if (kind === 'birdie') {
      [523, 659, 784, 1046].forEach((n, i) => tone(n, 0.16, 'square', 0.07, undefined, i * 0.1));
      sfx.crowdCheer(false);
    } else if (kind === 'par') {
      [523, 659, 784].forEach((n, i) => tone(n, 0.14, 'triangle', 0.07, undefined, i * 0.095));
    } else {
      [392, 370, 330].forEach((n, i) => tone(n, 0.16, 'square', 0.06, undefined, i * 0.12));
    }
  },
  jingle: (good: boolean) => sfx.fanfare(good ? 'birdie' : 'bogey'),
  setMusicTheme: (t: MusicTheme) => {
    if (theme === t) return;
    theme = t;
    stepIdx = 0;
  },
  setMusicDuck: (d: boolean) => {
    ducked = d;
    if (ac && bgmBus) bgmBus.gain.setTargetAtTime(d ? 0.34 : 1.0, ac.currentTime, 0.12);
  },
  setWind: (mph: number) => {
    windMph = mph;
    updateAmbienceGain();
  },
  /** Cycles music+sfx -> sfx+ambience -> muted. */
  cycleSound: (): number => {
    mode = (mode + 1) % 3;
    try { localStorage.setItem('hvgolf.sound', String(mode)); } catch { /* ignore */ }
    if (mode === 0) startMusic(); else stopMusic();
    updateAmbienceGain();
    return mode;
  },
  soundMode: () => mode,
  soundLabel: () => (mode === 0 ? 'MUSIC' : mode === 1 ? 'SFX' : 'MUTED'),
};

// ---------------------------------------------------------------- dynamic chiptune music
const BPM = 132;
const STEP = 60 / BPM / 2; // eighth notes
const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

// Course theme: 16-bar A + B loop (keeps original cheerful A section, adds breezy B bridge)
const COURSE_LEAD = [
  // A section (8 bars)
  76, 79, 84, 79, 81, 79, 76, 74, 72, 74, 76, 79, 76, 74, 72, 0,
  77, 81, 84, 81, 79, 76, 72, 76, 74, 76, 77, 74, 79, 0, 67, 0,
  76, 79, 84, 79, 81, 84, 86, 84, 83, 79, 76, 79, 81, 79, 77, 76,
  74, 77, 81, 77, 76, 79, 84, 79, 74, 0, 79, 77, 76, 74, 72, 0,
  // B section (8 bars - bright Hudson Valley breeze)
  81, 0, 81, 84, 83, 79, 76, 0, 77, 0, 77, 81, 79, 76, 72, 0,
  74, 76, 77, 81, 79, 76, 72, 74, 76, 79, 81, 79, 74, 0, 0, 0,
  81, 84, 86, 84, 83, 79, 76, 79, 77, 81, 84, 81, 79, 76, 72, 0,
  74, 77, 81, 79, 76, 74, 72, 74, 76, 0, 79, 0, 72, 0, 0, 0,
];
const COURSE_BASS = [
  48, 43, 48, 43, 48, 43, 48, 43, 41, 48, 41, 48, 43, 50, 43, 47,
  48, 43, 48, 43, 40, 47, 40, 47, 38, 45, 48, 43, 43, 47, 48, 0,
  45, 52, 43, 50, 41, 48, 48, 43, 38, 45, 48, 43, 43, 50, 43, 47,
  45, 52, 43, 50, 41, 48, 48, 43, 38, 45, 43, 47, 48, 43, 48, 0,
];

// Title theme: punchy 8-bar arcade golf opener
const TITLE_LEAD = [
  72, 0, 76, 79, 84, 0, 79, 0, 81, 79, 76, 74, 76, 0, 72, 0,
  74, 0, 77, 81, 86, 0, 81, 0, 79, 77, 76, 74, 79, 0, 0, 0,
  84, 0, 83, 81, 79, 76, 72, 76, 77, 81, 84, 81, 79, 0, 76, 0,
  74, 76, 77, 79, 81, 79, 76, 74, 72, 0, 79, 0, 84, 0, 0, 0,
];
const TITLE_BASS = [
  48, 55, 48, 55, 45, 52, 48, 55, 41, 48, 41, 48, 43, 50, 43, 47,
  48, 55, 40, 47, 41, 48, 48, 55, 38, 45, 43, 50, 48, 43, 48, 0,
];

// Card/Victory theme: warm arpeggiated celebration
const CARD_LEAD = [
  72, 76, 79, 84, 79, 76, 72, 0, 74, 77, 81, 86, 81, 77, 74, 0,
  76, 79, 83, 88, 83, 79, 76, 0, 79, 83, 86, 91, 86, 83, 79, 0,
];
const CARD_BASS = [48, 48, 43, 43, 41, 41, 43, 43, 40, 40, 45, 45, 43, 43, 48, 0];

let musicTimer: number | null = null;
let nextTime = 0;
let stepIdx = 0;

function startMusic(): void {
  if (!ac || mode !== 0 || musicTimer !== null) return;
  nextTime = ac.currentTime + 0.1;
  musicTimer = window.setInterval(() => {
    if (!ac || mode !== 0 || !bgmBus) return;
    while (nextTime < ac.currentTime + 0.15) {
      const lead = theme === 'title' ? TITLE_LEAD : theme === 'card' ? CARD_LEAD : COURSE_LEAD;
      const bass = theme === 'title' ? TITLE_BASS : theme === 'card' ? CARD_BASS : COURSE_BASS;
      const i = stepIdx % lead.length;
      const d = nextTime - ac.currentTime;
      const n = lead[i];
      if (n) {
        tone(midi(n), STEP * 0.9, theme === 'card' ? 'triangle' : 'square', theme === 'card' ? 0.045 : 0.025, undefined, d, bgmBus);
        // Subtle fifth harmony accent on strong beats in title/card themes
        if (theme !== 'course' && i % 4 === 0) {
          tone(midi(n - 5), STEP * 0.85, 'triangle', 0.018, undefined, d, bgmBus);
        }
      }
      if (i % 2 === 0) {
        const b = bass[(i / 2) % bass.length];
        if (b) tone(midi(b), STEP * 1.75, 'triangle', 0.065, undefined, d, bgmBus);
      } else {
        noise(0.026, 0.028, 7200, d, 'highpass', 1, bgmBus);
      }
      nextTime += STEP;
      stepIdx++;
    }
  }, 25);
}

function stopMusic(): void {
  if (musicTimer !== null) { window.clearInterval(musicTimer); musicTimer = null; }
}

export function pauseAudio(paused: boolean): void {
  if (!ac) return;
  if (paused) void ac.suspend(); else void ac.resume();
}

export function disposeAudio(): void {
  stopMusic();
  if (birdTimer !== null) { window.clearInterval(birdTimer); birdTimer = null; }
}
