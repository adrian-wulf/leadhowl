// Public Facebook groups without an account: the server fetches each group's newest-first page
// with one plain HTTP request and reads the posts from the JSON embedded in the HTML.
// No browser, no session. Facebook turns an IP away after a dozen or so such requests and shows
// its login page instead, so the requests rotate through the proxy pool; a proxy that hits the
// login page rests for 30 minutes. Private groups cannot be read this way.
import { request } from 'undici';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';
import { dispatcherFor, rootMessage } from './proxynet.js';
import { postsFromGroupHtml, describeProxy, sendOpenbotNotice } from '@leadhowl/core';
import { open, tryOpen } from './crypto.js';
import { ingestBatch, loadSettings } from './ingest.js';
import { parseGroup } from './accounts.js';

const HEADERS = {
  'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36',
  accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  'accept-language': 'en-GB,en;q=0.9,pl;q=0.8',
  'sec-fetch-dest': 'document',
  'sec-fetch-mode': 'navigate',
  'sec-fetch-site': 'none',
  'sec-fetch-user': '?1',
  'upgrade-insecure-requests': '1',
};
const REST_MS = 30 * 60_000;
const MAX_WIRE_BYTES = 5_000_000; // compressed
const MAX_PAGE_BYTES = 8_000_000; // decoded
const ATTEMPTS = 3;
const TICK_MS = 30_000;
const SEEN_KEEP = 100; // post IDs remembered per group

/**
 * Case-insensitive regex source matching any of the name fragments (settings `queueFirst` / `queueLast`):
 * the order of the waiting groups. An empty list matches nothing.
 */
export function nameRegex(words) {
  const list = (Array.isArray(words) ? words : []).map((w) => String(w).trim()).filter(Boolean);
  if (!list.length) return '\\A\\Z.'; // can never match
  return list.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '[- ]*')).join('|');
}

/**
 * Proxy bytes allowed so far today. With pacing the daily budget opens up hour by hour (UTC day),
 * so the evening still has transfer; without it the whole budget is there from midnight.
 */
export function proxyAllowance(cfg, now = new Date()) {
  const budget = cfg.proxyBudgetMb * 1e6;
  if (!(budget > 0)) return Infinity;
  if (cfg.budgetPacing === false) return budget;
  const minutes = now.getUTCHours() * 60 + now.getUTCMinutes();
  return budget * Math.min(1, (minutes + 60) / 1440);
}

/** "…-rotate" users (Webshare and similar) or a label with "rotat…": a gateway that changes IP per request. */
export const isRotating = (p) => /rotat/i.test(`${p?.username || ''} ${p?.label || ''}`);


const DECODERS = { br: createBrotliDecompress, gzip: createGunzip, deflate: createInflate };

/**
 * GET with compression, following redirects by hand. `bytes` counts what came over the wire
 * (compressed), which is what a proxy plan bills.
 */
async function getPage(url, dispatcher, signal) {
  let bytes = 0;
  for (let hop = 0; hop < 5; hop++) {
    const res = await request(url, { headers: { ...HEADERS, 'accept-encoding': 'br, gzip, deflate' }, dispatcher, signal });
    const location = res.headers.location;
    if (res.statusCode >= 300 && res.statusCode < 400 && location) {
      for await (const c of res.body) bytes += c.length;
      url = new URL(String(location), url).href;
      continue;
    }
    const chunks = [];
    // A group page is about 0.2 MB compressed and 1.5 MB decoded; the caps only stop a runaway answer.
    const count = new Transform({ transform(c, _e, cb) { bytes += c.length; cb(bytes > MAX_WIRE_BYTES ? new Error('page too large') : null, c); } });
    const decode = DECODERS[String(res.headers['content-encoding'] || '').trim().toLowerCase()];
    let size = 0;
    const collect = async function* (src) { for await (const c of src) { size += c.length; if (size > MAX_PAGE_BYTES) throw new Error('page too large'); chunks.push(c); } };
    await (decode ? pipeline(res.body, count, decode(), collect) : pipeline(res.body, count, collect));
    return { status: res.statusCode, url, html: Buffer.concat(chunks).toString('utf8'), bytes };
  }
  return { status: 310, url, html: '', bytes };
}

