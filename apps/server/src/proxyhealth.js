// Scheduled proxy health checks. A proxy is marked down after two failed checks in a row and
// back up after one good check; accounts paused because their pinned proxy died resume with it.
import { tryOpen } from './crypto.js';
import { checkProxy, DEFAULT_CHECK_URL } from './proxynet.js';

const FAILS_TO_DOWN = 2;

export function createProxyChecker({ sql, secret, log = console, url = process.env.LEADHOWL_PROXY_CHECK_URL || DEFAULT_CHECK_URL, check = checkProxy }) {
  let timer = null;
  let running = null;

  async function checkRow(r) {
    if (r.scheme === 'socks4') return { id: r.id, ok: r.healthy, skipped: 'socks4 is not checked' };
    // A password that cannot be read (LEADHOWL_SECRET changed) counts as a failed check, with the reason shown in the panel.
    const password = tryOpen(r.password, secret);
    const res = password.error
      ? { ok: false, ms: 0, error: password.error }
      : await check({ scheme: r.scheme, host: r.host, port: r.port, username: r.username, password: password.value }, { url });
    if (res.ok) {
      await sql`UPDATE proxies SET healthy = TRUE, fail_count = 0, latency_ms = ${res.ms}, last_error = NULL, checked_at = now() WHERE id = ${r.id}`;
      if (!r.healthy) {
        await sql`UPDATE accounts SET status = 'ok', last_error = NULL WHERE proxy_id = ${r.id} AND status = 'proxy-down'`;
        log.info?.({ proxy: r.id }, 'proxy is back up');
      }
    } else {
      const fails = r.fail_count + 1;
      const healthy = r.healthy && fails < FAILS_TO_DOWN;
      await sql`UPDATE proxies SET healthy = ${healthy}, fail_count = ${fails}, latency_ms = NULL, last_error = ${res.error}, checked_at = now() WHERE id = ${r.id}`;
      if (r.healthy && !healthy) log.warn?.({ proxy: r.id, error: res.error }, 'proxy marked down');
    }
    return { id: r.id, ...res };
  }

  async function checkAll() {
    const rows = await sql`SELECT * FROM proxies ORDER BY id`;
    const results = [];
    // A few at a time: a large pool should not open hundreds of connections at once.
    for (let i = 0; i < rows.length; i += 8) results.push(...(await Promise.all(rows.slice(i, i + 8).map(checkRow))));
    return results;
  }

  async function checkOne(id) {
    const [r] = await sql`SELECT * FROM proxies WHERE id = ${id}`;
    return r ? checkRow(r) : null;
  }

  const tick = () => {
    if (running) return running;
    running = checkAll().catch((e) => log.error?.({ err: e }, 'proxy check failed')).finally(() => { running = null; });
    return running;
  };

  return {
    checkAll, checkOne,
    start(everyMin = Number(process.env.LEADHOWL_PROXY_CHECK_MINUTES || 10)) {
      if (!timer && everyMin > 0) { timer = setInterval(tick, everyMin * 60_000); setTimeout(tick, 5_000); }
    },
    async stop() { clearInterval(timer); timer = null; await running; },
  };
}
