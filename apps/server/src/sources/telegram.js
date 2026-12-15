// Public Telegram channels through the t.me/s/<channel> web preview (plain HTTP, no account).
// Only channels with a public username have that page; private groups do not.
import { htmlToText, list, UA } from './util.js';

const channelName = (s) => String(s).trim().replace(/^(https?:\/\/)?t\.me\/(s\/)?/i, '').replace(/^@/, '').replace(/[/?#].*$/, '');

/** Messages from a t.me/s/ page: { id, url, text, ts } (text without the quoted reply). */
export function parseChannelPage(html) {
  const out = [];
  for (const chunk of String(html).split('tgme_widget_message_wrap').slice(1)) {
    const post = /data-post="([^"]+)"/.exec(chunk)?.[1];
    if (!post) continue;
    const m = /class="tgme_widget_message_text js-message_text"[^>]*>([\s\S]*?)<\/div>/.exec(chunk);
    const text = m ? htmlToText(m[1].replace(/<i class="emoji"[^>]*>([\s\S]*?)<\/i>/g, '$1')) : '';
    if (!text) continue;
    const ts = Date.parse(/<time datetime="([^"]+)"/.exec(chunk)?.[1] || '') || null;
    const author = htmlToText(/tgme_widget_message_from_author"[^>]*>([\s\S]*?)<\/span>/.exec(chunk)?.[1] || '');
    out.push({ id: post, url: `https://t.me/${post}`, text, author, ts });
  }
  return out;
}

export const telegram = {
  label: 'Telegram',
  proxy: true,
  fields: [{ key: 'channels', required: true }],
  async fetch(cfg, { fetch }) {
    const posts = [];
    for (const name of list(cfg.channels).map(channelName).filter(Boolean)) {
      const res = await fetch(`https://t.me/s/${encodeURIComponent(name)}`, { headers: { 'user-agent': UA }, redirect: 'manual' });
      if (res.status >= 300 && res.status < 400) throw new Error(`@${name}: no public preview (private channel or a group)`);
      if (!res.ok) throw new Error(`@${name}: HTTP ${res.status}`);
      const html = await res.text();
      if (!html.includes('tgme_channel_info') && !html.includes('tgme_widget_message_wrap')) throw new Error(`@${name}: no public preview (private channel or a group)`);
      for (const p of parseChannelPage(html)) posts.push({ ...p, author: p.author || `@${name}`, where: `@${name}` });
    }
    return { posts };
  },
};
