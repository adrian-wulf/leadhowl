// What happens after LEADHOWL_SECRET was changed: stored secrets cannot be opened any more.
// Nothing may fail silently, and whatever still can work must keep working.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SecretError, open, seal, tryOpen } from '../src/crypto.js';
import { flushOutbox } from '../src/channels.js';
import { createWatchdog } from '../src/watchdog.js';
import { createProxyChecker } from '../src/proxyhealth.js';
import { createSourceScanner } from '../src/feeds.js';
import { aiConfig, aiProblem, keyUnreadable, providerKey } from '../src/ingest.js';
import { buildApp } from '../src/app.js';

process.env.LOG_LEVEL = 'silent';
const oldSecret = 'o'.repeat(40);
const secret = 'n'.repeat(40);
const UNREADABLE = 'stored secret cannot be read: was LEADHOWL_SECRET changed?';

// A database stand-in: `answer(query, values)` returns rows for the queries a test cares about.
function fakeSql(answer) {
  const log = [];
  const sql = Object.assign(async (strings, ...values) => {
    const q = strings.join('?').replace(/\s+/g, ' ').trim();
    log.push({ q, values });
    return answer(q, values) ?? [];
  }, { json: (x) => x });
  return Object.assign(sql, { log });
}
const okFetch = () => {
  const calls = [];
  return Object.assign(async (url, init) => { calls.push({ url, init }); return new Response('{}', { status: 200 }); }, { calls });
};

test('a wrong secret gives one stable error, not an OpenSSL message', () => {
  const sealed = seal('hunter2', oldSecret);
  assert.equal(open(sealed, oldSecret), 'hunter2');
  assert.throws(() => open(sealed, secret), (e) => e instanceof SecretError && e.message === UNREADABLE);
  assert.throws(() => open('not-a-sealed-value', secret), SecretError);
  assert.deepEqual(tryOpen(sealed, secret), { value: null, error: UNREADABLE });
  assert.deepEqual(tryOpen(sealed, oldSecret), { value: 'hunter2', error: null });
  assert.deepEqual(tryOpen(null, secret), { value: null, error: null });
});

test('alerts: the unreadable channel shows the error, the other channels are still sent', async () => {
  const channels = [
    { id: 1, type: 'telegram', name: 'Phone', config: { token: seal('123:ABC', oldSecret), chatId: '42' } },
    { id: 2, type: 'webhook', name: 'Hook', config: { url: seal('https://hook.example/in', secret), headerName: '', headerValue: null } },
  ];
  const lead = { id: 'facebook:1', platform: 'facebook', where_name: 'Gas Leeds', author: 'Anna', url: 'https://www.facebook.com/groups/g/posts/1', text: 'Need a gas engineer', phrase: 'gas engineer', intent: { grade: 'high', signals: [] } };
  const sql = fakeSql((q, v) => {
    if (q.startsWith('SELECT * FROM channels WHERE enabled')) return channels;
    if (q.startsWith('SELECT o.id AS outbox_id')) return [{ outbox_id: v[0] * 10, ...lead }];
  });
  const fetchImpl = okFetch();
  const errors = await flushOutbox({ sql, secret, log: {} }, { fetchImpl });

  assert.deepEqual(errors, [`Phone: ${UNREADABLE}`]);
  const channelErrors = Object.fromEntries(sql.log.filter((x) => x.q.startsWith('UPDATE channels SET last_error')).map((x) => [x.values.at(-1), x.values[0]]));
  assert.deepEqual(channelErrors, { 1: UNREADABLE, 2: null });
  assert.deepEqual(fetchImpl.calls.map((c) => c.url), ['https://hook.example/in'], 'the readable channel got its lead');
  // The unreadable channel's lead stays in the queue with the reason; the delivered one is marked sent.
  const retry = sql.log.find((x) => x.q.startsWith('UPDATE outbox SET attempts'));
  assert.equal(retry.values[0], UNREADABLE);
  assert.deepEqual(retry.values.at(-1), [10]);
  assert.deepEqual(sql.log.find((x) => x.q.startsWith("UPDATE outbox SET status = 'sent'")).values.at(-1), [20]);
});

test('watchdog notice: the unreadable channel is flagged, the rest still get the notice', async () => {
  const sql = fakeSql((q) => {
    if (q.startsWith('SELECT count(*)::int AS groups')) return [{ groups: 3, last: new Date() }];
    if (q.startsWith("SELECT value FROM settings WHERE key = 'stallNotice'")) return [{ value: '2026-01-01T00:00:00.000Z' }]; // reading again: a notice goes out
    if (q.startsWith('SELECT id, type, name, config FROM channels')) return [
      { id: 1, type: 'discord', name: 'Team', config: { url: seal('https://discord.example/hook', oldSecret) } },
      { id: 2, type: 'slack', name: 'Ops', config: { url: seal('https://slack.example/hook', secret) } },
    ];
  });
  const fetchImpl = okFetch();
  const warned = [];
  await createWatchdog({ sql, secret, fetchImpl, stallHours: 3, heartbeatUrl: '', log: { warn: (o) => warned.push(o) } }).tick();

  assert.deepEqual(fetchImpl.calls.map((c) => c.url), ['https://slack.example/hook']);
  assert.deepEqual(warned, [{ channel: 'Team', error: UNREADABLE }]);
  assert.deepEqual(sql.log.find((x) => x.q.startsWith('UPDATE channels SET last_error')).values, [UNREADABLE, 1]);
});

