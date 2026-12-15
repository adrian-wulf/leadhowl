import { connect, migrate } from './db.js';
import { buildApp } from './app.js';
import { secretProblem, sourceUrlProblem } from './env.js';

const fail = (message) => { console.error(message); process.exit(1); };
const env = (name, fallback) => {
  const v = process.env[name] ?? fallback;
  if (v === undefined || v === '') fail(`Missing environment variable ${name} (see .env.example)`);
  return v;
};
// The admin token and the encryption secret must be long and not a value copied from an example.
const strong = (name) => {
  const v = env(name);
  const problem = secretProblem(name, v);
  if (problem) fail(problem);
  return v;
};

// Checked before the database is touched, so a bad value never gets as far as sealing anything.
const apiToken = strong('LEADHOWL_API_TOKEN');
const secret = strong('LEADHOWL_SECRET');
const badSource = sourceUrlProblem(process.env.LEADHOWL_SOURCE_URL);
if (badSource) fail(badSource);

const sql = connect(env('DATABASE_URL'));
await migrate(sql);

// The narrower tokens must differ from the admin token, or they would silently be the admin token.
const narrow = (name) => {
  const v = (process.env[name] || '').trim();
  if (v && v === apiToken) fail(`${name} must differ from LEADHOWL_API_TOKEN`);
  if (v && v.length < 24) fail(`${name} is too short: use at least 24 characters (openssl rand -hex 24)`);
  return v;
};
const app = buildApp({ sql, secret, apiToken,
  collectorToken: narrow('LEADHOWL_COLLECTOR_TOKEN'), workerToken: narrow('LEADHOWL_WORKER_TOKEN') });
// Local by default: the panel is plain HTTP. The Docker image sets HOST=0.0.0.0 (the published port stays on 127.0.0.1).
await app.listen({ host: process.env.HOST || '127.0.0.1', port: Number(process.env.PORT || 8787) });
// Public Facebook groups are read by the server itself (no browser); LEADHOWL_PUBLIC_SCAN=off disables it.
if (process.env.LEADHOWL_PUBLIC_SCAN !== 'off') app.publicScanner.start();
// Proxy health checks every LEADHOWL_PROXY_CHECK_MINUTES (default 10, 0 = off).
app.proxyChecker.start();
// Watchdog: tells the channels when nothing has been read for LEADHOWL_STALL_HOURS (default 3, 0 = off)
// and pings LEADHOWL_HEARTBEAT_URL while everything works.
app.watchdog.start();
// Alert queue: retries channels that could not take a lead (e.g. the OpenBot host was offline).
app.outboxWorker.start();
// Lead retention: now and then hourly, deletes old leads when "delete leads after N days" is set (0 = off).
app.leadRetention.start();
// Reddit / Hacker News / Mastodon / Bluesky / RSS sources (LEADHOWL_SOURCES=off disables them).
if (process.env.LEADHOWL_SOURCES !== 'off') app.sourceScanner.start();

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, async () => {
    await app.close();
    await sql.end();
    process.exit(0);
  });
}
