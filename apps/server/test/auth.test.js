import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from '../src/app.js';
import { cliEnv } from '../src/ai.js';
import { describeLine } from '../src/app.js';

// A database that answers every query with no rows: enough for the routes to reach their handlers.
const sql = Object.assign(async () => [], { json: (v) => v, unsafe: async () => [] });
process.env.LOG_LEVEL = 'silent';
const app = buildApp({ sql, secret: 's'.repeat(32), apiToken: 'correct-token' });
after(() => app.close());
const get = (url, token) => app.inject({ method: 'GET', url, headers: token ? { authorization: `Bearer ${token}` } : {} });

test('API routes need the token', async () => {
  assert.equal((await get('/api/leads')).statusCode, 401);
  assert.equal((await get('/api/leads', 'wrong-token')).statusCode, 401);
  assert.notEqual((await get('/api/leads', 'correct-token')).statusCode, 401);
});

test('a percent-encoded path does not get around the token check', async () => {
  for (const url of ['/%61pi/leads', '/%61%70%69/proxies', '/api%2Fleads', '/API/leads', '//api/leads', '/api/leads/../leads']) {
    const res = await get(url);
    assert.ok([401, 404, 400].includes(res.statusCode), `${url} answered ${res.statusCode}`);
  }
  assert.equal((await app.inject({ method: 'POST', url: '/%61pi/worker/claim', payload: {} })).statusCode, 401);
});

test('a token of another length or with non-ASCII characters is refused, not a server error', async () => {
  assert.equal((await get('/api/leads', 'ték')).statusCode, 401);
  assert.equal((await get('/api/leads', 'x'.repeat(5000))).statusCode, 401);
  assert.equal((await get('/api/leads', '')).statusCode, 401);
});

test('health checks and the panel files stay open, with hardening headers', async () => {
  assert.equal((await get('/api/health')).statusCode, 200);
  const page = await get('/');
  assert.equal(page.statusCode, 200);
  assert.match(page.headers['content-security-policy'], /default-src 'self'/);
  assert.equal(page.headers['x-content-type-options'], 'nosniff');
});

test('health names the version and where the source code is, without a token', async () => {
  const { VERSION } = await import('../src/version.js');
  const health = (await get('/api/health')).json();
  assert.deepEqual(Object.keys(health), ['ok', 'name', 'version', 'source']);
  assert.equal(health.ok, true);
  assert.equal(health.name, 'leadhowl');
  assert.equal(health.version, VERSION);
  assert.match(health.source, /^https?:\/\//);
  // An operator of a modified copy points the link at the fork (LEADHOWL_SOURCE_URL).
  const fork = buildApp({ sql, secret: 's'.repeat(32), apiToken: 'correct-token', sourceUrl: 'https://git.example.org/me/fork' });
  try { assert.equal((await fork.inject({ method: 'GET', url: '/api/health' })).json().source, 'https://git.example.org/me/fork'); }
  finally { await fork.close(); }
  // The page has a place for the footer that shows it.
  assert.match((await get('/')).body, /<footer id="footer">/);
});

test('the command-line AI tool does not inherit the server secrets', () => {
  const env = cliEnv({ PATH: '/bin', HOME: '/home/x', LEADHOWL_SECRET: 'a', LEADHOWL_API_TOKEN: 'b', DATABASE_URL: 'c', OPENAI_API_KEY: 'd', LANG: 'en' });
  assert.deepEqual(Object.keys(env).sort(), ['HOME', 'LANG', 'PATH']);
});

test('a rejected proxy line is shown without its password', () => {
  assert.equal(describeLine('user:hunter2@1.2.3.4:8080'), 'user:***@1.2.3.4:8080');
  assert.equal(describeLine('socks5://user:hunter2@1.2.3.4:1080'), 'socks5://user:***@1.2.3.4:1080');
  assert.equal(describeLine('1.2.3.4:8080:user:hunter2'), '1.2.3.4:8080:user:***');
});

test('collector and worker tokens open only their own routes', async () => {
  const { buildApp: build, failureCounter } = await import('../src/app.js');
  const a = build({ sql, secret: 's'.repeat(32), apiToken: 'admin-token', collectorToken: 'collector-token', workerToken: 'worker-token' });
  const call = (method, url, token) => a.inject({ method, url, payload: method === 'GET' ? undefined : {}, headers: { authorization: `Bearer ${token}` } });
  try {
    assert.equal((await call('GET', '/api/whoami', 'collector-token')).json().role, 'collector');
    assert.equal((await call('GET', '/api/whoami', 'worker-token')).json().role, 'worker');
    // The collector may send posts and nothing else.
    assert.notEqual((await call('POST', '/api/ingest', 'collector-token')).statusCode, 403);
    for (const url of ['/api/leads', '/api/settings', '/api/proxies', '/api/accounts', '/api/channels']) {
      assert.equal((await call('GET', url, 'collector-token')).statusCode, 403, url);
      assert.equal((await call('GET', url, 'worker-token')).statusCode, 403, url);
    }
    assert.equal((await call('POST', '/api/worker/claim', 'collector-token')).statusCode, 403);
    assert.equal((await call('PUT', '/api/accounts/1/session', 'collector-token')).statusCode, 403);
    // With a worker token set, only it can claim accounts (which returns decrypted sessions).
    assert.equal((await call('POST', '/api/worker/claim', 'admin-token')).statusCode, 403);
    assert.notEqual((await call('POST', '/api/worker/claim', 'worker-token')).statusCode, 403);
    assert.notEqual((await call('GET', '/api/leads', 'admin-token')).statusCode, 403);
  } finally { await a.close(); }

  let t = 0;
  const f = failureCounter({ windowMs: 1000, max: 2, now: () => t });
  assert.equal(f.miss('a'), 1);
  assert.equal(f.miss('a'), 2);
  t = 2000;
  assert.equal(f.miss('a'), 1); // the window passed
  f.miss('b'); f.miss('c'); // over max: the oldest address is forgotten
  assert.equal(f.miss('a'), 1);
});

test('without a worker token the admin token still runs the worker routes', async () => {
  assert.notEqual((await app.inject({ method: 'POST', url: '/api/worker/claim', payload: {}, headers: { authorization: 'Bearer correct-token' } })).statusCode, 403);
});

test('an oversized response is cut off', async () => {
  const { readCapped } = await import('../src/proxynet.js');
  const body = async function* () { for (let i = 0; i < 10; i++) yield Buffer.alloc(1_000_000); };
  await assert.rejects(readCapped(body(), 3_000_000, 'feed'), /feed larger than 3 MB/);
  assert.equal((await readCapped(body(), 20_000_000)).length, 10_000_000);
});

test('a full extension batch (about 2 MB) is not refused as too large', async () => {
  const posts = Array.from({ length: 300 }, (_, i) => ({ id: String(i), url: `https://www.facebook.com/groups/1/posts/${i}/`, text: 'ż'.repeat(4000) }));
  const res = await app.inject({ method: 'POST', url: '/api/ingest', headers: { authorization: 'Bearer correct-token' }, payload: { platform: 'facebook', posts } });
  assert.notEqual(res.statusCode, 413);
});
