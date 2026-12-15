// Leadhowl worker: polls the server for due accounts, reads their groups, reports posts.
import { chromium } from 'playwright-core';
import { collectAccount, LoginRequired, ProxyFailed } from './collect.js';
import { VERSION } from './version.js';

const SERVER = (process.env.LEADHOWL_SERVER_URL || 'http://server:8787').replace(/\/+$/, '');
const TOKEN = process.env.LEADHOWL_API_TOKEN;
const NAME = process.env.LEADHOWL_WORKER_NAME || 'worker';
const POLL_MS = Number(process.env.LEADHOWL_POLL_SECONDS || 60) * 1000;
const PARALLEL = Math.max(1, Number(process.env.LEADHOWL_WORKER_PARALLEL || 1));
// Test hook: LEADHOWL_FACEBOOK_URL points the worker at the stand-in page in test/fixture.js.
const BASE_URL = (process.env.LEADHOWL_FACEBOOK_URL || 'https://www.facebook.com').replace(/\/+$/, '');
const SCROLLS = Number(process.env.LEADHOWL_SCROLLS || 2);
const ONCE = process.argv.includes('--once');

if (!TOKEN) {
  console.error('Missing LEADHOWL_API_TOKEN');
  process.exit(1);
}
const log = (...a) => console.log(new Date().toISOString(), ...a);

async function api(path, body) {
  const res = await fetch(SERVER + '/api' + path, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${path}: ${json.error || 'HTTP ' + res.status}`);
  return json;
}

async function runJob(browser, job) {
  const { account } = job;
  log(`account #${account.id} "${account.label}": ${job.targets.length} groups via ${job.proxy ? job.proxy.server : 'direct connection'}`);
  try {
    const stats = await collectAccount(browser, job, {
      baseUrl: BASE_URL,
      // Test hook, never set in a real install: moves the session cookies to the host of the stand-in page.
      cookieDomain: process.env.LEADHOWL_COOKIE_DOMAIN || undefined,
      scrolls: SCROLLS,
      pageDelayMs: Number(process.env.LEADHOWL_PAGE_DELAY_MS || 4000),
      log,
      report: (batch) => api('/ingest', { ...batch, collector: NAME, kind: 'worker', version: VERSION }),
    });
    await api('/worker/report', { accountId: account.id, status: 'ok', error: stats.errors.slice(0, 3).join('; ') || null, targets: stats.targets });
    log(`account #${account.id} done: ${stats.groups} groups, ${stats.posts} posts, ${stats.matched} new leads`);
  } catch (e) {
    const status = e instanceof LoginRequired ? 'needs-login' : e instanceof ProxyFailed ? 'proxy-down' : 'ok';
    log(`account #${account.id} failed (${status}): ${e.message}`);
    await api('/worker/report', { accountId: account.id, status, error: e.message.slice(0, 500) }).catch((err) => log(err.message));
  }
}

async function tick(browser) {
  const { jobs } = await api('/worker/claim', { max: PARALLEL });
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(PARALLEL, jobs.length) }, async () => {
    while (next < jobs.length) await runJob(browser, jobs[next++]);
  }));
  return jobs.length;
}

const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined });
log(`worker "${NAME}" polling ${SERVER} every ${POLL_MS / 1000}s`);
let stopping = false;
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { stopping = true; });

do {
  try {
    await tick(browser);
  } catch (e) {
    log('poll failed:', e.message);
  }
  if (ONCE) break;
  for (let waited = 0; waited < POLL_MS && !stopping; waited += 1000) await new Promise((r) => setTimeout(r, 1000));
} while (!stopping);

await browser.close();
