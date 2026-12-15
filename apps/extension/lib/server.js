// Collector mode: the extension sends raw posts to a Leadhowl server, which matches phrases,
// stores leads and notifies its channels. If the server is unreachable, batches wait in an
// outbox in chrome.storage and are retried on the next scan. The same connection can hand this
// browser's Facebook session to a server account, when the user asks for it.

import { getKey, setKey } from './store.js';
import { t } from './i18n.js';

const OUTBOX_MAX = 100; // batches; oldest are dropped first

/** True for this computer or a private network address: the only places plain http is reasonable. */
export function isLocalHost(hostname) {
  const h = String(hostname).toLowerCase().replace(/^\[|\]$/g, '');
  return h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h === '::1'
    || /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h) || /^f[cd][0-9a-f]{2}:/.test(h) || /^fe80:/.test(h);
}

export const normalizeUrl = (url) => String(url || '').trim().replace(/\/+$/, '');

async function call(server, path, { method = 'GET', body } = {}) {
  const res = await fetch(normalizeUrl(server.url) + path, {
    method,
    headers: { Authorization: `Bearer ${server.token}`, ...(body && { 'Content-Type': 'application/json' }) },
    body: body && JSON.stringify(body),
    redirect: 'error', // never follow a redirect: it could carry the token or session cookies to another host
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(res.status === 401 ? t('srvBadToken') : json.error || 'HTTP ' + res.status);
    err.status = res.status;
    throw err;
  }
  return json;
}

/** Checks the URL and token. Returns { ok, error? }. */
export async function testServer(server) {
  try {
    await call(server, '/api/health');
    // Any valid token answers here: the admin token or a collector token that may only send posts.
    await call(server, '/api/whoami').catch((e) => { if (e.status === 404) return call(server, '/api/settings'); throw e; }); // 404: older server
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.status ? e.message : t('srvUnreachable', e.message) };
  }
}

export const listAccounts = (server) => call(server, '/api/accounts');

/**
 * Sends this browser's Facebook session to a server account, so the server-side worker can read
 * that account's groups. The cookies are the full login: the server stores them encrypted.
 */
export async function sendFacebookSession(server, accountId) {
  const cookies = await chrome.cookies.getAll({ domain: 'facebook.com' });
  if (!cookies.some((c) => c.name === 'c_user')) throw new Error('not-signed-in');
  return call(server, `/api/accounts/${accountId}/session`, { method: 'PUT', body: { cookies } });
}

/** Sends one batch; on a network or server error it goes to the outbox. */
export async function sendBatch(server, batch) {
  try {
    return { sent: true, ...(await call(server, '/api/ingest', { method: 'POST', body: batch })) };
  } catch (e) {
    if (e.status === 400 || e.status === 401) throw e; // retrying will not help
    const outbox = await getKey('outbox', []);
    outbox.push({ ...batch, queuedAt: Date.now() });
    await setKey('outbox', outbox.slice(-OUTBOX_MAX));
    return { sent: false, queued: true, error: e.message };
  }
}

/** Retries queued batches. Returns how many are still waiting. */
export async function flushOutbox(server) {
  const outbox = await getKey('outbox', []);
  const left = [];
  for (const batch of outbox) {
    try {
      await call(server, '/api/ingest', { method: 'POST', body: batch });
    } catch (e) {
      if (e.status === 400) continue; // malformed, drop it
      left.push(batch);
    }
  }
  await setKey('outbox', left);
  return left.length;
}
