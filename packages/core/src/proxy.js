// Central proxy pool: one list of proxies, assigned to collectors by rule.
//
// Rules:
// - A source that signs in to an account (today only Facebook) gets a STICKY proxy:
//   the same account always goes out through the same proxy, preferring the account's country.
//   If that proxy dies, the account is paused instead of silently moving to a new IP.
// - Anonymous sources rotate through healthy proxies.
// - API sources (Reddit OAuth, Bluesky, RSS…) use no proxy unless the source asks for one.

const SCHEMES = new Set(['http', 'https', 'socks4', 'socks5']);

/** Parses "socks5://user:pass@host:port" or "host:port:user:pass". */
export function parseProxy(input, extra = {}) {
  const raw = String(input || '').trim();
  if (!raw) throw new Error('Empty proxy');
  let url;
  if (/^[a-z0-9]+:\/\//i.test(raw)) {
    url = new URL(raw);
  } else {
    const [host, port, user, ...rest] = raw.split(':');
    const pass = rest.join(':'); // a password may itself contain ':'
    if (!host || !/^\d+$/.test(port || '')) throw new Error('Expected scheme://user:pass@host:port or host:port:user:pass');
    url = new URL(`http://${host}:${port}`);
    if (user) url.username = encodeURIComponent(user);
    if (pass) url.password = encodeURIComponent(pass);
  }
  const scheme = url.protocol.replace(':', '').toLowerCase();
  if (!SCHEMES.has(scheme)) throw new Error(`Unsupported proxy scheme: ${scheme}`);
  // URL drops a port that equals the scheme default (http:80), so read it from the input too:
  // after the host in the URL form, the second field in host:port:user:pass (never a numeric password).
  const port = Number(url.port || (/^[a-z0-9]+:\/\//i.test(raw) ? raw.match(/:(\d+)(?:\/|$)/)?.[1] : raw.split(':')[1]));
  if (!url.hostname || !port) throw new Error(`Proxy needs host and port: ${raw}`);
  return {
    id: extra.id ?? `${scheme}://${url.hostname}:${port}`,
    scheme,
    host: url.hostname,
    port,
    username: url.username ? decodeURIComponent(url.username) : null,
    password: url.password ? decodeURIComponent(url.password) : null,
    country: extra.country ? String(extra.country).toUpperCase() : null,
    label: extra.label ?? null,
    healthy: extra.healthy ?? true,
  };
}

/** Never log credentials. */
export const describeProxy = (p) => (p ? `${p.label ? p.label + ' ' : ''}${p.scheme}://${p.host}:${p.port}${p.country ? ' [' + p.country + ']' : ''}` : 'direct');

export class ProxyPool {
  /** @param {ReturnType<typeof parseProxy>[]} proxies  @param {Record<string,string>} sticky accountId -> proxyId */
  constructor(proxies = [], sticky = {}) {
    this.proxies = proxies;
    this.sticky = { ...sticky };
    this.cursor = 0;
  }

  healthy() {
    return this.proxies.filter((p) => p.healthy);
  }

  /**
   * @param {{ mode: 'sticky'|'rotate'|'none', accountId?: string, country?: string }} req
   * @returns {{ proxy: object|null, assigned?: boolean, error?: string }}
   */
  pick(req) {
    if (req.mode === 'none') return { proxy: null };

    if (req.mode === 'sticky') {
      if (!req.accountId) throw new Error('sticky mode needs accountId');
      const pinnedId = this.sticky[req.accountId];
      if (pinnedId) {
        const pinned = this.proxies.find((p) => p.id === pinnedId);
        if (!pinned) return { proxy: null, error: 'pinned-proxy-removed' };
        if (!pinned.healthy) return { proxy: null, error: 'pinned-proxy-down' };
        return { proxy: pinned };
      }
      // First use: pick the least-loaded healthy proxy, same country first.
      const load = (p) => Object.values(this.sticky).filter((id) => id === p.id).length;
      const pool = this.healthy();
      const local = req.country ? pool.filter((p) => p.country === req.country.toUpperCase()) : [];
      const candidates = (local.length ? local : pool).sort((a, b) => load(a) - load(b));
      if (!candidates.length) return { proxy: null, error: 'no-healthy-proxy' };
      this.sticky[req.accountId] = candidates[0].id;
      return { proxy: candidates[0], assigned: true };
    }

    const pool = this.healthy().filter((p) => !req.country || p.country === req.country.toUpperCase());
    if (!pool.length) return { proxy: null, error: 'no-healthy-proxy' };
    return { proxy: pool[this.cursor++ % pool.length] };
  }
}
