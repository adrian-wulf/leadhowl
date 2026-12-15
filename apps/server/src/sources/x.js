// X (Twitter) through the official API v2 recent search. Needs a bearer token from a paid
// developer plan (developer.x.com); the free plan cannot search.
import { getJson, list } from './util.js';

export const x = {
  label: 'X (Twitter)',
  fields: [{ key: 'queries', required: true }, { key: 'bearerToken', required: true, secret: true }],
  async fetch(cfg, { fetch }) {
    const posts = [];
    for (const q of list(cfg.queries)) {
      const query = /\bis:retweet\b/.test(q) ? q : `${q} -is:retweet`;
      const url = `https://api.x.com/2/tweets/search/recent?query=${encodeURIComponent(query)}&max_results=50&tweet.fields=created_at,author_id&expansions=author_id&user.fields=username`;
      const data = await getJson(fetch, url, { headers: { authorization: `Bearer ${cfg.bearerToken}` } });
      const users = new Map((data.includes?.users || []).map((u) => [u.id, u.username]));
      for (const t of data.data || []) {
        const user = users.get(t.author_id) || 'i';
        posts.push({ id: String(t.id), url: `https://x.com/${user}/status/${t.id}`, text: t.text, author: user === 'i' ? '' : `@${user}`, where: `X: ${q}`, ts: Date.parse(t.created_at) || null });
      }
    }
    return { posts };
  },
};
