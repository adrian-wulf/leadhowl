// Notification channels: Telegram, Discord, Slack, ntfy and a generic JSON webhook.
// Uses only fetch (Node 22+, browsers, service workers). E-mail lives on the server (SMTP).
import { formatLead, telegramCall } from './telegram.js';
import { GRADE_RANK, intentReason } from './match.js';

export const CHANNEL_TYPES = ['telegram', 'discord', 'slack', 'ntfy', 'webhook', 'openbot', 'email'];
// Config fields that are secrets: stored encrypted, never sent back to the browser.
export const SECRET_FIELDS = { telegram: ['token'], discord: ['url'], slack: ['url'], ntfy: ['token'], webhook: ['url', 'headerValue'], openbot: ['secret'], email: ['pass'] };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const short = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
const GRADE_LABEL = { high: 'High', medium: 'Medium', low: 'Low' };

/** Leads this channel wants: its phrase list (empty = every phrase) and minimum intent grade. */
export function leadsForChannel(leads, channel) {
  const phrases = new Set((channel.phrases || []).map((p) => p.toLowerCase()));
  const min = GRADE_RANK[channel.minGrade || 'low'] ?? 0;
  // A lead the AI filter passed (aiScore set) skips the rule grade: the model already judged the author.
  return leads.filter((l) => (!phrases.size || phrases.has(String(l.phrase).toLowerCase()))
    && (Number.isFinite(l.aiScore) || (GRADE_RANK[l.intent?.grade] ?? 0) >= min));
}

/**
 * JSON body for webhooks. The fields up to `timestamp` follow the Groups Watcher webhook, so
 * existing n8n / Make / Zapier scenarios keep working; the rest is Leadhowl's own.
 */
export function webhookPayload(lead, now = new Date()) {
  return {
    message: `New post in ${lead.where || lead.platform}`,
    data: {
      group_name: lead.where || '', group_id: lead.externalId || '', group_url: lead.groupUrl || '',
      poster_name: lead.author || '', poster_url: lead.authorUrl || '',
      post_url: lead.url, post_id: String(lead.id || '').replace(/^[a-z]+:/, ''), post_type: 'regular_post',
      body: lead.text || '', images: [], videos: [],
      timestamp: now.toISOString(),
      posted_at: lead.postedAt ? new Date(lead.postedAt).toISOString() : null,
      platform: lead.platform, phrase: lead.phrase,
      label: GRADE_LABEL[lead.intent?.grade] || 'Low', reason: (lead.intent?.signals || []).join(', '),
      // Why the rules let the post through: grade, score and a readable reason (request vs offer signals).
      intent: lead.intent?.grade || 'low', intent_score: lead.intent?.score ?? null, intent_reason: intentReason(lead.intent),
    },
  };
}

