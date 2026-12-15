import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeLine } from '../src/app.js';

test('proxy lines in error messages never contain the password', () => {
  for (const line of ['host:notaport:u:secretpw', 'h:1:u:secretpw', 'socks5://bob:secretpw@h:1', 'http://u:secretpw@h:abc']) {
    assert.ok(!describeLine(line).includes('secretpw'), line);
  }
  assert.equal(describeLine('h:8080'), 'h:8080');
});
