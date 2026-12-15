import postgres from 'postgres';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export function connect(url) {
  return postgres(url, { onnotice: () => {} });
}

// Applies migrations/*.sql in name order, once each.
export async function migrate(sql) {
  await sql`CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
  const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../migrations');
  const done = new Set((await sql`SELECT name FROM _migrations`).map((r) => r.name));
  for (const name of (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort()) {
    if (done.has(name)) continue;
    const body = await readFile(path.join(dir, name), 'utf8');
    await sql.begin(async (tx) => {
      await tx.unsafe(body);
      await tx`INSERT INTO _migrations (name) VALUES (${name})`;
    });
    console.log('migrated', name);
  }
}
