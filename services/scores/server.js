// Gridbreaker's score service: hands out the game and keeps one shared leaderboard in Firestore.
//   GET  /v1/scores                          -> { top: [{ name, score }] }
//   POST /v1/scores { player, name, score }  -> { rank, best, top }
// The browser reports the score, so a determined cheat can post a made-up one. Limits here stop junk and floods, not that.
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { createHash } = require('node:crypto');
const { Firestore } = require('@google-cloud/firestore');

const TOP = 10, MAX_BODY = 2048, MAX_SCORE = 1e9, POSTS_PER_MINUTE = 10, TOP_FRESH_MS = 30000;
const NAME = /^[\p{L}\p{N} ._-]{2,12}$/u, PLAYER = /^[0-9a-f]{32}$/;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.webp': 'image/webp', '.mp3': 'audio/mpeg', '.wav': 'audio/wav' };
const BUNDLED = path.join(__dirname, 'public');   // "npm run bundle" copies the built game here for a deploy
const GAME_DIR = fs.existsSync(BUNDLED) ? BUNDLED : path.join(__dirname, '..', '..', 'docs', 'gridbreaker');

class Refused extends Error { constructor(status, message) { super(message); this.status = status; } }

// Every file is read once at the start, so a request can only name a file that is in this list.
function loadGame() {
  const files = new Map();
  for (const name of fs.readdirSync(GAME_DIR, { recursive: true })) {
    const full = path.join(GAME_DIR, name), type = TYPES[path.extname(name)];
    if (!type || !fs.statSync(full).isFile()) continue;
    let body = fs.readFileSync(full);
    if (name === 'index.html') body = Buffer.from(body.toString().replace('<head>', () => '<head>\n<script>window.GB={SCORES_URL:location.origin}</script>'));
    const text = type.startsWith('text/');
    files.set('/' + name.replaceAll('\\', '/'), { type, body: text ? zlib.gzipSync(body) : body, gzip: text });
  }
  if (!files.has('/index.html')) throw new Error('No game in ' + GAME_DIR);
  files.set('/', files.get('/index.html'));
  return files;
}

function openBoard() {
  const db = new Firestore({ databaseId: process.env.FIRESTORE_DATABASE || '(default)' });
  const scores = db.collection('scores');
  let cached = null, cachedAt = 0;
  async function top() {
    if (!cached || Date.now() - cachedAt > TOP_FRESH_MS) {
      const found = await scores.orderBy('score', 'desc').limit(TOP).get();
      cached = found.docs.map((d) => ({ name: d.get('name'), score: d.get('score') }));
      cachedAt = Date.now();
    }
    return cached;
  }
  async function post({ player, name, score }) {
    const row = scores.doc(createHash('sha256').update(player).digest('hex'));   // the id is the player's only key, so it is not kept
    const best = await db.runTransaction(async (t) => {
      const old = await t.get(row), high = Math.max(score, old.exists ? old.get('score') : 0);
      t.set(row, { name, score: high, at: new Date() });
      return high;
    });
    cached = null;
    const [above, rows] = await Promise.all([scores.where('score', '>', best).count().get(), top()]);
    return { rank: above.data().count + 1, best, top: rows };
  }
  return { top, post };
}

function limiter() {
  let minute = 0, counts = new Map();
  return function allow(who) {
    const now = Math.floor(Date.now() / 60000);
    if (now !== minute) { minute = now; counts = new Map(); }
    counts.set(who, (counts.get(who) || 0) + 1);
    return counts.get(who) <= POSTS_PER_MINUTE;
  };
}

// Cloud Run adds the caller's real address at the end; anything before it can be made up.
function caller(req) { return String(req.headers['x-forwarded-for'] || req.socket.remoteAddress).split(',').pop().trim(); }

async function readEntry(req) {
  let size = 0;
  const parts = [];
  for await (const part of req) {
    size += part.length;
    if (size <= MAX_BODY) parts.push(part);
  }
  if (size > MAX_BODY) throw new Refused(413, 'too long');
  let e;
  try { e = JSON.parse(Buffer.concat(parts).toString()); } catch { throw new Refused(400, 'not JSON'); }
  const name = e && typeof e.name === 'string' ? e.name.normalize('NFC').trim() : '';
  if (!NAME.test(name)) throw new Refused(400, 'a name has 2 to 12 letters or digits');
  if (typeof e.player !== 'string' || !PLAYER.test(e.player)) throw new Refused(400, 'bad player');
  if (!Number.isInteger(e.score) || e.score < 1 || e.score > MAX_SCORE) throw new Refused(400, 'bad score');
  return { player: e.player, name, score: e.score };
}

function createServer() {
  const game = loadGame(), board = openBoard(), allow = limiter();

  function sendJson(res, status, value) {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(value === undefined ? undefined : JSON.stringify(value));
  }
  async function scoresRoute(req, res) {
    res.setHeader('access-control-allow-origin', '*');   // public data, no cookies: the GitHub Pages copy uses it too
    if (req.method === 'OPTIONS') {
      res.writeHead(204, { 'access-control-allow-methods': 'GET, POST', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400' });
      return res.end();
    }
    if (req.method === 'GET') return sendJson(res, 200, { top: await board.top() });
    if (req.method !== 'POST') throw new Refused(405, 'GET or POST');
    if (!allow(caller(req))) throw new Refused(429, 'too many posts, wait a minute');
    sendJson(res, 200, await board.post(await readEntry(req)));
  }
  function gameRoute(req, res, url) {
    const f = game.get(url.pathname);
    if (!f || (req.method !== 'GET' && req.method !== 'HEAD')) throw new Refused(404, 'not found');
    const head = { 'content-type': f.type, 'x-content-type-options': 'nosniff', 'content-length': f.body.length,
      'cache-control': url.searchParams.has('v') ? 'public, max-age=31536000, immutable' : 'no-cache' };   // ?v= is the hash of the file
    if (f.gzip) head['content-encoding'] = 'gzip';
    res.writeHead(200, head);
    res.end(req.method === 'HEAD' ? undefined : f.body);
  }

  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://service');
      if (url.pathname === '/v1/scores') await scoresRoute(req, res);
      else gameRoute(req, res, url);
    } catch (err) {
      if (!(err instanceof Refused)) console.error(err);
      if (res.headersSent) return res.destroy();
      sendJson(res, err.status || 503, { error: err instanceof Refused ? err.message : 'the board is away, try again later' });
    }
  });
}

module.exports = { createServer };
if (require.main === module) createServer().listen(process.env.PORT || 8080, '0.0.0.0', () => console.log('Gridbreaker on port ' + (process.env.PORT || 8080)));
