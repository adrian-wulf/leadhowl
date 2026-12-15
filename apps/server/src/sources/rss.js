// Any RSS or Atom feed (Google Alerts, blogs, forums, job boards, subreddit feeds through a proxy…).
import { XMLParser } from 'fast-xml-parser';
import { htmlToText, list, UA } from './util.js';

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@', textNodeName: '#text' });
const arr = (v) => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
const txt = (v) => (v && typeof v === 'object' ? v['#text'] ?? '' : v ?? '');

/** Items of one RSS 2.0 / RSS 1.0 / Atom document. */
export function parseFeed(xml) {
  const doc = parser.parse(xml);
  const channel = doc.rss?.channel || doc['rdf:RDF']?.channel;
  const feedTitle = htmlToText(txt(channel?.title ?? doc.feed?.title));
  const items = doc.rss ? arr(doc.rss.channel?.item) : doc['rdf:RDF'] ? arr(doc['rdf:RDF'].item) : arr(doc.feed?.entry);
  return {
    title: feedTitle,
    items: items.map((it) => {
      const link = typeof it.link === 'string' ? it.link
        : arr(it.link).find((l) => !l['@rel'] || l['@rel'] === 'alternate')?.['@href'] ?? txt(it.link);
      const title = htmlToText(txt(it.title));
      const body = htmlToText(txt(it['content:encoded'] ?? it.content ?? it.description ?? it.summary));
      return {
        id: String(txt(it.guid) || txt(it.id) || link),
        url: link, title, text: (body && body !== title ? [title, body] : [title]).filter(Boolean).join('\n\n'),
        author: htmlToText(txt(it['dc:creator'] ?? it.author?.name ?? it.author)),
        ts: Date.parse(txt(it.pubDate ?? it.updated ?? it.published ?? it['dc:date'])) || null,
      };
    }).filter((i) => i.url && i.text),
  };
}

export const rss = {
  label: 'RSS / Atom',
  fields: [{ key: 'urls', required: true }],
  proxy: true,
  async fetch(cfg, { fetch }) {
    const posts = [];
    for (const url of list(cfg.urls)) {
      const res = await fetch(url, { headers: { 'user-agent': UA, accept: 'application/rss+xml, application/atom+xml, application/xml;q=0.9, */*;q=0.5' } });
      if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).host}`);
      const feed = parseFeed(await res.text());
      for (const i of feed.items) posts.push({ id: i.id, url: i.url, text: i.text, author: i.author, where: feed.title || new URL(url).host, ts: i.ts });
    }
    return { posts };
  },
};
