// Shared by the /api/ingest route and the server's own scanners: match phrases, store new leads,
// update collector stats and notify the channels.
import { evaluate } from '@leadhowl/core';
import { notifyChannels } from './channels.js';
import { tryOpen } from './crypto.js';
import { removedKey } from './leads.js';
import { AI_DEFAULTS, PROVIDERS, cliAllowed, scoreLeads } from './ai.js';

export async function loadSettings(sql) {
  const rows = await sql`SELECT key, value FROM settings`;
  const s = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  return {
    phrases: s.phrases || [],
    exclusions: s.exclusions || [],
    publicGroups: { intervalMin: 10, parallel: 3, maxAgeMin: 40, directFallback: true, directFirst: true, quietMax: 8, proxyBudgetMb: 0, queueFirst: [], queueLast: [], budgetPacing: true, trialHours: 0, quietDays: 0, activeMax: 0, ...(s.publicGroups || {}) },
    maxPostAgeHours: s.maxPostAgeHours ?? 24, // older posts are ignored (0 = no limit)
    leadRetentionDays: s.leadRetentionDays ?? 0, // new and hidden leads older than this are deleted (0 = keep forever)
    ai: normalizeAi(s.ai), // keys stay sealed here
    aiStatus: s.aiStatus || {},
  };
}

// Links come from scraped pages and third-party feeds: only http(s) may reach the panel and the channels.
const webUrl = (u) => (typeof u === 'string' && /^https?:\/\/[^\s]{1,2000}$/i.test(u) ? u : '');
const text = (v, max) => (v == null ? '' : String(v).slice(0, max));
/** Only an https link is kept as the author's profile; anything else from a collector is dropped. */
const profileUrl = (u) => (typeof u === 'string' && /^https:\/\/[^\s]{4,500}$/.test(u) ? u : '');

/**
 * @param {{ sql: import('postgres').Sql, secret: string, log?: { warn: Function } }} deps
 * @param {{ collector?: string, kind?: string, version?: string|null, platform: string,
 *           target?: { externalId: string, name?: string|null }, posts: Array<{ id: string, url: string, text: string, author?: string, authorUrl?: string, where?: string, ts?: number }> }} batch
 * @param {{ notify?: boolean }} [opts] notify=false stores leads without alerts (first scan of a group)
 */
export async function ingestBatch({ sql, secret, log }, batch, { notify = true } = {}) {
  const { collector = 'unknown', kind = 'extension', version = null, platform, target, posts } = batch;

  let targetId = null;
  if (target?.externalId) {
    const [t] = await sql`
      INSERT INTO targets (platform, external_id, name, last_scan_at, last_post_count, collector)
      VALUES (${platform}, ${String(target.externalId)}, ${target.name ?? null}, now(), ${posts.length}, ${collector})
      ON CONFLICT (platform, external_id) DO UPDATE SET
        name = COALESCE(EXCLUDED.name, targets.name), last_scan_at = now(),
        last_post_count = EXCLUDED.last_post_count, collector = EXCLUDED.collector
      RETURNING id`;
    targetId = t.id;
  }

  const cfg = await loadSettings(sql);
  const fresh = [];
  const oldest = cfg.maxPostAgeHours > 0 ? Date.now() - cfg.maxPostAgeHours * 3_600_000 : -Infinity;
  for (const p of posts.slice(0, 500)) {
    if (!p?.id || !webUrl(p?.url) || !p?.text) continue;
    if (p.ts && p.ts < oldest) continue; // too old to be worth an answer
    const ev = evaluate(String(p.text).slice(0, 20_000), cfg);
    if (!ev) continue;
    const lead = {
      id: `${platform}:${p.id}`, platform, where: text(p.where || target?.name, 300), author: text(p.author, 200), authorUrl: profileUrl(p.authorUrl), url: webUrl(p.url),
      text: String(p.text).slice(0, 4000), phrase: ev.phrase, intent: ev.intent,
      externalId: target?.externalId ?? '', postedAt: Number.isFinite(Number(p.ts)) && Number(p.ts) > 0 ? Number(p.ts) : null,
      groupUrl: platform === 'facebook' && target?.externalId ? `https://www.facebook.com/groups/${target.externalId}/` : '',
    };
    // A lead that was deleted (by hand or by retention) stays deleted: its post is not stored or alerted again.
    const [removed] = await sql`SELECT 1 FROM removed_leads WHERE key = ${removedKey(lead.id)}`;
    if (removed) continue;
    const inserted = await sql`
      INSERT INTO leads (id, platform, target_id, where_name, author, author_url, url, text, phrase, intent, posted_at, collector)
      VALUES (${lead.id}, ${platform}, ${targetId}, ${lead.where}, ${lead.author}, ${lead.authorUrl}, ${lead.url}, ${lead.text}, ${lead.phrase},
              ${sql.json(lead.intent)}, ${lead.postedAt ? new Date(lead.postedAt) : null}, ${collector})
      ON CONFLICT (id) DO NOTHING RETURNING id`;
    if (inserted.length) fresh.push(lead);
  }

  await sql`
    INSERT INTO collectors (name, kind, version, last_seen, posts_total, leads_total)
    VALUES (${collector}, ${kind}, ${version}, now(), ${posts.length}, ${fresh.length})
    ON CONFLICT (name) DO UPDATE SET kind = EXCLUDED.kind, version = EXCLUDED.version, last_seen = now(),
      posts_total = collectors.posts_total + EXCLUDED.posts_total, leads_total = collectors.leads_total + EXCLUDED.leads_total`;

  const toNotify = await applyAiFilter({ sql, secret, log }, fresh, cfg.ai);
  // A lead worth answering keeps its group on the watch list: passed by the AI filter, or (filter off) medium/high intent.
  if (targetId && toNotify.some((l) => Number.isFinite(l.aiScore) || l.intent?.grade === 'medium' || l.intent?.grade === 'high')) {
    await sql`UPDATE targets SET last_lead_at = now() WHERE id = ${targetId}`;
  }
  const alertErrors = notify ? await notifyChannels({ sql, secret, log }, toNotify) : [];
  return { received: posts.length, matched: fresh.length, alertErrors };
}

