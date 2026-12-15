// Builds the loadable Chrome extension into dist/extension:
// apps/extension + the shared modules it needs from packages/core/src, copied into lib/.
// Chrome's "Load unpacked" cannot import files outside the extension folder, hence the copy.
// The licence text travels with the build, so a zipped copy can be passed on as it is.
import { cp, rm, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'dist/extension');
const core = path.join(root, 'packages/core/src');

await rm(out, { recursive: true, force: true });
await cp(path.join(root, 'apps/extension'), out, { recursive: true });
await mkdir(path.join(out, 'lib'), { recursive: true });
// Only what the extension imports: the proxy pool and the server notifiers stay out of it.
const shared = ['match.js', 'extract.js', 'fbdata.js', 'telegram.js'];
for (const f of shared) await cp(path.join(core, f), path.join(out, 'lib', f));
await cp(path.join(root, 'LICENSE'), path.join(out, 'LICENSE'));

console.log(`Extension built: ${path.relative(root, out)} (core: ${shared.join(', ')})`);
console.log('Load it in chrome://extensions → Developer mode → Load unpacked.');
