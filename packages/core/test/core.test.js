import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { evaluate, parseProxy, ProxyPool, formatLead, describeProxy } from '../src/index.js';

const cfg = { phrases: ['need gas engineer', 'polecacie księgową'], exclusions: ['hiring', 'zatrudnimy'] };

test('matches phrases with extra words, any order and Polish inflection', () => {
  assert.equal(evaluate('Hi all, I need a good gas engineer in Leeds asap', cfg)?.phrase, 'need gas engineer');
  assert.equal(evaluate('Księgową z Wrocławia ktoś z was polecacie?', cfg)?.phrase, 'polecacie księgową');
  assert.equal(evaluate('Our gas team is great', cfg), null);
});

test('exclusions reject a matching post', () => {
  assert.equal(evaluate('We are hiring: need gas engineer, full time', cfg), null);
});

test('intent grading ranks requests above adverts', () => {
  assert.equal(evaluate('Can anyone recommend? I need a gas engineer today', cfg).intent.grade, 'high');
});

test('parses both proxy formats and hides credentials in descriptions', () => {
  const a = parseProxy('socks5://bob:s3cr%40t@10.0.0.1:1080', { country: 'pl' });
  assert.deepEqual([a.scheme, a.host, a.port, a.username, a.password, a.country], ['socks5', '10.0.0.1', 1080, 'bob', 's3cr@t', 'PL']);
  const b = parseProxy('proxy.example.com:8000:user:pass');
  assert.deepEqual([b.scheme, b.port, b.username], ['http', 8000, 'user']);
  assert.ok(!describeProxy(a).includes('s3cr'));
  assert.throws(() => parseProxy('ftp://x:1'));
});

test('sticky proxies stay with the account and prefer its country', () => {
  const pool = new ProxyPool([
    parseProxy('http://1.1.1.1:80', { country: 'DE' }),
    parseProxy('http://2.2.2.2:80', { country: 'GB' }),
    parseProxy('http://3.3.3.3:80', { country: 'GB' }),
  ]);
  const first = pool.pick({ mode: 'sticky', accountId: 'fb-1', country: 'gb' });
  assert.equal(first.proxy.country, 'GB');
  assert.equal(first.assigned, true);
  assert.equal(pool.pick({ mode: 'sticky', accountId: 'fb-1' }).proxy.id, first.proxy.id);
  // second GB account goes to the other GB proxy (least loaded)
  assert.notEqual(pool.pick({ mode: 'sticky', accountId: 'fb-2', country: 'GB' }).proxy.id, first.proxy.id);
});

test('a dead sticky proxy pauses the account instead of switching IP', () => {
  const pool = new ProxyPool([parseProxy('http://1.1.1.1:80'), parseProxy('http://2.2.2.2:80')]);
  const { proxy } = pool.pick({ mode: 'sticky', accountId: 'fb-1' });
  proxy.healthy = false;
  assert.deepEqual(pool.pick({ mode: 'sticky', accountId: 'fb-1' }), { proxy: null, error: 'pinned-proxy-down' });
});

test('rotation skips unhealthy proxies; "none" means direct', () => {
  const pool = new ProxyPool([parseProxy('http://1.1.1.1:80'), parseProxy('http://2.2.2.2:80', { healthy: false })]);
  assert.equal(pool.pick({ mode: 'rotate' }).proxy.host, '1.1.1.1');
  assert.equal(pool.pick({ mode: 'rotate' }).proxy.host, '1.1.1.1');
  assert.equal(pool.pick({ mode: 'none' }).proxy, null);
});

test('telegram message puts the link right under the header', () => {
  const msg = formatLead({ phrase: 'need gas engineer', where: 'Leeds Community', url: 'https://fb.com/groups/1/posts/2', author: 'Ann', text: 'Need a gas engineer' });
  assert.equal(msg.split('\n')[0], '🔔 "need gas engineer" · Leeds Community');
  assert.equal(msg.split('\n')[1], 'https://fb.com/groups/1/posts/2');
});

test('inflection works both ways and a keyword list of any size is matched', () => {
  const c = { phrases: ['sprzedam opony', 'praca kierowca', 'plumber'], exclusions: [] };
  assert.equal(evaluate('Sprzedam 2 sztuki opon 235/45/17r', c)?.phrase, 'sprzedam opony');
  assert.equal(evaluate('Praca dla kierowcy kat C', c)?.phrase, 'praca kierowca');
  assert.equal(evaluate('Looking for plumbers in Leeds', c)?.phrase, 'plumber');
  const many = { phrases: Array.from({ length: 500 }, (_, i) => `slowo${i} test`).concat('need gas engineer'), exclusions: [] };
  assert.equal(evaluate('I need a gas engineer', many)?.phrase, 'need gas engineer');
});

test('German requests are graded like Polish ones, and offers are not', async () => {
  const { gradeIntent } = await import('../src/match.js');
  assert.equal(gradeIntent('Suche einen Webdesigner für meine Homepage').grade, 'high');
  assert.equal(gradeIntent('Kann jemand einen Programmierer empfehlen?').grade, 'high');
  assert.equal(gradeIntent('Benötige Hilfe mit meiner Webseite').grade, 'high');
  assert.equal(gradeIntent('Ich biete Webdesign an, besuchen Sie unsere Website').grade, 'low');
  assert.equal(gradeIntent('Besuche uns auf der Messe').grade, 'low', '"besuche" is not "suche"');
  assert.equal(gradeIntent('Wykonam stronę internetową tanio').grade, 'low');
});

