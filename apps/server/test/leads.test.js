import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { buildApp } from '../src/app.js';
import { PURGE_STATUSES, removedKey, retentionCutoff } from '../src/leads.js';

process.env.LOG_LEVEL = 'silent';
const DAY = 86_400_000;
const sha = (id) => createHash('sha256').update(id).digest('hex');

// A stand-in database that knows just the lead queries: leads, the keys of removed posts and the settings.
// Every other query answers with no rows.
function fakeDb(settings = {}) {
  const leads = new Map(); // id -> { id, status, found_at }
  const removed = new Set();
  const queries = [];
  const sql = Object.assign(async (strings, ...v) => {
    const q = strings.join('?').replace(/\s+/g, ' ').trim();
    queries.push(q);
    if (q.startsWith('SELECT key, value FROM settings')) return Object.entries(settings).map(([key, value]) => ({ key, value }));
    if (q.startsWith("SELECT value FROM settings WHERE key = 'leadRetentionDays'")) return 'leadRetentionDays' in settings ? [{ value: settings.leadRetentionDays }] : [];
    if (q.startsWith('INSERT INTO settings')) { settings[v[0]] = v[1]; return []; }
    if (q.startsWith('SELECT 1 FROM removed_leads WHERE key =')) return removed.has(v[0]) ? [{ found: 1 }] : [];
    if (q.startsWith('INSERT INTO leads')) {
      if (leads.has(v[0])) return [];
      leads.set(v[0], { id: v[0], status: 'new', found_at: new Date() });
      return [{ id: v[0] }];
    }
    const drop = (l) => { leads.delete(l.id); removed.add(sha(l.id)); };
    if (q.includes('DELETE FROM leads WHERE id =')) {
      const hit = leads.get(v[0]);
      if (hit) drop(hit);
      return [{ n: hit ? 1 : 0 }];
    }
    if (q.includes('DELETE FROM leads WHERE status = ANY(')) {
      const [statuses, cutoff] = v;
      const gone = [...leads.values()].filter((l) => statuses.includes(l.status) && l.found_at < cutoff);
      gone.forEach(drop);
      return [{ n: gone.length }];
    }
    return [];
  }, { json: (x) => x });
  return { sql, leads, removed, settings, queries };
}

const tokens = { apiToken: 'admin-token', collectorToken: 'collector-token', workerToken: 'worker-token' };
const build = (db) => buildApp({ sql: db.sql, secret: 's'.repeat(32), ...tokens });
const call = (app, method, url, token, payload) => app.inject({ method, url, payload, headers: { authorization: `Bearer ${token}` } });
const batch = { collector: 'test', platform: 'facebook', posts: [{ id: '111', url: 'https://www.facebook.com/groups/g/posts/111', text: 'Need a plumber in Leeds, any recommendations?', author: 'Anna' }] };

test('only the admin token may delete a lead', async () => {
  const db = fakeDb({ phrases: ['need a plumber'] });
  const app = build(db);
  try {
    await call(app, 'POST', '/api/ingest', 'collector-token', batch);
    assert.equal(db.leads.size, 1);
    assert.equal((await app.inject({ method: 'DELETE', url: '/api/leads/facebook%3A111' })).statusCode, 401);
    assert.equal((await call(app, 'DELETE', '/api/leads/facebook%3A111', 'collector-token')).statusCode, 403);
    assert.equal((await call(app, 'DELETE', '/api/leads/facebook%3A111', 'worker-token')).statusCode, 403);
    assert.equal(db.leads.size, 1, 'a refused request deletes nothing');
    assert.equal((await call(app, 'DELETE', '/api/leads/facebook%3A111', 'admin-token')).statusCode, 200);
    assert.equal(db.leads.size, 0);
  } finally { await app.close(); }
});

