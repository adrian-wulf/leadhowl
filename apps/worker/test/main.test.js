import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { VERSION } from '../src/version.js';
import { startFixture, SESSION } from './fixture.js';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const main = fileURLToPath(new URL('../src/main.js', import.meta.url));
const run = promisify(execFile);

// Needs a Chromium binary, like the tests in collect.test.js.
const exe = process.env.CHROMIUM_PATH;
const skip = !exe || !existsSync(exe) ? 'set CHROMIUM_PATH to run browser tests' : false;

test('the version comes from package.json', () => {
  assert.match(VERSION, /^\d+\.\d+\.\d+/);
  assert.equal(VERSION, pkg.version);
});

// A stand-in for the Leadhowl server: hands out one job and records what the worker sends.
function startServer(job) {
  const calls = [];
  const server = http.createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    calls.push({ path: req.url, auth: req.headers.authorization, body: JSON.parse(raw || '{}') });
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(req.url === '/api/worker/claim' ? { jobs: [job] } : { matched: 0 }));
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok({ server, calls, url: `http://127.0.0.1:${server.address().port}` })));
}

test('one pass of the worker reports posts under its name and version', { skip }, async () => {
  const fx = await startFixture();
  const srv = await startServer({ account: { id: 7, label: 'fixture' }, cookies: SESSION, proxy: null, targets: [{ externalId: '111' }] });
  try {
    // The two test hooks send the worker and its session cookies to the fixture instead of Facebook.
    const env = {
      ...process.env, CHROMIUM_PATH: exe, LEADHOWL_SERVER_URL: srv.url, LEADHOWL_API_TOKEN: 'worker-test-token',
      LEADHOWL_WORKER_NAME: 'w1', LEADHOWL_WORKER_PARALLEL: '1', LEADHOWL_SCROLLS: '0', LEADHOWL_PAGE_DELAY_MS: '0',
      LEADHOWL_FACEBOOK_URL: fx.url, LEADHOWL_COOKIE_DOMAIN: '127.0.0.1',
    };
    await run(process.execPath, [main, '--once'], { env, timeout: 90_000 });

    assert.deepEqual(srv.calls.map((c) => c.path), ['/api/worker/claim', '/api/ingest', '/api/worker/report']);
    assert.ok(srv.calls.every((c) => c.auth === 'Bearer worker-test-token'));
    const ingest = srv.calls[1].body;
    assert.equal(ingest.version, pkg.version);
    assert.equal(ingest.collector, 'w1');
    assert.equal(ingest.kind, 'worker');
    assert.equal(ingest.posts.length, 3);
    assert.equal(srv.calls[2].body.status, 'ok');
    assert.ok(fx.hits.every((h) => h.signedIn), 'the session cookies reached the fixture');
  } finally {
    fx.server.close();
    srv.server.close();
  }
});
