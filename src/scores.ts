// Top scores: a top-10 list per course kept on this device (localStorage), plus an optional
// shared "everyone" board, from either
//   - the game's own server (server/server.mjs) when the page is served by it, or
//   - claude.ai's artifact db when the game runs as a claude.ai artifact.

export interface ScoreEntry {
  score: number;
  toPar: number;
  golfer: string;
  pro: boolean;
  date: string; // YYYY-MM-DD
  won?: boolean;
}

export interface BoardRow extends ScoreEntry { player: string; me: boolean }

const KEY = 'hvgolf.top.';
const MAX = 10;

function read(courseId: string): ScoreEntry[] {
  try {
    const raw = localStorage.getItem(KEY + courseId);
    if (raw) return (JSON.parse(raw) as ScoreEntry[]).filter(valid);
    // migrate the older single "best" score
    const old = Number(localStorage.getItem(`hvgolf.best.${courseId}.score`));
    if (old > 0) return [{ score: old, toPar: 0, golfer: localStorage.getItem(`hvgolf.best.${courseId}.name`) ?? '?', pro: false, date: '' }];
  } catch { /* storage unavailable */ }
  return [];
}

function valid(e: unknown): e is ScoreEntry {
  const x = e as ScoreEntry;
  return !!x && Number.isFinite(x.score) && Math.abs(x.score) < 100000 && Number.isFinite(x.toPar) && typeof x.golfer === 'string';
}

const order = (a: ScoreEntry, b: ScoreEntry) => a.score - b.score || (a.pro === b.pro ? 0 : a.pro ? -1 : 1) || a.date.localeCompare(b.date);

export function localTop(courseId: string): ScoreEntry[] {
  return read(courseId).sort(order).slice(0, MAX);
}

/** Adds a round; returns its rank (1-based) in the top 10, or 0 if it didn't make it. */
export function addLocal(courseId: string, e: ScoreEntry): number {
  const list = [...read(courseId), e].sort(order).slice(0, MAX);
  try { localStorage.setItem(KEY + courseId, JSON.stringify(list)); } catch { /* storage unavailable */ }
  return list.indexOf(e) + 1;
}