test('freelancer self-promotion is graded low', async () => {
  const { gradeIntent } = await import('../src/match.js');
  assert.equal(gradeIntent('Cześć wszystkim 👋 Robię proste strony internetowe — wizytówki dla małych firm. Dla kogo?').grade, 'low');
  assert.equal(gradeIntent('Hello I am a professional WordPress developer, hire me!').grade, 'low');
  assert.equal(gradeIntent('Dein Geschäft skalieren? Du brauchst 3 Dinge').grade, 'low');
  assert.equal(gradeIntent('Kto mi zrobi stronę? Potrzebuję na wczoraj').grade, 'high');
});

test('a proxy password may contain colons', () => {
  const p = parseProxy('1.2.3.4:8080:user:pa:ss');
  assert.equal(p.password, 'pa:ss');
  assert.equal(p.username, 'user');
});

test('Slack text cannot ping a channel or disguise a link', async () => {
  const { slackText } = await import('../src/notify.js');
  assert.equal(slackText('<!channel> see <https://evil.example|facebook.com> & more'), '&lt;!channel&gt; see &lt;https://evil.example|facebook.com&gt; &amp; more');
});

test('extension merges posts from page data with posts read from the page', async (t) => {
  // The extension imports its shared modules from lib/, which exists only in the built copy.
  const built = new URL('../../../dist/extension/background.js', import.meta.url);
  if (!existsSync(built)) return t.skip('run npm run build:extension first');
  globalThis.chrome ??= { runtime: { onInstalled: { addListener() {} }, onStartup: { addListener() {} }, onMessage: { addListener() {} } }, alarms: { onAlarm: { addListener() {} } }, storage: { onChanged: { addListener() {} }, local: { get: async () => ({}), set: async () => {} } }, action: { onClicked: { addListener() {} } }, notifications: { onClicked: { addListener() {} } }, i18n: { getUILanguage: () => 'en' } };
  const mod = await import(built.href);
  const merged = mod.mergeFacebookItems(
    [{ id: 'pfbid1', text: 'Szukam kogoś do strony  www', author: 'A' }, { id: 'h1', text: 'Inny post z listy', author: 'B' }],
    [{ postId: '111', body: 'Szukam kogoś do strony www', authorName: 'A', postedAt: 5, url: 'https://www.facebook.com/groups/1/posts/111/' }, { postId: '222', body: '' }],
    'Grupa');
  assert.deepEqual(merged.map((m) => m.id), ['111', 'h1']);
  assert.equal(merged[0].ts, 5);
});

test('the built extension carries the licence text', (t) => {
  const dist = new URL('../../../dist/extension/', import.meta.url);
  if (!existsSync(dist)) return t.skip('run npm run build:extension first');
  assert.ok(existsSync(new URL('LICENSE', dist)));
});

test('an extension config saved by an older version loads without its dropped sources', async () => {
  const { withDefaults, DEFAULTS } = await import('../../../apps/extension/lib/store.js');
  const old = {
    phrases: ['plumber'],
    sources: { reddit: { on: true, subs: ['r/x'] }, facebook: { on: true, groups: [{ id: '1', name: 'Example Group' }] }, x: { on: true }, google: { on: true } },
  };
  const cfg = withDefaults(old);
  assert.deepEqual(Object.keys(cfg.sources), ['facebook']);
  assert.deepEqual(cfg.sources.facebook.groups, [{ id: '1', name: 'Example Group' }]);
  assert.deepEqual(cfg.phrases, ['plumber']);
  assert.equal(cfg.scrolls, DEFAULTS.scrolls);
  // A missing or broken sources entry falls back to the defaults.
  assert.deepEqual(withDefaults(undefined).sources, DEFAULTS.sources);
  assert.deepEqual(withDefaults({ sources: null }).sources, DEFAULTS.sources);
});

test('every extension string exists in English and in Polish', async () => {
  const { DICT } = await import('../../../apps/extension/lib/i18n.js');
  assert.deepEqual(Object.keys(DICT.pl).sort(), Object.keys(DICT.en).sort());
  for (const k of Object.keys(DICT.en)) assert.equal(typeof DICT.pl[k], typeof DICT.en[k], k);
  // The token hint recommends the collector token and says what the admin token is for.
  for (const d of [DICT.en, DICT.pl]) {
    assert.match(d.apiTokenPh, /LEADHOWL_COLLECTOR_TOKEN/);
    assert.match(d.apiTokenHint, /LEADHOWL_COLLECTOR_TOKEN.*LEADHOWL_API_TOKEN/);
  }
});

test('host:80:user:pass keeps port 80 even when the password is a number', () => {
  assert.equal(parseProxy('h:80:user:12345').port, 80);
  assert.equal(parseProxy('h:80:12345').port, 80);
  assert.equal(parseProxy('http://u:1@h:80').port, 80);
  assert.equal(parseProxy('https://h:443').port, 443);
  assert.equal(parseProxy('proxy.example.com:8000:user:pass').port, 8000);
});
