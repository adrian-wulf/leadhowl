// Source registry: every type fetches posts; the scanner matches, stores and alerts like any collector.
import { bluesky } from './bluesky.js';
import { discourse } from './discourse.js';
import { hackernews } from './hackernews.js';
import { lemmy } from './lemmy.js';
import { mastodon } from './mastodon.js';
import { reddit } from './reddit.js';
import { rss } from './rss.js';
import { stackexchange } from './stackexchange.js';
import { telegram } from './telegram.js';
import { x } from './x.js';

export const SOURCES = { reddit, x, telegram, hackernews, mastodon, bluesky, lemmy, discourse, stackexchange, rss };
export const secretFields = (type) => (SOURCES[type]?.fields || []).filter((f) => f.secret).map((f) => f.key);
