// Helpers shared by source fetchers.
import { SOURCE_URL, VERSION } from '../version.js';

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };

/** HTML (or text with entities) to plain text: paragraphs and <br> become newlines. */
export function htmlToText(html) {
  return String(html ?? '')
    .replace(/<(br|\/p|\/div|\/li|\/h\d)\s*\/?>/gi, '\n')
    .replace(/<p\b[^<>]*>/gi, '\n\n')
    .replace(/<[^<>]+>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (m, e) => {
      if (e[0] === '#') {
        const cp = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
        return cp <= 0x10ffff ? String.fromCodePoint(cp) : m; // an invalid code point stays as text
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/(?<![ \t])[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

export const list = (v) => (Array.isArray(v) ? v : String(v ?? '').split(/[\n,]+/)).map((s) => String(s).trim()).filter(Boolean);

export async function getJson(fetchFn, url, init = {}) {
  const res = await fetchFn(url, init);
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).host}${text ? ': ' + text.replace(/\s+/g, ' ').slice(0, 160) : ''}`);
  try { return JSON.parse(text); } catch { throw new Error(`not JSON from ${new URL(url).host}`); }
}

// Every source fetcher says who it is: the running version and where its source code lives.
export const UA = `Leadhowl/${VERSION} (self-hosted social listening; +${SOURCE_URL})`;
