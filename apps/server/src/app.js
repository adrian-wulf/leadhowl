import { createWatchdog } from './watchdog.js';
import Fastify from 'fastify';
import { timingSafeEqual, createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { parseProxy } from '@leadhowl/core';
import { seal } from './crypto.js';
import { registerAccountRoutes } from './accounts.js';
import { aiConfig, aiProblem, ingestBatch, keyUnreadable, loadSettings, providerKey } from './ingest.js';
import { createLeadRetention, deleteLead } from './leads.js';
import { SOURCE_URL, VERSION } from './version.js';
import { CLI_PRESETS, PROVIDERS, cliAllowed, listModels, scoreLeads, JEV_CRITERIA } from './ai.js';
import { registerPublicGroupRoutes } from './fbpublic.js';
import { registerChannelRoutes } from './channels.js';
import { registerSourceRoutes } from './feeds.js';
import { createProxyChecker } from './proxyhealth.js';

// Digests have the same length whatever the input, so the comparison never throws and leaks no length.
const digest = (v) => createHash('sha256').update(String(v)).digest();
const safeEq = (a, b) => timingSafeEqual(digest(a), digest(b));

/**
 * @param {{ sql: import('postgres').Sql, secret: string, apiToken: string, collectorToken?: string, workerToken?: string, sourceUrl?: string }} deps
 */
export function buildApp({ sql, secret, apiToken, collectorToken = '', workerToken = '', sourceUrl = SOURCE_URL }) {
  const app = Fastify({ logger: { level: process.env.LOG_LEVEL || 'info' } });

  // Browser hardening for the panel: no inline scripts (so a javascript: link from scraped data cannot run),
  // no framing, no content sniffing.
  app.addHook('onSend', async (req, reply) => {
    reply.header('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'no-referrer');
  });

  // Every /api route except health needs the token (UI, extension collectors, scripts).
  app.addHook('onRequest', async (req, reply) => {
    // Decide on the route that matched, never on the raw URL: the router decodes percent-escapes
    // ("/%61pi/leads" is "/api/leads"), so a check on req.url could be walked around.
    const route = req.routeOptions?.url;
    if (!route || OPEN_ROUTES.has(route)) return; // no route: the 404 handler answers

    const got = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const role = roleOf(got);
    if (!role) {
      // Slow down guessing: after 10 wrong tokens from one address within 10 minutes, each further miss waits 2 s.
      // A correct token is never delayed, so nobody can lock the owner out.
      if (failures.miss(req.ip) > 10) await new Promise((r) => setTimeout(r, 2000));
      return reply.code(401).send({ error: 'unauthorized' });
    }
    req.role = role;
    if (!allowedRoles(route).includes(role)) return reply.code(403).send({ error: 'forbidden', role });
  });

  // Which token a caller holds. The admin token (LEADHOWL_API_TOKEN) does everything. Two optional,
  // narrower tokens limit what a leaked copy can do:
  // - collector (LEADHOWL_COLLECTOR_TOKEN): browser extensions; may only send posts in.
  // - worker (LEADHOWL_WORKER_TOKEN): the headless worker; may send posts and claim accounts. When it is set,
  //   the admin token can no longer claim accounts, so it alone never yields decrypted session cookies.
  const roleOf = (got) => {
    if (!got) return null;
    if (apiToken && safeEq(got, apiToken)) return 'admin';
    if (collectorToken && safeEq(got, collectorToken)) return 'collector';
    if (workerToken && safeEq(got, workerToken)) return 'worker';
    return null;
  };
  const allowedRoles = (route) => {
    if (route === '/api/whoami') return ['admin', 'collector', 'worker'];
    if (route === '/api/ingest') return ['admin', 'collector', 'worker'];
    if (route.startsWith('/api/worker/')) return workerToken ? ['worker'] : ['admin'];
    return ['admin'];
  };
  const failures = failureCounter();
  app.get('/api/whoami', async (req) => ({ role: req.role }));

  // ---------- web UI (static files, no build step) ----------
  // Everything else needs the token.
  const OPEN_ROUTES = new Set(['/api/health', '/healthz', '/', '/app.js', '/app.css', '/i18n.js', '/csv.js', '/favicon.png']);
  const STATIC = { '/': 'index.html', '/app.js': 'app.js', '/app.css': 'app.css', '/i18n.js': 'i18n.js', '/csv.js': 'csv.js', '/favicon.png': 'favicon.png' };
  const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', png: 'image/png' };
  const publicDir = fileURLToPath(new URL('../public/', import.meta.url));
  for (const [route, file] of Object.entries(STATIC)) {
    app.get(route, async (req, reply) => {
      const body = await readFile(path.join(publicDir, file)).catch(() => null);
      if (!body) return reply.code(404).send();
      return reply.type(TYPES[file.split('.').pop()]).header('Cache-Control', 'no-cache').send(body);
    });
  }

  // Open like the panel files: the footer shows the version and the link to the source code (AGPL section 13).
  app.get('/api/health', async () => {
    await sql`SELECT 1`;
    return { ok: true, name: 'leadhowl', version: VERSION, source: sourceUrl };
  });

  // For uptime monitors and Docker: 200 while the database answers and groups are being read, 503 otherwise.
  // No token needed and nothing sensitive in the answer.
  const watchdog = createWatchdog({ sql, secret, log: app.log });
  app.decorate('watchdog', watchdog);
  app.addHook('onClose', () => watchdog.stop());
  app.get('/healthz', async (req, reply) => {
    try {
      const s = await watchdog.state();
      return reply.code(s.stalled ? 503 : 200).send({ ok: !s.stalled, stalled: s.stalled, lastReadAt: s.lastReadAt });
    } catch {
      return reply.code(503).send({ ok: false, database: false });
    }
  });

  // ---------- proxies: one central pool ----------

  const proxyOut = (r) => ({
    id: r.id, label: r.label, scheme: r.scheme, host: r.host, port: r.port, username: r.username,
    hasPassword: !!r.password, country: r.country?.trim() || null, healthy: r.healthy, checkedAt: r.checked_at,
    failCount: r.fail_count ?? 0, latencyMs: r.latency_ms ?? null, lastError: r.last_error ?? null,
  });

  app.get('/api/proxies', async () => (await sql`SELECT * FROM proxies ORDER BY id`).map(proxyOut));

  // Body: { proxies: ["socks5://user:pass@host:port", "host:port:user:pass", …], country?, label? }
  app.post('/api/proxies', async (req, reply) => {
    const { proxies = [], country = null, label = null } = req.body || {};
    const added = [];
    const errors = [];
    for (const line of [].concat(proxies)) {
      try {
        const p = parseProxy(line, { country, label });
        const [row] = await sql`
          INSERT INTO proxies (label, scheme, host, port, username, password, country)
          VALUES (${p.label}, ${p.scheme}, ${p.host}, ${p.port}, ${p.username}, ${seal(p.password, secret)}, ${p.country})
          ON CONFLICT (scheme, host, port, username) DO UPDATE SET password = EXCLUDED.password, country = EXCLUDED.country
          RETURNING *`;
        added.push(proxyOut(row));
      } catch (e) {
        errors.push({ input: describeLine(line), error: e.message });
      }
    }
    return reply.code(errors.length && !added.length ? 400 : 200).send({ added, errors });
  });

  // Mark a proxy healthy again after fixing it; accounts paused by it can then be resumed.
  app.patch('/api/proxies/:id', async (req) => {
    const healthy = req.body?.healthy !== false;
    await sql`UPDATE proxies SET healthy = ${healthy}, fail_count = 0, checked_at = now() WHERE id = ${Number(req.params.id)}`;
    if (healthy) {
      await sql`UPDATE accounts SET status = 'ok', last_error = NULL WHERE proxy_id = ${Number(req.params.id)} AND status = 'proxy-down'`;
    }
    return { ok: true };
  });

  // Health checks: on a schedule (see main.js) and on demand.
  const checker = createProxyChecker({ sql, secret, log: app.log });
  app.decorate('proxyChecker', checker);
  app.addHook('onClose', () => checker.stop());
  app.post('/api/proxies/check', async () => ({ results: await checker.checkAll() }));
  app.post('/api/proxies/:id/check', async (req, reply) => {
    const r = await checker.checkOne(Number(req.params.id));
    return r ?? reply.code(404).send({ error: 'not-found' });
  });

  app.delete('/api/proxies/:id', async (req) => {
    await sql`DELETE FROM proxies WHERE id = ${Number(req.params.id)}`;
    return { ok: true };
  });

  // ---------- settings (phrases, exclusions, public group scanning) ----------

  const getSettings = () => loadSettings(sql);

  app.get('/api/settings', async () => {
    const s = await getSettings();
    const { keys, ...ai } = s.ai;
    return { ...s, ai: {
      ...ai,
      keysSet: Object.keys(keys).filter((k) => keys[k]),
      criteriaDefaults: JEV_CRITERIA,
      envKeys: Object.keys(PROVIDERS).filter((k) => PROVIDERS[k].env && process.env[PROVIDERS[k].env]),
      problem: aiProblem(s.ai, secret),
      cliAllowed: cliAllowed(),
      providers: Object.fromEntries(Object.entries(PROVIDERS).map(([k, p]) => [k, { label: p.label, kind: p.kind, base: p.base || '', model: p.model, noKey: !!p.noKey, optionalKey: !!p.optionalKey, keyUrl: p.keyUrl || '' }])),
      cliPresets: CLI_PRESETS,
    } };
  });

  app.put('/api/settings', async (req) => {
    const { phrases, exclusions, publicGroups, ai, maxPostAgeHours, leadRetentionDays } = req.body || {};
    const put = (key, value) => sql`INSERT INTO settings (key, value) VALUES (${key}, ${sql.json(value)})
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
    if (Array.isArray(phrases)) await put('phrases', phrases.map(String).filter(Boolean));
    if (Array.isArray(exclusions)) await put('exclusions', exclusions.map(String).filter(Boolean));
    if (maxPostAgeHours !== undefined) await put('maxPostAgeHours', Math.min(720, Math.max(0, Math.round(Number(maxPostAgeHours)) || 0)));
    // 0 keeps leads forever; otherwise the retention job deletes new and hidden leads older than this many days.
    if (leadRetentionDays !== undefined) await put('leadRetentionDays', Math.min(3650, Math.max(0, Math.round(Number(leadRetentionDays)) || 0)));
    if (ai) {
      const cur = (await getSettings()).ai;
      const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
      const provider = PROVIDERS[ai.provider] ? ai.provider : cur.provider;
      const keys = { ...cur.keys };
      // apiKey belongs to keyProvider (default: the selected provider); '' removes it.
      const keyFor = PROVIDERS[ai.keyProvider] ? ai.keyProvider : provider;
      if (ai.apiKey === '') delete keys[keyFor];
      else if (typeof ai.apiKey === 'string' && ai.apiKey.trim()) keys[keyFor] = seal(ai.apiKey.trim(), secret);
      const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : undefined);
      await put('ai', {
        enabled: ai.enabled !== undefined ? !!ai.enabled : cur.enabled,
        provider,
        model: str(ai.model, 200) ?? (provider !== cur.provider ? PROVIDERS[provider].model : cur.model),
        effort: EFFORTS.includes(ai.effort) ? ai.effort : cur.effort,
        business: typeof ai.business === 'string' ? ai.business.slice(0, 4000) : cur.business,
        minScore: ai.minScore !== undefined ? Math.min(100, Math.max(0, Math.round(Number(ai.minScore)) || 0)) : cur.minScore,
        baseUrl: str(ai.baseUrl, 500) ?? cur.baseUrl,
        command: str(ai.command, 1000) ?? cur.command,
        // Jev only: the user's own wording of the three answers ('' = built-in).
        criteria: ai.criteria && typeof ai.criteria === 'object'
          ? Object.fromEntries(Object.keys(JEV_CRITERIA).map((k) => [k, str(ai.criteria[k], 600) ?? cur.criteria?.[k] ?? '']))
          : cur.criteria || {},
        keys,
      });
    }
    if (publicGroups) {
      const cur = (await getSettings()).publicGroups;
      const int = (v, min, max, def) => Math.min(max, Math.max(min, Math.round(Number(v)) || def));
      const words = (v, cur) => (Array.isArray(v) ? v.map((w) => String(w).trim().slice(0, 60)).filter(Boolean).slice(0, 100) : cur || []);
      await put('publicGroups', {
        intervalMin: int(publicGroups.intervalMin ?? cur.intervalMin, 2, 1440, 10),
        parallel: int(publicGroups.parallel ?? cur.parallel, 1, 20, 3),
        maxAgeMin: int(publicGroups.maxAgeMin ?? cur.maxAgeMin, 5, 1440, 40),
        directFallback: publicGroups.directFallback === undefined ? cur.directFallback !== false : !!publicGroups.directFallback,
        directFirst: publicGroups.directFirst === undefined ? cur.directFirst !== false : !!publicGroups.directFirst,
        quietMax: int(publicGroups.quietMax ?? cur.quietMax, 1, 32, 8),
        proxyBudgetMb: Math.min(100000, Math.max(0, Math.round(Number(publicGroups.proxyBudgetMb ?? cur.proxyBudgetMb)) || 0)),
        // Name fragments that move a waiting group to the front or the back of the queue.
        queueFirst: words(publicGroups.queueFirst, cur.queueFirst),
        queueLast: words(publicGroups.queueLast, cur.queueLast),
        // 0 turns each off: trial length, how long a group that once brought leads may stay quiet, groups watched at once.
        budgetPacing: publicGroups.budgetPacing === undefined ? cur.budgetPacing !== false : !!publicGroups.budgetPacing,
        trialHours: Math.min(720, Math.max(0, Math.round(Number(publicGroups.trialHours ?? cur.trialHours)) || 0)),
        quietDays: Math.min(365, Math.max(0, Math.round(Number(publicGroups.quietDays ?? cur.quietDays)) || 0)),
        activeMax: Math.min(5000, Math.max(0, Math.round(Number(publicGroups.activeMax ?? cur.activeMax)) || 0)),
      });
    }
    return { ok: true };
  });

  // ---------- AI filter ----------

  // Score one sample post with the current AI settings, without saving anything.
  app.post('/api/ai/test', async (req, reply) => {
    const ai = (await getSettings()).ai;
    const cfg = aiConfig({ ...ai, enabled: true }, secret);
    if (!cfg) return reply.code(400).send({ error: aiProblem(ai, secret) || 'ai-not-configured' });
    const text = String(req.body?.text || '').slice(0, 2000);
    if (!text) return reply.code(400).send({ error: 'text-required' });
    const { scores, error } = await scoreLeads([{ id: 't', platform: 'facebook', where: 'test', phrase: '', text }], cfg);
    if (error) return reply.code(502).send({ error });
    return { ...scores.get('t'), passes: (scores.get('t')?.score ?? 0) >= cfg.minScore };
  });

  // Models the saved key can use. Body: { provider?, baseUrl? } (defaults: the saved settings)
  app.post('/api/ai/models', async (req, reply) => {
    const ai = (await getSettings()).ai;
    const provider = PROVIDERS[req.body?.provider] ? req.body.provider : ai.provider;
    const p = PROVIDERS[provider];
    const apiKey = providerKey(ai, provider, secret);
    if (!apiKey && !p.noKey && keyUnreadable(ai, provider, secret)) return reply.code(400).send({ error: 'key-unreadable' });
    if (!apiKey && !p.noKey && !p.optionalKey) return reply.code(400).send({ error: 'key-missing' });
    try {
      return { models: await listModels({ provider, apiKey, baseUrl: req.body?.baseUrl != null ? String(req.body.baseUrl).slice(0, 500) : (provider === ai.provider ? ai.baseUrl : '') }) };
    } catch (e) {
      return reply.code(502).send({ error: e.message });
    }
  });

  // ---------- ingest: collectors (extension or server workers) report raw posts ----------
  // Body: { collector, kind?, version?, platform, target?: { externalId, name }, posts: [{ id, url, text, author?, where?, ts? }] }
  // The server matches phrases, stores new leads and notifies the channels. Collectors never match on their own.
  // A full extension batch (300 posts of up to 4000 characters) is larger than Fastify's 1 MiB default.
  app.post('/api/ingest', { bodyLimit: 8 * 1024 * 1024 }, async (req, reply) => {
    const body = req.body || {};
    if (!body.platform || !Array.isArray(body.posts)) return reply.code(400).send({ error: 'platform and posts[] required' });
    return ingestBatch({ sql, secret, log: req.log }, body);
  });

  registerAccountRoutes(app, { sql, secret });
  registerPublicGroupRoutes(app, { sql, secret });
  registerChannelRoutes(app, { sql, secret });
  registerSourceRoutes(app, { sql, secret });

  app.get('/api/collectors', async () => sql`SELECT * FROM collectors ORDER BY last_seen DESC`);
  app.get('/api/targets', async () => sql`SELECT * FROM targets ORDER BY platform, name`);

  app.get('/api/leads', async (req) => {
    const status = req.query.status || 'new';
    const rows = status === 'all'
      ? await sql`SELECT * FROM leads ORDER BY found_at DESC LIMIT 300`
      : await sql`SELECT * FROM leads WHERE status = ${status} ORDER BY found_at DESC LIMIT 300`;
    return rows;
  });

  // How long from a post appearing to it being found and alerted, per platform. ?days=7
  app.get('/api/stats/latency', async (req) => {
    const days = Math.min(90, Math.max(1, Number(req.query.days) || 7));
    const rows = await sql`
      SELECT platform, count(*)::int AS leads,
        count(alerted_at)::int AS alerted,
        percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM found_at - posted_at)) AS found_p50,
        percentile_cont(0.9) WITHIN GROUP (ORDER BY extract(epoch FROM found_at - posted_at)) AS found_p90,
        percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM alerted_at - posted_at)) AS alert_p50,
        percentile_cont(0.9) WITHIN GROUP (ORDER BY extract(epoch FROM alerted_at - posted_at)) AS alert_p90,
        max(extract(epoch FROM alerted_at - posted_at)) AS alert_max
      FROM leads
      WHERE found_at > now() - make_interval(days => ${days}) AND posted_at IS NOT NULL AND posted_at <= found_at
        -- leads from the first read of a group or source are old posts, not latency
        AND found_at - posted_at < interval '2 days'
      GROUP BY platform ORDER BY leads DESC`;
    const sec = (v) => (v == null ? null : Math.round(Number(v)));
    return { days, platforms: rows.map((r) => ({ platform: r.platform, leads: r.leads, alerted: r.alerted,
      foundP50: sec(r.found_p50), foundP90: sec(r.found_p90), alertP50: sec(r.alert_p50), alertP90: sec(r.alert_p90), alertMax: sec(r.alert_max) })) };
  });

  app.patch('/api/leads/:id', async (req) => {
    const { status, note } = req.body || {};
    await sql`UPDATE leads SET status = COALESCE(${status ?? null}, status), note = COALESCE(${note ?? null}, note)
              WHERE id = ${req.params.id}`;
    return { ok: true };
  });

  // Removes one lead for good, with its queued alerts. The post is remembered only as a hash, so it does not come back.
  app.delete('/api/leads/:id', async (req, reply) => {
    return (await deleteLead(sql, req.params.id)) ? { ok: true } : reply.code(404).send({ error: 'not-found' });
  });

  // Retention ("delete leads after N days"): started in main.js, so tests never run it by accident.
  const leadRetention = createLeadRetention({ sql, log: app.log });
  app.decorate('leadRetention', leadRetention);
  app.addHook('onClose', () => leadRetention.stop());

  return app;
}

/** Wrong-token attempts per address in a sliding window; old entries are dropped so the map stays small. */
export function failureCounter({ windowMs = 10 * 60_000, max = 5000, now = Date.now } = {}) {
  const seen = new Map(); // ip -> { n, since }
  return {
    miss(ip) {
      const t = now();
      let e = seen.get(ip);
      if (!e || t - e.since > windowMs) e = { n: 0, since: t };
      e.n++;
      seen.delete(ip);
      seen.set(ip, e);
      if (seen.size > max) seen.delete(seen.keys().next().value);
      return e.n;
    },
  };
}

// Show a proxy line in errors without its password.
export function describeLine(line) {
  const raw = String(line).trim();
  if (raw.includes('://')) {
    // Everything from the colon after the user name up to the last '@' (a password may contain '@').
    const at = raw.lastIndexOf('@'), colon = raw.indexOf(':', raw.indexOf('://') + 3);
    return colon > -1 && colon < at ? `${raw.slice(0, colon + 1)}***${raw.slice(at)}` : raw;
  }
  const parts = raw.split(':');
  if (raw.includes('@')) return raw.replace(/^([^:@]*):[^@]*@/, '$1:***@'); // user:pass@host:port
  return parts.length > 3 ? [...parts.slice(0, 3), '***'].join(':') : raw;
}
