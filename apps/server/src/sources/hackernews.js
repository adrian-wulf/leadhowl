// Hacker News via the public Algolia search API (no account).
import { getJson, htmlToText, list } from './util.js';

export const hackernews = {
  label: 'Hacker News',
  fields: [{ key: 'queries', required: true }],
  async fetch(cfg, { fetch }) {
    const posts = [];
    for (const q of list(cfg.queries)) {
      const url = `https://hn.algolia.com/api/v1/search_by_date?query=${encodeURIComponent(q)}&tags=(story,comment)&hitsPerPage=50`;
      const data = await getJson(fetch, url);
      for (const h of data.hits || []) {
        const text = [h.title, htmlToText(h.story_text || h.comment_text || '')].filter(Boolean).join('\n\n');
        posts.push({
          id: String(h.objectID), url: `https://news.ycombinator.com/item?id=${h.objectID}`, text,
          author: h.author || '', where: h.story_title ? `HN: ${h.story_title}` : 'Hacker News', ts: (h.created_at_i || 0) * 1000 || null,
        });
      }
    }
    return { posts };
  },
};
