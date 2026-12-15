import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { stallCheck } from '../src/watchdog.js';
import { sendNoticeToChannel } from '@leadhowl/core';
import { nameRegex } from '../src/fbpublic.js';

const H = 3_600_000;
const now = Date.UTC(2026, 0, 10, 12);

test('reading counts as stalled after stallHours without a read', () => {
  const base = { groups: 5, startedAt: now - 10 * H, now, stallHours: 3 };
  assert.equal(stallCheck({ ...base, lastReadAt: new Date(now - 1 * H) }).stalled, false);
  const s = stallCheck({ ...base, lastReadAt: new Date(now - 5 * H) });
  assert.equal(s.stalled, true);
  assert.equal(s.hours, 5);
});

test('no alarm with nothing to watch, with the watchdog off, or right after a start', () => {
  const old = new Date(now - 80 * H);
  assert.equal(stallCheck({ groups: 0, lastReadAt: old, startedAt: now - 10 * H, now, stallHours: 3 }).stalled, false);
  assert.equal(stallCheck({ groups: 5, lastReadAt: old, startedAt: now - 10 * H, now, stallHours: 0 }).stalled, false);
  // The server was down for days and has just come back: the scanner gets its grace period first.
  assert.equal(stallCheck({ groups: 5, lastReadAt: old, startedAt: now - 5 * 60_000, now, stallHours: 3 }).stalled, false);
  assert.equal(stallCheck({ groups: 5, lastReadAt: old, startedAt: now - 20 * 60_000, now, stallHours: 3 }).stalled, true);
});

test('never read since the start: stalled once stallHours have passed', () => {
  assert.equal(stallCheck({ groups: 2, lastReadAt: null, startedAt: now - 1 * H, now, stallHours: 3 }).stalled, false);
  assert.equal(stallCheck({ groups: 2, lastReadAt: null, startedAt: now - 4 * H, now, stallHours: 3 }).stalled, true);
});

const got = [];
const srv = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => { got.push({ url: req.url, body: JSON.parse(body) }); res.end('{}'); });
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
after(() => srv.close());
const url = `http://127.0.0.1:${srv.address().port}`;

test('a notice reaches Discord, Slack, ntfy and webhook channels as plain text', async () => {
  const notice = { kind: 'stalled', message: 'Leadhowl: no group has been read for 5 h.' };
  await sendNoticeToChannel({ type: 'discord', config: { url: url + '/d' } }, notice);
  await sendNoticeToChannel({ type: 'slack', config: { url: url + '/s' } }, notice);
  await sendNoticeToChannel({ type: 'ntfy', config: { url: url + '/my-topic' } }, notice);
  await sendNoticeToChannel({ type: 'webhook', config: { url: url + '/w' } }, notice);
  assert.equal(got[0].body.content, notice.message);
  assert.equal(got[1].body.text, notice.message);
  assert.equal(got[2].body.topic, 'my-topic');
  assert.equal(got[3].body.data.kind, 'stalled');
  await assert.rejects(sendNoticeToChannel({ type: 'email', config: {} }, notice));
});

test('queue order fragments become a safe regex', () => {
  assert.equal(new RegExp(nameRegex(['jobs', 'an und verkauf']), 'i').test('Flohmarkt An- und Verkauf'), true);
  assert.equal(new RegExp(nameRegex(['c++ (pro)']), 'i').test('C++ (Pro) devs'), true);
  assert.equal(nameRegex([]), '\\A\\Z.');
});