/**
 * One request for one group.
 * @returns {Promise<{ status: 'ok'|'private'|'login-wall'|'empty'|'error', info?: object, posts: object[], error?: string, bytes: number }>}
 */
export async function fetchPublicGroup(groupId, proxy, { baseUrl = 'https://www.facebook.com', timeoutMs = 30_000 } = {}) {
  const groupUrl = `${baseUrl.replace(/\/+$/, '')}/groups/${encodeURIComponent(groupId)}`;
  let dispatcher;
  let bytes = 0;
  try {
    dispatcher = dispatcherFor(proxy);
    const page = await getPage(`${groupUrl}/?sorting_setting=CHRONOLOGICAL`, dispatcher, AbortSignal.timeout(timeoutMs));
    bytes = page.bytes;
    if (/\/login|\/checkpoint/.test(page.url)) return { status: 'login-wall', posts: [], bytes };
    if (page.status < 200 || page.status >= 300) return { status: 'error', posts: [], error: `HTTP ${page.status}`, bytes };
    const { info, posts } = postsFromGroupHtml(page.html, groupUrl);
    if (info.privacy === 'private') return { status: 'private', info, posts: [], bytes };
    if (posts.length) return { status: 'ok', info, posts, bytes };
    // No posts and no group name: Facebook served its login page under the group URL.
    return { status: info.name ? 'empty' : 'login-wall', info, posts: [], bytes };
  } catch (e) {
    return { status: 'error', posts: [], error: rootMessage(e), bytes };
  } finally {
    await dispatcher?.close().catch(() => {});
  }
}

/**
 * The scanner: every tick it reads the groups whose interval has passed.
 * LEADHOWL_FACEBOOK_URL is a test hook (it points the scanner at a local stand-in); leave it unset in real use.
 * @param {{ sql: import('postgres').Sql, secret: string, log?: any, baseUrl?: string, fetchGroup?: typeof fetchPublicGroup }} deps
 */
