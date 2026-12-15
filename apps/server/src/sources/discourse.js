// Discourse forums: the public latest-posts feed of each forum (no account). Phrases filter as usual.
import { getJson, htmlToText, list, UA } from './util.js';

const base = (s) => 'https://' + String(s).trim().replace(/^https?:\/\//, '').replace(/\/+$/, '');

export const discourse = {
  label: 'Discourse',
  proxy: true,
  fields: [{ key: 'forums', required: true }],
  async fetch(cfg, { fetch }) {
    const posts = [];
    for (const forum of list(cfg.forums).map(base)) {
      const data = await getJson(fetch, `${forum}/posts.json`, { headers: { accept: 'application/json', 'user-agent': UA } });
      for (const p of data.latest_posts || []) {
        if (p.hidden || p.deleted_at) continue;
        const body = p.raw || htmlToText(p.cooked);
        const text = p.post_number === 1 && p.topic_title ? `${p.topic_title}\n\n${body}` : body;
        posts.push({
          id: `${new URL(forum).host}:${p.id}`, url: forum + (p.post_url || `/t/${p.topic_slug}/${p.topic_id}/${p.post_number}`),
          text, author: p.username || '', where: `${new URL(forum).host}: ${p.topic_title || ''}`.trim(), ts: Date.parse(p.created_at) || null,
        });
      }
    }
    return { posts };
  },
};
