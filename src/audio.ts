// Tiny chiptune-style sound effects using WebAudio (no audio files needed).

let ac: AudioContext | null = null;
let master: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;
/** 0 = music + sfx, 1 = sfx only, 2 = muted */
let mode = 0;
try { const m = Number(localStorage.getItem('hvgolf.sound')); if (m === 1 || m === 2) mode = m; } catch { /* storage unavailable */ }
const muted = () => mode === 2;

export function unlockAudio(): void {
  try {
    if (!ac) {
      const AC = window.AudioContext || (window as any).webkitAudioContext;
      ac = new AC();
      master = ac.createGain();
      master.gain.value = 0.5;
      master.connect(ac.destination);
      noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ac.state === 'suspended') ac.resume();
    startMusic();
  } catch {
    /* audio unavailable */
  }
}

function tone(freq: number, dur: number, type: OscillatorType = 'square', vol = 0.1, to?: number, delay = 0): void {
  if (!ac || !master || muted()) return;
  const t0 = ac.currentTime + delay;
  const o = ac.createOscillator();
  const g = ac.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t0 + dur);
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g); g.connect(master);
  o.start(t0); o.stop(t0 + dur + 0.02);
}

function noise(dur: number, vol: number, freq: number, delay = 0): void {
  if (!ac || !master || !noiseBuf || muted()) return;
  const t0 = ac.currentTime + delay;
  const src = ac.createBufferSource();
  src.buffer = noiseBuf;
  const f = ac.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = freq;
  const g = ac.createGain();
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(f); f.connect(g); g.connect(master);
  src.start(t0); src.stop(t0 + dur + 0.02);
}

export const sfx = {
  tick: () => tone(660, 0.05, 'square', 0.06),
  set: () => tone(990, 0.06, 'square', 0.07),
  select: () => tone(880, 0.04, 'square', 0.05),
  hit: () => { noise(0.06, 0.5, 3200); tone(190, 0.12, 'triangle', 0.25, 70); },
  putt: () => tone(520, 0.06, 'triangle', 0.2, 300),
  land: () => noise(0.05, 0.18, 700),
  tree: () => { noise(0.18, 0.4, 900); tone(130, 0.1, 'square', 0.05, 80); },
  splash: () => { noise(0.55, 0.5, 1400); tone(420, 0.3, 'sine', 0.08, 120); },
  cup: () => { tone(1046, 0.08, 'square', 0.08); tone(1568, 0.18, 'square', 0.08, undefined, 0.09); },
  lip: () => tone(320, 0.08, 'triangle', 0.15, 200),
  honk: () => { tone(330, 0.1, 'square', 0.06, 260); tone(300, 0.12, 'square', 0.06, 230, 0.13); },
  jingle: (good: boolean) => {
    const notes = good ? [523, 659, 784, 1046] : [392, 370, 330];
    notes.forEach((n, i) => tone(n, 0.15, 'square', 0.07, undefined, i * 0.12));
  },
  /** Cycles music+sfx -> sfx only -> muted. */
  cycleSound: (): number => {
    mode = (mode + 1) % 3;
    try { localStorage.setItem('hvgolf.sound', String(mode)); } catch { /* ignore */ }
    if (mode === 0) startMusic(); else stopMusic();
    return mode;
  },
  soundLabel: () => (mode === 0 ? 'MUSIC ON' : mode === 1 ? 'SFX ONLY' : 'MUTED'),
};

// ---------------------------------------------------------------- music
// A cheerful 8-bar chiptune loop: square-wave lead, triangle bass, soft hi-hat.
const BPM = 132;
const STEP = 60 / BPM / 2; // eighth notes
const LEAD = [
  76, 79, 84, 79, 81, 79, 76, 74, 72, 74, 76, 79, 76, 74, 72, 0,
  77, 81, 84, 81, 79, 76, 72, 76, 74, 76, 77, 74, 79, 0, 67, 0,
  76, 79, 84, 79, 81, 84, 86, 84, 83, 79, 76, 79, 81, 79, 77, 76,
  74, 77, 81, 77, 76, 79, 84, 79, 74, 0, 79, 77, 76, 74, 72, 0,
];
const BASS = [48, 43, 48, 43, 48, 43, 48, 43, 41, 48, 41, 48, 43, 50, 43, 47, 48, 43, 48, 43, 40, 47, 40, 47, 38, 45, 48, 43, 43, 47, 48, 0];
const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);
let musicTimer: number | null = null;
let nextTime = 0;
let stepIdx = 0;

function startMusic(): void {
  if (!ac || mode !== 0 || musicTimer !== null) return;
  nextTime = ac.currentTime + 0.1;
  stepIdx = 0;
  musicTimer = window.setInterval(() => {
    if (!ac || mode !== 0) return;
    while (nextTime < ac.currentTime + 0.15) {
      const i = stepIdx % LEAD.length;
      const d = nextTime - ac.currentTime;
      if (LEAD[i]) tone(midi(LEAD[i]), STEP * 0.9, 'square', 0.028, undefined, d);
      if (i % 2 === 0) {
        const b = BASS[(i / 2) % BASS.length];
        if (b) tone(midi(b), STEP * 1.8, 'triangle', 0.07, undefined, d);
      } else noise(0.03, 0.035, 7000, d);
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
  if (paused) ac.suspend(); else ac.resume();
}
