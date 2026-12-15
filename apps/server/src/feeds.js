// Server-side sources (Reddit API, Hacker News, Mastodon, Bluesky, RSS): storage, scheduler, routes.
import { fetch as undiciFetch } from 'undici';
import { SOURCES, secretFields } from './sources/index.js';
import { seal, open } from './crypto.js';
import { ingestBatch } from './ingest.js';
import { dispatcherFor, rootMessage, readCapped } from './proxynet.js';

const MAX_FEED_BYTES = 8_000_000; // decoded size of one feed or API answer

const TICK_MS = 30_000;
const str = (v) => (v === undefined || v === null ? '' : String(v).trim());

/** Submitted config merged with the stored one; an empty secret keeps the stored value. */
export function mergeSourceConfig(type, input = {}, stored = {}, secret) {
  const out = {};
  for (const f of SOURCES[type].fields) {
    const v = str(input[f.key]);
    if (f.secret) out[f.key] = v ? seal(v, secret) : stored[f.key] ?? null;
    else out[f.key] = input[f.key] === undefined ? stored[f.key] ?? '' : v;
  }
  return out;
}

const missing = (type, config) => SOURCES[type].fields.filter((f) => f.required && !config[f.key]).map((f) => f.key);

const out = (r) => {
  const config = { ...r.config };
  const set = [];
  for (const k of secretFields(r.type)) { if (config[k]) set.push(k); delete config[k]; }
  return {
    id: r.id, type: r.type, name: r.name, config, secretsSet: set, intervalMin: r.interval_min, useProxy: r.use_proxy,
    enabled: r.enabled, lastRunAt: r.last_run_at, lastStatus: r.last_status, lastError: r.last_error, lastCount: r.last_count,
  };
};

export function createSourceScanner({ sql, secret, log = console }) {
  let timer = null;
  let running = null;
  let cursor = 0;

  /** fetch() for one source: direct, or through the next healthy pool proxy. */
  async function fetcherFor(row) {
    let proxy = null;
    if (row.use_proxy) {
      const list = await sql`SELECT * FROM proxies WHERE healthy AND scheme <> 'socks4' ORDER BY id`;
      if (list.length) {
        const r = list[cursor++ % list.length];
        proxy = { scheme: r.scheme, host: r.host, port: r.port, username: r.username, password: open(r.password, secret) };
      }
    }
    return async (url, init = {}) => {
      const dispatcher = dispatcherFor(proxy);
      try {
        const res = await undiciFetch(url, { ...init, dispatcher, signal: AbortSignal.timeout(30_000) });
        const body = res.body ? await readCapped(res.body, MAX_FEED_BYTES, 'feed') : new Uint8Array();
        return new Response(body, { status: res.status, headers: res.headers });
      } finally {
        await dispatcher?.close().catch(() => {});
      }
    };
  }

  /** Fetch only: returns posts or throws. */
  async function read(row) {
    const type = SOURCES[row.type];
    if (!type) throw new Error(`unknown source type ${row.type}`);
    const config = { ...row.config };
    for (const k of secretFields(row.type)) config[k] = open(config[k], secret);
    return type.fetch(config, { fetch: await fetcherFor(row) });
  }

  async function runSource(row) {
    try {
      const { posts } = await read(row);
      // First run only fills the inbox; alerts are for posts that appear later.
      const res = await ingestBatch({ sql, secret, log }, {
        collector: `source-${row.type}`, kind: 'server', version: null, platform: row.type,
        target: { externalId: `source:${row.id}`, name: row.name }, posts,
      }, { notify: row.runs > 0 });
      await sql`UPDATE sources SET runs = runs + 1, last_run_at = now(), last_status = 'ok', last_error = NULL, last_count = ${posts.length} WHERE id = ${row.id}`;
      return { ok: true, posts: posts.length, matched: res.matched };
    } catch (e) {
      const error = rootMessage(e).slice(0, 400);
      await sql`UPDATE sources SET last_run_at = now(), last_status = 'error', last_error = ${error} WHERE id = ${row.id}`;
      log.warn?.({ source: row.id, type: row.type, error }, 'source failed');
      return { ok: false, error };
    }
  }

  async function runDue() {
    const due = await sql`SELECT * FROM sources WHERE enabled
      AND (last_run_at IS NULL OR last_run_at < now() - make_interval(mins => interval_min)) ORDER BY last_run_at NULLS FIRST LIMIT 50`;
    for (const row of due) await runSource(row);
    return due.length;
  }

  const tick = () => {
    if (running) return running;
    running = runDue().catch((e) => log.error?.({ err: e }, 'source scan failed')).finally(() => { running = null; });
    return running;
  };

  return {
    read, runSource, runDue,
    start() { if (!timer) { timer = setInterval(tick, TICK_MS); setTimeout(tick, 3_000); } },
    async stop() { clearInterval(timer); timer = null; await running; },
  };
}

