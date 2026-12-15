// Reddit through the official API (application-only OAuth). Check Reddit's Data API terms:
// commercial use may need Reddit's approval.
// Create a "script" or "web" app at https://www.reddit.com/prefs/apps and paste its id and secret.
import { getJson, list, UA } from './util.js';

const tokens = new Map(); // clientId -> { token, until }

async function appToken(cfg, fetch) {
  const hit = tokens.get(cfg.clientId);
  if (hit && hit.until > Date.now() + 60_000) return hit.token;
  const data = await getJson(fetch, 'https://www.reddit.com/api/v1/access_token', {
    method: 'POST',
    headers: {
      authorization: 'Basic ' + Buffer.from(`${cfg.clientId}:${cfg.clientSecret}`).toString('base64'),
      'content-type': 'application/x-www-form-urlencoded', 'user-agent': UA,
    },
    body: 'grant_type=client_credentials',
  });
  if (!data.access_token) throw new Error('Reddit did not return a token: ' + (data.error || 'check the app id and secret'));
  tokens.set(cfg.clientId, { token: data.access_token, until: Date.now() + (data.expires_in || 3600) * 1000 });
  return data.access_token;
}

export const reddit = {
  label: 'Reddit',
  fields: [{ key: 'subreddits' }, { key: 'queries' }, { key: 'clientId', required: true }, { key: 'clientSecret', required: true, secret: true }],
  proxy: true,
  async fetch(cfg, { fetch }) {
    const subs = list(cfg.subreddits).map((s) => s.replace(/^\/?r\//i, ''));
    const queries = list(cfg.queries);
    if (!subs.length && !queries.length) throw new Error('add subreddits or search queries');
    const token = await appToken(cfg, fetch);
    const get = (path) => getJson(fetch, 'https://oauth.reddit.com' + path, { headers: { authorization: `Bearer ${token}`, 'user-agent': UA } });
    const where = subs.length ? `/r/${subs.join('+')}` : '';
    const listings = [];
    if (!queries.length) listings.push(await get(`${where}/new?limit=100&raw_json=1`));
    for (const q of queries) {
      listings.push(await get(`${where}/search?q=${encodeURIComponent(q)}&sort=new&limit=100&raw_json=1${subs.length ? '&restrict_sr=1' : ''}`));
    }
    const posts = [];
    for (const l of listings) {
      for (const { data: p } of l.data?.children || []) {
        posts.push({
          id: p.name, url: 'https://www.reddit.com' + p.permalink, text: [p.title, p.selftext].filter(Boolean).join('\n\n'),
          author: p.author ? 'u/' + p.author : '', where: 'r/' + p.subreddit, ts: (p.created_utc || 0) * 1000 || null,
        });
      }
    }
    return { posts };
  },
};
