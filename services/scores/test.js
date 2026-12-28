// Against the real Firestore API in the emulator: npm test
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createServer } = require('./server.js');

assert.ok(process.env.FIRESTORE_EMULATOR_HOST, 'run through "npm test": this test writes scores');
let base, server, ip = 0;
const id = (n) => String(n).padStart(32, '0');

async function wipe() {
  const url = `http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/${process.env.GCLOUD_PROJECT}/databases/(default)/documents`;
  assert.equal((await fetch(url, { method: 'DELETE' })).status, 200);
}
async function post(body, from) {
  const res = await fetch(base + '/v1/scores', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': from || '10.0.0.' + (++ip) },
    body: typeof body === 'string' ? body : JSON.stringify(body)
  });
  return { status: res.status, body: await res.json() };
}
const top = async () => (await (await fetch(base + '/v1/scores')).json()).top;

test.beforeEach(async () => {
  await wipe();
  server = createServer();
  await new Promise((go) => server.listen(0, '127.0.0.1', go));
  base = 'http://127.0.0.1:' + server.address().port;
});
test.afterEach(() => { server.closeAllConnections(); server.close(); });

test('an empty board is an empty list', async () => assert.deepEqual(await top(), []));

test('scores come back highest first, with the rank of the one posted', async () => {
  await post({ player: id(1), name: 'Ada', score: 500 });
  await post({ player: id(2), name: 'Nguyễn', score: 900 });
  const last = await post({ player: id(3), name: 'Tesla', score: 700 });
  assert.equal(last.status, 200);
  assert.equal(last.body.rank, 2);
  assert.deepEqual(last.body.top, [{ name: 'Nguyễn', score: 900 }, { name: 'Tesla', score: 700 }, { name: 'Ada', score: 500 }]);
  assert.deepEqual(await top(), last.body.top);
});

test('a player has one row, and a worse run does not lower it', async () => {
  await post({ player: id(1), name: 'Ada', score: 500 });
  const worse = await post({ player: id(1), name: 'Ada L', score: 100 });
  assert.equal(worse.body.best, 500);
  assert.deepEqual(await top(), [{ name: 'Ada L', score: 500 }]);
  await post({ player: id(1), name: 'Ada L', score: 800 });
  assert.deepEqual(await top(), [{ name: 'Ada L', score: 800 }]);
});

test('two posts at once keep the better score', async () => {
  await Promise.all([300, 900, 600].map((score) => post({ player: id(1), name: 'Ada', score })));
  assert.deepEqual(await top(), [{ name: 'Ada', score: 900 }]);
});

test('ten rows at most, and rank still counts below them', async () => {
  for (let i = 1; i <= 12; i++) await post({ player: id(i), name: 'P' + i, score: i * 10 });
  assert.equal((await top()).length, 10);
  assert.equal((await post({ player: id(1), name: 'P1', score: 10 })).body.rank, 12);
});

test('the answer never shows a player id', async () => {
  const r = await post({ player: id(7), name: 'Ada', score: 5 });
  assert.ok(!JSON.stringify(r.body).includes(id(7)));
});

test('bad input is refused and nothing is stored', async () => {
  const good = { player: id(1), name: 'Ada', score: 5 };
  const bad = [{ score: -1 }, { score: 0 }, { score: 1.5 }, { score: '5' }, { score: 1e15 }, { name: 'A' }, { name: 'x'.repeat(13) },
    { name: '<b>hi</b>' }, { name: 5 }, { player: 'short' }, { player: '../../etc/passwd' }];
  for (const b of bad) assert.equal((await post({ ...good, ...b })).status, 400, JSON.stringify(b));
  assert.equal((await post('not json')).status, 400);
  assert.equal((await post('null')).status, 400);
  assert.equal((await post({ ...good, pad: 'x'.repeat(5000) })).status, 413);
  assert.deepEqual(await top(), []);
});

test('one address cannot flood the board; a made-up forwarded address does not help', async () => {
  const seen = [];
  for (let i = 0; i < 12; i++) seen.push((await post({ player: id(1), name: 'Ada', score: 5 }, `1.1.1.${i}, 9.9.9.9`)).status);
  assert.deepEqual(seen, [...Array(10).fill(200), 429, 429]);
});

test('a page on another site may call it', async () => {
  const pre = await fetch(base + '/v1/scores', { method: 'OPTIONS', headers: { origin: 'https://tukucorp.github.io', 'access-control-request-method': 'POST' } });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('access-control-allow-origin'), '*');
  assert.match(pre.headers.get('access-control-allow-headers'), /content-type/i);
  assert.equal((await fetch(base + '/v1/scores')).headers.get('access-control-allow-origin'), '*');
});

test('it hands out the game with the board switched on, and nothing else', async () => {
  const page = await fetch(base + '/');
  const html = await page.text();
  assert.equal(page.headers.get('cache-control'), 'no-cache');
  assert.ok(html.indexOf('SCORES_URL') > 0 && html.indexOf('SCORES_URL') < html.indexOf('game.js'));
  const src = /src="(game\.js\?v=\w+)"/.exec(html)[1];
  const js = await fetch(base + '/' + src);
  assert.equal(js.status, 200);
  assert.equal(js.headers.get('content-encoding'), 'gzip');
  assert.match(js.headers.get('cache-control'), /immutable/);
  const raw = (path) => new Promise((go) => http.get({ port: server.address().port, path }, (r) => { r.resume(); go(r.statusCode); }));
  for (const p of ['/server.js', '/../server.js', '/%2e%2e/server.js', '/package.json', '/nope']) assert.equal(await raw(p), 404, p);
});
