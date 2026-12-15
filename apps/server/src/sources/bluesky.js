// Bluesky search. The public search endpoint needs a signed-in session, so use an app password
// (Settings → Privacy and security → App passwords), never the account password.
import { getJson, list } from './util.js';

const sessions = new Map(); // handle -> { jwt, until }

async function session(cfg, fetch) {
  const hit = sessions.get(cfg.handle);
  if (hit && hit.until > Date.now()) return hit.jwt;
  const data = await getJson(fetch, 'https://bsky.social/xrpc/com.atproto.server.createSession', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ identifier: cfg.handle, password: cfg.appPassword }),
  });
  sessions.set(cfg.handle, { jwt: data.accessJwt, until: Date.now() + 60 * 60_000 });
  return data.accessJwt;
}

export const bluesky = {
  label: 'Bluesky',
  fields: [{ key: 'queries', required: true }, { key: 'handle', required: true }, { key: 'appPassword', required: true, secret: true }],
  async fetch(cfg, { fetch }) {
    const jwt = await session(cfg, fetch);
    const posts = [];
    for (const q of list(cfg.queries)) {
      const data = await getJson(fetch, `https://bsky.social/xrpc/app.bsky.feed.searchPosts?q=${encodeURIComponent(q)}&sort=latest&limit=50`, { headers: { authorization: `Bearer ${jwt}` } });
      for (const p of data.posts || []) {
        const rkey = String(p.uri).split('/').pop();
        posts.push({
          id: p.uri, url: `https://bsky.app/profile/${p.author?.handle}/post/${rkey}`, text: p.record?.text || '',
          author: p.author?.handle ? '@' + p.author.handle : '', where: `Bluesky: ${q}`, ts: Date.parse(p.record?.createdAt || p.indexedAt) || null,
        });
      }
    }
    return { posts: posts.filter((p) => p.text) };
  },
};