export function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function shortDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${m[2]}/${m[3]}/${m[1].slice(2)}` : '';
}

/** Make any text safe for the 3x5 pixel font (uppercase letters, digits, a little punctuation). */
export function fontSafe(s: string, max = 8): string {
  return s.toUpperCase().trim().split(/\s+/)[0].replace(/[^A-Z0-9'.-]/g, '').slice(0, max);
}

// ---------------------------------------------------------------- shared board (claude.ai artifact)

type Snap = { docs: { id: string; data(): Record<string, unknown> | undefined }[] };
type Db = {
  collection(p: string): { limit(n: number): { onSnapshot(n: (s: Snap) => void, e: (err: unknown) => void): () => void } };
  doc(p: string): { set(d: Record<string, unknown>): Promise<void> };
};
type User = { id(): Promise<string | null>; profiles(ids: string[]): Promise<Record<string, { name: string }>> };

export const online = {
  mode: null as null | 'server' | 'artifact',
  status: 'off' as 'off' | 'loading' | 'live' | 'error',
  canPost: true,
  uid: null as string | null,
  docs: new Map<string, Record<string, ScoreEntry>>(),
  names: {} as Record<string, string>,
};
let db: Db | null = null;
let user: User | null = null;

export async function initOnline(): Promise<void> {
  const c = (window as unknown as { claude?: { use(n: string): Promise<unknown> } }).claude;
  if (!c?.use) return initServer();
  online.mode = 'artifact';
  try {
    db = (await c.use('db')) as Db | null;
    user = (await c.use('user')) as User | null;
  } catch { db = null; }
  if (!db) return;
  online.status = 'loading';
  online.uid = user ? await user.id() : null;
  if (!online.uid) online.canPost = false;
  const timer = window.setTimeout(() => { if (online.status === 'loading') online.status = 'error'; }, 10000);
  db.collection('scores').limit(1000).onSnapshot(
    (snap) => {
      window.clearTimeout(timer);
      online.docs.clear();
      for (const d of snap.docs) {
        const body = d.data();
        const courses = (body?.courses ?? {}) as Record<string, unknown>;
        const clean: Record<string, ScoreEntry> = {};
        for (const [cid, e] of Object.entries(courses)) {
          if (valid(e)) clean[cid] = { score: e.score, toPar: e.toPar, golfer: fontSafe(String(e.golfer)), pro: !!e.pro, date: String(e.date ?? '').slice(0, 10), won: !!e.won };
        }
        online.docs.set(d.id, clean);
      }
      online.status = 'live';
      void refreshNames();
    },
    () => { window.clearTimeout(timer); online.status = 'error'; },
  );
}

async function refreshNames(): Promise<void> {
  if (!user) return;
  const ids = [...online.docs.keys()];
  if (!ids.length) return;
  try {
    const ps = await user.profiles(ids);
    for (const id of ids) online.names[id] = fontSafe(ps[id]?.name || '') || 'PLAYER';
  } catch { /* names stay generic */ }
}

/** Each player's best round per course, best first. */
export function globalTop(courseId: string): BoardRow[] {
  if (online.mode === 'server') return serverTop(courseId);
  const rows: BoardRow[] = [];
  for (const [id, courses] of online.docs) {
    const e = courses[courseId];
    if (e) rows.push({ ...e, player: online.names[id] || 'PLAYER', me: id === online.uid });
  }
  return rows.sort(order).slice(0, 25);
}

/** Posts this round if it beats the player's best on that course. Returns true if written. */
export async function submitOnline(courseId: string, e: ScoreEntry): Promise<boolean> {
  if (online.mode === 'server') return serverSubmit(courseId, e);
  if (!db || !online.uid || !online.canPost || online.status !== 'live') return false;
  const mine = { ...(online.docs.get(online.uid) ?? {}) };
  if (mine[courseId] && mine[courseId].score <= e.score) return false;
  mine[courseId] = e;
  try {
    await db.doc(`scores/${online.uid}`).set({ courses: mine as unknown as Record<string, unknown>, updated: Date.now() });
    return true;
  } catch {
    online.canPost = false; // view-only access: the board stays read-only for this visit
    return false;
  }
}

// ---------------------------------------------------------------- shared board (self-hosted server)

/** API base: a <meta name="hvgolf-api"> override, else "api/" next to the game. */
function api(p: string): string {
  const meta = document.querySelector('meta[name="hvgolf-api"]')?.getAttribute('content');
  return new URL(p, meta ? new URL(meta, document.baseURI) : new URL('api/', document.baseURI)).toString();
}
function lsGet(k: string): string | null { try { return localStorage.getItem(k); } catch { return null; } }
function lsSet(k: string, v: string): void { try { localStorage.setItem(k, v); } catch { /* storage unavailable */ } }

/** A random id that identifies this browser's scores on the server (kept private). */
function playerId(): string {
  let id = lsGet('hvgolf.playerId');
  if (!id || !/^[A-Za-z0-9-]{16,64}$/.test(id)) {
    id = (crypto.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9-]/g, '');
    lsSet('hvgolf.playerId', id);
  }
  return id;
}
export function playerName(): string { return fontSafe(lsGet('hvgolf.playerName') ?? '', 10); }
export function setPlayerName(n: string): void { lsSet('hvgolf.playerName', fontSafe(n, 10)); }

const cache = new Map<string, { rows: BoardRow[]; at: number; busy: boolean }>();

async function initServer(): Promise<void> {
  if (location.protocol === 'file:') return;
  try {
    const ctl = new AbortController();
    const t = window.setTimeout(() => ctl.abort(), 4000);
    const r = await fetch(api('health'), { signal: ctl.signal, cache: 'no-store' });
    window.clearTimeout(t);
    const j = (await r.json()) as { service?: string };
    if (j.service !== 'hvgolf') return;
  } catch { return; }
  online.mode = 'server';
  online.status = 'live';
  online.uid = playerId();
}

async function fetchBoard(board: string): Promise<void> {
  const c = cache.get(board) ?? { rows: [], at: 0, busy: false };
  if (c.busy) return;
  c.busy = true;
  cache.set(board, c);
  try {
    const r = await fetch(api(`scores/${encodeURIComponent(board)}`), { headers: { 'X-Player-Id': playerId() }, cache: 'no-store' });
    const j = (await r.json()) as { rows?: unknown[] };
    c.rows = (j.rows ?? []).filter(valid).map((x) => {
      const e = x as ScoreEntry & { name?: string; me?: boolean };
      return { score: e.score, toPar: e.toPar, golfer: fontSafe(String(e.golfer)), pro: !!e.pro, won: !!e.won, date: String(e.date ?? '').slice(0, 10), player: fontSafe(String(e.name ?? ''), 10) || 'PLAYER', me: !!e.me };
    });
    c.at = Date.now();
    online.status = 'live';
  } catch {
    online.status = 'error';
    c.at = Date.now() - 20000; // retry in ~10s
  } finally { c.busy = false; }
}

function serverTop(board: string): BoardRow[] {
  const c = cache.get(board);
  if (!c || Date.now() - c.at > 30000) void fetchBoard(board);
  return c ? c.rows.slice(0, 25) : [];
}

async function serverSubmit(board: string, e: ScoreEntry): Promise<boolean> {
  const name = playerName();
  if (name.length < 2) return false;
  try {
    const r = await fetch(api(`scores/${encodeURIComponent(board)}`), {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ player: playerId(), name, ...e }),
    });
    const j = (await r.json()) as { saved?: boolean };
    cache.delete(board);
    void fetchBoard(board);
    return !!j.saved;
  } catch { return false; }
}
