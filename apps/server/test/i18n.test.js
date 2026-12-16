// The panel's strings: every one exists in both languages, and every error code the server
// answers with has a readable text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { t, setLang, LANGS } from '../public/i18n.js';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const inLang = (l, key, ...args) => { setLang(l); return t(key, ...args); };

test('every string used by the panel exists in English and in Polish', () => {
  assert.deepEqual(LANGS, ['en', 'pl']);
  const used = new Set([...read('../public/app.js').matchAll(/\bt\('([A-Za-z0-9_-]+)'[,)]/g)].map((m) => m[1]));
  assert.ok(used.size > 150, `found ${used.size} keys`);
  // Looked up in the source of each language, so a missing Polish entry cannot hide behind the English fallback.
  const source = read('../public/i18n.js');
  const split = source.indexOf('\n  pl: {');
  const has = (part, key) => new RegExp(`[ {,]'?${key}'?: `).test(part);
  for (const key of used) {
    assert.ok(has(source.slice(0, split), key), `English text for ${key}`);
    assert.ok(has(source.slice(split), key), `Polish text for ${key}`);
  }
});

test('error codes from the server have a text in both languages', () => {
  const dir = new URL('../src/', import.meta.url);
  const code = readdirSync(dir).filter((f) => f.endsWith('.js')).map((f) => readFileSync(new URL(f, dir), 'utf8')).join('\n');
  const slugs = new Set([...code.matchAll(/error: '([a-z]+(?:-[a-z]+)+)'/g)].map((m) => m[1]));
  for (const s of ['not-found', 'missing-fields', 'bad-link', 'too-many', 'key-missing']) assert.ok(slugs.has(s), `${s} is still returned`);
  for (const slug of slugs) {
    for (const l of LANGS) {
      const text = [inLang(l, 'err_' + slug), inLang(l, 'aip_' + slug)].find((v) => !v.startsWith('err_') && !v.startsWith('aip_'));
      assert.ok(text, `${l}: no text for "${slug}"`);
    }
  }
  // Problems the AI filter reports and the proxy picker stores for an account.
  for (const key of ['aip_key-unreadable', 'aip_business-missing', 'err_pinned-proxy-down', 'err_pinned-proxy-removed', 'err_no-healthy-proxy', 'err_forbidden']) {
    for (const l of LANGS) assert.notEqual(inLang(l, key), key, `${l}: ${key}`);
  }
  assert.notEqual(inLang('pl', 'err_not-found'), inLang('en', 'err_not-found'));
});

test('the unreadable-secret error is explained in both languages', async () => {
  const { SecretError } = await import('../src/crypto.js');
  const key = 'err_' + new SecretError().message;
  assert.match(inLang('en', key), /LEADHOWL_SECRET changed\? Put the old value back/);
  assert.match(inLang('pl', key), /LEADHOWL_SECRET\? Przywróć poprzednią wartość/);
});

test('labels and hints added for deleting leads, the footer and ntfy', () => {
  assert.equal(inLang('en', 'deleteLead'), 'Delete');
  assert.equal(inLang('pl', 'deleteLead'), 'Usuń');
  assert.equal(inLang('en', 'deleteLeadSure'), 'Really delete?');
  assert.equal(inLang('pl', 'deleteLeadSure'), 'Na pewno usunąć?');
  assert.equal(`${inLang('en', 'hRetention')} N ${inLang('en', 'hRetentionDays')}`, 'Delete leads after N days (0 = never)');
  assert.equal(`${inLang('pl', 'hRetention')} N ${inLang('pl', 'hRetentionDays')}`, 'Usuwaj leady po N dniach (0 = nigdy)');
  assert.equal(inLang('en', 'sourceCode'), 'Source code');
  assert.equal(inLang('pl', 'sourceCode'), 'Kod źródłowy');
  for (const l of LANGS) {
    assert.doesNotMatch(inLang(l, 'noSession') + inLang(l, 'noCollectors'), /\((Settings|Ustawienia) →|otwórz Ustawienia|open Settings/);
    assert.doesNotMatch(inLang(l, 'sh_reddit'), /free for personal use|darmowe do użytku/);
    assert.match(inLang(l, 'aiOllamaHint'), /OLLAMA_HOST=0\.0\.0\.0/);
    assert.match(inLang(l, 'ntfyHint'), /ntfy/);
  }
  assert.match(read('../public/app.js'), /https:\/\/ntfy\.sh\/your-long-random-topic/);
});
