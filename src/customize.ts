// Create-your-own golfer: options, defaults, storage and the name-entry popup.
import { Golfer, HairStyle, Facial, Build } from './golfers';
import { fontSafe } from './scores';

export const SKINS = ['#f6d7c3', '#f0c8a0', '#e2b48a', '#d9a066', '#c68c5a', '#b07a4f', '#8d5a3a', '#6b4228', '#5a3a24', '#3e2618'];
export const HAIR_COLORS = ['#1a1210', '#3a2618', '#6a4422', '#8a5a2a', '#b5532a', '#d8b060', '#9a9aa2', '#f2f2f2'];
export const CLOTH = ['#e4383c', '#c8102e', '#f07f2a', '#f2c230', '#3aa655', '#2bb3a6', '#5fb8d6', '#3a7bd5', '#1d2b53', '#8e5bd6', '#e85d9a', '#f4f4f4', '#2a2a2a', '#8b9bb4', '#c8b48a', '#5a4a3a'];
export const HAIR_STYLES: HairStyle[] = ['short', 'buzz', 'long', 'bald', 'bun', 'ponytail', 'afro'];
export const FACIALS: Facial[] = ['none', 'mustache', 'beard', 'goatee'];
export const BUILDS: Build[] = ['slim', 'avg', 'stocky'];
export const HATS = ['none', 'cap', 'visor'] as const;
export const TOWNS = [
  'BEACON', 'POUGHKEEPSIE', 'KINGSTON', 'NEWBURGH', 'NEW PALTZ', 'RHINEBECK', 'HYDE PARK', 'FISHKILL',
  'WAPPINGERS FALLS', 'HIGHLAND', 'PEEKSKILL', 'COLD SPRING', 'SAUGERTIES', 'RED HOOK', 'MILLBROOK', 'LAGRANGE',
  'PLEASANT VALLEY', 'HOPEWELL JCT', 'CARMEL', 'GARRISON', 'STAATSBURG', 'MIDDLETOWN', 'WARWICK', 'WOODSTOCK',
  'CATSKILL', 'HUDSON', 'MARLBORO', 'MILTON', 'ESOPUS', 'PAWLING',
];
export const QUIPS = [
  'GET IN THE HOLE!', "LET'S GO!", 'TOO EASY.', 'BIRDIE TIME!', 'HUDSON VALLEY PRIDE!', "WHO'S YOUR CADDIE?",
  'DRINKS ARE ON ME!', 'TOLD YOU SO.', 'THAT ONE FELT GOOD.', 'PURE.',
];
export const STAT_BUDGET = 26;
export const STAT_MIN = 2;
export const STAT_MAX = 10;
export const MAX_CUSTOM = 6;

