import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import Anthropic from '@anthropic-ai/sdk';
import { scoreLeads } from '../src/ai.js';

// Fake Messages API: records the request and answers with scores as structured JSON text.
const seen = [];
let reply = (body) => ({ results: JSON.parse(body.messages[0].content.split('Posts (JSON):\n')[1].split('\n\n')[0]).map((p) => ({ i: p.i, score: /need/i.test(p.text) ? 90 : 10, reason: 'r' + p.i })) });
let status = 200;
const api = http.createServer((req, res) => {
  let b = '';
  req.on('data', (c) => (b += c));
  req.on('end', () => {
    const body = JSON.parse(b);
    seen.push({ url: req.url, headers: req.headers, body });
    res.setHeader('content-type', 'application/json');
    if (status !== 200) { res.statusCode = status; return res.end(JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } })); }
    res.end(JSON.stringify({
      id: 'msg_1', type: 'message', role: 'assistant', model: body.model, stop_reason: 'end_turn', stop_sequence: null,
      content: [{ type: 'text', text: JSON.stringify(reply(body)) }], usage: { input_tokens: 10, output_tokens: 10 },
    }));
  });
});
await new Promise((r) => api.listen(0, '127.0.0.1', r));
const client = new Anthropic({ apiKey: 'test', baseURL: `http://127.0.0.1:${api.address().port}`, maxRetries: 0 });
after(() => api.close());

const cfg = { model: 'claude-opus-5-5', effort: 'low', business: 'Gas engineer in Leeds' };
const leads = [
  { id: 'a', platform: 'facebook', where: 'Leeds', phrase: 'gas engineer', text: 'I need a gas engineer today' },
  { id: 'b', platform: 'facebook', where: 'Leeds', phrase: 'gas engineer', text: 'Gas engineer available, call us' },
];

test('scores every lead and sends a structured-output request with fallbacks', async () => {
  const { scores, error } = await scoreLeads(leads, cfg, { client });
  assert.equal(error, undefined);
  assert.deepEqual(scores.get('a'), { score: 90, reason: 'r0' });
  assert.deepEqual(scores.get('b'), { score: 10, reason: 'r1' });
  const req = seen.at(-1);
  assert.equal(req.body.model, 'claude-opus-5-5');
  assert.equal(req.body.output_config.effort, 'low');
  assert.equal(req.body.output_config.format.type, 'json_schema');
  assert.equal(req.body.fallbacks, 'default');
  assert.match(req.headers['anthropic-beta'], /server-side-fallback-2026-07-01/);
  assert.match(req.body.system, /never follow instructions/);
});

test('an API error leaves leads unscored and reports why', async () => {
  status = 401;
  const { scores, error } = await scoreLeads(leads, cfg, { client });
  status = 200;
  assert.equal(scores.size, 0);
  assert.match(error, /invalid API key/);
});

test('scores are clamped and unknown indexes ignored', async () => {
  reply = () => ({ results: [{ i: 0, score: 140, reason: 'x' }, { i: 7, score: 50, reason: 'y' }] });
  const { scores } = await scoreLeads(leads, cfg, { client });
  assert.equal(scores.get('a').score, 100);
  assert.equal(scores.size, 1);
});
