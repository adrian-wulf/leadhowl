import { GRADE_RANK } from './match.js';
import { sendLeadsToTelegram } from './telegram.js';
import { t } from './i18n.js';

const short = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

// Returns error strings (empty when everything was delivered).
export async function sendAlerts(newLeads, cfg) {
  const a = cfg.alerts;
  const leads = newLeads.filter((l) => GRADE_RANK[l.intent.grade] >= GRADE_RANK[a.minGrade]);
  const errors = [];
  if (!leads.length) return errors;

  if (a.desktop) {
    const first = leads[0];
    chrome.notifications.create('leads-' + Date.now(), {
      type: 'basic',
      iconUrl: chrome.runtime.getURL('icons/icon128.png'),
      title: leads.length === 1 ? t('notifOne', first.where) : t('notifMany', leads.length),
      message: short(first.text.replace(/\s+/g, ' '), 180),
    });
  }

  errors.push(...(await sendLeadsToTelegram(leads, { token: a.tgToken, chatId: a.tgChat })));

  if (a.webhook) {
    try {
      const r = await fetch(a.webhook, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event: 'new_leads', count: leads.length, leads }),
      });
      if (!r.ok) throw new Error('HTTP ' + r.status);
    } catch (e) {
      errors.push('Webhook: ' + e.message);
    }
  }
  return errors;
}