test('a deleted lead is gone, and the same post is not stored again', async () => {
  const db = fakeDb({ phrases: ['need a plumber'] });
  const app = build(db);
  try {
    assert.equal((await call(app, 'POST', '/api/ingest', 'admin-token', batch)).json().matched, 1);
    assert.equal((await call(app, 'POST', '/api/ingest', 'admin-token', batch)).json().matched, 0, 'already in the inbox');
    assert.deepEqual((await call(app, 'DELETE', '/api/leads/facebook%3A111', 'admin-token')).json(), { ok: true });
    // Only the hash of the id stays behind: nothing of the post or its author.
    assert.deepEqual([...db.removed], [sha('facebook:111')]);
    assert.equal(removedKey('facebook:111'), sha('facebook:111'));
    assert.equal((await call(app, 'POST', '/api/ingest', 'collector-token', batch)).json().matched, 0, 'the post must not come back');
    assert.equal(db.leads.size, 0);
    // Another post still gets in.
    const other = { ...batch, posts: [{ ...batch.posts[0], id: '222' }] };
    assert.equal((await call(app, 'POST', '/api/ingest', 'collector-token', other)).json().matched, 1);
    const again = await call(app, 'DELETE', '/api/leads/facebook%3A111', 'admin-token');
    assert.equal(again.statusCode, 404);
    assert.equal(again.json().error, 'not-found');
  } finally { await app.close(); }
});

test('the retention setting is an integer from 0 to 3650, 0 by default', async () => {
  const db = fakeDb();
  const app = build(db);
  try {
    assert.equal((await call(app, 'GET', '/api/settings', 'admin-token')).json().leadRetentionDays, 0);
    for (const [sent, stored] of [[30, 30], [30.4, 30], [99999, 3650], [-5, 0], ['abc', 0], ['14', 14]]) {
      await call(app, 'PUT', '/api/settings', 'admin-token', { leadRetentionDays: sent });
      assert.equal(db.settings.leadRetentionDays, stored, `${sent} -> ${stored}`);
    }
    assert.equal((await call(app, 'GET', '/api/settings', 'admin-token')).json().leadRetentionDays, 14);
    assert.equal((await call(app, 'PUT', '/api/settings', 'collector-token', { leadRetentionDays: 1 })).statusCode, 403);
  } finally { await app.close(); }
});

test('retention deletes old leads that are still new or hidden, and nothing else', async () => {
  const now = Date.now();
  assert.equal(retentionCutoff(0, now), null);
  assert.equal(retentionCutoff(-3, now), null);
  assert.equal(retentionCutoff(30, now).getTime(), now - 30 * DAY);
  assert.deepEqual(PURGE_STATUSES, ['new', 'hidden']);

  const db = fakeDb({ leadRetentionDays: 30 });
  const put = (id, status, ageDays) => db.leads.set(id, { id, status, found_at: new Date(now - ageDays * DAY) });
  put('facebook:old-new', 'new', 31);
  put('facebook:old-hidden', 'hidden', 400);
  put('facebook:old-saved', 'saved', 400);
  put('facebook:old-contacted', 'contacted', 400);
  put('facebook:fresh-new', 'new', 29);
  put('facebook:fresh-hidden', 'hidden', 1);
  const app = build(db);
  try {
    assert.deepEqual(await app.leadRetention.runOnce(), { removed: 2 });
    assert.deepEqual([...db.leads.keys()].sort(), ['facebook:fresh-hidden', 'facebook:fresh-new', 'facebook:old-contacted', 'facebook:old-saved']);
    assert.deepEqual([...db.removed].sort(), [sha('facebook:old-new'), sha('facebook:old-hidden')].sort());
    assert.deepEqual(await app.leadRetention.runOnce(), { removed: 0 });

    // 0 = keep forever: the job does not even look at the leads.
    db.settings.leadRetentionDays = 0;
    put('facebook:ancient', 'new', 5000);
    db.queries.length = 0;
    assert.deepEqual(await app.leadRetention.runOnce(), { removed: 0 });
    assert.equal(db.leads.has('facebook:ancient'), true);
    assert.equal(db.queries.some((q) => q.includes('DELETE')), false);
  } finally { await app.close(); }
});

test('a post removed by retention is not stored again either', async () => {
  const db = fakeDb({ phrases: ['need a plumber'], leadRetentionDays: 7 });
  const app = build(db);
  try {
    await call(app, 'POST', '/api/ingest', 'admin-token', batch);
    db.leads.get('facebook:111').found_at = new Date(Date.now() - 8 * DAY);
    assert.deepEqual(await app.leadRetention.runOnce(), { removed: 1 });
    assert.equal((await call(app, 'POST', '/api/ingest', 'admin-token', batch)).json().matched, 0);
    assert.equal(db.leads.size, 0);
  } finally { await app.close(); }
});