test('proxy check: an unreadable password is a failed check with the reason, other proxies are still checked', async () => {
  const row = (id, key) => ({ id, scheme: 'http', host: `p${id}.example`, port: 8000, username: 'u', password: seal('pw', key), healthy: true, fail_count: 0 });
  const sql = fakeSql((q) => (q.startsWith('SELECT * FROM proxies') ? [row(1, oldSecret), row(2, secret)] : null));
  const checked = [];
  const checker = createProxyChecker({ sql, secret, log: {}, check: async (p) => { checked.push(p); return { ok: true, ms: 5 }; } });
  const results = await checker.checkAll();

  assert.deepEqual(results, [{ id: 1, ok: false, ms: 0, error: UNREADABLE }, { id: 2, ok: true, ms: 5 }]);
  assert.deepEqual(checked.map((p) => [p.host, p.password]), [['p2.example', 'pw']], 'no request goes out without the password');
  const failed = sql.log.find((x) => x.q.startsWith('UPDATE proxies SET healthy = ?'));
  assert.deepEqual(failed.values, [true, 1, UNREADABLE, 1]); // still up after one failure; down after the second
});

test('AI filter: an unreadable key is reported and the filter steps aside', () => {
  const ai = { enabled: true, provider: 'custom', baseUrl: 'http://localhost:1234/v1', model: 'm', business: 'Gas engineer in Leeds', keys: { custom: seal('sk-test', oldSecret) } };
  assert.equal(keyUnreadable(ai, 'custom', secret), true);
  assert.equal(keyUnreadable(ai, 'custom', oldSecret), false);
  assert.equal(providerKey(ai, 'custom', secret), null);
  assert.equal(providerKey(ai, 'custom', oldSecret), 'sk-test');
  assert.equal(aiProblem(ai, secret), 'key-unreadable');
  assert.equal(aiProblem(ai, oldSecret), null);
  assert.equal(aiConfig(ai, secret), null, 'leads are alerted unfiltered rather than lost');
});

test('sources: an unreadable source secret is the stored error of that source', async () => {
  const sql = fakeSql(() => null);
  const row = { id: 5, type: 'reddit', name: 'Reddit', runs: 3, use_proxy: false, config: { subreddits: 'DIY', clientId: 'id', clientSecret: seal('shh', oldSecret) } };
  const res = await createSourceScanner({ sql, secret, log: {} }).runSource(row);
  assert.deepEqual(res, { ok: false, error: UNREADABLE });
  assert.deepEqual(sql.log.find((x) => x.q.startsWith('UPDATE sources SET last_run_at')).values, [UNREADABLE, 5]);
});

test('worker claim: an unreadable session asks for a new sign-in instead of failing the claim', async () => {
  const cookies = JSON.stringify([{ name: 'c_user', value: '1', domain: '.facebook.com' }]);
  const account = (id, key) => ({ id, platform: 'facebook', label: `A${id}`, country: null, proxy_mode: 'none', session: seal(cookies, key) });
  const sql = fakeSql((q) => (q.startsWith('UPDATE accounts SET claimed_until') ? [account(7, oldSecret), account(8, secret)] : null));
  const app = buildApp({ sql, secret, apiToken: 'admin-token' });
  try {
    const res = await app.inject({ method: 'POST', url: '/api/worker/claim', payload: {}, headers: { authorization: 'Bearer admin-token' } });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.json().jobs.map((j) => j.account.id), [8], 'the readable account is still handed out');
    assert.deepEqual(sql.log.find((x) => x.q.startsWith("UPDATE accounts SET status = 'needs-login'")).values, [UNREADABLE, 7]);
  } finally { await app.close(); }
});

test('settings and the channel test button answer with the reason instead of a server error', async () => {
  const sql = fakeSql((q) => {
    if (q.startsWith('SELECT key, value FROM settings')) return [{ key: 'ai', value: { enabled: true, provider: 'custom', baseUrl: 'http://localhost:1234/v1', model: 'm', business: 'x', keys: { custom: seal('sk', oldSecret) } } }];
    if (q.startsWith('SELECT * FROM channels WHERE id =')) return [{ id: 1, type: 'ntfy', name: 'Push', config: { url: 'https://ntfy.example/t', token: seal('tk', oldSecret) } }];
    if (q.startsWith('SELECT config FROM channels WHERE id =')) return [{ config: { token: seal('123:ABC', oldSecret), chatId: '1' } }];
  });
  const app = buildApp({ sql, secret, apiToken: 'admin-token' });
  const call = (method, url, payload) => app.inject({ method, url, payload, headers: { authorization: 'Bearer admin-token' } });
  try {
    const settings = await call('GET', '/api/settings');
    assert.equal(settings.statusCode, 200);
    assert.equal(settings.json().ai.problem, 'key-unreadable');
    assert.equal((await call('POST', '/api/ai/models', {})).json().error, 'key-unreadable');
    const sent = await call('POST', '/api/channels/1/test', {});
    assert.equal(sent.statusCode, 502);
    assert.equal(sent.json().error, UNREADABLE);
    assert.deepEqual(sql.log.find((x) => x.q.startsWith('UPDATE channels SET last_error')).values, [UNREADABLE, 1]);
    assert.equal((await call('POST', '/api/telegram/detect', { channelId: 1 })).json().error, UNREADABLE);
  } finally { await app.close(); }
});