async function post(fetchImpl, url, body, headers = {}) {
  const res = await fetchImpl(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status}${text ? ': ' + short(text.replace(/\s+/g, ' '), 160) : ''}`);
  }
}

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

/** OpenBot's signature: lowercase hex HMAC-SHA256 of `<timestamp>.<deliveryId>.<body>`, keyed with the secret as written. */
export async function openbotSignature(secret, timestamp, deliveryId, body) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return 'sha256=' + hex(await crypto.subtle.sign('HMAC', key, enc.encode(`${timestamp}.${deliveryId}.${body}`)));
}

/** Event bodies for OpenBot webhook routines: `leadhowl.lead` (one lead) or `leadhowl.leads` (a scan's batch). */
export function openbotEvent(leads, batch, now = new Date()) {
  const one = (l) => ({ lead_id: String(l.id || ''), ...webhookPayload(l, now).data, ai_score: l.aiScore ?? null, ai_reason: l.aiReason ?? null });
  return batch
    ? { type: 'leadhowl.leads', occurredAt: now.toISOString(), data: { count: leads.length, leads: leads.map(one) } }
    : { type: 'leadhowl.lead', occurredAt: now.toISOString(), data: one(leads[0]) };
}

/**
 * Signed POST to an OpenBot routine. The delivery ID comes from the lead IDs, so a repeat is
 * dropped by OpenBot as a duplicate. 429 and 503 (host busy or offline) are retried.
 */
async function sendOpenbot(leads, c, f, { batch = false, waits } = {}) {
  // The test lead gets a new ID each time, so every "send test" really starts the routine.
  const ids = leads.map((l) => String(l.id || '')).join(',') + (leads.some((l) => String(l.id).startsWith('test:')) ? ':' + Date.now() : '');
  await sendOpenbotEvent(openbotEvent(leads, batch), ids, c, f, { waits });
}

/**
 * A notice from Leadhowl itself (event `leadhowl.notice`, data `{ kind, message }`), e.g. the daily
 * proxy budget is used up. `key` makes the delivery ID, so one notice per key reaches OpenBot.
 */
export async function sendOpenbotNotice(c, { kind, message, key }, f = fetch, now = new Date()) {
  const event = { type: 'leadhowl.notice', occurredAt: now.toISOString(), data: { kind, message } };
  await sendOpenbotEvent(event, `notice:${key}`, c, f, {});
}

async function sendOpenbotEvent(event, key, c, f, { waits = [2000, 8000, 20000] } = {}) {
  const body = JSON.stringify(event);
  const digest = hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))).slice(0, 32);
  const deliveryId = `leadhowl-${digest}`;
  for (let attempt = 0; ; attempt++) {
    const timestamp = String(Math.floor(Date.now() / 1000));
    const res = await f(c.url, {
      method: 'POST', body,
      headers: { 'Content-Type': 'application/json', 'X-OpenBot-Timestamp': timestamp, 'X-OpenBot-Delivery-Id': deliveryId, 'X-OpenBot-Signature': await openbotSignature(c.secret, timestamp, deliveryId, body) },
    });
    if (res.ok) return;
    if ((res.status === 429 || res.status === 503) && attempt < waits.length) { await sleep(waits[attempt]); continue; }
    const text = await res.text().catch(() => '');
    const hint = { 401: ' (wrong secret, or this computer\'s clock is off by more than 5 minutes)', 404: ' (OpenBot does not know this URL: copy it again from the routine)', 503: ' (the OpenBot host is offline or busy)' }[res.status] || '';
    throw new Error(`HTTP ${res.status}${hint}${text ? ': ' + short(text.replace(/\s+/g, ' '), 160) : ''}`);
  }
}

// Slack reads <!channel>, <@user> and <url|label> in message text; escaped, they stay plain text.
export const slackText = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const SENDERS = {
  async telegram(lead, c) {
    await telegramCall(c.token, 'sendMessage', { chat_id: c.chatId, text: formatLead(lead), disable_web_page_preview: true });
  },
  async discord(lead, c, f) {
    await post(f, c.url, { content: short(formatLead(lead), 2000), allowed_mentions: { parse: [] }, flags: 4 /* no embeds */ });
  },
  async slack(lead, c, f) {
    await post(f, c.url, { text: slackText(formatLead(lead)), unfurl_links: false, unfurl_media: false });
  },
  async ntfy(lead, c, f) {
    // JSON publishing: the topic URL is split into the server and the topic.
    const u = new URL(c.url);
    const topic = u.pathname.replace(/^\/+|\/+$/g, '');
    await post(f, `${u.origin}/`, {
      topic, title: short(`"${lead.phrase}" · ${lead.where || lead.platform}`, 250),
      message: short(`${lead.author ? lead.author + ': ' : ''}${lead.text || ''}`, 3000),
      click: lead.url, tags: ['bell'], priority: lead.intent?.grade === 'high' ? 4 : 3,
    }, c.token ? { Authorization: `Bearer ${c.token}` } : {});
  },
  async webhook(lead, c, f) {
    await post(f, c.url, webhookPayload(lead), c.headerName && c.headerValue ? { [c.headerName]: c.headerValue } : {});
  },
  async openbot(lead, c, f) {
    await sendOpenbot([lead], c, f);
  },
};
const GAP_MS = { telegram: 400, discord: 500, slack: 1100, ntfy: 200, webhook: 0, openbot: 300 };

/**
 * Sends leads to one channel, one message per lead (at most `max`).
 * @param {{ type: string, config: object }} channel config with secrets already decrypted
 * @returns {Promise<{ sent: number, errors: string[] }>}
 */
export async function sendToChannel(channel, leads, { max = 20, fetchImpl = fetch, sendEmail, retryWaits } = {}) {
  const errors = [];
  let sent = 0;
  if (channel.type === 'openbot' && channel.config.batch && leads.length) {
    // One event (one bot run) for the whole batch; OpenBot takes up to 512 KiB, so up to 100 leads.
    const list = leads.slice(0, 100);
    try { await sendOpenbot(list, channel.config, fetchImpl, { batch: true, waits: retryWaits }); sent = list.length; }
    catch (e) { errors.push('openbot: ' + e.message); }
    return { sent, errors };
  }
  if (channel.type === 'email') {
    if (!sendEmail) return { sent, errors: ['email: not available here'] };
    try { await sendEmail(channel.config, leads.slice(0, max)); sent = Math.min(max, leads.length); }
    catch (e) { errors.push('email: ' + e.message); }
    return { sent, errors };
  }
  const send = SENDERS[channel.type];
  if (!send) return { sent, errors: [`unknown channel type ${channel.type}`] };
  for (const lead of leads.slice(0, max)) {
    try {
      await (channel.type === 'openbot' && retryWaits ? sendOpenbot([lead], channel.config, fetchImpl, { waits: retryWaits }) : send(lead, channel.config, fetchImpl));
      sent++;
      if (GAP_MS[channel.type]) await sleep(GAP_MS[channel.type]);
    } catch (e) {
      errors.push(`${channel.type}: ${e.message}`);
      break; // a broken channel fails the same way for every lead
    }
  }
  return { sent, errors };
}

/**
 * A message from Leadhowl itself (not a lead), e.g. "nothing has been read for 3 hours".
 * E-mail channels are skipped: they are built for lead digests.
 * @param {{ type: string, config: object }} channel config with secrets already decrypted
 * @param {{ kind: string, message: string, key?: string }} notice
 */
export async function sendNoticeToChannel(channel, notice, { fetchImpl = fetch } = {}) {
  const c = channel.config;
  const text = short(notice.message, 1500);
  switch (channel.type) {
    case 'telegram': return void await telegramCall(c.token, 'sendMessage', { chat_id: c.chatId, text, disable_web_page_preview: true });
    case 'discord': return void await post(fetchImpl, c.url, { content: text, allowed_mentions: { parse: [] } });
    case 'slack': return void await post(fetchImpl, c.url, { text: slackText(text) });
    case 'ntfy': {
      const u = new URL(c.url);
      return void await post(fetchImpl, `${u.origin}/`, { topic: u.pathname.replace(/^\/+|\/+$/g, ''), title: 'Leadhowl', message: text, tags: ['warning'], priority: 4 },
        c.token ? { Authorization: `Bearer ${c.token}` } : {});
    }
    case 'webhook': return void await post(fetchImpl, c.url, { message: text, data: { type: 'notice', kind: notice.kind, timestamp: new Date().toISOString() } },
      c.headerName && c.headerValue ? { [c.headerName]: c.headerValue } : {});
    case 'openbot': return void await sendOpenbotNotice(c, { ...notice, key: notice.key || `${notice.kind}:${Date.now()}` }, fetchImpl);
    default: throw new Error(`notices are not sent to ${channel.type} channels`);
  }
}

/** A sample lead for "send test" buttons. */
export const TEST_LEAD = {
  id: 'test:1', platform: 'facebook', where: 'Leadhowl', author: 'Leadhowl', url: 'https://github.com/',
  text: 'Test message: this channel will receive new leads.', phrase: 'test', intent: { grade: 'high', signals: [] },
};
