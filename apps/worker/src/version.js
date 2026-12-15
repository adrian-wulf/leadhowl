// The version sent with every batch of posts, read once at start, so it cannot drift from package.json.
import { readFileSync } from 'node:fs';

export const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