export function registerSourceRoutes(app, { sql, secret }) {
  const scanner = createSourceScanner({ sql, secret, log: app.log });
  app.decorate('sourceScanner', scanner);
  app.addHook('onClose', () => scanner.stop());

  app.get('/api/source-types', async () =>
    Object.entries(SOURCES).map(([type, s]) => ({ type, label: s.label, fields: s.fields, proxy: !!s.proxy })));

  app.get('/api/sources', async () => (await sql`SELECT * FROM sources ORDER BY id`).map(out));

  const fields = (b, cur) => ({
    name: b.name !== undefined ? str(b.name) || cur?.name : cur?.name,
    interval: b.intervalMin !== undefined ? Math.max(2, Math.round(Number(b.intervalMin)) || 15) : cur?.interval_min ?? 15,
    useProxy: b.useProxy !== undefined ? !!b.useProxy : cur?.use_proxy ?? false,
    enabled: b.enabled !== undefined ? b.enabled !== false : cur?.enabled ?? true,
  });

  // Body: { type, name?, config, intervalMin?, useProxy?, enabled? }
  app.post('/api/sources', async (req, reply) => {
    const b = req.body || {};
    if (!SOURCES[b.type]) return reply.code(400).send({ error: 'bad-type' });
    const config = mergeSourceConfig(b.type, b.config, {}, secret);
    const miss = missing(b.type, config);
    if (miss.length) return reply.code(400).send({ error: 'missing-fields', fields: miss });
    const f = fields(b);
    const [r] = await sql`INSERT INTO sources (type, name, config, interval_min, use_proxy, enabled)
      VALUES (${b.type}, ${f.name || SOURCES[b.type].label}, ${sql.json(config)}, ${f.interval}, ${f.useProxy}, ${f.enabled}) RETURNING *`;
    return out(r);
  });

  app.patch('/api/sources/:id', async (req, reply) => {
    const [cur] = await sql`SELECT * FROM sources WHERE id = ${Number(req.params.id)}`;
    if (!cur) return reply.code(404).send({ error: 'not-found' });
    const b = req.body || {};
    const plain = Object.fromEntries(Object.entries(cur.config).filter(([k]) => !secretFields(cur.type).includes(k)));
    const config = b.config ? mergeSourceConfig(cur.type, { ...plain, ...b.config }, cur.config, secret) : cur.config;
    const miss = missing(cur.type, config);
    if (miss.length) return reply.code(400).send({ error: 'missing-fields', fields: miss });
    const f = fields(b, cur);
    const [r] = await sql`UPDATE sources SET name = ${f.name}, config = ${sql.json(config)}, interval_min = ${f.interval},
      use_proxy = ${f.useProxy}, enabled = ${f.enabled} WHERE id = ${cur.id} RETURNING *`;
    return out(r);
  });

  app.delete('/api/sources/:id', async (req) => {
    await sql`DELETE FROM sources WHERE id = ${Number(req.params.id)}`;
    return { ok: true };
  });

  // Fetch now without storing anything: what does the server see?
  app.post('/api/sources/:id/test', async (req, reply) => {
    const [row] = await sql`SELECT * FROM sources WHERE id = ${Number(req.params.id)}`;
    if (!row) return reply.code(404).send({ error: 'not-found' });
    try {
      const { posts } = await scanner.read(row);
      return { count: posts.length, posts: posts.slice(0, 5).map((p) => ({ ...p, text: p.text.slice(0, 240) })) };
    } catch (e) {
      return reply.code(502).send({ error: rootMessage(e) });
    }
  });

  // Run now: fetch, match, store and alert like a scheduled run.
  app.post('/api/sources/:id/run', async (req, reply) => {
    const [row] = await sql`SELECT * FROM sources WHERE id = ${Number(req.params.id)}`;
    if (!row) return reply.code(404).send({ error: 'not-found' });
    return scanner.runSource(row);
  });
}
