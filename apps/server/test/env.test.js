import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { looksLikePlaceholder, secretProblem, sourceUrlProblem } from '../src/env.js';
import { DEFAULT_SOURCE_URL, VERSION, httpUrl } from '../src/version.js';
import { UA } from '../src/sources/util.js';

test('the admin token and the secret must be at least 24 characters', () => {
  assert.match(secretProblem('LEADHOWL_API_TOKEN', 'short'), /^LEADHOWL_API_TOKEN is too short: use at least 24 characters .*openssl rand -hex 32/);
  assert.match(secretProblem('LEADHOWL_SECRET', 'x'.repeat(23)), /^LEADHOWL_SECRET is too short/);
  assert.match(secretProblem('LEADHOWL_SECRET', undefined), /too short/);
  assert.equal(secretProblem('LEADHOWL_SECRET', '7f3c9a1e5b2d4f6a8c0e1b3d'), null);
});

test('an obvious placeholder is refused, a random value is not', () => {
  for (const v of ['change-me-change-me-change-me', 'changemechangemechangeme', 'CHANGE_ME_CHANGE_ME_CHANGE_ME', 'your-secret-token-here-12345',
    'secretsecretsecretsecretsecret', 'password1234password1234', 'leadhowl-api-token-example-value', 'a'.repeat(40), '1212121212121212121212121212']) {
    assert.equal(looksLikePlaceholder(v), true, v);
    assert.match(secretProblem('LEADHOWL_API_TOKEN', v), /looks like a placeholder: .*openssl rand -hex 32/, v);
  }
  for (const v of ['7f3c9a1e5b2d4f6a8c0e1b3d5f7a9c2e4b6d8f0a', 'kV9x-Qm2T_ztL0aPw4Jr8sYc', 'q8Zs+1vPp0mN/3rTt7yUu2wXx5aBb9cD=', 'correct horse battery staple wins']) {
    assert.equal(secretProblem('LEADHOWL_SECRET', v), null, v);
  }
});

test('LEADHOWL_SOURCE_URL is optional and must be an http(s) link', () => {
  assert.equal(sourceUrlProblem(undefined), null);
  assert.equal(sourceUrlProblem(''), null);
  assert.equal(sourceUrlProblem('https://git.example.org/me/leadhowl-fork'), null);
  for (const bad of ['ftp://example.org/x', 'javascript:alert(1)', 'example.org/fork', 'https://user:pass@example.org/', 'https://exa mple.org/']) {
    assert.match(sourceUrlProblem(bad), /^LEADHOWL_SOURCE_URL must be an http\(s\) link/, bad);
    assert.equal(httpUrl(bad), null, bad);
  }
  assert.equal(httpUrl(' https://git.example.org/me/fork '), 'https://git.example.org/me/fork');
  assert.equal(httpUrl(DEFAULT_SOURCE_URL), DEFAULT_SOURCE_URL);
});

test('the version comes from package.json and the User-Agent carries it', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(VERSION, pkg.version);
  assert.ok(UA.startsWith(`Leadhowl/${pkg.version} (`), UA);
  assert.match(UA, /\+https?:\/\//);
});
