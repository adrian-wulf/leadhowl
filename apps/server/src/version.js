// Version and source link, read once at start. /api/health, the panel footer and the User-Agent
// of the source fetchers all take them from here.
import { readFileSync } from 'node:fs';

export const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

// AGPL-3.0 section 13: whoever runs a modified copy for others must offer them its source.
// Operators of a fork point LEADHOWL_SOURCE_URL at it.
export const DEFAULT_SOURCE_URL = 'https://github.com/adrian-wulf/leadhowl';

/** A plain http(s) link without credentials, normalised; null for anything else. */
export function httpUrl(raw) {
  const s = String(raw ?? '').trim();
  if (!s || /\s/.test(s)) return null;
  try {
    const u = new URL(s);
    return /^https?:$/.test(u.protocol) && u.hostname && !u.username && !u.password ? u.href : null;
  } catch {
    return null;
  }
}

export const SOURCE_URL = httpUrl(process.env.LEADHOWL_SOURCE_URL) ?? DEFAULT_SOURCE_URL;
