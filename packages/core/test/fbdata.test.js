import { test } from 'node:test';
import assert from 'node:assert/strict';
import { postsFromGroupHtml, extractPosts, parseGroupInfo } from '../src/fbdata.js';
import { groupHtml } from './fixtures.js';

test('reads posts, authors, times and permalinks from the JSON in a group page', () => {
  const html = groupHtml({ posts: [
    { id: '111', text: 'Need a gas engineer in Leeds asap', author: 'Anna', ts: 1764900000 },
    { id: '222', text: 'Suggested post from another group', author: 'Bob', ts: 1764900100, groupId: '555' },
  ] });
  const { info, posts } = postsFromGroupHtml(html, 'https://www.facebook.com/groups/example-group');
  assert.deepEqual(info, { fbId: '999', name: 'Example Group & Friends', privacy: 'public' });
  assert.equal(posts.length, 1, 'the suggestion from group 555 is dropped');
  assert.equal(posts[0].body, 'Need a gas engineer in Leeds asap');
  assert.equal(posts[0].authorName, 'Anna');
  assert.equal(posts[0].postedAt, 1764900000 * 1000);
  assert.equal(posts[0].url, 'https://www.facebook.com/groups/999/posts/111/');
});

test('detects a private group and a login page', () => {
  assert.equal(postsFromGroupHtml(groupHtml({ privacy: 'Private group' }), 'x').info.privacy, 'private');
  const login = postsFromGroupHtml('<html><head><title>Facebook</title></head><body>Log in</body></html>', 'x');
  assert.equal(login.info.name, null);
  assert.equal(login.posts.length, 0);
});

test('author profile link: Facebook link when given, else built from the numeric ID', () => {
  const doc = (actor) => ({ data: { node: { post_id: '7', message: { text: 'Szukam kogoś do strony' }, actors: [actor] } } });
  const one = (actor) => [...extractPosts(doc(actor)).values()][0].authorUrl;
  assert.equal(one({ name: 'Anna', url: 'https://www.facebook.com/example.user' }), 'https://www.facebook.com/example.user');
  assert.equal(one({ name: 'Borys', url: null, id: '99999999999999999999' }), 'https://www.facebook.com/profile.php?id=99999999999999999999');
  assert.equal(one({ name: 'Anonim', url: null, id: 'abc' }), null);
  assert.equal(one({ name: 'X', url: 'javascript:alert(1)', id: 'no' }), null);
});

test('a hostile page is parsed in bounded time', () => {
  // Wall-clock limits, set far above what a slow machine needs (each step takes well under a second):
  // they only catch a return to quadratic or unbounded work, which would take minutes on these inputs.
  const timed = (fn) => { const t = performance.now(); fn(); return performance.now() - t; };
  // Unclosed JSON script tags repeated across 2 MB: quadratic with a lazy regex.
  const unclosed = '<script type="application/json">"post_id"'.repeat(50_000);
  assert.ok(timed(() => postsFromGroupHtml(unclosed, 'https://www.facebook.com/groups/1')) < 20_000);
  // Tens of thousands of stories nested inside each other.
  let nested = '{"post_id":"0","message":{"text":"x"}}';
  for (let i = 1; i < 40_000; i++) nested = `{"post_id":"${i}","message":{"text":"x"},"c":${nested}}`;
  assert.ok(timed(() => postsFromGroupHtml(`<script type="application/json">${nested}</script>`, 'https://www.facebook.com/groups/1')) < 30_000);
  // A very large flat array used to overflow the call stack when spread into push().
  assert.doesNotThrow(() => extractPosts(new Array(1_000_000).fill(0)));
});

test('entities in the group name are decoded once, and a bad code point does not throw', () => {
  assert.equal(parseGroupInfo('<title>A &amp;lt;b&amp;gt; &#38;quot; | Facebook</title>').name, 'A &lt;b&gt; &quot;');
  assert.doesNotThrow(() => parseGroupInfo('<title>Bad &#x110000; | Facebook</title>'));
});
