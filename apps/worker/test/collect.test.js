import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { collectAccount, LoginRequired, ProxyFailed } from '../src/collect.js';
import { startSocks5 } from './socks5.js';
import { startFixture, SESSION } from './fixture.js';

// Needs a Chromium binary: CHROMIUM_PATH, or the one bundled in the Playwright Docker image.
const exe = process.env.CHROMIUM_PATH;
const skip = !exe || !existsSync(exe) ? 'set CHROMIUM_PATH to run browser tests' : false;

let fx, browser;
before(async () => {
  if (skip) return;
  fx = await startFixture();
  browser = await chromium.launch({ headless: true, executablePath: exe });
});
after(async () => {
  await browser?.close();
  fx?.server.close();
});

const opts = (reports) => ({
  baseUrl: '', cookieDomain: '127.0.0.1', scrolls: 0, pageDelayMs: 0, log: () => {},
  report: async (b) => { reports.push(b); return { matched: 0 }; },
});

test('reads every group of the account and reports posts with permalinks', { skip }, async () => {
  const reports = [];
  const o = opts(reports);
  o.baseUrl = fx.url;
  const stats = await collectAccount(browser, { cookies: SESSION, proxy: null, targets: [{ externalId: '111' }, { externalId: '222' }, { externalId: 'closed' }] }, o);
  assert.equal(stats.groups, 2);
  assert.deepEqual(stats.targets.map((t) => t.status), ['ok', 'ok', 'no-access'], 'not a member of the closed group');
  assert.equal(stats.posts, 4);
  const first = reports[0];
  assert.equal(first.target.name, 'Group 111');
  const ann = first.posts.find((p) => p.id === '9001');
  assert.match(ann.text, /need a good gas engineer/);
  assert.equal(ann.url, `${fx.url}/groups/111/posts/9001/`);
  assert.equal(ann.author, 'Ann Smith');
});

test('a missing session raises LoginRequired instead of reporting nothing', { skip }, async () => {
  const o = opts([]);
  o.baseUrl = fx.url;
  await assert.rejects(collectAccount(browser, { cookies: [], proxy: null, targets: [{ externalId: '111' }] }, o), LoginRequired);
});

test('reads through a SOCKS5 proxy that needs a username and password', { skip }, async () => {
  const socks = await startSocks5({ username: 'alice', password: 'p@ss:word' });
  try {
    const reports = [];
    const o = opts(reports);
    o.baseUrl = fx.url;
    const proxy = { server: `socks5://127.0.0.1:${socks.port}`, username: 'alice', password: 'p@ss:word' };
    const stats = await collectAccount(browser, { cookies: SESSION, proxy, targets: [{ externalId: '111' }] }, o);
    assert.equal(stats.posts, 3);
    assert.ok(socks.log.connects.length > 0, 'traffic went through the proxy');
    assert.equal(socks.log.authFailures, 0);
  } finally {
    socks.server.close();
  }
});

test('an unreachable proxy raises ProxyFailed so the account is paused', { skip }, async () => {
  const o = opts([]);
  o.baseUrl = fx.url;
  const proxy = { server: 'http://127.0.0.1:9' }; // nothing listens on the discard port
  await assert.rejects(collectAccount(browser, { cookies: SESSION, proxy, targets: [{ externalId: '111' }] }, o), ProxyFailed);
});
