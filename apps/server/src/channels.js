// Notification channels: storage (secrets sealed), routes, and delivery of new leads.
import nodemailer from 'nodemailer';
import { CHANNEL_TYPES, SECRET_FIELDS, TEST_LEAD, formatLead, leadsForChannel, sendToChannel, telegramCall } from '@leadhowl/core';
import { seal, tryOpen } from './crypto.js';

const GRADES = new Set(['low', 'medium', 'high']);
const str = (v) => (v === undefined || v === null ? '' : String(v).trim());

// Which config fields each type takes, and which of them must be filled.
const FIELDS = {
  telegram: { all: ['token', 'chatId'], required: ['token', 'chatId'] },
  discord: { all: ['url'], required: ['url'] },
  slack: { all: ['url'], required: ['url'] },
  ntfy: { all: ['url', 'token'], required: ['url'] },
  webhook: { all: ['url', 'headerName', 'headerValue'], required: ['url'] },
  openbot: { all: ['url', 'secret', 'batch'], required: ['url', 'secret'] },
  email: { all: ['host', 'port', 'secure', 'user', 'pass', 'from', 'to'], required: ['host', 'to'] },
};

/** Merges submitted config with the stored one: an empty secret keeps the stored value. */
export function mergeConfig(type, input = {}, stored = {}, secret) {
  const out = {};
  for (const f of FIELDS[type].all) {
    const isSecret = SECRET_FIELDS[type].includes(f);
    const v = f === 'secure' || f === 'batch' ? !!input[f] : str(input[f]);
    if (isSecret) out[f] = v ? seal(v, secret) : stored[f] ?? null;
    else out[f] = input[f] === undefined ? stored[f] ?? '' : v;
  }
  if (type === 'email') out.port = Number(out.port) || (out.secure ? 465 : 587);
  return out;
}

export function missingFields(type, config) {
  return FIELDS[type].required.filter((f) => !config[f]);
}

/** { config } with the secrets decrypted, or { error } when one of them cannot be read. */
const decrypt = (type, config, secret) => {
  const c = { ...config };
  for (const f of SECRET_FIELDS[type]) {
    const { value, error } = tryOpen(c[f], secret);
    if (error) return { error };
    c[f] = value;
  }
  return { config: c };
};

// For the browser: secrets replaced by a flag.
const out = (r) => {
  const config = { ...r.config };
  const set = [];
  for (const f of SECRET_FIELDS[r.type]) { if (config[f]) set.push(f); delete config[f]; }
  return {
    id: r.id, type: r.type, name: r.name, config, secretsSet: set, phrases: r.phrases, minGrade: r.min_grade,
    enabled: r.enabled, lastSentAt: r.last_sent_at, lastError: r.last_error, queued: r.queued ?? 0, dropped: r.dropped ?? 0,
  };
};

/** SMTP: one e-mail per batch, a short section per lead. */
export async function sendEmail(c, leads, transportFactory = nodemailer.createTransport) {
  const transport = transportFactory({ host: c.host, port: Number(c.port) || 587, secure: !!c.secure, auth: c.user ? { user: c.user, pass: c.pass ?? '' } : undefined });
  const subject = leads.length === 1 ? `Leadhowl: "${leads[0].phrase}" · ${leads[0].where}` : `Leadhowl: ${leads.length} new leads`;
  await transport.sendMail({
    from: c.from || c.user || 'leadhowl@localhost', to: c.to, subject,
    text: leads.map(formatLead).join('\n\n———\n\n'),
  });
}

// Alert queue (outbox). Each lead waits per channel until it is delivered; a failed channel is
// tried again after 1, 5, 15, 60, 180, then every 360 minutes, and a lead older than 24 hours expires.
const MAX_ATTEMPTS = 8;
const EXPIRE_HOURS = 24;
const BATCH = 100;

/** A queued lead as the senders expect it, rebuilt from its database row. */
function leadFromRow(r) {
  return {
    id: r.id, platform: r.platform, where: r.where_name || '', author: r.author || '', authorUrl: r.author_url || '',
    url: r.url, text: r.text, phrase: r.phrase, intent: r.intent, externalId: r.external_id || '',
    postedAt: r.posted_at ? new Date(r.posted_at).getTime() : null,
    groupUrl: r.platform === 'facebook' && r.external_id ? `https://www.facebook.com/groups/${r.external_id}/` : '',
    aiScore: r.ai_score ?? null, aiReason: r.ai_reason ?? null,
  };
}

