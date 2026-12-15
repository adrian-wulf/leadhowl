import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeConfig, missingFields, sendEmail } from '../src/channels.js';
import { open } from '../src/crypto.js';

const secret = 'a'.repeat(64);

test('secrets are sealed and an empty secret keeps the stored one', () => {
  const first = mergeConfig('telegram', { token: '123:ABC', chatId: '-100' }, {}, secret);
  assert.notEqual(first.token, '123:ABC');
  assert.equal(open(first.token, secret), '123:ABC');
  const second = mergeConfig('telegram', { token: '', chatId: '-200' }, first, secret);
  assert.equal(second.token, first.token);
  assert.equal(second.chatId, '-200');
  assert.deepEqual(missingFields('webhook', mergeConfig('webhook', {}, {}, secret)), ['url']);
});

test('e-mail sends one message per batch', async () => {
  const sent = [];
  const factory = (opts) => ({ sendMail: async (m) => sent.push({ opts, m }) });
  await sendEmail({ host: 'smtp.example.com', port: 587, user: 'u', pass: 'p', to: 'me@example.com' }, [
    { phrase: 'need gas engineer', where: 'Gas Leeds', url: 'https://x/1', text: 'Need one', author: 'A' },
    { phrase: 'plumber', where: 'Leeds', url: 'https://x/2', text: 'Plumber?', author: 'B' },
  ], factory);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].m.subject, 'Leadhowl: 2 new leads');
  assert.match(sent[0].m.text, /https:\/\/x\/1[\s\S]*https:\/\/x\/2/);
  assert.deepEqual(sent[0].opts.auth, { user: 'u', pass: 'p' });
});
