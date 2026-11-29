#!/usr/bin/env node
// HV Championship Golf: game + leaderboard server.
// No npm dependencies: Node's built-in http and sqlite (Node 22.13+ / 24+).
//
//   PORT          port to listen on (default 8080)
//   HOST          interface (default 0.0.0.0)
//   STATIC_DIR    built game folder (default ../dist next to this file)
//   DATA_DIR      where scores.db lives (default ./data)
//   ADMIN_TOKEN   enables DELETE /api/scores/:board/:name for moderation (optional)
//   TRUST_PROXY   set to 1 behind nginx/Caddy so rate limits use X-Forwarded-For
//   ALLOW_ORIGIN  only if the game is hosted on a different origin than this API (e.g. https://golf.example.com)
//
// API (all JSON):
//   GET    /api/health                   -> { ok, service, version }
//   GET    /api/scores/:board            -> { rows: [{ name, golfer, score, toPar, pro, won, date, me }] }
//          header X-Player-Id marks your own row with me: true
//   POST   /api/scores/:board            body { player, name, golfer, score, toPar, pro, won, date }
//          keeps each player's best (lowest) score per board -> { saved, rank }
//   DELETE /api/scores/:board/:name      Authorization: Bearer ADMIN_TOKEN

import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { readFile, stat, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const VERSION = '1.4.0';
const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT ?? 8080);
const HOST = process.env.HOST ?? '0.0.0.0';
const STATIC_DIR = path.resolve(process.env.STATIC_DIR ?? path.join(here, '..', 'dist'));
const DATA_DIR = path.resolve(process.env.DATA_DIR ?? path.join(here, 'data'));
const ADMIN_TOKEN = process.env.ADMIN_TOKEN ?? '';
const TRUST_PROXY = process.env.TRUST_PROXY === '1';
const ALLOW_ORIGIN = process.env.ALLOW_ORIGIN ?? '';
const TOP_N = 25;

await mkdir(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'scores.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS scores (
    board   TEXT NOT NULL,
    player  TEXT NOT NULL,
    name    TEXT NOT NULL,
    golfer  TEXT NOT NULL,
    score   INTEGER NOT NULL,
    to_par  INTEGER NOT NULL,
    pro     INTEGER NOT NULL,
    won     INTEGER NOT NULL,
    date    TEXT NOT NULL,
    updated INTEGER NOT NULL,
    PRIMARY KEY (board, player)
  );
  CREATE INDEX IF NOT EXISTS scores_rank ON scores (board, score, pro DESC, date);