/** Queues new leads for every enabled channel that wants them, then sends what is due. Returns error strings. */
export async function notifyChannels({ sql, secret, log }, leads, { fetchImpl } = {}) {
  if (!leads.length) return [];
  for (const r of await sql`SELECT id, phrases, min_grade FROM channels WHERE enabled ORDER BY id`) {
    const wanted = leadsForChannel(leads, { phrases: r.phrases, minGrade: r.min_grade });
    if (wanted.length) {
      await sql`INSERT INTO outbox ${sql(wanted.map((l) => ({ channel_id: r.id, lead_id: l.id })))} ON CONFLICT (channel_id, lead_id) DO NOTHING`;
    }
  }
  return flushOutbox({ sql, secret, log }, { fetchImpl });
}

let flushing = Promise.resolve();
/** Sends every due queued lead. Runs one at a time, so a lead is never sent twice in parallel. */
export function flushOutbox(deps, opts = {}) {
  const run = flushing.then(() => flushNow(deps, opts));
  flushing = run.catch(() => {});
  return run;
}

async function flushNow({ sql, secret, log }, { fetchImpl } = {}) {
  await sql`UPDATE outbox SET status = 'expired' WHERE status = 'pending' AND created_at < now() - make_interval(hours => ${EXPIRE_HOURS})`;
  const errors = [];
  const delivered = new Set();
  const channels = await sql`
    SELECT * FROM channels WHERE enabled AND id IN (SELECT channel_id FROM outbox WHERE status = 'pending' AND next_try_at <= now())
    ORDER BY id`;
  for (const r of channels) {
    const rows = await sql`
      SELECT o.id AS outbox_id, l.*, t.external_id FROM outbox o
      JOIN leads l ON l.id = o.lead_id LEFT JOIN targets t ON t.id = l.target_id
      WHERE o.channel_id = ${r.id} AND o.status = 'pending' AND o.next_try_at <= now()
      ORDER BY o.id LIMIT ${BATCH}`;
    if (!rows.length) continue;
    // A secret that cannot be read (LEADHOWL_SECRET changed) fails like a send: the channel shows the error,
    // its leads wait in the queue, and the other channels still get theirs.
    const opened = decrypt(r.type, r.config, secret);
    const res = opened.error
      ? { sent: 0, errors: [opened.error] }
      : await sendToChannel({ type: r.type, config: opened.config }, rows.map(leadFromRow), { fetchImpl, sendEmail, retryWaits: [2000] }); // the queue does the longer retries
    const sent = rows.slice(0, res.sent);
    if (sent.length) {
      await sql`UPDATE outbox SET status = 'sent', sent_at = now(), attempts = attempts + 1, last_error = NULL
                WHERE id = ANY(${sent.map((x) => x.outbox_id)})`;
      for (const x of sent) delivered.add(x.id);
    }
    // Leads past a channel's per-run cap (no error) stay due and go on the next run.
    if (res.errors.length) {
      await sql`UPDATE outbox SET attempts = attempts + 1, last_error = ${res.errors[0]},
                  status = CASE WHEN attempts + 1 >= ${MAX_ATTEMPTS} THEN 'failed' ELSE 'pending' END,
                  next_try_at = now() + make_interval(mins => (ARRAY[1, 5, 15, 60, 180, 360])[LEAST(attempts + 1, 6)])
                WHERE id = ANY(${rows.slice(res.sent).map((x) => x.outbox_id)})`;
      errors.push(...res.errors.map((e) => `${r.name}: ${e}`));
    }
    await sql`UPDATE channels SET last_error = ${res.errors[0] ?? null}, last_sent_at = CASE WHEN ${res.sent} > 0 THEN now() ELSE last_sent_at END WHERE id = ${r.id}`;
  }
  // First delivery time per lead, for the post -> alert latency stats.
  if (delivered.size) await sql`UPDATE leads SET alerted_at = now() WHERE id = ANY(${[...delivered]}) AND alerted_at IS NULL`;
  if (errors.length) log?.warn?.({ errors }, 'notification delivery failed; queued for a retry');
  return errors;
}

/** Retries the queue every minute (leads that a channel could not take, or past its per-run cap). */
export function createOutboxWorker(deps, everyMs = 60_000) {
  let timer = null;
  return {
    start() { if (!timer) timer = setInterval(() => flushOutbox(deps).catch((e) => deps.log?.error?.({ err: e }, 'outbox flush failed')), everyMs); },
    async stop() { clearInterval(timer); timer = null; await flushing; },
  };
}