/** Stored AI settings with defaults; the old single Claude key moves to keys.anthropic. */
export function normalizeAi(stored = {}) {
  const { apiKey, ...rest } = stored || {};
  const ai = { ...AI_DEFAULTS, ...rest, keys: { ...(rest.keys || {}) } };
  if (apiKey && !ai.keys.anthropic) ai.keys.anthropic = apiKey;
  if (!PROVIDERS[ai.provider]) ai.provider = 'anthropic';
  return ai;
}

/** The decrypted key for a provider: saved in settings, else its environment variable. */
export function providerKey(ai, provider, secret) {
  return tryOpen(ai.keys?.[provider], secret).value || (PROVIDERS[provider]?.env && process.env[PROVIDERS[provider].env]) || null;
}

/** True when a key is saved for the provider but cannot be opened (LEADHOWL_SECRET was changed). */
export const keyUnreadable = (ai, provider, secret) => !!tryOpen(ai.keys?.[provider], secret).error;

/** Why the filter cannot run with these settings (null = it can). */
export function aiProblem(ai, secret) {
  const p = PROVIDERS[ai.provider];
  if (!ai.business?.trim()) return 'business-missing';
  if (!ai.model?.trim() && p.kind !== 'cli') return 'model-missing';
  if (p.kind === 'cli') return !cliAllowed() ? 'cli-off' : !ai.command?.trim() ? 'command-missing' : null;
  if (ai.provider === 'custom' && !ai.baseUrl?.trim()) return 'url-missing';
  // Said out loud even when an environment key could stand in: the saved key is the one the user chose.
  if (!p.noKey && keyUnreadable(ai, ai.provider, secret)) return 'key-unreadable';
  if (!p.noKey && !p.optionalKey && !providerKey(ai, ai.provider, secret)) return 'key-missing';
  return null;
}

/** AI config with the key decrypted, or null when the filter is off or incomplete. */
export function aiConfig(ai, secret) {
  if (!ai.enabled || aiProblem(ai, secret)) return null;
  const { keys, ...rest } = ai;
  return { ...rest, apiKey: providerKey(ai, ai.provider, secret) };
}

/** Scores fresh leads; those below the threshold are hidden and not alerted. Returns leads to alert. */
async function applyAiFilter({ sql, secret, log }, fresh, ai) {
  const cfg = fresh.length ? aiConfig(ai, secret) : null;
  if (!cfg) return fresh;
  const { scores, error } = await scoreLeads(fresh, cfg);
  for (const [id, s] of scores) {
    await sql`UPDATE leads SET ai_score = ${s.score}, ai_reason = ${s.reason},
                status = CASE WHEN ${s.score}::int < ${cfg.minScore}::int AND status = 'new' THEN 'hidden' ELSE status END
              WHERE id = ${id}`;
  }
  await sql`INSERT INTO settings (key, value) VALUES ('aiStatus', ${sql.json({ lastRunAt: new Date().toISOString(), lastError: error ?? null, scored: scores.size })})
            ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
  if (error) log?.warn?.({ error }, 'AI filter failed; unscored leads are alerted as usual');
  // Unscored leads (errors, refusals) pass: the filter must never swallow a lead silently.
  return fresh.filter((l) => !scores.has(l.id) || scores.get(l.id).score >= cfg.minScore)
    .map((l) => (scores.has(l.id) ? { ...l, aiScore: scores.get(l.id).score, aiReason: scores.get(l.id).reason } : l));
}
