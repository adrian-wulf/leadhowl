// Stack Exchange sites (Stack Overflow, DIY, Home Improvement...): newest questions by tag or search.
// No account; without a key the API allows 300 requests a day per IP, with a free key 10,000.
import { getJson, htmlToText, list } from './util.js';

export const stackexchange = {
  label: 'Stack Exchange',
  fields: [{ key: 'site', required: true }, { key: 'tags' }, { key: 'queries' }, { key: 'apiKey', secret: true }],
  async fetch(cfg, { fetch }) {
    const site = String(cfg.site).trim().replace(/^https?:\/\//, '').replace(/\.stackexchange\.com.*$|\.com.*$/, '');
    const common = `order=desc&sort=creation&site=${encodeURIComponent(site)}&pagesize=50&filter=withbody${cfg.apiKey ? `&key=${encodeURIComponent(cfg.apiKey)}` : ''}`;
    const tags = list(cfg.tags);
    const queries = list(cfg.queries);
    const urls = queries.length
      ? queries.map((q) => `https://api.stackexchange.com/2.3/search/advanced?${common}&q=${encodeURIComponent(q)}${tags.length ? `&tagged=${encodeURIComponent(tags.join(';'))}` : ''}`)
      : [`https://api.stackexchange.com/2.3/questions?${common}${tags.length ? `&tagged=${encodeURIComponent(tags.join(';'))}` : ''}`];
    const posts = [];
    for (const url of urls) {
      const data = await getJson(fetch, url);
      for (const q of data.items || []) {
        posts.push({
          id: `${site}:${q.question_id}`, url: q.link, text: `${htmlToText(q.title)}\n\n${htmlToText(q.body)}`,
          author: htmlToText(q.owner?.display_name || ''), where: `${site}: ${(q.tags || []).slice(0, 3).join(', ')}`, ts: (q.creation_date || 0) * 1000 || null,
        });
      }
    }
    return { posts };
  },
};