export function registerChannelRoutes(app, { sql, secret }) {
  app.get('/api/channels', async () => (await sql`
    SELECT c.*,
      (SELECT count(*) FROM outbox o WHERE o.channel_id = c.id AND o.status = 'pending')::int AS queued,
      (SELECT count(*) FROM outbox o WHERE o.channel_id = c.id AND o.status IN ('failed', 'expired') AND o.created_at > now() - interval '7 days')::int AS dropped
    FROM channels c ORDER BY c.id`).map(out));

  const outboxWorker = createOutboxWorker({ sql, secret, log: app.log });
  app.decorate('outboxWorker', outboxWorker);
  app.addHook('onClose', () => outboxWorker.stop());

  const validate = (b) => {
    if (b.minGrade !== undefined && !GRADES.has(b.minGrade)) return 'bad-grade';
    if (b.phrases !== undefined && !Array.isArray(b.phrases)) return 'bad-phrases';
    return null;
  };

  // Body: { type, name?, config, phrases?, minGrade?, enabled? }
  app.post('/api/channels', async (req, reply) => {
    const b = req.body || {};
    if (!CHANNEL_TYPES.includes(b.type)) return reply.code(400).send({ error: 'bad-type' });
    const bad = validate(b);
    if (bad) return reply.code(400).send({ error: bad });
    const config = mergeConfig(b.type, b.config, {}, secret);
    const missing = missingFields(b.type, config);
    if (missing.length) return reply.code(400).send({ error: 'missing-fields', fields: missing });
    const [r] = await sql`
      INSERT INTO channels (type, name, config, phrases, min_grade, enabled)
      VALUES (${b.type}, ${str(b.name) || b.type}, ${sql.json(config)}, ${(b.phrases || []).map(String)}, ${b.minGrade || 'low'}, ${b.enabled !== false})
      RETURNING *`;
    return out(r);
  });

  app.patch('/api/channels/:id', async (req, reply) => {
    const [cur] = await sql`SELECT * FROM channels WHERE id = ${Number(req.params.id)}`;
    if (!cur) return reply.code(404).send({ error: 'not-found' });
    const b = req.body || {};
    const bad = validate(b);
    if (bad) return reply.code(400).send({ error: bad });
    // Secrets come only from the request (empty = keep); other fields default to the stored values.
    const plain = Object.fromEntries(Object.entries(cur.config).filter(([k]) => !SECRET_FIELDS[cur.type].includes(k)));
    const config = b.config ? mergeConfig(cur.type, { ...plain, ...b.config }, cur.config, secret) : cur.config;
    const missing = missingFields(cur.type, config);
    if (missing.length) return reply.code(400).send({ error: 'missing-fields', fields: missing });
    const [r] = await sql`
      UPDATE channels SET name = ${b.name !== undefined ? str(b.name) || cur.type : cur.name}, config = ${sql.json(config)},
        phrases = ${b.phrases !== undefined ? b.phrases.map(String) : cur.phrases}, min_grade = ${b.minGrade ?? cur.min_grade},
        enabled = ${b.enabled !== undefined ? b.enabled !== false : cur.enabled}
      WHERE id = ${cur.id} RETURNING *`;
    return out(r);
  });

  app.delete('/api/channels/:id', async (req) => {
    await sql`DELETE FROM channels WHERE id = ${Number(req.params.id)}`;
    return { ok: true };
  });

  app.post('/api/channels/:id/test', async (req, reply) => {
    const [r] = await sql`SELECT * FROM channels WHERE id = ${Number(req.params.id)}`;
    if (!r) return reply.code(404).send({ error: 'not-found' });
    const opened = decrypt(r.type, r.config, secret);
    const res = opened.error ? { errors: [opened.error] } : await sendToChannel({ type: r.type, config: opened.config }, [TEST_LEAD], { sendEmail });
    await sql`UPDATE channels SET last_error = ${res.errors[0] ?? null} WHERE id = ${r.id}`;
    return res.errors.length ? reply.code(502).send({ error: res.errors[0] }) : { ok: true };
  });

  // Chats that recently wrote to a bot. Body: { token } for a new channel, or { channelId } for a saved one.
  app.post('/api/telegram/detect', async (req, reply) => {
    let token = str(req.body?.token);
    if (!token && req.body?.channelId) {
      const [r] = await sql`SELECT config FROM channels WHERE id = ${Number(req.body.channelId)} AND type = 'telegram'`;
      const saved = tryOpen(r?.config.token, secret);
      if (saved.error) return reply.code(502).send({ error: saved.error });
      token = saved.value || '';
    }
    if (!token) return reply.code(400).send({ error: 'no-token' });
    try {
      const seen = new Map();
      for (const u of await telegramCall(token, 'getUpdates')) {
        const c = (u.message || u.channel_post || u.my_chat_member || u.edited_message)?.chat;
        if (c) seen.set(c.id, { id: String(c.id), type: c.type, name: c.title || [c.first_name, c.last_name].filter(Boolean).join(' ') || c.username || '' });
      }
      return { chats: [...seen.values()] };
    } catch (e) {
      return reply.code(502).send({ error: e.message });
    }
  });
}
