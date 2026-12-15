// Mastodon hashtag timelines (public, no account) on any instance.
import { getJson, htmlToText, list } from './util.js';

export const mastodon = {
  label: 'Mastodon',
  fields: [{ key: 'instance', required: true }, { key: 'hashtags', required: true }],
  async fetch(cfg, { fetch }) {
    const base = 'https://' + String(cfg.instance).replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    const posts = [];
    for (const tag of list(cfg.hashtags).map((t) => t.replace(/^#/, ''))) {
      const data = await getJson(fetch, `${base}/api/v1/timelines/tag/${encodeURIComponent(tag)}?limit=40`);
      for (const s of data) {
        const text = [s.spoiler_text, htmlToText(s.content)].filter(Boolean).join('\n\n');
        if (!text) continue;
        posts.push({ id: String(s.uri || s.id), url: s.url || s.uri, text, author: s.account?.acct || '', where: `#${tag}`, ts: Date.parse(s.created_at) || null });
      }
    }
    return { posts };
  },
};
