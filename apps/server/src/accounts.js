// Accounts for server-side collectors: sessions, groups, sticky proxies and the worker job feed.
import { parseProxy, ProxyPool } from '@leadhowl/core';
import { seal, tryOpen } from './crypto.js';

const PLATFORMS = new Set(['facebook']);
const STATUSES = new Set(['ok', 'needs-login', 'paused', 'proxy-down']);

/** Facebook group id from a link or a bare id. */
export function parseGroup(line) {
  const s = String(line || '').trim();
  const m = s.match(/facebook\.com\/groups\/([^/?#\s]+)/i) || s.match(/^([A-Za-z0-9._-]{3,})$/);
  return m ? m[1] : null;
}

/** Keeps only what a browser needs to restore a session, in Playwright's cookie shape. */
export function cleanCookies(cookies) {
  const SAME = { no_restriction: 'None', none: 'None', lax: 'Lax', strict: 'Strict', unspecified: 'Lax' };
  return (Array.isArray(cookies) ? cookies : [])
    .filter((c) => c && c.name && typeof c.value === 'string' && /(^|\.)facebook\.com$/i.test(String(c.domain || '').replace(/^\./, '')))
    .map((c) => ({
      name: String(c.name), value: c.value, domain: c.domain, path: c.path || '/',
      expires: Number(c.expires ?? c.expirationDate ?? -1) || -1,
      httpOnly: !!c.httpOnly, secure: c.secure !== false,
      sameSite: SAME[String(c.sameSite || 'lax').toLowerCase()] || 'Lax',
    }));
}

export function registerAccountRoutes(app, { sql, secret }) {
  const out = (a) => ({
    id: a.id, platform: a.platform, label: a.label, country: a.country?.trim() || null, proxyMode: a.proxy_mode,
    proxyId: a.proxy_id, status: a.status, intervalMin: a.interval_min, hasSession: !!a.session,
    sessionUpdatedAt: a.session_updated_at, lastRunAt: a.last_run_at, lastError: a.last_error,
    targets: Number(a.targets ?? 0),
  });

  app.get('/api/accounts', async () =>
    (await sql`SELECT a.*, (SELECT count(*) FROM targets t WHERE t.account_id = a.id) AS targets FROM accounts a ORDER BY a.id`).map(out));

  app.post('/api/accounts', async (req, reply) => {
    const { platform = 'facebook', label, country = null, proxyMode = 'sticky', intervalMin = 20 } = req.body || {};
    if (!PLATFORMS.has(platform)) return reply.code(400).send({ error: 'unsupported-platform' });
    if (!label) return reply.code(400).send({ error: 'label-required' });
    const [a] = await sql`INSERT INTO accounts (platform, label, country, proxy_mode, interval_min)
      VALUES (${platform}, ${label}, ${country ? String(country).toUpperCase().slice(0, 2) : null}, ${proxyMode}, ${Math.max(5, Number(intervalMin) || 20)})
      RETURNING *`;
    return out(a);
  });

  app.patch('/api/accounts/:id', async (req, reply) => {
    const { label, country, proxyMode, intervalMin, status } = req.body || {};
    if (status && !STATUSES.has(status)) return reply.code(400).send({ error: 'bad-status' });
    if (proxyMode && !['sticky', 'rotate', 'none'].includes(proxyMode)) return reply.code(400).send({ error: 'bad-proxy-mode' });
    const [a] = await sql`UPDATE accounts SET
        label = COALESCE(${label ?? null}, label),
        country = COALESCE(${country ? String(country).toUpperCase().slice(0, 2) : null}, country),
        proxy_mode = COALESCE(${proxyMode ?? null}, proxy_mode),
        -- changing the proxy mode releases a pinned proxy
        proxy_id = CASE WHEN ${proxyMode ?? null}::text IS NOT NULL AND ${proxyMode ?? null}::text <> proxy_mode THEN NULL ELSE proxy_id END,
        interval_min = COALESCE(${intervalMin ? Math.max(5, Number(intervalMin)) : null}, interval_min),
        status = COALESCE(${status ?? null}, status),
        last_error = CASE WHEN ${status ?? null}::text = 'ok' THEN NULL ELSE last_error END
      WHERE id = ${Number(req.params.id)} RETURNING *`;
    return a ? out(a) : reply.code(404).send({ error: 'not-found' });
  });

  app.delete('/api/accounts/:id', async (req) => {
    await sql`DELETE FROM accounts WHERE id = ${Number(req.params.id)}`;
    return { ok: true };
  });

  // Session import (from the browser extension). Cookies are sealed with LEADHOWL_SECRET.
  app.put('/api/accounts/:id/session', async (req, reply) => {
    const cookies = cleanCookies(req.body?.cookies);
    if (!cookies.some((c) => c.name === 'c_user') || !cookies.some((c) => c.name === 'xs')) {
      return reply.code(400).send({ error: 'not-signed-in' }); // no Facebook login cookies in the export
    }
    const [a] = await sql`UPDATE accounts SET session = ${seal(JSON.stringify(cookies), secret)}, session_updated_at = now(),
        status = 'ok', last_error = NULL WHERE id = ${Number(req.params.id)} RETURNING *`;
    return a ? out(a) : reply.code(404).send({ error: 'not-found' });
  });

  app.delete('/api/accounts/:id/session', async (req) => {
    await sql`UPDATE accounts SET session = NULL, session_updated_at = NULL WHERE id = ${Number(req.params.id)}`;
    return { ok: true };
  });

  // Groups of an account. Body: { links: ["https://facebook.com/groups/123", "456", …] }
  app.get('/api/accounts/:id/targets', async (req) =>
    sql`SELECT * FROM targets WHERE account_id = ${Number(req.params.id)} ORDER BY name NULLS LAST, external_id`);

  app.post('/api/accounts/:id/targets', async (req, reply) => {
    const id = Number(req.params.id);
    const [acc] = await sql`SELECT platform FROM accounts WHERE id = ${id}`;
    if (!acc) return reply.code(404).send({ error: 'not-found' });
    const ids = [...new Set([].concat(req.body?.links || []).map(parseGroup).filter(Boolean))];
    for (const gid of ids) {
      await sql`INSERT INTO targets (platform, account_id, external_id, public_watch, assign) VALUES (${acc.platform}, ${id}, ${gid}, TRUE, 'manual')
        ON CONFLICT (platform, external_id) DO UPDATE SET account_id = EXCLUDED.account_id, enabled = TRUE, public_watch = TRUE, assign = 'manual'`;
    }
    return { added: ids.length };
  });

  app.delete('/api/targets/:id', async (req) => {
    await sql`DELETE FROM targets WHERE id = ${Number(req.params.id)}`;
    return { ok: true };
  });

  // ---------- worker feed ----------
  // Returns accounts that are due, with decrypted session and proxy. Only the worker calls this.
  // A claim stops two workers from running the same account at once.

  app.post('/api/worker/claim', async (req) => {
    const max = Math.min(10, Number(req.body?.max) || 2);
    const due = await sql`
      UPDATE accounts SET claimed_until = now() + interval '30 minutes'
      WHERE id IN (
        SELECT id FROM accounts
        WHERE session IS NOT NULL AND status = 'ok'
          AND (claimed_until IS NULL OR claimed_until < now())
          AND (last_run_at IS NULL OR last_run_at < now() - make_interval(mins => interval_min))
          AND EXISTS (SELECT 1 FROM targets t WHERE t.account_id = accounts.id AND t.enabled)
        ORDER BY last_run_at NULLS FIRST LIMIT ${max}
        FOR UPDATE SKIP LOCKED)
      RETURNING *`;
    if (!due.length) return { jobs: [] };

    const proxyRows = await sql`SELECT * FROM proxies`;
    // A proxy whose password cannot be read (LEADHOWL_SECRET changed) counts as down: it is never handed
    // out without its password, and an account pinned to it pauses instead of switching IP.
    const proxies = proxyRows.map((r) => {
      const password = tryOpen(r.password, secret);
      return {
        ...parseProxy(`${r.scheme}://${r.host}:${r.port}`, { id: r.id, country: r.country?.trim(), label: r.label, healthy: r.healthy && !password.error }),
        username: r.username, password: password.value,
      };
    });
    const sticky = Object.fromEntries(
      (await sql`SELECT id, proxy_id FROM accounts WHERE proxy_id IS NOT NULL`).map((a) => [a.id, a.proxy_id]));
    const pool = new ProxyPool(proxies, sticky);

    const jobs = [];
    for (const a of due) {
      // A session that cannot be read is gone for good: ask for a new one instead of failing the whole claim.
      const session = tryOpen(a.session, secret);
      if (session.error) {
        await sql`UPDATE accounts SET status = 'needs-login', last_error = ${session.error}, claimed_until = NULL WHERE id = ${a.id}`;
        continue;
      }
      let proxy = null;
      if (a.proxy_mode !== 'none' && proxies.length) {
        const pick = pool.pick({ mode: a.proxy_mode, accountId: a.id, country: a.country?.trim() });
        if (pick.error) {
          // Pinned proxy gone or dead: pause instead of silently switching the account's IP.
          await sql`UPDATE accounts SET status = 'proxy-down', last_error = ${pick.error}, claimed_until = NULL WHERE id = ${a.id}`;
          continue;
        }
        proxy = pick.proxy;
        if (pick.assigned) await sql`UPDATE accounts SET proxy_id = ${proxy.id} WHERE id = ${a.id}`;
      }
      const targets = await sql`SELECT external_id, name FROM targets WHERE account_id = ${a.id} AND enabled ORDER BY last_scan_at NULLS FIRST`;
      jobs.push({
        account: { id: a.id, platform: a.platform, label: a.label, country: a.country?.trim() || null },
        cookies: JSON.parse(session.value),
        proxy: proxy && { server: `${proxy.scheme}://${proxy.host}:${proxy.port}`, username: proxy.username ?? undefined, password: proxy.password ?? undefined },
        targets: targets.map((t) => ({ externalId: t.external_id, name: t.name })),
      });
    }
    return { jobs };
  });

  // Body: { accountId, status: 'ok'|'needs-login'|'proxy-down', error?,
  //         targets?: [{ externalId, status: 'ok'|'no-access'|'error', error? }] }
  app.post('/api/worker/report', async (req, reply) => {
    const { accountId, status = 'ok', error = null, targets = [] } = req.body || {};
    if (!STATUSES.has(status)) return reply.code(400).send({ error: 'bad-status' });
    for (const t of Array.isArray(targets) ? targets : []) {
      if (!t?.externalId) continue;
      if (t.status === 'no-access') {
        // Not a member: remember it, and let automatic assignment try another account.
        await sql`UPDATE targets SET no_access_accounts = array_append(array_remove(no_access_accounts, ${Number(accountId)}), ${Number(accountId)}),
                    account_id = CASE WHEN assign = 'auto' THEN NULL ELSE account_id END,
                    last_status = 'no-access', last_error = NULL, last_try_at = now()
                  WHERE account_id = ${Number(accountId)} AND external_id = ${String(t.externalId)}`;
      } else {
        await sql`UPDATE targets SET last_status = ${t.status === 'ok' ? 'ok' : 'error'}, last_error = ${t.error ?? null}, last_try_at = now()
                  WHERE account_id = ${Number(accountId)} AND external_id = ${String(t.externalId)}`;
      }
    }
    await sql`UPDATE accounts SET status = ${status}, last_error = ${error}, last_run_at = now(), claimed_until = NULL
      WHERE id = ${Number(accountId)}`;
    if (status === 'proxy-down') {
      await sql`UPDATE proxies SET healthy = FALSE, checked_at = now() WHERE id = (SELECT proxy_id FROM accounts WHERE id = ${Number(accountId)})`;
    }
    return { ok: true };
  });
}
