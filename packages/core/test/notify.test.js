import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { sendToChannel, leadsForChannel, webhookPayload } from '../src/notify.js';

const got = [];
const srv = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    got.push({ url: req.url, headers: req.headers, body: JSON.parse(body || '{}') });
    if (req.url.startsWith('/fail')) { res.statusCode = 404; return res.end('Unknown Webhook'); }
    res.end('ok');
  });
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${srv.address().port}`;
after(() => srv.close());

const lead = (phrase, grade, extra = {}) => ({
  id: 'facebook:111', platform: 'facebook', where: 'Gas Leeds', author: 'Anna', url: 'https://www.facebook.com/groups/9/posts/111/',
  text: 'Need a gas engineer today', phrase, intent: { grade, signals: ['need'] }, externalId: '9', postedAt: 1764900000000, ...extra,
});

test('a channel takes only its phrases and grades', () => {
  const leads = [lead('need gas engineer', 'high'), lead('boiler repair', 'low'), lead('plumber', 'medium')];
  assert.equal(leadsForChannel(leads, { phrases: [], minGrade: 'low' }).length, 3);
  assert.deepEqual(leadsForChannel(leads, { phrases: ['Boiler repair', 'plumber'], minGrade: 'low' }).map((l) => l.phrase), ['boiler repair', 'plumber']);
  assert.deepEqual(leadsForChannel(leads, { phrases: [], minGrade: 'medium' }).map((l) => l.intent.grade), ['high', 'medium']);
});

test('discord, slack, ntfy and webhook get one message per lead', async () => {
  got.length = 0;
  const l = [lead('need gas engineer', 'high')];
  assert.deepEqual(await sendToChannel({ type: 'discord', config: { url: base + '/discord' } }, l), { sent: 1, errors: [] });
  assert.deepEqual(await sendToChannel({ type: 'slack', config: { url: base + '/slack' } }, l), { sent: 1, errors: [] });
  assert.deepEqual(await sendToChannel({ type: 'ntfy', config: { url: base + '/leads', token: 'tk' } }, l), { sent: 1, errors: [] });
  assert.deepEqual(await sendToChannel({ type: 'webhook', config: { url: base + '/hook', headerName: 'X-Key', headerValue: 's3' } }, l), { sent: 1, errors: [] });
  const [discord, slack, ntfy, hook] = got;
  assert.match(discord.body.content, /need gas engineer[\s\S]*posts\/111/);
  assert.deepEqual(discord.body.allowed_mentions, { parse: [] }, 'no @everyone pings from post text');
  assert.match(slack.body.text, /Gas Leeds/);
  assert.equal(ntfy.url, '/');
  assert.equal(ntfy.body.topic, 'leads');
  assert.equal(ntfy.body.title, '"need gas engineer" · Gas Leeds');
  assert.equal(ntfy.body.click, 'https://www.facebook.com/groups/9/posts/111/');
  assert.equal(ntfy.headers.authorization, 'Bearer tk');
  assert.equal(hook.headers['x-key'], 's3');
  assert.equal(hook.body.data.post_url, 'https://www.facebook.com/groups/9/posts/111/');
  assert.equal(hook.body.data.group_id, '9');
  assert.equal(hook.body.data.label, 'High');
});

test('a failing channel stops after the first error and reports it', async () => {
  const r = await sendToChannel({ type: 'discord', config: { url: base + '/fail' } }, [lead('a', 'high'), lead('b', 'high')]);
  assert.equal(r.sent, 0);
  assert.equal(r.errors.length, 1);
  assert.match(r.errors[0], /discord: HTTP 404: Unknown Webhook/);
});

test('webhook payload keeps the Groups Watcher field names', () => {
  const p = webhookPayload(lead('x', 'medium'), new Date('2026-12-06T00:00:00Z'));
  assert.deepEqual(Object.keys(p.data).slice(0, 14), ['group_name', 'group_id', 'group_url', 'poster_name', 'poster_url', 'post_url', 'post_id', 'post_type', 'body', 'images', 'videos', 'timestamp', 'posted_at', 'platform']);
  assert.equal(p.data.post_id, '111');
  assert.equal(p.data.timestamp, '2026-12-06T00:00:00.000Z');
});

test('webhook payload carries the author profile link', () => {
  const p = webhookPayload({ ...lead('x', 'high'), authorUrl: 'https://www.facebook.com/profile.php?id=1' });
  assert.equal(p.data.poster_url, 'https://www.facebook.com/profile.php?id=1');
  assert.equal(webhookPayload(lead('x', 'high')).data.poster_url, '');
});
