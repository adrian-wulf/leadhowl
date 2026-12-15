// Lemmy (federated Reddit-like): newest posts of chosen communities and/or search, no account.
import { getJson, list, UA } from './util.js';

export const lemmy = {
  label: 'Lemmy',
  fields: [{ key: 'instance', required: true }, { key: 'communities' }, { key: 'queries' }],
  async fetch(cfg, { fetch }) {
    const base = 'https://' + String(cfg.instance).replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    const urls = [
      ...list(cfg.communities).map((c) => `${base}/api/v3/post/list?community_name=${encodeURIComponent(c.replace(/^!/, ''))}&sort=New&limit=40`),
      ...list(cfg.queries).map((q) => `${base}/api/v3/search?q=${encodeURIComponent(q)}&type_=Posts&sort=New&limit=40`),
    ];
    if (!urls.length) throw new Error('add communities or search phrases');
    const posts = [];
    for (const url of urls) {
      const data = await getJson(fetch, url, { headers: { 'user-agent': UA } });
      for (const { post, creator, community } of data.posts || []) {
        if (post.deleted || post.removed) continue;
        posts.push({
          id: post.ap_id || String(post.id), url: post.ap_id || `${base}/post/${post.id}`,
          text: [post.name, post.body].filter(Boolean).join('\n\n'), author: creator?.name || '',
          where: community ? `!${community.name}` : 'Lemmy', ts: Date.parse(post.published) || null,
        });
      }
    }
    return { posts };
  },
};
