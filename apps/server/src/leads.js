// Deleting leads: one by hand, or old ones by the retention setting.
// A deleted lead leaves no personal data behind. Only a SHA-256 of its id ("<platform>:<post id>")
// stays in removed_leads, so the same post is not stored and alerted again when a collector sees it later.
import { createHash } from 'node:crypto';

/** The key of a removed post. Must match the SQL below: encode(sha256(convert_to(id, 'UTF8')), 'hex'). */
export const removedKey = (leadId) => createHash('sha256').update(String(leadId), 'utf8').digest('hex');

// Retention only takes leads nobody acted on; saved and contacted leads stay until deleted by hand.
export const PURGE_STATUSES = ['new', 'hidden'];

/** Leads found before this moment are due for deletion; null = keep forever (0 days). */
export function retentionCutoff(days, now = Date.now()) {
  return days > 0 ? new Date(now - days * 86_400_000) : null;
}

/** Deletes one lead and remembers its key. Queued alerts go with it (outbox.lead_id cascades). */
export async function deleteLead(sql, id) {
  const [r] = await sql`
    WITH gone AS (DELETE FROM leads WHERE id = ${String(id)} RETURNING id),
         marked AS (INSERT INTO removed_leads (key) SELECT encode(sha256(convert_to(id, 'UTF8')), 'hex') FROM gone ON CONFLICT (key) DO NOTHING)
    SELECT count(*)::int AS n FROM gone`;
  return (r?.n ?? 0) > 0;
}

/** Deletes leads older than `days` that are still new or hidden. Returns how many went. */
export async function purgeOldLeads(sql, days, now = Date.now()) {
  const cutoff = retentionCutoff(days, now);
  if (!cutoff) return 0;
  const [r] = await sql`
    WITH gone AS (DELETE FROM leads WHERE status = ANY(${PURGE_STATUSES}) AND found_at < ${cutoff} RETURNING id),
         marked AS (INSERT INTO removed_leads (key) SELECT encode(sha256(convert_to(id, 'UTF8')), 'hex') FROM gone ON CONFLICT (key) DO NOTHING)
    SELECT count(*)::int AS n FROM gone`;
  return r?.n ?? 0;
}

/** The retention job: at start and then every hour. Does nothing while leadRetentionDays is 0. */
export function createLeadRetention({ sql, log = console, everyMs = 3_600_000 }) {
  let timer = null;
  let running = null;

  async function runOnce() {
    const [row] = await sql`SELECT value FROM settings WHERE key = 'leadRetentionDays'`;
    const days = Number(row?.value) || 0;
    const removed = await purgeOldLeads(sql, days);
    if (removed) log.info?.({ removed, days }, 'old leads deleted');
    return { removed };
  }

  const tick = () => {
    if (running) return running;
    running = runOnce().catch((e) => log.error?.({ err: e }, 'lead retention failed')).finally(() => { running = null; });
    return running;
  };

  return {
    runOnce,
    start() { if (!timer) { timer = setInterval(tick, everyMs); timer.unref?.(); tick(); } },
    async stop() { clearInterval(timer); timer = null; await running; },
  };
}