export function createPublicScanner({ sql, secret, log = console, baseUrl = process.env.LEADHOWL_FACEBOOK_URL || 'https://www.facebook.com', fetchGroup = fetchPublicGroup }) {
  const restUntil = new Map(); // proxy id, or 'direct', -> ms
  let cursor = 0;
  let timer = null;
  let running = null;
  let lastCycle = null; // { startedAt, finishedAt, scanned, parallel }
  let noticeDay = ''; // day the budget notice went out (memory; the settings table survives restarts)
  const proxyLog = []; // { at, ok } for each request that went through a proxy, last hour
  const today = { day: '', proxy: 0, direct: 0 }; // bytes downloaded today

  async function loadToday() {
    const day = new Date().toISOString().slice(0, 10);
    if (today.day === day) return;
    const rows = await sql`SELECT via, bytes FROM traffic WHERE day = ${day}`;
    Object.assign(today, { day, proxy: 0, direct: 0 }, Object.fromEntries(rows.map((r) => [r.via, Number(r.bytes)])));
  }

  function noteProxy(ok) {
    const now = Date.now();
    proxyLog.push({ at: now, ok });
    while (proxyLog.length && (proxyLog[0].at < now - 3_600_000 || proxyLog.length > 5000)) proxyLog.shift();
  }

  /** Last hour of proxied reads: how many Facebook let through and how many got its login page. */
  function proxyStats() {
    const since = Date.now() - 3_600_000;
    const recent = proxyLog.filter((e) => e.at >= since);
    const ok = recent.filter((e) => e.ok).length;
    const loginWall = recent.length - ok;
    return { ok, loginWall, blocked: loginWall >= 5 && ok === 0 };
  }

  async function loadProxies() {
    const rows = await sql`SELECT * FROM proxies WHERE healthy AND scheme <> 'socks4' ORDER BY id`;
    const list = [];
    for (const r of rows) {
      // A password that cannot be read (LEADHOWL_SECRET changed): leave this proxy out and keep reading
      // with the rest. The health check marks it down and shows the reason in the panel.
      const password = tryOpen(r.password, secret);
      if (password.error) { log.warn?.({ proxy: r.id, error: password.error }, 'proxy skipped'); continue; }
      list.push({ id: r.id, scheme: r.scheme, host: r.host, port: r.port, username: r.username, password: password.value, label: r.label, country: r.country?.trim() || null });
    }
    return list;
  }

  /** Next proxy that is not resting; null = go direct; undefined = nothing available right now. */
  function pick(list, now = Date.now()) {
    if (!list.length) return (restUntil.get('direct') ?? 0) > now ? undefined : null;
    // A rotating gateway (residential "…-rotate" user) gives a new IP per request: use it first, never rest it.
    const rotating = list.filter(isRotating);
    if (rotating.length) return rotating[cursor++ % rotating.length];
    for (let n = 0; n < list.length; n++) {
      const p = list[cursor++ % list.length];
      if ((restUntil.get(p.id) ?? 0) <= now) return p;
    }
    return undefined;
  }

  /**
   * Reads one group, trying up to three proxies. Does not touch the database.
   * directFallback: when every proxy got the login page, try once from the server's own IP
   * (works for a few dozen groups; that IP then rests 30 minutes after its own login page).
   */
  async function read(groupId, list, { directFallback = false, directFirst = false, noProxy = false } = {}) {
    const traffic = { proxy: 0, direct: 0, proxyReads: 0, directReads: 0 };
    const good = (r) => r.status !== 'login-wall' && r.status !== 'error';
    const directFree = () => (restUntil.get('direct') ?? 0) <= Date.now();
    const direct = async () => {
      const r = await fetchGroup(groupId, null, { baseUrl });
      traffic.direct += r.bytes || 0; traffic.directReads++;
      if (r.status === 'login-wall') restUntil.set('direct', Date.now() + REST_MS);
      return { ...r, via: 'direct', traffic };
    };
    let last = { status: 'error', posts: [], error: 'all proxies are resting after Facebook login walls', traffic };
    // The server's own IP costs no proxy transfer: try it first while Facebook lets it through.
    if (list.length && (directFirst || noProxy) && directFree()) {
      last = await direct();
      if (good(last)) return last;
    }
    if (noProxy && list.length) return last.status === 'error' && !last.via ? { ...last, error: 'daily proxy transfer limit reached' } : last;
    for (let i = 0; i < (list.length ? ATTEMPTS : 1); i++) {
      const proxy = pick(list);
      if (proxy === undefined) break;
      const r = await fetchGroup(groupId, proxy, { baseUrl });
      if (proxy) { traffic.proxy += r.bytes || 0; traffic.proxyReads++; } else { traffic.direct += r.bytes || 0; traffic.directReads++; }
      last = { ...r, via: describeProxy(proxy), traffic };
      if (proxy && r.status !== 'error') noteProxy(r.status !== 'login-wall');
      if (good(r)) return last;
      // A rotating gateway, or the only entry, gets a new IP per request: resting it would stop everything.
      if (!proxy || (!isRotating(proxy) && list.length !== 1)) restUntil.set(proxy ? proxy.id : 'direct', Date.now() + REST_MS);
    }
    if (list.length && directFallback && !directFirst && last.status !== 'ok' && directFree()) {
      const r = await direct();
      if (good(r)) return r;
    }
    return last;
  }

  /** Adds one read's bytes to today's counters (memory for the budget check, database for the panel). */
  async function noteTraffic(t) {
    if (!t) return;
    const day = new Date().toISOString().slice(0, 10);
    if (today.day !== day) Object.assign(today, { day, proxy: 0, direct: 0 });
    today.proxy += t.proxy; today.direct += t.direct;
    for (const [via, bytes, reads] of [['proxy', t.proxy, t.proxyReads], ['direct', t.direct, t.directReads]]) {
      if (!reads) continue;
      await sql`INSERT INTO traffic (day, via, bytes, reads) VALUES (${day}, ${via}, ${bytes}, ${reads})
        ON CONFLICT (day, via) DO UPDATE SET bytes = traffic.bytes + EXCLUDED.bytes, reads = traffic.reads + EXCLUDED.reads`;
    }
  }

  /** A closed group goes to the signed-in account with the fewest groups that is not known to lack access. */
  async function assignAccount(t) {
    const [a] = await sql`
      SELECT a.id FROM accounts a
      WHERE a.platform = 'facebook' AND a.session IS NOT NULL AND a.status <> 'paused'
        AND NOT (a.id = ANY(SELECT unnest(no_access_accounts) FROM targets WHERE id = ${t.id}))
      ORDER BY (SELECT count(*) FROM targets x WHERE x.account_id = a.id), a.id LIMIT 1`;
    if (a) await sql`UPDATE targets SET account_id = ${a.id}, assign = 'auto' WHERE id = ${t.id}`;
    return a?.id ?? null;
  }

  async function scanTarget(t, list, opts) {
    const r = await read(t.external_id, list, opts);
    await noteTraffic(r.traffic);
    const name = r.info?.name || t.name;
    if (r.status === 'private') r.accountId = await assignAccount(t);
    // private + account: the worker reads it from now on; private without one: someone must add an account.
    const status = r.status === 'private' && !r.accountId ? 'needs-account' : r.status;
    // The trial starts with the first read that reached the group (not one Facebook or the budget stopped).
    const reached = r.status !== 'login-wall' && r.status !== 'error';
    const sawPosts = r.status === 'ok' || r.status === 'empty';
    await sql`UPDATE targets SET last_try_at = now(), last_status = ${status}, last_error = ${r.error ?? null},
              name = COALESCE(${name ?? null}, name),
              trial_at = CASE WHEN ${reached} THEN COALESCE(trial_at, now()) ELSE trial_at END,
              ok_reads = ok_reads + ${sawPosts ? 1 : 0} WHERE id = ${t.id}`;
    if (r.status !== 'ok') {
      log.warn?.({ group: t.external_id, status: r.status, error: r.error, via: r.via }, 'public group not read');
      return r;
    }
    // Only posts this group did not show last time go on; a read with nothing new slows the group down.
    const seen = new Set(t.seen_posts || []);
    const fresh = r.posts.filter((p) => p.postId && !seen.has(p.postId));
    await sql`UPDATE targets SET seen_posts = ${[...fresh.map((p) => p.postId), ...(t.seen_posts || [])].slice(0, SEEN_KEEP)},
              quiet_reads = ${fresh.length ? 0 : (t.quiet_reads || 0) + 1} WHERE id = ${t.id}`;
    const posts = fresh.map((p) => ({ id: p.postId, url: p.url, text: p.body, author: p.authorName || '', authorUrl: p.authorUrl || '', where: name || t.external_id, ts: p.postedAt }));
    // First read of a group only fills the inbox: alerts are for posts that appear after it.
    const res = await ingestBatch({ sql, secret, log }, {
      collector: 'facebook-public', kind: 'server', version: null, platform: 'facebook',
      target: { externalId: t.external_id, name }, posts,
    }, { notify: t.last_scan_at != null });
    return { ...r, ...res };
  }

  /**
   * Takes groups that bring no leads off the watch list, then fills it up to activeMax from the waiting groups.
   * - trial: watched trialHours (read at least 3 times) and no lead since the trial started;
   * - quiet: brought leads once, but none for quietDays;
   * - closed: still needs an account trialHours after the first read.
   * Removed groups stay in the list (marked), so a later import does not bring them back.
   */
  async function prune(cfg) {
    const removed = [];
    if (cfg.trialHours > 0) {
      removed.push(...await sql`UPDATE targets SET enabled = FALSE, removed_at = now(),
          removed_reason = CASE WHEN last_status = 'needs-account' THEN 'closed' ELSE 'no-leads' END
        WHERE public_watch AND enabled AND account_id IS NULL AND removed_at IS NULL
          AND trial_at < now() - make_interval(hours => ${cfg.trialHours})
          AND (last_lead_at IS NULL OR last_lead_at < trial_at)
          AND (ok_reads >= 3 OR last_status = 'needs-account')
        RETURNING external_id, removed_reason`);
    }
    if (cfg.quietDays > 0) {
      removed.push(...await sql`UPDATE targets SET enabled = FALSE, removed_at = now(), removed_reason = 'quiet'
        WHERE public_watch AND enabled AND account_id IS NULL AND removed_at IS NULL
          AND last_lead_at >= trial_at AND last_lead_at < now() - make_interval(days => ${cfg.quietDays})
        RETURNING external_id, removed_reason`);
    }
    for (const g of removed) log.info?.({ group: g.external_id, reason: g.removed_reason }, 'public group removed');
    let added = 0;
    const first = nameRegex(cfg.queueFirst);
    const last = nameRegex(cfg.queueLast);
    if (cfg.activeMax > 0) {
      const [{ n }] = await sql`SELECT count(*)::int AS n FROM targets WHERE public_watch AND enabled AND account_id IS NULL`;
      // Limit lowered: groups on trial go back to the queue (they keep their place; proven groups stay),
      // the least promising first: no lead, a low-priority name, fewest reads.
      if (n > cfg.activeMax) {
        await sql`UPDATE targets SET enabled = FALSE, trial_at = NULL, ok_reads = 0
          WHERE id IN (SELECT id FROM targets WHERE public_watch AND enabled AND account_id IS NULL
                         AND (last_lead_at IS NULL OR trial_at IS NULL OR last_lead_at < trial_at)
                       ORDER BY CASE WHEN name ~* ${first} THEN 0 WHEN name ~* ${last} THEN 2 ELSE 1 END DESC, ok_reads, id DESC
                       LIMIT ${n - cfg.activeMax})`;
      }
      if (n < cfg.activeMax) {
        const rows = await sql`UPDATE targets SET enabled = TRUE, last_try_at = NULL, trial_at = NULL, ok_reads = 0
          WHERE id IN (SELECT id FROM targets WHERE public_watch AND NOT enabled AND removed_at IS NULL AND account_id IS NULL
                       ORDER BY CASE WHEN name ~* ${first} THEN 0 WHEN name ~* ${last} THEN 2 ELSE 1 END, id
                       LIMIT ${cfg.activeMax - n})
          RETURNING id`;
        added = rows.length;
      }
    }
    return { removed: removed.length, added };
  }

  /** Once a day, when the whole daily proxy budget is used up, OpenBot channels get a `leadhowl.notice`. */
  async function budgetNotice(cfg) {
    if (!(cfg.proxyBudgetMb > 0) || today.proxy < cfg.proxyBudgetMb * 1e6 || noticeDay === today.day) return;
    noticeDay = today.day;
    const [done] = await sql`SELECT 1 FROM settings WHERE key = 'budgetNotice' AND value = ${sql.json(today.day)}`;
    if (done) return;
    await sql`INSERT INTO settings (key, value) VALUES ('budgetNotice', ${sql.json(today.day)}) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
    const message = `Leadhowl: the daily proxy budget (${cfg.proxyBudgetMb} MB) is used up. Until midnight UTC groups are read from the server's own IP only.`;
    for (const c of await sql`SELECT config FROM channels WHERE enabled AND type = 'openbot'`) {
      try { await sendOpenbotNotice({ ...c.config, secret: open(c.config.secret, secret) }, { kind: 'proxy-budget', message, key: today.day }); }
      catch (e) { log.warn?.({ error: e.message }, 'budget notice not sent'); }
    }
    log.warn?.({ budgetMb: cfg.proxyBudgetMb }, 'daily proxy budget used up');
  }

  async function runOnce() {
    const cfg = (await loadSettings(sql)).publicGroups;
    await prune(cfg);
    const due = await sql`
      SELECT * FROM targets WHERE public_watch AND enabled AND account_id IS NULL
        AND (last_try_at IS NULL OR last_try_at < now() - make_interval(mins => ${cfg.intervalMin} * LEAST(power(2, LEAST(quiet_reads, 10))::int, ${cfg.quietMax}::int)))
      ORDER BY last_try_at NULLS FIRST LIMIT 500`;
    if (!due.length) return { scanned: 0 };
    const startedAt = Date.now();
    const list = await loadProxies();
    await loadToday();
    let i = 0;
    let scanned = 0;
    const worker = async () => {
      while (i < due.length) {
        const noProxy = list.length > 0 && today.proxy >= proxyAllowance(cfg);
        if (noProxy) await budgetNotice(cfg);
        // Over the allowance and the server's own IP resting: stop here and leave the groups due,
        // so the oldest are read first as soon as transfer opens up (no "error" on every group).
        if (noProxy && (restUntil.get('direct') ?? 0) > Date.now()) { i = due.length; break; }
        const t = due[i++];
        scanned++;
        await scanTarget(t, list, { directFallback: cfg.directFallback, directFirst: cfg.directFirst, noProxy }).catch((e) => log.error?.({ err: e, group: t.external_id }, 'public group scan failed'));
        await new Promise((r) => setTimeout(r, 500 + Math.random() * 1500));
      }
    };
    await Promise.all(Array.from({ length: Math.min(cfg.parallel, due.length) }, worker));
    lastCycle = { startedAt, finishedAt: Date.now(), scanned, parallel: Math.min(cfg.parallel, due.length) };
    return { scanned };
  }

  const tick = () => {
    if (running) return running;
    running = runOnce().catch((e) => log.error?.({ err: e }, 'public scan failed')).finally(() => { running = null; });
    return running;
  };

  return {
    runOnce,
    prune,
    lastCycle: () => lastCycle,
    proxyStats,
    readWith: read,
    read: async (groupId) => {
      const r = await read(groupId, await loadProxies(), { directFallback: (await loadSettings(sql)).publicGroups.directFallback });
      await noteTraffic(r.traffic);
      return r;
    },
    start() { if (!timer) { timer = setInterval(tick, TICK_MS); tick(); } },
    async stop() { clearInterval(timer); timer = null; await running; },
  };
}