export const CUSTOM_PORTRAITS = [
  { label: 'CAP ACE', fem: false, skin: '#b07a4f', hair: '#1a1210', hatColor: '#1d2b53', shirt: '#f4f4f4', pants: '#c8b48a' },
  { label: 'PONYTAIL', fem: true, skin: '#f0c8a0', hair: '#d8b060', hatColor: '#f4f4f4', shirt: '#2bb3a6', pants: '#f4f4f4' },
  { label: 'BEARDED', fem: false, skin: '#f6d7c3', hair: '#6a4422', hatColor: '#3aa655', shirt: '#f2c230', pants: '#5a4a3a' },
  { label: 'AFRO PUFFS', fem: true, skin: '#5a3a24', hair: '#1a1210', hatColor: '#c8102e', shirt: '#f4f4f4', pants: '#1d2b53' },
  { label: 'SILVER CAP', fem: false, skin: '#f6d7c3', hair: '#f2f2f2', hatColor: '#1d2b53', shirt: '#3a7bd5', pants: '#c8b48a' },
  { label: 'COPPER BUN', fem: true, skin: '#f6d7c3', hair: '#b5532a', hatColor: '#3aa655', shirt: '#3aa655', pants: '#f4f4f4' },
  { label: 'COOL SHADE', fem: false, skin: '#8d5a3a', hair: '#1a1210', hatColor: '#e4383c', shirt: '#2a2a2a', pants: '#8b9bb4' },
  { label: 'NAVY VISOR', fem: true, skin: '#f0c8a0', hair: '#1a1210', hatColor: '#1d2b53', shirt: '#e85d9a', pants: '#1d2b53' },
  { label: 'BUCKET HAT', fem: false, skin: '#d9a066', hair: '#3a2618', hatColor: '#c8b48a', shirt: '#5fb8d6', pants: '#5a4a3a' },
  { label: 'SILVER CURL', fem: true, skin: '#8d5a3a', hair: '#9a9aa2', hatColor: '#8e5bd6', shirt: '#8e5bd6', pants: '#f4f4f4' },
  { label: 'BIG AFRO', fem: false, skin: '#5a3a24', hair: '#1a1210', hatColor: '#f07f2a', shirt: '#f07f2a', pants: '#2a2a2a' },
  { label: 'SPORTY SUN', fem: true, skin: '#d9a066', hair: '#1a1210', hatColor: '#c8102e', shirt: '#c8102e', pants: '#2a2a2a' },
] as const;

export function newDraft(): Golfer {
  const p = CUSTOM_PORTRAITS[0];
  return {
    name: 'ACE', age: 30, town: 'POUGHKEEPSIE', blurb: 'CREATED BY YOU.', quip: QUIPS[0],
    power: 7, control: 7, touch: 6, putting: 6, shape: 0, custom: true,
    look: {
      portrait: 0, skin: p.skin, hair: p.hair, hairStyle: 'short', facial: 'none',
      hat: { style: 'cap', color: p.hatColor }, shirt: p.shirt, pants: p.pants, build: 'avg',
    },
  };
}

export function pointsLeft(g: Golfer): number {
  return STAT_BUDGET - (g.power + g.control + g.touch + g.putting);
}

const KEY = 'hvgolf.custom';

function isColor(c: unknown): c is string { return typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c); }

function sanitize(raw: unknown): Golfer | null {
  const r = raw as Golfer;
  if (!r || typeof r !== 'object' || !r.look) return null;
  const d = newDraft();
  const stat = (v: unknown) => Math.max(STAT_MIN, Math.min(STAT_MAX, Math.round(Number(v) || 5)));
  const g: Golfer = {
    ...d,
    name: fontSafe(String(r.name ?? ''), 6) || 'ACE',
    age: Math.max(25, Math.min(85, Math.round(Number(r.age) || 30))),
    town: TOWNS.includes(r.town) ? r.town : d.town,
    quip: QUIPS.includes(r.quip) ? r.quip : d.quip,
    power: stat(r.power), control: stat(r.control), touch: stat(r.touch), putting: stat(r.putting),
    shape: r.shape === -1 || r.shape === 1 ? r.shape : 0,
    lefty: r.lefty === true,
    look: {
      portrait: typeof r.look.portrait === 'number' && Number.isFinite(r.look.portrait)
        ? Math.max(0, Math.min(CUSTOM_PORTRAITS.length - 1, Math.round(r.look.portrait)))
        : (r.look.hairStyle === 'ponytail' || r.look.hairStyle === 'bun' || r.look.hairStyle === 'long' ? 1 : 0),
      skin: isColor(r.look.skin) ? r.look.skin : d.look.skin,
      hair: isColor(r.look.hair) ? r.look.hair : d.look.hair,
      hairStyle: HAIR_STYLES.includes(r.look.hairStyle) ? r.look.hairStyle : 'short',
      facial: FACIALS.includes(r.look.facial) ? r.look.facial : 'none',
      hat: r.look.hat && (r.look.hat.style === 'cap' || r.look.hat.style === 'visor') && isColor(r.look.hat.color) ? { style: r.look.hat.style, color: r.look.hat.color } : undefined,
      shirt: isColor(r.look.shirt) ? r.look.shirt : d.look.shirt,
      pants: isColor(r.look.pants) ? r.look.pants : d.look.pants,
      plaid: !!r.look.plaid,
      build: BUILDS.includes(r.look.build) ? r.look.build : 'avg',
    },
  };
  // keep within the stat budget
  while (pointsLeft(g) < 0) {
    const k = (['power', 'control', 'touch', 'putting'] as const).reduce((a, b) => (g[a] >= g[b] ? a : b));
    g[k]--;
  }
  return g;
}