`);
const qTop = db.prepare('SELECT player, name, golfer, score, to_par, pro, won, date FROM scores WHERE board = ? ORDER BY score ASC, pro DESC, date ASC, updated ASC LIMIT ?');
const qMine = db.prepare('SELECT score FROM scores WHERE board = ? AND player = ?');
const qUpsert = db.prepare(`INSERT INTO scores (board, player, name, golfer, score, to_par, pro, won, date, updated)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT (board, player) DO UPDATE SET name = excluded.name, golfer = excluded.golfer, score = excluded.score,
    to_par = excluded.to_par, pro = excluded.pro, won = excluded.won, date = excluded.date, updated = excluded.updated`);
const qRename = db.prepare('UPDATE scores SET name = ? WHERE player = ?');
const qRankBelow = db.prepare('SELECT COUNT(*) AS n FROM scores WHERE board = ? AND score < ?');
const qDelete = db.prepare('DELETE FROM scores WHERE board = ? AND name = ?');

// ---------------------------------------------------------------- validation

const BOARD = /^[a-z0-9-]{1,48}$/;
const PLAYER = /^[A-Za-z0-9-]{16,64}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** Same rules as the game's pixel font: A-Z, 0-9 and ' . - only. */
const fontSafe = (s, max) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9'.-]/g, '').slice(0, max);

function cleanEntry(b) {
  if (!b || typeof b !== 'object') return null;
  const name = fontSafe(b.name, 10), golfer = fontSafe(b.golfer, 8);
  const score = Number(b.score), toPar = Number(b.toPar);
  if (!PLAYER.test(String(b.player ?? ''))) return null;
  if (name.length < 2 || !golfer) return null;
  if (!Number.isInteger(score) || Math.abs(score) >= 100000) return null;
  if (!Number.isInteger(toPar) || toPar < -60 || toPar > 300) return null;
  const date = DATE.test(String(b.date ?? '')) ? b.date : new Date().toISOString().slice(0, 10);
  return { player: b.player, name, golfer, score, toPar, pro: b.pro ? 1 : 0, won: b.won ? 1 : 0, date };
}

// ---------------------------------------------------------------- rate limiting (per IP, in memory)

const hits = new Map();
function limited(ip, max = 30, windowMs = 60_000) {
  const now = Date.now();
  const h = (hits.get(ip) ?? []).filter((t) => now - t < windowMs);
  h.push(now);
  hits.set(ip, h);
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.some((t) => now - t < windowMs)) hits.delete(k);
  return h.length > max;
}
const clientIp = (req) => (TRUST_PROXY && String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim()) || req.socket.remoteAddress || '?';

// ---------------------------------------------------------------- http helpers

const SECURITY = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'X-Frame-Options': 'SAMEORIGIN',
};
const CORS = ALLOW_ORIGIN ? { 'Access-Control-Allow-Origin': ALLOW_ORIGIN, 'Access-Control-Allow-Headers': 'Content-Type, X-Player-Id', 'Access-Control-Allow-Methods': 'GET, POST', Vary: 'Origin' } : {};
function json(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, { ...SECURITY, ...CORS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(data) });
  res.end(data);
}
function readBody(req, limit = 4096) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(new Error('too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8' };
async function serveStatic(req, res, urlPath) {
  let rel = decodeURIComponent(urlPath);
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.resolve(STATIC_DIR, '.' + path.posix.normalize(rel));
  if (!file.startsWith(STATIC_DIR + path.sep) && file !== STATIC_DIR) return json(res, 403, { error: 'forbidden' });
  try {
    const st = await stat(file);
    if (!st.isFile()) throw new Error('not a file');
    const ext = path.extname(file).toLowerCase();
    // The game, manifest and service worker must always be fresh so updates reach players.
    const fresh = ext === '.html' || ext === '.webmanifest' || path.basename(file) === 'sw.js';
    res.writeHead(200, { ...SECURITY, 'Content-Type': TYPES[ext] ?? 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control': fresh ? 'no-cache' : 'public, max-age=604800' });
    if (req.method === 'HEAD') return res.end();
    res.end(await readFile(file));
  } catch {
    res.writeHead(404, { ...SECURITY, 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  }
}

// ---------------------------------------------------------------- routes

async function handle(req, res) {
  const url = new URL(req.url ?? '/', 'http://x');
  const parts = url.pathname.split('/').filter(Boolean);
  if (parts[0] !== 'api') {
    if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'method not allowed' });
    return serveStatic(req, res, url.pathname);
  }
  if (req.method === 'OPTIONS') { res.writeHead(204, { ...CORS }); return res.end(); }
  if (parts[1] === 'health') return json(res, 200, { ok: true, service: 'hvgolf', version: VERSION });
  if (parts[1] !== 'scores' || !BOARD.test(parts[2] ?? '')) return json(res, 404, { error: 'not found' });
  const board = parts[2];

  if (req.method === 'GET' && parts.length === 3) {
    const me = String(req.headers['x-player-id'] ?? '');
    const rows = qTop.all(board, TOP_N).map((r) => ({
      name: r.name, golfer: r.golfer, score: r.score, toPar: r.to_par, pro: !!r.pro, won: !!r.won, date: r.date, me: !!me && r.player === me,
    }));
    return json(res, 200, { rows });
  }

  if (req.method === 'POST' && parts.length === 3) {
    if (limited(clientIp(req))) return json(res, 429, { error: 'slow down' });
    let body;
    try { body = JSON.parse(await readBody(req)); } catch { return json(res, 400, { error: 'bad json' }); }
    const e = cleanEntry(body);
    if (!e) return json(res, 400, { error: 'invalid score' });
    const prev = qMine.get(board, e.player);
    let saved = false;
    if (!prev || e.score < prev.score) {
      qUpsert.run(board, e.player, e.name, e.golfer, e.score, e.toPar, e.pro, e.won, e.date, Date.now());
      saved = true;
    }
    qRename.run(e.name, e.player); // a new display name applies to all of this player's rows
    const best = saved ? e.score : prev.score;
    const rank = qRankBelow.get(board, best).n + 1;
    return json(res, 200, { saved, rank });
  }

  if (req.method === 'DELETE' && parts.length === 4) {
    if (!ADMIN_TOKEN || req.headers.authorization !== `Bearer ${ADMIN_TOKEN}`) return json(res, 401, { error: 'unauthorized' });
    const r = qDelete.run(board, fontSafe(parts[3], 10));
    return json(res, 200, { deleted: r.changes });
  }
  return json(res, 405, { error: 'method not allowed' });
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((err) => { console.error(err); if (!res.headersSent) json(res, 500, { error: 'server error' }); });
});
server.listen(PORT, HOST, () => {
  console.log(`HV Championship Golf ${VERSION} on http://${HOST}:${PORT}`);
  console.log(`  game:   ${STATIC_DIR}${existsSync(path.join(STATIC_DIR, 'index.html')) ? '' : '  (index.html missing: run npm run build)'}`);
  console.log(`  scores: ${path.join(DATA_DIR, 'scores.db')}${ADMIN_TOKEN ? '  (admin delete enabled)' : ''}`);
});
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { server.close(); db.close(); process.exit(0); });
