// Smoke test on a real Postgres: the migrations and the SQL of the main routes, which the other tests
// only meet through stand-ins. Skipped unless TEST_DATABASE_URL names a throwaway database, e.g.
//   TEST_DATABASE_URL=postgres://leadhowl:password@localhost:5432/leadhowl_test npm test -w @leadhowl/server
// Everything happens in a schema created here and dropped at the end; nothing else in the database is touched.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { readdirSync } from 'node:fs';
import postgres from 'postgres';
import { migrate } from '../src/db.js';
import { buildApp } from '../src/app.js';
import { removedKey } from '../src/leads.js';

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : 'TEST_DATABASE_URL is not set: point it at a throwaway Postgres database to run this test';
process.env.LOG_LEVEL = 'silent';

test('migrations and the main routes work on a real Postgres', { skip, timeout: 120_000 }, async () => {
  const schema = `leadhowl_test_${Date.now().toString(36)}_${randomBytes(4).toString('hex')}`;
  const admin = postgres(url, { max: 1, onnotice: () => {} });
  await admin`CREATE SCHEMA ${admin(schema)}`.catch(async (e) => { await admin.end({ timeout: 5 }); throw e; });
  // Every connection the app opens works inside the new schema only.
  const sql = postgres(url, { max: 4, onnotice: () => {}, connection: { search_path: schema } });

  // Alerts go to a listener on this machine, never out to the network.
  const hooks = [];
  const hook = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => { hooks.push(JSON.parse(body)); res.end('{}'); });
  });
  await new Promise((r) => hook.listen(0, '127.0.0.1', r));

  // buildApp starts no scanner, watchdog or retention timer: nothing here reads Facebook or any source.
  const app = buildApp({ sql, secret: randomBytes(32).toString('hex'), apiToken: 'smoke-admin-token' });
  const call = (method, path, payload) => app.inject({ method, url: path, payload, headers: { authorization: 'Bearer smoke-admin-token' } });
  const ok = async (method, path, payload) => {
    const res = await call(method, path, payload);
    assert.equal(res.statusCode, 200, `${method} ${path}: ${res.body}`);
    return res.json();
  };
  const post = (id, text) => ({ id, url: `https://www.facebook.com/groups/leadhowlsmoke/posts/${id}`, text, author: 'Anna', authorUrl: 'https://www.facebook.com/anna.example', ts: Date.now() - 60_000 });
  const ingest = (posts) => ok('POST', '/api/ingest', { collector: 'smoke', kind: 'server', platform: 'facebook', target: { externalId: 'leadhowlsmoke', name: 'Smoke group' }, posts });
  const leadIds = async () => (await sql`SELECT id FROM leads`).map((r) => r.id).sort();
  const removedKeys = async () => (await sql`SELECT key FROM removed_leads`).map((r) => r.key).sort();

  try {
    // ---- migrations: all of them, into the new schema, and a second run changes nothing
    await migrate(sql);
    await migrate(sql);
    const files = readdirSync(new URL('../migrations/', import.meta.url)).filter((f) => f.endsWith('.sql'));
    const [{ n: applied }] = await sql`SELECT count(*)::int AS n FROM _migrations`;
    assert.equal(applied, files.length);
    const tables = (await admin`SELECT table_name FROM information_schema.tables WHERE table_schema = ${schema}`).map((r) => r.table_name);
    for (const name of ['leads', 'targets', 'settings', 'channels', 'outbox', 'accounts', 'proxies', 'sources', 'removed_leads']) {
      assert.ok(tables.includes(name), `table ${name} is in the test schema`);
    }

    // ---- health and settings
    assert.equal((await ok('GET', '/api/health')).ok, true);
    const defaults = await ok('GET', '/api/settings');
    assert.deepEqual(defaults.phrases, []);
    assert.equal(defaults.leadRetentionDays, 0);
    assert.equal(defaults.publicGroups.intervalMin, 10);
    await ok('PUT', '/api/settings', { phrases: ['need a plumber'], exclusions: ['hiring'], leadRetentionDays: 30, publicGroups: { parallel: 2 } });
    const saved = await ok('GET', '/api/settings');
    assert.deepEqual(saved.phrases, ['need a plumber']);
    assert.equal(saved.leadRetentionDays, 30);
    assert.equal(saved.publicGroups.parallel, 2);
    assert.equal(saved.publicGroups.intervalMin, 10);

    // ---- a public group, the group list and the health card
    assert.deepEqual(await ok('POST', '/api/public-groups', { links: ['https://www.facebook.com/groups/leadhowlsmoke'] }), { added: 1, total: 1 });
    const groups = await ok('GET', '/api/public-groups');
    assert.equal(groups.length, 1);
    assert.equal(groups[0].external_id, 'leadhowlsmoke');
    assert.equal(groups[0].enabled, true);
    const health = await ok('GET', '/api/public-groups/health');
    assert.equal(health.open, 1);
    assert.equal(health.proxies, 0);
    assert.equal(health.leadRetentionDays, 30);

    // ---- one channel (a local webhook) and one batch that produces a lead
    const channel = await ok('POST', '/api/channels', { type: 'webhook', name: 'Smoke hook', config: { url: `http://127.0.0.1:${hook.address().port}/hook` } });
    assert.deepEqual(channel.secretsSet, ['url']);
    assert.deepEqual(await ingest([post('p1', 'Need a plumber in Leeds, any recommendations?'), post('p2', 'Selling a sofa, pick up today')]),
      { received: 2, matched: 1, alertErrors: [] });
    assert.equal(hooks.length, 1);
    assert.equal(hooks[0].data.post_id, 'p1');
    assert.equal(hooks[0].data.poster_name, 'Anna');
    assert.deepEqual((await sql`SELECT status FROM outbox`).map((r) => r.status), ['sent']);
    const [sentTo] = await ok('GET', '/api/channels');
    assert.equal(sentTo.lastError, null);
    assert.ok(sentTo.lastSentAt);
    assert.equal(sentTo.queued, 0);

    // ---- listing and changing the lead
    const inbox = await ok('GET', '/api/leads');
    assert.equal(inbox.length, 1);
    assert.equal(inbox[0].id, 'facebook:p1');
    assert.equal(inbox[0].status, 'new');
    assert.equal(inbox[0].author, 'Anna');
    assert.equal(inbox[0].phrase, 'need a plumber');
    assert.ok(inbox[0].alerted_at);
    await ok('PATCH', '/api/leads/facebook%3Ap1', { status: 'saved', note: 'call back' });
    assert.deepEqual(await ok('GET', '/api/leads'), []);
    const kept = await ok('GET', '/api/leads?status=saved');
    assert.equal(kept[0].note, 'call back');
    assert.equal((await ok('GET', '/api/leads?status=all')).length, 1);
    assert.equal((await ok('GET', '/api/stats/latency?days=7')).platforms[0].platform, 'facebook');
    assert.equal((await ok('GET', '/api/collectors'))[0].name, 'smoke');
    assert.equal((await ok('GET', '/api/targets')).length, 1);
    assert.equal((await app.inject({ method: 'GET', url: '/healthz' })).statusCode, 200);

    // ---- retention: old leads still new or hidden go, a saved one and a fresh one stay
    assert.equal((await ingest([post('p3', 'Need a plumber for a leaking tap'), post('p4', 'Does anyone know someone? I need a plumber today'), post('p5', 'Need a plumber, the boiler broke')])).matched, 3);
    assert.equal(hooks.length, 4);
    await ok('PATCH', '/api/leads/facebook%3Ap5', { status: 'hidden' });
    await sql`UPDATE leads SET found_at = now() - interval '40 days' WHERE id IN ('facebook:p1', 'facebook:p3', 'facebook:p5')`;
    assert.deepEqual(await app.leadRetention.runOnce(), { removed: 2 });
    assert.deepEqual(await leadIds(), ['facebook:p1', 'facebook:p4']);
    // The database's own SHA-256 and the one ingest computes must agree, or removed posts would come back.
    assert.deepEqual(await removedKeys(), [removedKey('facebook:p3'), removedKey('facebook:p5')].sort());
    assert.equal((await ingest([post('p3', 'Need a plumber for a leaking tap')])).matched, 0, 'a purged post is not stored again');
    assert.equal(hooks.length, 4, 'and not alerted again');

    // ---- deleting by hand: the lead, its queued alerts, and no way back in
    assert.deepEqual(await ok('DELETE', '/api/leads/facebook%3Ap1'), { ok: true });
    assert.deepEqual(await leadIds(), ['facebook:p4']);
    const [{ n: queued }] = await sql`SELECT count(*)::int AS n FROM outbox WHERE lead_id = 'facebook:p1'`;
    assert.equal(queued, 0);
    assert.ok((await removedKeys()).includes(removedKey('facebook:p1')));
    assert.equal((await ingest([post('p1', 'Need a plumber in Leeds, any recommendations?')])).matched, 0, 'a deleted post is not stored again');
    assert.equal((await call('DELETE', '/api/leads/facebook%3Ap1')).statusCode, 404);
    // Nothing of the person is left: the removed posts are kept as bare hashes.
    const columns = (await admin`SELECT column_name FROM information_schema.columns WHERE table_schema = ${schema} AND table_name = 'removed_leads'`).map((r) => r.column_name).sort();
    assert.deepEqual(columns, ['key', 'removed_at']);

    // ---- retention off (0): even a very old new lead stays
    await ok('PUT', '/api/settings', { leadRetentionDays: 0 });
    await sql`UPDATE leads SET found_at = now() - interval '900 days' WHERE id = 'facebook:p4'`;
    assert.deepEqual(await app.leadRetention.runOnce(), { removed: 0 });
    assert.deepEqual(await leadIds(), ['facebook:p4']);

    // ---- the worker feed with no accounts, and the remaining lists
    assert.deepEqual(await ok('POST', '/api/worker/claim', {}), { jobs: [] });
    assert.deepEqual(await ok('GET', '/api/accounts'), []);
    assert.deepEqual(await ok('GET', '/api/proxies'), []);
    assert.deepEqual(await ok('GET', '/api/sources'), []);
  } finally {
    await app.close();
    hook.closeAllConnections();
    hook.close();
    await sql.end({ timeout: 5 });
    // Only the schema this test created.
    await admin`DROP SCHEMA IF EXISTS ${admin(schema)} CASCADE`;
    await admin.end({ timeout: 5 });
  }
});
