import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SOURCES } from '../src/sources/index.js';
import { parseFeed } from '../src/sources/rss.js';
import { parseChannelPage } from '../src/sources/telegram.js';
import { htmlToText, UA } from '../src/sources/util.js';
import { mergeSourceConfig } from '../src/feeds.js';
import { open } from '../src/crypto.js';

// fetch stand-in: routes by URL prefix, records calls.
function fakeFetch(routes) {
  const calls = [];
  const fn = async (url, init = {}) => {
    calls.push({ url, init });
    const key = Object.keys(routes).find((k) => url.startsWith(k));
    if (!key) return new Response('not found', { status: 404 });
    const body = routes[key];
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status: 200 });
  };
  fn.calls = calls;
  return fn;
}

test('html to text keeps paragraphs and decodes entities', () => {
  assert.equal(htmlToText('<p>Need a plumber &amp; fast</p><p>Leeds&#39;s area<br>today</p>'), "Need a plumber & fast\n\nLeeds's area\ntoday");
  assert.equal(htmlToText('first<p>second'), 'first\n\nsecond');
});

test('RSS 2.0 and Atom feeds', () => {
  const rss = parseFeed(`<?xml version="1.0"?><rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/"><channel><title>Jobs &amp; Gigs</title>
    <item><title>Need a gas engineer</title><link>https://ex.com/1</link><guid>g1</guid><description>&lt;p&gt;Boiler broke&lt;/p&gt;</description><dc:creator>Ann</dc:creator><pubDate>Sat, 05 Dec 2026 10:00:00 GMT</pubDate></item>
    </channel></rss>`);
  assert.equal(rss.title, 'Jobs & Gigs');
  assert.deepEqual(rss.items[0], { id: 'g1', url: 'https://ex.com/1', title: 'Need a gas engineer', text: 'Need a gas engineer\n\nBoiler broke', author: 'Ann', ts: Date.parse('2026-12-05T10:00:00Z') });
  const atom = parseFeed(`<feed xmlns="http://www.w3.org/2005/Atom"><title>Alerts</title><entry><id>tag:1</id><title type="html">Plumber wanted</title>
    <link rel="alternate" href="https://ex.com/a"/><content type="html">&lt;b&gt;Leeds&lt;/b&gt;</content><author><name>Bob</name></author><updated>2026-12-05T11:00:00Z</updated></entry></feed>`);
  assert.equal(atom.items[0].url, 'https://ex.com/a');
  assert.equal(atom.items[0].text, 'Plumber wanted\n\nLeeds');
  assert.equal(atom.items[0].author, 'Bob');
});

test('Reddit: app-only token, then subreddit search with permalinks', async () => {
  const f = fakeFetch({
    'https://www.reddit.com/api/v1/access_token': { access_token: 'tok', expires_in: 3600 },
    'https://oauth.reddit.com/r/Plumbing+DIY/search': { data: { children: [{ data: { name: 't3_abc', permalink: '/r/Plumbing/comments/abc/x/', title: 'Need a plumber', selftext: 'Leaking pipe', author: 'joe', subreddit: 'Plumbing', created_utc: 1764900000 } }] } },
  });
  const { posts } = await SOURCES.reddit.fetch({ subreddits: 'r/Plumbing, DIY', queries: 'plumber', clientId: 'id1', clientSecret: 's' }, { fetch: f });
  assert.equal(f.calls[0].init.headers.authorization, 'Basic ' + Buffer.from('id1:s').toString('base64'));
  assert.match(f.calls[1].url, /\/r\/Plumbing\+DIY\/search\?q=plumber&sort=new.*restrict_sr=1/);
  assert.equal(f.calls[1].init.headers.authorization, 'Bearer tok');
  assert.deepEqual(posts[0], { id: 't3_abc', url: 'https://www.reddit.com/r/Plumbing/comments/abc/x/', text: 'Need a plumber\n\nLeaking pipe', author: 'u/joe', where: 'r/Plumbing', ts: 1764900000000 });
});