export function registerPublicGroupRoutes(app, { sql, secret }) {
  const scanner = createPublicScanner({ sql, secret, log: app.log });
  app.decorate('publicScanner', scanner);
  app.addHook('onClose', () => scanner.stop());

  // Every watched group: open ones read without an account, closed ones by an account.
  app.get('/api/public-groups', async () => sql`
    SELECT t.id, t.external_id, t.name, t.enabled, t.last_status, t.last_error, t.last_try_at, t.last_scan_at, t.last_post_count, t.quiet_reads,
           t.trial_at, t.ok_reads, t.last_lead_at, t.removed_at, t.removed_reason,
           t.account_id, t.assign, a.label AS account_label
    FROM targets t LEFT JOIN accounts a ON a.id = t.account_id
    WHERE t.public_watch ORDER BY t.name NULLS LAST, t.external_id`);

  // Body: { links?: ["https://www.facebook.com/groups/…", …], groups?: [{ link, name? }] } (groups: CSV import)
  app.post('/api/public-groups', async (req) => {
    const items = new Map();
    for (const l of [].concat(req.body?.links || [])) { const id = parseGroup(l); if (id) items.set(id, items.get(id) ?? null); }
    for (const g of [].concat(req.body?.groups || [])) {
      const id = parseGroup(g?.link);
      if (id) items.set(id, String(g.name || '').trim().slice(0, 200) || items.get(id) || null);
    }
    if (items.size > 5000) return { added: 0, error: 'too-many' };
    const [{ n: before }] = await sql`SELECT count(*)::int AS n FROM targets WHERE public_watch`;
    // With a watch-list limit, new groups wait their turn; removed groups stay removed.
    const { activeMax } = (await loadSettings(sql)).publicGroups;
    const on = !(activeMax > 0);
    for (const [gid, name] of items) {
      await sql`INSERT INTO targets (platform, external_id, name, public_watch, enabled) VALUES ('facebook', ${gid}, ${name}, TRUE, ${on})
                ON CONFLICT (platform, external_id) DO UPDATE SET public_watch = TRUE,
                  enabled = targets.enabled OR (${on} AND targets.removed_at IS NULL), name = COALESCE(targets.name, EXCLUDED.name)`;
    }
    if (!on) await scanner.prune((await loadSettings(sql)).publicGroups);
    const [{ n: after }] = await sql`SELECT count(*)::int AS n FROM targets WHERE public_watch`;
    return { added: after - before, total: items.size };
  });

  // Can every group be checked within maxAgeMin? Counts, the last cycle and an estimate.
  app.get('/api/public-groups/health', async () => {
    const settings = await loadSettings(sql);
    const cfg = settings.publicGroups;
    // What the proxy budget pays for: proxy reads per hour (at today's average read size) and how often
    // each open group gets its turn. When the budget is the limit, a group counts as stale only after
    // twice that interval, so a budget that works as planned keeps the panel green.
    const [avg] = await sql`SELECT sum(bytes)::float / NULLIF(sum(reads), 0) AS b FROM traffic WHERE via = 'proxy' AND day > CURRENT_DATE - 7`;
    const readBytes = Math.max(50_000, avg?.b || 200_000);
    const [{ n: openCount }] = await sql`SELECT count(*)::int AS n FROM targets WHERE public_watch AND enabled AND account_id IS NULL`;
    const readsPerHour = cfg.proxyBudgetMb > 0 ? Math.floor((cfg.proxyBudgetMb * 1e6) / readBytes / 24) : null;
    const groupEveryMin = readsPerHour ? Math.ceil((openCount / Math.max(1, readsPerHour)) * 60) : null;
    const staleBudgetMin = groupEveryMin ? groupEveryMin * 2 : 0;
    const [c] = await sql`
      SELECT count(*) FILTER (WHERE enabled)::int AS enabled,
        count(*) FILTER (WHERE enabled AND account_id IS NULL)::int AS open,
        count(*) FILTER (WHERE enabled AND account_id IS NOT NULL)::int AS closed,
        count(*) FILTER (WHERE enabled AND last_status IN ('needs-account', 'login-wall', 'error'))::int AS failing,
        count(*) FILTER (WHERE enabled AND account_id IS NULL AND (last_scan_at IS NULL OR last_scan_at < now() - make_interval(mins =>
          GREATEST(${cfg.maxAgeMin} + ${cfg.intervalMin} * (LEAST(power(2, LEAST(quiet_reads, 10))::int, ${cfg.quietMax}::int) - 1), ${staleBudgetMin}))))::int AS stale_open,
        count(*) FILTER (WHERE enabled AND account_id IS NULL AND quiet_reads > 0)::int AS slowed,
        count(*) FILTER (WHERE enabled AND account_id IS NOT NULL AND (last_scan_at IS NULL OR last_scan_at < now() - make_interval(mins => ${cfg.maxAgeMin})))::int AS stale_closed,
        extract(epoch FROM now() - min(last_scan_at) FILTER (WHERE enabled AND account_id IS NULL))::int AS oldest_open_sec,
        count(*) FILTER (WHERE enabled AND account_id IS NULL AND (last_lead_at IS NULL OR last_lead_at < trial_at OR trial_at IS NULL))::int AS on_trial,
        count(*) FILTER (WHERE enabled AND last_lead_at >= trial_at)::int AS proven,
        count(*) FILTER (WHERE NOT enabled AND removed_at IS NULL)::int AS waiting,
        count(*) FILTER (WHERE removed_at IS NOT NULL)::int AS removed
      FROM targets WHERE public_watch`;
    const [{ n: proxies }] = await sql`SELECT count(*)::int AS n FROM proxies WHERE healthy AND scheme <> 'socks4'`;
    const tr = await sql`SELECT via, sum(bytes)::bigint AS bytes, sum(reads)::int AS reads,
        sum(bytes) FILTER (WHERE day = CURRENT_DATE)::bigint AS today_bytes, sum(reads) FILTER (WHERE day = CURRENT_DATE)::int AS today_reads
      FROM traffic WHERE day > CURRENT_DATE - 30 GROUP BY via`;
    const mb = (b) => Math.round(Number(b || 0) / 1e5) / 10;
    const traffic = Object.fromEntries(['proxy', 'direct'].map((via) => {
      const r = tr.find((x) => x.via === via) || {};
      return [via, { todayMb: mb(r.today_bytes), todayReads: r.today_reads || 0, monthMb: mb(r.bytes), monthReads: r.reads || 0 }];
    }));
    const cycle = scanner.lastCycle();
    // Seconds per group per lane, measured on the last cycle (default 6 s: request + pause).
    const perGroup = cycle?.scanned ? ((cycle.finishedAt - cycle.startedAt) / 1000) * cycle.parallel / cycle.scanned : 6;
    const cycleMin = Math.ceil((c.open * perGroup) / Math.max(1, Math.min(cfg.parallel, c.open || 1)) / 60);
    // Worst case: a post appears right after a read, waits a full interval, then a full cycle.
    const worstMin = cfg.intervalMin + cycleMin + 1;
    return {
      ...cfg, ...c, proxies, traffic, maxPostAgeHours: settings.maxPostAgeHours, leadRetentionDays: settings.leadRetentionDays, budgetUsed: cfg.proxyBudgetMb > 0 && traffic.proxy.todayMb >= cfg.proxyBudgetMb, proxyStats: scanner.proxyStats(), perGroupSec: Math.round(perGroup * 10) / 10, cycleMin, worstMin,
      lastCycle: cycle && { at: new Date(cycle.finishedAt).toISOString(), scanned: cycle.scanned, seconds: Math.round((cycle.finishedAt - cycle.startedAt) / 1000) },
      budgetPlan: readsPerHour && { readsPerHour, groupEveryMin, readKb: Math.round(readBytes / 1000), allowedMbNow: Math.round(proxyAllowance(cfg) / 1e5) / 10 },
      ok: (worstMin <= cfg.maxAgeMin || (groupEveryMin ?? 0) > cfg.maxAgeMin) && !c.stale_open && proxies > 0 && !scanner.proxyStats().blocked,
    };
  });

  // Body: { enabled?: boolean, account?: 'auto' | number }  ('auto' = no account for open groups,
  // an account picked automatically for closed ones)
  app.patch('/api/public-groups/:id', async (req) => {
    const id = Number(req.params.id);
    const { enabled, account } = req.body || {};
    // Pausing by hand removes the group from the rotation; resuming gives it a fresh trial.
    if (enabled === false) await sql`UPDATE targets SET enabled = FALSE, removed_at = now(), removed_reason = 'manual' WHERE id = ${id} AND public_watch`;
    else if (enabled !== undefined) {
      await sql`UPDATE targets SET enabled = TRUE, removed_at = NULL, removed_reason = NULL, trial_at = NULL, ok_reads = 0, last_try_at = NULL
                WHERE id = ${id} AND public_watch`;
    }
    if (account === 'auto') {
      await sql`UPDATE targets SET account_id = NULL, assign = 'auto', no_access_accounts = '{}', last_try_at = NULL WHERE id = ${id} AND public_watch`;
    } else if (account !== undefined) {
      await sql`UPDATE targets SET account_id = ${Number(account)}, assign = 'manual', last_status = NULL WHERE id = ${id} AND public_watch`;
    }
    return { ok: true };
  });

  // Try one group now without saving anything: what does the server see?
  app.post('/api/public-groups/test', async (req, reply) => {
    const gid = parseGroup(req.body?.link);
    if (!gid) return reply.code(400).send({ error: 'bad-link' });
    const r = await scanner.read(gid);
    return {
      status: r.status, error: r.error ?? null, via: r.via, name: r.info?.name ?? null,
      posts: r.posts.slice(0, 5).map((p) => ({ author: p.authorName, text: p.body.slice(0, 200), url: p.url, ts: p.postedAt })),
      count: r.posts.length,
    };
  });
}
