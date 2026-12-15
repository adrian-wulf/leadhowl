// Watchdog: notices when nothing has been read for too long, and an optional heartbeat ping
// (a dead man's switch such as healthchecks.io) that also covers the case where the whole server is down.
import { sendNoticeToChannel, SECRET_FIELDS } from '@leadhowl/core';
import { SecretError, open } from './crypto.js';

const hours = (ms) => Math.round(ms / 360_000) / 10;

/**
 * Is reading stalled? Pure, so it can be tested without a database.
 * @param {{ groups: number, lastReadAt: Date|string|null, startedAt: number, now?: number, stallHours: number, graceMin?: number }} s
 * @returns {{ stalled: boolean, hours: number|null }}
 */
export function stallCheck({ groups, lastReadAt, startedAt, now = Date.now(), stallHours, graceMin = 15 }) {
  if (!(stallHours > 0) || !groups) return { stalled: false, hours: null };
  const last = lastReadAt ? new Date(lastReadAt).getTime() : null;
  const quietMs = now - (last ?? startedAt);
  // After a start the scanner needs a moment before the first read: no alarm during the grace period.
  const stalled = quietMs > stallHours * 3_600_000 && now - startedAt > graceMin * 60_000;
  return { stalled, hours: last ? hours(now - last) : null };
}

/** LEADHOWL_STALL_HOURS: unset or empty = the default (3 hours), "0" = off. */
export const stallHoursFrom = (v, fallback = 3) => (v == null || String(v).trim() === '' ? fallback : Number(v));

export function createWatchdog({ sql, secret, log, fetchImpl = fetch, everyMs = 5 * 60_000,
  stallHours = stallHoursFrom(process.env.LEADHOWL_STALL_HOURS), heartbeatUrl = process.env.LEADHOWL_HEARTBEAT_URL || '' }) {
  const startedAt = Date.now();
  let timer = null;

  async function state() {
    const [r] = await sql`SELECT count(*)::int AS groups, max(last_scan_at) AS last FROM targets WHERE enabled`;
    return { ...stallCheck({ groups: r.groups, lastReadAt: r.last, startedAt, stallHours }), groups: r.groups, lastReadAt: r.last };
  }

  async function notifyAll(notice) {
    for (const r of await sql`SELECT id, type, name, config FROM channels WHERE enabled ORDER BY id`) {
      if (r.type === 'email') continue;
      try {
        const config = { ...r.config };
        for (const f of SECRET_FIELDS[r.type] || []) config[f] = open(config[f], secret);
        await sendNoticeToChannel({ type: r.type, config }, notice, { fetchImpl });
      } catch (e) {
        log?.warn?.({ channel: r.name, error: e.message }, 'watchdog notice not sent');
        // A changed LEADHOWL_SECRET silences this channel for good: say so in the panel. The other channels still go out.
        if (e instanceof SecretError) await sql`UPDATE channels SET last_error = ${e.message} WHERE id = ${r.id}`.catch(() => {});
      }
    }
  }

  async function tick() {
    const s = await state();
    const [flag] = await sql`SELECT value FROM settings WHERE key = 'stallNotice'`;
    if (s.stalled && !flag) {
      await sql`INSERT INTO settings (key, value) VALUES ('stallNotice', ${sql.json(new Date().toISOString())}) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
      const since = s.hours != null ? `for ${s.hours} h` : 'since the server started';
      log?.warn?.({ lastReadAt: s.lastReadAt }, 'no group has been read: stalled');
      await notifyAll({ kind: 'stalled', key: `stalled:${Date.now()}`,
        message: `Leadhowl: no group or source has been read ${since} (${s.groups} watched). Check proxies, the daily proxy budget and the panel's health card.` });
    } else if (!s.stalled && flag) {
      await sql`DELETE FROM settings WHERE key = 'stallNotice'`;
      await notifyAll({ kind: 'recovered', key: `recovered:${Date.now()}`, message: 'Leadhowl: reading again.' });
    }
    // The heartbeat goes out only while things work, so the monitor on the other end raises the alarm
    // both when reading stalls and when the server (or its database) is down altogether.
    if (heartbeatUrl && !s.stalled) {
      await fetchImpl(heartbeatUrl, { signal: AbortSignal.timeout(10_000) }).catch((e) => log?.warn?.({ error: e.message }, 'heartbeat ping failed'));
    }
    return s;
  }

  return {
    state,
    tick,
    start() { if (!timer) { timer = setInterval(() => tick().catch((e) => log?.error?.({ err: e }, 'watchdog failed')), everyMs); timer.unref?.(); } },
    stop() { clearInterval(timer); timer = null; },
  };
}
