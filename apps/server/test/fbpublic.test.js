import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import zlib from 'node:zlib';
import { fetchPublicGroup } from '../src/fbpublic.js';
import { groupHtml } from '../../../packages/core/test/fixtures.js';
import { startSocks5 } from '../../worker/test/socks5.js';

// Fake facebook.com: one public group, one private group, everything else redirects to /login/.
const fb = http.createServer((req, res) => {
  if (req.url.startsWith('/groups/zipped/')) {
    const body = zlib.brotliCompressSync(groupHtml({ posts: [{ id: '222', text: 'Szukam kogoś do strony', author: 'Ola', ts: 1764900000 }] }));
    res.writeHead(200, { 'content-encoding': 'br', 'content-type': 'text/html' }).end(body);
  } else if (req.url.startsWith('/groups/example-group/')) {
    res.end(groupHtml({ posts: [{ id: '111', text: 'Need a gas engineer nearby', author: 'Anna', ts: 1764900000 }] }));
  } else if (req.url.startsWith('/groups/secret/')) {
    res.end(groupHtml({ privacy: 'Private group' }));
  } else if (req.url.startsWith('/login/')) {
    res.end('<html><head><title>Facebook</title></head><body>Log in</body></html>');
  } else {
    res.writeHead(302, { location: '/login/?next=' + encodeURIComponent(req.url) }).end();
  }
});
await new Promise((r) => fb.listen(0, '127.0.0.1', r));
const baseUrl = `http://127.0.0.1:${fb.address().port}`;
const socks = await startSocks5({ username: 'u', password: 'p@ss' });
after(() => { fb.close(); socks.server.close(); });

test('reads a public group without an account', async () => {
  const r = await fetchPublicGroup('example-group', null, { baseUrl });
  assert.equal(r.status, 'ok');
  assert.equal(r.info.name, 'Example Group & Friends');
  assert.equal(r.posts[0].body, 'Need a gas engineer nearby');
});

test('reports private groups and login walls', async () => {
  assert.equal((await fetchPublicGroup('secret', null, { baseUrl })).status, 'private');
  assert.equal((await fetchPublicGroup('blocked', null, { baseUrl })).status, 'login-wall');
});

test('goes through a SOCKS5 proxy with a password', async () => {
  const proxy = { scheme: 'socks5', host: '127.0.0.1', port: socks.port, username: 'u', password: 'p@ss' };
  const r = await fetchPublicGroup('example-group', proxy, { baseUrl });
  assert.equal(r.status, 'ok');
  assert.ok(socks.log.connects.length >= 1);
  const bad = await fetchPublicGroup('example-group', { ...proxy, password: 'wrong' }, { baseUrl });
  assert.equal(bad.status, 'error');
});

test('when Facebook rejects every proxy, the scanner says so and falls back to its own IP', async () => {
  const { createPublicScanner } = await import('../src/fbpublic.js');
  const calls = [];
  const fakeSql = Object.assign(async () => [{ id: 1, scheme: 'http', host: '10.0.0.1', port: 1, username: null, password: null }, { id: 2, scheme: 'http', host: '10.0.0.2', port: 1, username: null, password: null }], { json: (v) => v });
  const fetchGroup = async (id, proxy) => { calls.push(proxy ? proxy.host : 'direct'); return proxy ? { status: 'login-wall', posts: [] } : { status: 'ok', info: { name: 'G' }, posts: [{ postId: '1' }] }; };
  const s = createPublicScanner({ sql: fakeSql, secret: 'x'.repeat(32), log: {}, fetchGroup });
  const list = [{ id: 1, scheme: 'http', host: '10.0.0.1', port: 1 }, { id: 2, scheme: 'http', host: '10.0.0.2', port: 1 }];
  // read() is internal; go through the test helper path with an explicit list
  const r = await s.readWith('123', list, { directFallback: true });
  assert.equal(r.status, 'ok');
  assert.equal(r.via, 'direct');
  assert.deepEqual(calls, ['10.0.0.1', '10.0.0.2', 'direct']);
  const r2 = await s.readWith('124', list, { directFallback: false });
  assert.equal(r2.status, 'error', 'both proxies are now resting');
  for (let i = 0; i < 4; i++) await s.readWith('9', [{ id: 10 + i, scheme: 'http', host: 'h' + i, port: 1 }], {});
  assert.deepEqual(s.proxyStats(), { ok: 0, loginWall: 14, blocked: true });
});

test('asks for compression and counts the bytes that came over the wire', async () => {
  const r = await fetchPublicGroup('zipped', null, { baseUrl });
  assert.equal(r.status, 'ok');
  assert.equal(r.posts[0].body, 'Szukam kogoś do strony');
  assert.ok(r.bytes > 0 && r.bytes < 1000, `compressed size, got ${r.bytes}`);
  const wall = await fetchPublicGroup('blocked', null, { baseUrl });
  assert.equal(wall.status, 'login-wall', 'a redirect to /login is a login wall');
});

test('own IP first, rotating gateway next and never rested, no proxy past the daily limit', async () => {
  const { createPublicScanner } = await import('../src/fbpublic.js');
  const calls = [];
  const answers = { direct: 'login-wall', rot: 'ok', dc: 'login-wall' };
  const fetchGroup = async (id, proxy) => {
    const who = proxy ? proxy.host : 'direct';
    calls.push(who);
    return answers[who] === 'ok' ? { status: 'ok', info: { name: 'G' }, posts: [{ postId: '1' }], bytes: 200 } : { status: answers[who], posts: [], bytes: 50 };
  };
  const s = createPublicScanner({ sql: Object.assign(async () => [], { json: (v) => v }), secret: 'x'.repeat(32), log: {}, fetchGroup });
  const list = [{ id: 1, scheme: 'http', host: 'dc', port: 1 }, { id: 2, scheme: 'http', host: 'rot', port: 80, username: 'abc-rotate' }];
  const r = await s.readWith('1', list, { directFirst: true });
  assert.equal(r.status, 'ok');
  assert.deepEqual(calls, ['direct', 'rot'], 'own IP first, then the rotating gateway before the static proxy');
  assert.deepEqual(r.traffic, { proxy: 200, direct: 50, proxyReads: 1, directReads: 1 });
  answers.rot = 'login-wall';
  calls.length = 0;
  await s.readWith('2', list, { directFirst: true });
  assert.deepEqual(calls, ['rot', 'rot', 'rot'], 'own IP rests after its login wall; the gateway is retried, not rested');
  calls.length = 0;
  const over = await s.readWith('3', list, { directFirst: true, noProxy: true });
  assert.deepEqual(calls, [], 'own IP is resting and the proxy budget is spent: nothing is fetched');
  assert.match(over.error, /limit/);
});

test('the daily proxy budget opens up hour by hour unless pacing is off', async () => {
  const { proxyAllowance } = await import('../src/fbpublic.js');
  const at = (h, m = 0) => new Date(Date.UTC(2026, 11, 9, h, m));
  const cfg = { proxyBudgetMb: 48 };
  assert.equal(proxyAllowance(cfg, at(0)), 2e6);         // first hour: 1/24
  assert.equal(proxyAllowance(cfg, at(11)), 24e6);       // noon UTC: half
  assert.equal(proxyAllowance(cfg, at(23, 30)), 48e6);   // last hour: all of it
  assert.equal(proxyAllowance({ ...cfg, budgetPacing: false }, at(0)), 48e6);
  assert.equal(proxyAllowance({ proxyBudgetMb: 0 }, at(0)), Infinity);
});