test('Bluesky: app-password session, search, post URL from the AT URI', async () => {
  const f = fakeFetch({
    'https://bsky.social/xrpc/com.atproto.server.createSession': { accessJwt: 'jwt' },
    'https://bsky.social/xrpc/app.bsky.feed.searchPosts': { posts: [{ uri: 'at://did:plc:x/app.bsky.feed.post/3kabc', author: { handle: 'ann.bsky.social' }, record: { text: 'Anyone know a plumber?', createdAt: '2026-12-05T10:00:00Z' } }] },
  });
  const { posts } = await SOURCES.bluesky.fetch({ queries: 'plumber', handle: 'me.bsky.social', appPassword: 'xxxx-xxxx' }, { fetch: f });
  assert.equal(JSON.parse(f.calls[0].init.body).identifier, 'me.bsky.social');
  assert.equal(f.calls[1].init.headers.authorization, 'Bearer jwt');
  assert.equal(posts[0].url, 'https://bsky.app/profile/ann.bsky.social/post/3kabc');
  assert.equal(posts[0].author, '@ann.bsky.social');
});

test('source secrets are sealed and kept when left empty', () => {
  const secret = 'c'.repeat(64);
  const a = mergeSourceConfig('reddit', { subreddits: 'Plumbing', clientId: 'id', clientSecret: 'shh' }, {}, secret);
  assert.equal(open(a.clientSecret, secret), 'shh');
  const b = mergeSourceConfig('reddit', { subreddits: 'DIY', clientSecret: '' }, a, secret);
  assert.equal(b.clientSecret, a.clientSecret);
  assert.equal(b.subreddits, 'DIY');
});

test('Telegram channel preview: message text without the quoted reply', () => {
  const html = `<div class="tgme_channel_info"></div>
    <div class="tgme_widget_message_wrap js-widget_message_wrap"><div class="tgme_widget_message js-widget_message" data-post="example_channel/41">
      <a class="tgme_widget_message_reply" href="https://t.me/example_channel/40"><div class="tgme_widget_message_text js-message_reply_text">old</div></a>
      <div class="tgme_widget_message_text js-message_text" dir="auto">Szukam hydraulika <i class="emoji" style="x"><b>🔧</b></i><br/>Kraków &amp; okolice</div>
      <span class="tgme_widget_message_from_author" dir="auto">Ania</span>
      <a class="tgme_widget_message_date" href="https://t.me/example_channel/41"><time datetime="2026-12-05T10:00:00+00:00" class="time">10:00</time></a></div></div>
    <div class="tgme_widget_message_wrap js-widget_message_wrap"><div class="tgme_widget_message" data-post="example_channel/42"><div class="tgme_widget_message_photo_wrap"></div></div></div>`;
  assert.deepEqual(parseChannelPage(html), [{ id: 'example_channel/41', url: 'https://t.me/example_channel/41', text: 'Szukam hydraulika 🔧\nKraków & okolice', author: 'Ania', ts: Date.parse('2026-12-05T10:00:00Z') }]);
});

test('Telegram: the preview is fetched as Leadhowl, not as a browser', async () => {
  const seen = [];
  const f = async (url, init) => { seen.push({ url, agent: init.headers['user-agent'] }); return new Response('<div class="tgme_channel_info"></div>', { status: 200 }); };
  await SOURCES.telegram.fetch({ channels: '@example_channel' }, { fetch: f });
  assert.equal(seen[0].url, 'https://t.me/s/example_channel');
  assert.equal(seen[0].agent, UA);
  assert.match(seen[0].agent, /^Leadhowl\/\d/);
  assert.doesNotMatch(seen[0].agent, /Mozilla|Chrome/);
});

test('Telegram: a channel without a public preview is an error', async () => {
  const f = async () => new Response('', { status: 302, headers: { location: 'https://telegram.org' } });
  await assert.rejects(SOURCES.telegram.fetch({ channels: 'https://t.me/secret' }, { fetch: f }), /@secret: no public preview/);
});

