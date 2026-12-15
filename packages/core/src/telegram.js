// Telegram notifier shared by the server and the browser extension.
// Uses only fetch, so it runs in Node 22+, service workers and pages.

const short = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

export function formatLead(lead) {
  const who = lead.author ? lead.author + ': ' : '';
  return `🔔 "${lead.phrase}" · ${lead.where}\n${lead.url}\n\n${who}${short(lead.text || '', 700)}`;
}

export async function telegramCall(token, method, body) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, body && {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!json.ok) throw new Error(json.description || 'HTTP ' + res.status);
  return json.result;
}

// Sends one message per lead. Returns error strings (empty when everything was delivered).
export async function sendLeadsToTelegram(leads, { token, chatId, max = 20, gapMs = 400 }) {
  const errors = [];
  if (!token || !chatId) return errors;
  for (const lead of leads.slice(0, max)) {
    try {
      await telegramCall(token, 'sendMessage', { chat_id: chatId, text: formatLead(lead), disable_web_page_preview: true });
      await new Promise((ok) => setTimeout(ok, gapMs)); // Telegram allows ~20 messages/min per group
    } catch (e) {
      errors.push('Telegram: ' + e.message);
      break;
    }
  }
  return errors;
}
