import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHmac } from 'node:crypto';
import { sendToChannel, openbotEvent } from '../src/notify.js';

const SECRET = 'whsec_' + Buffer.alloc(33, 7).toString('base64');
const got = [];
let busy = 0;
// A fake OpenBot relay that checks signatures the way its docs describe.
const srv = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c));
  req.on('end', () => {
    const ts = req.headers['x-openbot-timestamp'];
    const id = req.headers['x-openbot-delivery-id'];
    const want = 'sha256=' + createHmac('sha256', SECRET).update(`${ts}.${id}.${raw}`).digest('hex');
    if (req.headers['x-openbot-signature'] !== want || Math.abs(Date.now() / 1000 - Number(ts)) > 300) { res.statusCode = 401; return res.end('bad signature'); }
    if (busy > 0) { busy--; res.statusCode = 503; return res.end('busy'); }
    got.push({ id, body: JSON.parse(raw) });
    res.statusCode = 202; res.end();
  });
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${srv.address().port}/v1/hook`;
after(() => srv.close());

const lead = (n) => ({ id: `facebook:${n}`, platform: 'facebook', where: 'Gas Leeds', author: 'Anna', url: `https://www.facebook.com/groups/9/posts/${n}/`,
  text: 'Need a gas engineer', phrase: 'gas engineer', intent: { grade: 'high', signals: ['need'] }, externalId: '9', aiScore: 91, aiReason: 'asks for a quote' });

test('one signed event per lead, with a stable delivery ID', async () => {
  got.length = 0;
  const r = await sendToChannel({ type: 'openbot', config: { url, secret: SECRET } }, [lead(1), lead(2)]);
  assert.deepEqual(r, { sent: 2, errors: [] });
  assert.equal(got[0].body.type, 'leadhowl.lead');
  assert.equal(got[0].body.data.post_url, 'https://www.facebook.com/groups/9/posts/1/');
  assert.equal(got[0].body.data.lead_id, 'facebook:1');
  assert.equal(got[0].body.data.ai_score, 91);
  assert.ok(got[0].body.occurredAt);
  await sendToChannel({ type: 'openbot', config: { url, secret: SECRET } }, [lead(1)]);
  assert.equal(got[2].id, got[0].id, 'a repeat has the same delivery ID, so OpenBot drops it');
  assert.notEqual(got[1].id, got[0].id);
});

test('batch mode sends one event with all leads', async () => {
  got.length = 0;
  const r = await sendToChannel({ type: 'openbot', config: { url, secret: SECRET, batch: true } }, [lead(1), lead(2), lead(3)]);
  assert.deepEqual(r, { sent: 3, errors: [] });
  assert.equal(got.length, 1);
  assert.equal(got[0].body.type, 'leadhowl.leads');
  assert.equal(got[0].body.data.count, 3);
  assert.equal(got[0].body.data.leads[2].lead_id, 'facebook:3');
});

test('a busy host is retried; a wrong secret is explained', async () => {
  got.length = 0;
  busy = 2;
  const ok = await sendToChannel({ type: 'openbot', config: { url, secret: SECRET } }, [lead(5)], { retryWaits: [10, 10, 10] });
  assert.deepEqual(ok, { sent: 1, errors: [] });
  const bad = await sendToChannel({ type: 'openbot', config: { url, secret: 'whsec_wrong' } }, [lead(6)], { retryWaits: [10] });
  assert.equal(bad.sent, 0);
  assert.match(bad.errors[0], /openbot: HTTP 401 \(wrong secret/);
});

test('event shape matches the OpenBot body rules', () => {
  const e = openbotEvent([lead(1)], false, new Date('2026-12-09T10:00:00Z'));
  assert.deepEqual(Object.keys(e), ['type', 'occurredAt', 'data']);
  assert.equal(e.occurredAt, '2026-12-09T10:00:00.000Z');
});

test('events carry the rule grade and the reason the post went through', () => {
  const e = openbotEvent([{ ...lead(2), intent: { grade: 'medium', score: 1, signals: ['szukam', '~portfolio'] } }], true);
  const d = e.data.leads[0];
  assert.equal(d.intent, 'medium');
  assert.equal(d.intent_score, 1);
  assert.equal(d.intent_reason, 'request: szukam · offer: portfolio');
});

test('a lead passed by the AI filter skips the channel grade', async () => {
  const { leadsForChannel } = await import('../src/notify.js');
  const low = { phrase: 'strona', intent: { grade: 'low' } };
  assert.equal(leadsForChannel([low], { minGrade: 'medium' }).length, 0);
  assert.equal(leadsForChannel([{ ...low, aiScore: 45 }], { minGrade: 'medium' }).length, 1);
});