test('X: recent search with author usernames, retweets skipped', async () => {
  const f = fakeFetch({ 'https://api.x.com/2/tweets/search/recent': { data: [{ id: '19', text: 'need a plumber in Leeds', author_id: 'u1', created_at: '2026-12-05T10:00:00Z' }], includes: { users: [{ id: 'u1', username: 'ann' }] } } });
  const { posts } = await SOURCES.x.fetch({ queries: 'plumber leeds', bearerToken: 'bt' }, { fetch: f });
  assert.match(f.calls[0].url, /query=plumber%20leeds%20-is%3Aretweet/);
  assert.equal(f.calls[0].init.headers.authorization, 'Bearer bt');
  assert.deepEqual(posts[0], { id: '19', url: 'https://x.com/ann/status/19', text: 'need a plumber in Leeds', author: '@ann', where: 'X: plumber leeds', ts: Date.parse('2026-12-05T10:00:00Z') });
});

test('Discourse, Lemmy and Stack Exchange map posts', async () => {
  const f = fakeFetch({
    'https://forum.ex.com/posts.json': { latest_posts: [{ id: 7, post_number: 1, topic_title: 'Looking for a roofer', raw: 'Leeds, this week', username: 'bob', created_at: '2026-12-05T10:00:00Z', post_url: '/t/roofer/3/1' }, { id: 8, hidden: true, raw: 'x' }] },
    'https://lemmy.world/api/v3/post/list': { posts: [{ post: { id: 5, ap_id: 'https://lemmy.world/post/5', name: 'Need help', body: 'with tiles', published: '2026-12-05T10:00:00Z' }, creator: { name: 'kim' }, community: { name: 'diy' } }] },
    'https://api.stackexchange.com/2.3/questions': { items: [{ question_id: 9, link: 'https://diy.stackexchange.com/questions/9', title: 'Leak &amp; drip', body: '<p>Help</p>', owner: { display_name: 'Lee' }, tags: ['plumbing'], creation_date: 1796179170 }] },
  });
  const d = (await SOURCES.discourse.fetch({ forums: 'https://forum.ex.com/' }, { fetch: f })).posts;
  assert.equal(d.length, 1);
  assert.deepEqual(d[0], { id: 'forum.ex.com:7', url: 'https://forum.ex.com/t/roofer/3/1', text: 'Looking for a roofer\n\nLeeds, this week', author: 'bob', where: 'forum.ex.com: Looking for a roofer', ts: Date.parse('2026-12-05T10:00:00Z') });
  const l = (await SOURCES.lemmy.fetch({ instance: 'lemmy.world', communities: '!diy' }, { fetch: f })).posts;
  assert.match(f.calls[1].url, /community_name=diy&sort=New/);
  assert.equal(l[0].text, 'Need help\n\nwith tiles');
  assert.equal(l[0].where, '!diy');
  await assert.rejects(SOURCES.lemmy.fetch({ instance: 'lemmy.world' }, { fetch: f }), /communities or search/);
  const s = (await SOURCES.stackexchange.fetch({ site: 'diy.stackexchange.com', tags: 'plumbing' }, { fetch: f })).posts;
  assert.match(f.calls.at(-1).url, /site=diy&.*tagged=plumbing/);
  assert.equal(s[0].text, 'Leak & drip\n\nHelp');
  assert.equal(s[0].id, 'diy:9');
});

test('htmlToText: an invalid code point stays as text and hostile markup stays fast', () => {
  assert.equal(htmlToText('a &#99999999; b'), 'a &#99999999; b');
  for (const s of ['<'.repeat(50000), '<p'.repeat(50000), '<br '.repeat(50000), ' '.repeat(50000) + 'x']) {
    const start = performance.now();
    htmlToText(s);
    assert.ok(performance.now() - start < 200, JSON.stringify(s.slice(0, 4)));
  }
});
