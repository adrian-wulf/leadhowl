// Reads the groups of one account in a headless browser and reports posts to the server.
import { extractPage } from '@leadhowl/core/extract';
import { anonymizeProxy, closeAnonymizedProxy } from 'proxy-chain';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// The page reader is injected as source, exactly as the browser extension injects it.
const READER = `(${extractPage.toString()})`;

export class LoginRequired extends Error {}
export class ProxyFailed extends Error {}

const PROXY_ERRORS = /ERR_PROXY|ERR_TUNNEL|ERR_SOCKS|ERR_NO_SUPPORTED_PROXIES|ECONNREFUSED|ERR_CONNECTION_REFUSED|ERR_TIMED_OUT/;

/**
 * Chromium cannot authenticate to SOCKS proxies. For a SOCKS proxy with a username we start a
 * local, unauthenticated HTTP proxy (bound to 127.0.0.1) that forwards to it.
 * Returns the Playwright proxy option and a cleanup function.
 */
export async function browserProxy(proxy) {
  if (!proxy) return { option: undefined, close: async () => {} };
  const scheme = proxy.server.split('://')[0];
  if (!scheme.startsWith('socks') || !proxy.username) return { option: proxy, close: async () => {} };
  const upstream = new URL(proxy.server);
  upstream.username = encodeURIComponent(proxy.username);
  upstream.password = encodeURIComponent(proxy.password ?? '');
  const local = await anonymizeProxy({ url: upstream.toString(), port: 0 });
  return { option: { server: local }, close: () => closeAnonymizedProxy(local, true) };
}

/**
 * @param {import('playwright-core').Browser} browser
 * @param {{ account, cookies, proxy, targets }} job
 * @param {{ baseUrl: string, scrolls: number, pageDelayMs: number, report: (batch) => Promise<any>, log: Function }} opts
 */
export async function collectAccount(browser, job, opts) {
  const bridge = await browserProxy(job.proxy);
  const ctx = await browser.newContext({
    proxy: bridge.option,
    viewport: { width: 1280, height: 900 },
    locale: 'en-US',
  });
  const stats = { groups: 0, posts: 0, matched: 0, errors: [], targets: [] };
  try {
    await ctx.addCookies(job.cookies.map((c) => ({ ...c, domain: opts.cookieDomain ?? c.domain })));
    const page = await ctx.newPage();
    for (const target of job.targets) {
      const url = `${opts.baseUrl}/groups/${encodeURIComponent(target.externalId)}/?sorting_setting=CHRONOLOGICAL`;
      try {
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
      } catch (e) {
        if (PROXY_ERRORS.test(e.message)) throw new ProxyFailed(e.message.split('\n')[0]);
        stats.errors.push(`${target.externalId}: ${e.message.split('\n')[0]}`);
        stats.targets.push({ externalId: target.externalId, status: 'error', error: e.message.split('\n')[0] });
        continue;
      }
      await page.waitForSelector('[role="feed"], form#login_form, input[name="pass"]', { timeout: 15000 }).catch(() => {});
      const res = await page.evaluate(([src, scrolls]) => (0, eval)(src)('facebook', { scrolls, wait: 1500 }), [READER, opts.scrolls]);
      if (res.error === 'login') throw new LoginRequired('Facebook asked to sign in again');
      if (res.error) {
        stats.errors.push(`${target.externalId}: ${res.error}`);
        stats.targets.push({ externalId: target.externalId, status: 'error', error: res.error });
        continue;
      }
      // Signed in but no feed: the account is not a member of this closed group (or it does not exist).
      if (!res.items.length && !(await page.$('[role="feed"]'))) {
        stats.targets.push({ externalId: target.externalId, status: 'no-access' });
        opts.log(`  ${target.externalId}: no access (not a member)`);
        continue;
      }
      const name = (res.pageTitle || '').replace(/\s*\|\s*Facebook\s*$/i, '').replace(/^\(\d+\+?\)\s*/, '') || target.name;
      const out = await opts.report({
        platform: 'facebook',
        target: { externalId: target.externalId, name },
        posts: res.items.map(({ id, url: u, text, author, where, ts }) => ({ id: String(id), url: u, text, author, where: where || name, ts })),
      });
      stats.targets.push({ externalId: target.externalId, status: 'ok' });
      stats.groups++;
      stats.posts += res.items.length;
      stats.matched += out?.matched ?? 0;
      opts.log(`  ${name || target.externalId}: ${res.items.length} posts, ${out?.matched ?? 0} new leads`);
      await sleep(opts.pageDelayMs);
    }
  } finally {
    await ctx.close();
    await bridge.close();
  }
  return stats;
}