export function loadCustom(): Golfer[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    if (Array.isArray(list)) return list.map(sanitize).filter((g): g is Golfer => !!g).slice(0, MAX_CUSTOM);
  } catch { /* storage unavailable */ }
  return [];
}

export function saveCustom(list: Golfer[]): void {
  try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX_CUSTOM))); } catch { /* storage unavailable */ }
}

export function sanitizeGolfer(g: Golfer): Golfer { return sanitize(g) ?? newDraft(); }

/** Text box popup for the golfer's name (works with phone keyboards). */
export function askName(current: string, done: (name: string | null) => void, labelText = 'Golfer name (up to 6 letters)', max = 6): void {
  document.getElementById('name-overlay')?.remove();
  const wrap = document.createElement('div');
  wrap.id = 'name-overlay';
  wrap.style.cssText = 'position:fixed;inset:0;z-index:30;background:rgba(11,16,32,.88);display:flex;align-items:center;justify-content:center;font:bold 16px/1.3 ui-monospace,Menlo,Consolas,monospace;color:#fff1e8;touch-action:auto';
  const box = document.createElement('form');
  box.style.cssText = 'background:#14213d;border:2px solid #29adff;padding:18px;display:flex;flex-direction:column;gap:12px;align-items:center;max-width:90vw';
  const label = document.createElement('label');
  label.textContent = labelText;
  label.htmlFor = 'golfer-name';
  label.style.cssText = 'text-align:center';
  const input = document.createElement('input');
  input.id = 'golfer-name';
  input.value = current;
  input.maxLength = 12;
  input.autocomplete = 'off';
  input.setAttribute('autocapitalize', 'characters');
  input.style.cssText = 'font:inherit;font-size:22px;text-transform:uppercase;text-align:center;width:9em;padding:8px;background:#0b1020;color:#ffec27;border:2px solid #1d2b53';
  const preview = document.createElement('div');
  preview.style.cssText = 'color:#9cf27a;min-height:1.3em';
  const upd = () => { preview.textContent = fontSafe(input.value, max) || '(letters and numbers)'; };
  input.addEventListener('input', upd);
  upd();
  const row = document.createElement('div');
  row.style.cssText = 'display:flex;gap:10px';
  const mk = (t: string, bg: string, type: 'submit' | 'button') => {
    const b = document.createElement('button');
    b.type = type; b.textContent = t;
    b.style.cssText = `font:inherit;color:#fff1e8;background:${bg};border:2px solid #0b1020;padding:10px 18px;min-height:44px;cursor:pointer`;
    row.appendChild(b);
    return b;
  };
  mk('OK', '#008751', 'submit');
  const cancel = mk('Cancel', '#be1e2d', 'button');
  const close = (v: string | null) => { wrap.remove(); done(v); };
  box.addEventListener('submit', (e) => { e.preventDefault(); const n = fontSafe(input.value, max); close(n.length >= 2 ? n : null); });
  cancel.addEventListener('click', () => close(null));
  box.append(label, input, preview, row);
  wrap.appendChild(box);
  for (const ev of ['pointerdown', 'pointerup', 'pointermove', 'keydown', 'keyup']) wrap.addEventListener(ev, (e) => e.stopPropagation());
  document.body.appendChild(wrap);
  setTimeout(() => { input.focus(); input.select(); }, 30);
}
