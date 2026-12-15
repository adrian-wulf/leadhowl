// HTTP through a pool proxy (undici), shared by the open-group scanner and the proxy health check.
import { fetch, ProxyAgent, Socks5ProxyAgent } from 'undici';

/** undici dispatcher for a pool proxy (null = direct). */
export function dispatcherFor(p) {
  if (!p) return undefined;
  if (p.scheme === 'socks5') {
    return new Socks5ProxyAgent(`socks5://${p.host}:${p.port}`, { username: p.username ?? undefined, password: p.password ?? undefined });
  }
  if (p.scheme === 'socks4') throw new Error('socks4 is not supported');
  const token = p.username ? 'Basic ' + Buffer.from(`${p.username}:${p.password ?? ''}`).toString('base64') : undefined;
  return new ProxyAgent({ uri: `${p.scheme}://${p.host}:${p.port}`, token });
}

/** The most specific message in an error's cause chain ("fetch failed" → "Proxy response (407) …"). */
export function rootMessage(e) {
  let msg = e?.message || String(e);
  for (let c = e?.cause; c; c = c.cause) if (c.message) msg = c.message;
  return msg;
}

export const DEFAULT_CHECK_URL = 'https://www.gstatic.com/generate_204';

/** One request through the proxy. Any HTTP answer counts as working; network errors and timeouts do not. */
export async function checkProxy(p, { url = DEFAULT_CHECK_URL, timeoutMs = 15_000 } = {}) {
  const started = Date.now();
  let dispatcher;
  try {
    dispatcher = dispatcherFor(p);
    const res = await fetch(url, { dispatcher, redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) });
    await res.arrayBuffer().catch(() => {});
    return { ok: true, ms: Date.now() - started };
  } catch (e) {
    let msg = e.name === 'TimeoutError' ? `no answer in ${timeoutMs / 1000}s` : rootMessage(e);
    if (/\(407\)/.test(msg)) msg = 'proxy rejected the username or password (407)';
    return { ok: false, ms: Date.now() - started, error: msg };
  } finally {
    await dispatcher?.close().catch(() => {});
  }
}

/**
 * Reads a response body up to `max` bytes and throws past that, so a hostile or broken server
 * (a feed, a proxy, a page) cannot fill the memory.
 * @param {AsyncIterable<Uint8Array>} body
 */
export async function readCapped(body, max, what = 'response') {
  const chunks = [];
  let size = 0;
  for await (const c of body) {
    size += c.length;
    if (size > max) throw new Error(`${what} larger than ${Math.round(max / 1e6)} MB`);
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}
