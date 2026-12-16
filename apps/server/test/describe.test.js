import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeLine } from '../src/app.js';

test('proxy lines in error messages never contain the password', () => {
  for (const line of ['host:notaport:u:secretpw', 'h:1:u:secretpw', 'socks5://bob:secretpw@h:1', 'http://u:secretpw@h:abc']) {
    assert.ok(!describeLine(line).includes('secretpw'), line);
  }
  assert.equal(describeLine('h:8080'), 'h:8080');
});

test('a password with "@" is hidden whole, and a long line is handled quickly', () => {
  assert.equal(describeLine('socks5h://u:p@ss@h:1'), 'socks5h://u:***@h:1');
  assert.equal(describeLine('http://u@h:1'), 'http://u@h:1');
  const start = performance.now();
  describeLine('://:'.repeat(20000));
  assert.ok(performance.now() - start < 100);
});
