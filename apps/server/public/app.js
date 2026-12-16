import { t, lang, setLang, LANGS } from './i18n.js';
import { groupsFromCsv } from './csv.js';

// ---------- DOM helper (no innerHTML: post text is untrusted) ----------

function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, '');
    else if (k === 'href' && !/^(https?:|mailto:|#|\/)/i.test(String(v))) continue; // scraped links: never javascript: or data:
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid);
  return el;
}
const $ = (s) => document.querySelector(s);
const main = $('#main');

function ago(ts) {
  if (!ts) return t('never');
  const m = Math.round((Date.now() - new Date(ts).getTime()) / 60000);
  if (m < 1) return t('ago_now');
  if (m < 60) return `${m} ${t('ago_m')}`;
  if (m < 1440) return `${Math.round(m / 60)} ${t('ago_h')}`;
  return `${Math.round(m / 1440)} ${t('ago_d')}`;
}

// ---------- API ----------

const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* private mode */ } },
};
let token = store.get('lh.token');

async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch('/api' + path, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body && { 'Content-Type': 'application/json' }) },
    body: body && JSON.stringify(body),
  });
  if (res.status === 401) {
    token = null;
    store.set('lh.token', null);
    render();
    throw new Error(t('badToken'));
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    // "missing-fields" names the fields: channel fields are labelled cf_*, source fields sf_*.
    const fields = [].concat(json.fields || []).map((f) => known('cf_' + f) ?? known('sf_' + f) ?? f).join(', ');
    const err = new Error(json.error ? errText(json.error) + (fields && ': ' + fields) : 'HTTP ' + res.status);
    err.role = json.role; // set on 403: the token is valid but its role may not do this
    throw err;
  }
  return json;
}

// Server error codes in the user's language (err_*, and the AI filter's aip_*). Anything unknown is shown as it came.
const known = (key) => (t(key) === key ? null : t(key));
const errText = (code) => known('err_' + code) ?? known('aip_' + code) ?? code;

// ---------- state ----------

const VIEWS = ['inbox', 'phrases', 'publicGroups', 'feeds', 'accounts', 'alerts', 'proxies', 'sources'];
let view = VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'inbox';
const filter = { status: 'new', q: '' };
const flash = { msg: '', err: false };
const say = (msg, err = false) => { flash.msg = msg; flash.err = err; render(); };
const notice = () => flash.msg && h('div', { class: 'small', style: `margin-top:8px;color:${flash.err ? 'var(--err)' : 'inherit'}` }, flash.msg);

// ---------- login ----------

function renderLogin() {
  $('#nav').replaceChildren();
  $('#headerRight').replaceChildren();
  const input = h('input', { type: 'password', placeholder: '••••••', autocomplete: 'current-password' });
  const submit = async () => {
    token = input.value.trim();
    try {
      await api('/settings');
      store.set('lh.token', token);
      flash.msg = '';
      render();
    } catch (e) {
      // Stay on the sign-in page: say() re-renders, and render() opens the panel while a token is set.
      token = null;
      // A collector or worker token is valid, but it cannot open the panel.
      say(e.message === t('badToken') ? e.message : e.role ? t('notPanelToken') : t('offline'), true);
    }
  };
  input.addEventListener('keydown', (e) => e.key === 'Enter' && submit());
  main.replaceChildren(h('div', { class: 'card', style: 'max-width:420px;margin:60px auto' },
    h('h2', null, t('signIn')),
    h('div', { class: 'field' }, h('label', null, t('tokenLabel')), input, h('div', { class: 'muted small' }, t('tokenHint'))),
    h('div', { class: 'row', style: 'margin-top:12px' }, h('button', { class: 'primary', onclick: submit }, t('signIn'))),
    notice()));
  input.focus();
}

// ---------- inbox ----------

async function renderInbox() {
  const leads = await api('/leads?status=' + filter.status);
  const q = filter.q.toLowerCase();
  const list = leads.filter((l) => !q || (l.text + ' ' + l.where_name + ' ' + l.note).toLowerCase().includes(q));
  const bar = h('div', { class: 'filters' },
    h('div', { class: 'tabs' }, ['new', 'saved', 'contacted', 'hidden', 'all'].map((s) =>
      h('button', { class: filter.status === s ? 'on' : '', onclick: () => { filter.status = s; render(); } }, t('st_' + s)))),
    h('input', { type: 'text', placeholder: t('searchInbox'), value: filter.q, style: 'width:220px',
      onchange: (e) => { filter.q = e.target.value; render(); } }));

  const cards = list.map((l) => {
    const set = (status) => async () => { await api('/leads/' + encodeURIComponent(l.id), { method: 'PATCH', body: { status } }); render(); };
    return h('div', { class: 'card lead' },
      h('div', { class: 'meta' },
        h('span', { class: 'src' }, l.platform), h('span', null, l.where_name),
        l.author && h('span', null, '· ' + l.author), h('span', null, '· ' + ago(l.posted_at || l.found_at)),
        h('span', { class: 'grade ' + l.intent.grade, title: (l.intent.signals || []).join(', ') }, t('g_' + l.intent.grade))),
      h('div', { class: 'text' }, l.text.length > 700 ? l.text.slice(0, 700) + '…' : l.text),
      h('div', { class: 'muted small' }, t('matched') + ': ', h('b', null, l.phrase)),
      l.ai_score != null && h('div', { class: 'small', style: 'margin-top:4px' },
        h('b', { style: `color:var(--${l.ai_score >= 60 ? 'high' : l.ai_score >= 30 ? 'medium' : 'low'})` }, `AI ${l.ai_score}/100`), ' · ', l.ai_reason || ''),
      h('textarea', { placeholder: t('note'), onchange: (e) => api('/leads/' + encodeURIComponent(l.id), { method: 'PATCH', body: { note: e.target.value } }) }, l.note || ''),
      h('div', { class: 'actions', style: 'margin-top:10px' },
        h('a', { href: l.url, target: '_blank', rel: 'noopener noreferrer' }, t('open')),
        l.status !== 'saved' && h('button', { class: 'btn', onclick: set('saved') }, t('save')),
        l.status !== 'contacted' && h('button', { class: 'btn', onclick: set('contacted') }, t('contacted')),
        l.status !== 'new' && h('button', { class: 'btn', onclick: set('new') }, t('restoreLead')),
        l.status !== 'hidden' && h('button', { class: 'btn', onclick: set('hidden') }, t('hide')),
        h('button', { class: 'btn', onclick: async (e) => {
          if (!e.target.dataset.armed) { e.target.dataset.armed = '1'; e.target.textContent = t('deleteLeadSure'); return; }
          await api('/leads/' + encodeURIComponent(l.id), { method: 'DELETE' }); render();
        } }, t('deleteLead'))));
  });
  main.replaceChildren(bar, ...(cards.length ? cards : [h('div', { class: 'empty' }, t('emptyInbox'))]));
}

// ---------- phrases ----------

// AI filter settings (part of the Phrases view).
let aiTest = null;
let aiModels = null; // { provider, list } after "Load models"
function aiCard(s) {
  const ai = s.ai;
  const P = ai.providers[ai.provider];
  const save = async (body, rerender = false) => { await api('/settings', { method: 'PUT', body: { ai: body } }); if (rerender) render(); else say(t('saved')); };
  const business = h('textarea', { placeholder: t('aiBusinessPh'), style: 'min-height:70px' }, ai.business || '');
  business.addEventListener('change', () => save({ business: business.value }));
  const hasKey = ai.keysSet.includes(ai.provider);
  const key = h('input', { type: 'password', class: 'grow', placeholder: hasKey ? '•••••••• ' + t('keepSecret') : ai.envKeys.includes(ai.provider) ? t('aiEnvKey') : t('aiKeyPh') });
  key.addEventListener('change', () => key.value.trim() && save({ apiKey: key.value.trim() }, true));
  const sample = h('textarea', { placeholder: t('aiSamplePh'), style: 'min-height:50px' });
  const st = s.aiStatus || {};
  const listId = 'ai-models';
  const models = aiModels?.provider === ai.provider ? aiModels.list : [];
  const loadModels = async (e) => {
    e.target.disabled = true;
    try { aiModels = { provider: ai.provider, list: (await api('/ai/models', { method: 'POST', body: {} })).models }; say(t('aiModelsLoaded', aiModels.list.length)); }
    catch (err) { say(err.message, true); }
  };
  const command = h('input', { type: 'text', class: 'grow', value: ai.command || '', placeholder: 'gemini -p "…"' });
  command.addEventListener('change', () => save({ command: command.value }, true));
  return h('div', { class: 'card' },
    h('div', { class: 'row' }, h('h2', { style: 'margin:0' }, t('aiTitle')), h('span', { class: 'grow' }),
      h('label', { class: 'small row', style: 'gap:6px;cursor:pointer' },
        h('input', { type: 'checkbox', checked: ai.enabled, onchange: (e) => save({ enabled: e.target.checked }, true) }), t('aiOn'))),
    h('div', { class: 'muted small' }, t('aiHint')),
    h('div', { class: 'field' }, h('label', null, t('aiBusiness')), business),
    h('div', { class: 'row', style: 'margin-top:8px;flex-wrap:wrap' },
      h('b', { class: 'small' }, t('aiProvider')),
      h('select', { style: 'width:auto', onchange: (e) => { aiModels = null; save({ provider: e.target.value }, true); } },
        Object.entries(ai.providers).map(([k, p]) => h('option', { value: k, selected: k === ai.provider }, p.label + (ai.keysSet.includes(k) || ai.envKeys.includes(k) ? ' ✓' : '')))),
      P.kind !== 'cli' && [
        h('b', { class: 'small' }, t('aiModel')),
        h('input', { type: 'text', value: ai.model, list: listId, style: 'width:220px', placeholder: P.model || 'model', onchange: (e) => save({ model: e.target.value }, true) }),
        h('datalist', { id: listId }, models.map((m) => h('option', { value: m }))),
        h('button', { class: 'link', onclick: loadModels }, t('aiLoadModels'))],
      P.kind === 'anthropic' && [h('b', { class: 'small' }, t('aiEffort')),
        h('select', { style: 'width:auto', onchange: (e) => save({ effort: e.target.value }) },
          ['low', 'medium', 'high'].map((v) => h('option', { value: v, selected: ai.effort === v }, v)))],
      h('b', { class: 'small' }, t('aiMin')),
      h('input', { type: 'number', min: 0, max: 100, value: ai.minScore, style: 'width:70px', onchange: (e) => save({ minScore: Number(e.target.value) }) })),
    P.kind === 'typesafe' && h('div', { class: 'field' },
      h('label', null, t('aiCriteria')), h('div', { class: 'muted small' }, t('aiCriteriaHint')),
      ...['customer', 'offer', 'other'].map((k) => h('div', { style: 'margin-top:6px' },
        h('b', { class: 'small' }, t('aiCrit_' + k)),
        h('textarea', { placeholder: ai.criteriaDefaults?.[k] || '', style: 'min-height:44px',
          onchange: (e) => save({ criteria: { ...(ai.criteria || {}), [k]: e.target.value } }) }, ai.criteria?.[k] || '')))),
    !P.noKey && h('div', { class: 'field' },
      h('label', null, t('aiKeyFor', P.label), P.optionalKey ? ' ' + t('optional') : '', P.keyUrl ? h('a', { href: P.keyUrl, target: '_blank', rel: 'noopener noreferrer', class: 'small', style: 'margin-left:8px;font-weight:400' }, t('aiGetKey')) : null),
      h('div', { class: 'row' }, key, hasKey && h('button', { class: 'link', onclick: () => save({ apiKey: '' }, true) }, t('remove')))),
    (ai.provider === 'ollama' || ai.provider === 'custom') && h('div', { class: 'field' },
      h('label', null, t('aiBaseUrl')),
      h('input', { type: 'text', value: ai.baseUrl || '', placeholder: P.base || 'http://localhost:1234/v1', onchange: (e) => save({ baseUrl: e.target.value }, true) }),
      h('div', { class: 'muted small' }, t(ai.provider === 'ollama' ? 'aiOllamaHint' : 'aiCustomHint'))),
    P.kind === 'cli' && h('div', { class: 'field' },
      h('label', null, t('aiCommand')),
      h('div', { class: 'row' }, command,
        Object.entries(ai.cliPresets).map(([k, cmd]) => h('button', { class: 'btn', onclick: () => save({ command: cmd }, true) }, k))),
      h('div', { class: 'muted small' }, t('aiCliHint')),
      !ai.cliAllowed && h('div', { class: 'small', style: 'color:var(--err);margin-top:4px' }, t('aiCliOff'))),
    ai.problem && h('div', { class: 'small', style: 'margin-top:6px;color:' + (ai.enabled ? 'var(--err)' : 'inherit') }, '⚠ ' + t('aip_' + ai.problem)),
    (st.lastRunAt || st.lastError) && h('div', { class: 'small muted', style: 'margin-top:6px' }, `${t('aiLast')}: ${ago(st.lastRunAt)}`,
      st.lastError && h('span', { style: 'color:var(--err)' }, ` · ${st.lastError}`)),
    h('div', { class: 'field' }, h('label', null, t('aiTest')), sample,
      h('div', { class: 'row', style: 'margin-top:6px' }, h('button', { class: 'btn', onclick: async (e) => {
        if (!sample.value.trim()) return;
        e.target.disabled = true;
        try { aiTest = await api('/ai/test', { method: 'POST', body: { text: sample.value } }); } catch (err) { aiTest = { error: err.message }; }
        render();
      } }, t('check')),
      aiTest && (aiTest.error
        ? h('span', { class: 'small', style: 'color:var(--err)' }, t('aip_' + aiTest.error) === 'aip_' + aiTest.error ? aiTest.error : t('aip_' + aiTest.error))
        : h('span', { class: 'small' }, h('b', null, `${aiTest.score}/100 · ${aiTest.passes ? t('aiPass') : t('aiFail')}`), ' — ', aiTest.reason)))),
    notice());
}

async function renderPhrases() {
  const s = await api('/settings');
  const editor = (key, title, hint, placeholder) => {
    // One phrase per line, or several separated by commas/semicolons: pasting a whole list works.
    const input = h('textarea', { placeholder, rows: 2, class: 'grow', style: 'min-height:42px' });
    const save = async (list) => { await api('/settings', { method: 'PUT', body: { [key]: list } }); render(); };
    const add = () => {
      const seen = new Set(s[key].map((x) => x.toLowerCase()));
      const fresh = input.value.split(/[\n,;]+/).map((v) => v.trim().replace(/\s+/g, ' ')).filter((v) => v && !seen.has(v.toLowerCase()) && seen.add(v.toLowerCase()));
      if (fresh.length) save([...s[key], ...fresh]);
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); add(); } });
    return h('div', { class: 'card' },
      h('h2', null, `${title} (${s[key].length})`), h('div', { class: 'muted small' }, hint, ' ', t('bulkHint')),
      h('div', { class: 'row', style: 'margin-top:10px;align-items:flex-start' }, input, h('button', { class: 'btn', onclick: add }, t('add'))),
      h('div', { class: 'chips' }, s[key].map((p, i) => h('span', { class: 'chip' }, p,
        h('button', { title: t('remove'), onclick: () => save(s[key].filter((_, j) => j !== i)) }, '×')))),
      s[key].length > 1 && h('div', { class: 'row', style: 'margin-top:8px' },
        h('button', { class: 'link', onclick: () => navigator.clipboard?.writeText(s[key].join('\n')).then(() => say(t('copied'))) }, t('copyAll')),
        h('button', { class: 'link', onclick: (e) => {
          if (!e.target.dataset.armed) { e.target.dataset.armed = '1'; e.target.textContent = t('removeAll') + '?'; return; }
          save([]);
        } }, t('removeAll'))));
  };
  main.replaceChildren(
    editor('phrases', t('phrasesTitle'), t('phrasesHint'), 'need gas engineer'),
    aiCard(s),
    editor('exclusions', t('exclTitle'), t('exclHint'), 'hiring'),
    notice());
}

// ---------- public groups (read by the server, no account) ----------

let groupTest = null;
let showRemoved = false;
const mins = (sec) => (sec == null ? '—' : sec < 90 ? `${sec} s` : sec < 5400 ? `${Math.round(sec / 60)} min` : `${(sec / 3600).toFixed(1)} h`);

function healthCard(hl, latency) {
  const save = (key) => async (e) => { await api('/settings', { method: 'PUT', body: { publicGroups: { [key]: Number(e.target.value) } } }); render(); };
  const lanes = Math.max(1, hl.maxAgeMin - hl.intervalMin - 1);
  const needParallel = Math.ceil((hl.open * hl.perGroupSec) / 60 / lanes);
  const warns = [];
  if (!hl.proxies && hl.open) warns.push(t('hwNoProxies'));
  if (hl.proxyStats?.blocked) warns.push(t('hwProxiesBlocked', hl.proxyStats.loginWall));
  if (hl.budgetUsed) warns.push(t('hwBudget', hl.proxyBudgetMb));
  if (hl.worstMin > hl.maxAgeMin) warns.push(t('hwSlow', hl.worstMin, hl.maxAgeMin, Math.min(20, needParallel), Math.max(2, hl.maxAgeMin - hl.cycleMin - 1)));
  if (hl.stale_open) warns.push(t('hwStale', hl.stale_open, hl.maxAgeMin));
  if (hl.stale_closed) warns.push(t('hwStaleClosed', hl.stale_closed, hl.maxAgeMin));
  if (hl.failing) warns.push(t('hwFailing', hl.failing));
  const fb = latency.platforms;
  return h('div', { class: 'card' },
    h('h2', null, t('healthTitle'), h('span', { class: 'grade ' + (warns.length ? 'medium' : 'high'), style: 'margin-left:10px' }, warns.length ? t('hwCheck') : t('hwOk'))),
    h('div', { class: 'row small', style: 'margin-top:6px;flex-wrap:wrap;gap:6px 14px' },
      h('span', null, t('hTarget'), ' ', h('input', { type: 'number', min: 5, value: hl.maxAgeMin, style: 'width:70px', onchange: save('maxAgeMin') }), ' min'),
      h('span', null, `${t('hOpen')}: ${hl.open}`), h('span', null, `${t('hClosed')}: ${hl.closed}`), h('span', null, `${t('hProxies')}: ${hl.proxies}`),
      h('span', null, `${t('hCycle')}: ~${hl.cycleMin} min (${hl.perGroupSec} s × ${hl.open} / ${hl.parallel})`),
      h('span', null, h('b', null, `${t('hWorst')}: ${hl.worstMin} min`))),
    h('label', { class: 'small', style: 'display:flex;gap:6px;align-items:center;margin-top:6px;cursor:pointer' },
      h('input', { type: 'checkbox', checked: hl.directFallback !== false, onchange: async (e) => { await api('/settings', { method: 'PUT', body: { publicGroups: { directFallback: e.target.checked } } }); render(); } }),
      t('hDirect')),
    h('label', { class: 'small', style: 'display:flex;gap:6px;align-items:center;margin-top:4px;cursor:pointer' },
      h('input', { type: 'checkbox', checked: hl.directFirst !== false, onchange: async (e) => { await api('/settings', { method: 'PUT', body: { publicGroups: { directFirst: e.target.checked } } }); render(); } }),
      t('hDirectFirst')),
    h('div', { class: 'row small', style: 'margin-top:6px;flex-wrap:wrap;gap:6px 14px' },
      h('span', null, t('hBudget'), ' ', h('input', { type: 'number', min: 0, value: hl.proxyBudgetMb, style: 'width:80px', onchange: save('proxyBudgetMb') }), ' MB'),
      h('span', null, t('hQuietMax'), ' ×', h('input', { type: 'number', min: 1, max: 32, value: hl.quietMax, style: 'width:60px', onchange: save('quietMax') })),
      h('span', null, t('hMaxAge'), ' ', h('input', { type: 'number', min: 0, max: 720, value: hl.maxPostAgeHours, style: 'width:60px',
        onchange: async (e) => { await api('/settings', { method: 'PUT', body: { maxPostAgeHours: Number(e.target.value) } }); render(); } }), ' h'),
      h('span', null, t('hRetention'), ' ', h('input', { type: 'number', min: 0, max: 3650, value: hl.leadRetentionDays || 0, style: 'width:70px',
        onchange: async (e) => { await api('/settings', { method: 'PUT', body: { leadRetentionDays: Number(e.target.value) } }); render(); } }), ' ', t('hRetentionDays'))),
    h('div', { class: 'muted small', style: 'margin-top:4px' }, t('hRetentionHint')),
    h('div', { class: 'row small', style: 'margin-top:6px;flex-wrap:wrap;gap:6px 14px' },
      h('span', null, t('hActiveMax'), ' ', h('input', { type: 'number', min: 0, max: 5000, value: hl.activeMax || 0, style: 'width:70px', onchange: save('activeMax') })),
      h('span', null, t('hTrial'), ' ', h('input', { type: 'number', min: 0, max: 720, value: hl.trialHours || 0, style: 'width:60px', onchange: save('trialHours') }), ' h'),
      h('span', null, t('hQuietDays'), ' ', h('input', { type: 'number', min: 0, max: 365, value: hl.quietDays || 0, style: 'width:60px', onchange: save('quietDays') }), ' ', t('days'))),
    h('div', { class: 'row small', style: 'margin-top:6px;flex-wrap:wrap;gap:6px 14px' },
      ...['queueFirst', 'queueLast'].map((k) => h('label', { class: 'grow', style: 'min-width:260px' }, t('h_' + k), ' ',
        h('input', { type: 'text', value: (hl[k] || []).join(', '), placeholder: t('h_' + k + 'Ph'), style: 'width:100%',
          onchange: async (e) => { await api('/settings', { method: 'PUT', body: { publicGroups: { [k]: e.target.value.split(',').map((w) => w.trim()).filter(Boolean) } } }); render(); } })))),
    h('div', { class: 'muted small', style: 'margin-top:4px' }, t('hRotation', hl.on_trial || 0, hl.proven || 0, hl.waiting || 0, hl.removed || 0)),
    h('label', { class: 'small', style: 'display:flex;gap:6px;align-items:center;margin-top:4px;cursor:pointer' },
      h('input', { type: 'checkbox', checked: hl.budgetPacing !== false, onchange: async (e) => { await api('/settings', { method: 'PUT', body: { publicGroups: { budgetPacing: e.target.checked } } }); render(); } }),
      t('hPacing')),
    hl.budgetPlan && h('div', { class: 'muted small', style: 'margin-top:4px' }, t('hPlan', hl.budgetPlan)),
    hl.traffic && h('div', { class: 'muted small', style: 'margin-top:4px' }, t('hTraffic', hl.traffic, hl.slowed || 0)),
    hl.proxyStats && (hl.proxyStats.ok + hl.proxyStats.loginWall > 0) && h('div', { class: 'muted small', style: 'margin-top:4px' }, t('hProxyStats', hl.proxyStats.ok, hl.proxyStats.loginWall)),
    hl.lastCycle && h('div', { class: 'muted small', style: 'margin-top:4px' }, t('hLast', ago(hl.lastCycle.at), hl.lastCycle.scanned, mins(hl.lastCycle.seconds))),
    warns.map((w) => h('div', { class: 'small', style: 'margin-top:6px;color:var(--err)' }, '⚠ ' + w)),
    h('div', { style: 'margin-top:12px' }, h('b', { class: 'small' }, t('latTitle', latency.days))),
    fb.length
      ? h('table', { style: 'margin-top:6px' },
          h('tr', null, ['latSource', 'latLeads', 'latFound', 'latAlert', 'latMax'].map((k) => h('th', null, t(k)))),
          fb.map((r) => h('tr', null, h('td', null, r.platform), h('td', null, `${r.leads} (${r.alerted} ${t('latAlerted')})`),
            h('td', null, `${mins(r.foundP50)} / ${mins(r.foundP90)}`), h('td', null, `${mins(r.alertP50)} / ${mins(r.alertP90)}`),
            h('td', { style: r.alertMax > hl.maxAgeMin * 60 ? 'color:var(--err)' : '' }, mins(r.alertMax)))))
      : h('div', { class: 'muted small' }, t('latNone')),
    h('div', { class: 'muted small', style: 'margin-top:6px' }, t('latHint')));
}

/** "on trial, N h left" or "brings leads" for a watched group (null when trials are off). */
function trialNote(g, hl) {
  if (!hl.trialHours) return null;
  if (g.last_lead_at && g.trial_at && g.last_lead_at >= g.trial_at) return t('gProven', ago(g.last_lead_at));
  if (!g.trial_at) return t('gTrialWait');
  const left = Math.max(0, Math.ceil((new Date(g.trial_at).getTime() + hl.trialHours * 3_600_000 - Date.now()) / 3_600_000));
  return t('gTrial', left);
}

async function renderPublicGroups() {
  const [groups, s, accounts, health, latency] = await Promise.all([api('/public-groups'), api('/settings'), api('/accounts'), api('/public-groups/health'), api('/stats/latency?days=7')]);
  const reader = (g) => h('select', { style: 'width:auto;max-width:220px', onchange: async (e) => {
      await api('/public-groups/' + g.id, { method: 'PATCH', body: { account: e.target.value === 'auto' ? 'auto' : Number(e.target.value) } }); render();
    } },
    h('option', { value: 'auto', selected: g.assign !== 'manual' || !g.account_id },
      g.account_id && g.assign !== 'manual' ? `${t('auto')}: ${g.account_label}` : t(g.last_status === 'needs-account' ? 'auto' : 'noAccountAuto')),
    accounts.map((a) => h('option', { value: a.id, selected: g.assign === 'manual' && g.account_id === a.id }, a.label)));
  const links = h('textarea', { placeholder: 'https://www.facebook.com/groups/…', style: 'min-height:90px' });
  const testLink = h('input', { type: 'text', placeholder: 'https://www.facebook.com/groups/…', class: 'grow' });
  const saveCfg = (key) => async (e) => {
    await api('/settings', { method: 'PUT', body: { publicGroups: { [key]: Number(e.target.value) } } });
    say(t('saved'));
  };
  const runTest = async (e) => {
    if (!testLink.value.trim()) return;
    e.target.disabled = true;
    try { groupTest = await api('/public-groups/test', { method: 'POST', body: { link: testLink.value.trim() } }); }
    catch (err) { groupTest = { status: 'error', error: err.message, posts: [] }; }
    render();
  };
  const badge = (st) => h('span', { class: 'grade ' + (st === 'ok' || st === 'private' ? 'high' : st ? 'medium' : 'low'), style: 'margin-left:0;white-space:nowrap' }, t('gs_' + (st || 'waiting')));
  const statusOf = (st) => (st === 'login-wall' && health.proxies ? 'login-wall-proxy' : st);
  const removedCount = groups.filter((g) => g.removed_at).length;
  const rank = (g) => (g.enabled ? 0 : g.removed_at ? 2 : 1);
  const visible = groups.filter((g) => showRemoved || !g.removed_at).sort((a, b) => rank(a) - rank(b));
  const rows = visible.map((g) => h('tr', null,
    h('td', null, h('a', { href: `https://www.facebook.com/groups/${encodeURIComponent(g.external_id)}/`, target: '_blank', rel: 'noopener noreferrer' }, g.name || g.external_id)),
    h('td', null, g.enabled ? badge(statusOf(g.last_status)) : h('span', { class: 'muted' }, g.removed_reason ? t('rm_' + g.removed_reason, health.trialHours, health.quietDays) : t('gQueued')),
      g.enabled && trialNote(g, health) && h('div', { class: 'small muted' }, trialNote(g, health))),
    h('td', null, reader(g)),
    h('td', { class: 'small muted' }, `${ago(g.last_try_at)}${g.last_status === 'ok' ? ` · ${g.last_post_count ?? 0} ${t('posts')}` : ''}${g.enabled && g.quiet_reads > 0 ? ` · ${t('gSlowed', Math.min(2 ** g.quiet_reads, health.quietMax))}` : ''}`,
      g.last_error && h('div', { style: 'color:var(--err)' }, errText(g.last_error))),
    h('td', null,
      h('button', { class: 'link', onclick: async () => { await api('/public-groups/' + g.id, { method: 'PATCH', body: { enabled: !g.enabled } }); render(); } }, g.enabled ? t('pause') : g.removed_at ? t('restore') : t('resume')),
      ' · ',
      h('button', { class: 'link', onclick: async () => { await api('/targets/' + g.id, { method: 'DELETE' }); render(); } }, t('remove')))));
  main.replaceChildren(
    healthCard(health, latency),
    h('div', { class: 'card' },
      h('h2', null, t('publicGroups')), h('div', { class: 'muted small' }, t('publicHint')),
      h('div', { class: 'field' }, links),
      h('div', { class: 'row', style: 'margin-top:8px' },
        h('button', { class: 'primary', onclick: async () => {
          const r = await api('/public-groups', { method: 'POST', body: { links: links.value.split('\n') } });
          say(r.error ? errText(r.error) : `${t('added')}: ${r.added}`, !!r.error);
        } }, t('addGroups')),
        h('label', { class: 'btn', style: 'cursor:pointer' }, t('importCsv'),
          h('input', { type: 'file', accept: '.csv,.tsv,.txt,text/csv,text/plain', style: 'display:none', onchange: async (e) => {
            const file = e.target.files[0];
            if (!file) return;
            const list = groupsFromCsv(await file.text());
            if (!list.length) return say(t('csvNone'), true);
            const r = await api('/public-groups', { method: 'POST', body: { groups: list } });
            say(r.error ? errText(r.error) : t('csvDone', list.length, r.added), !!r.error);
          } })),
        h('span', { class: 'grow' }),
        h('b', { class: 'small' }, t('every')),
        h('input', { type: 'number', min: 2, value: s.publicGroups.intervalMin, style: 'width:80px', onchange: saveCfg('intervalMin') }),
        h('span', { class: 'small' }, t('minutes')),
        h('b', { class: 'small' }, t('parallel')),
        h('input', { type: 'number', min: 1, max: 20, value: s.publicGroups.parallel, style: 'width:70px', onchange: saveCfg('parallel') })),
      notice()),
    h('div', { class: 'card' },
      h('h2', null, t('testGroup')), h('div', { class: 'muted small' }, t('testGroupHint')),
      h('div', { class: 'row', style: 'margin-top:8px' }, testLink, h('button', { class: 'btn', onclick: runTest }, t('check'))),
      groupTest && h('div', { class: 'small', style: 'margin-top:10px' },
        h('div', null, badge(groupTest.status), ' ', h('b', null, groupTest.name || ''), groupTest.via ? h('span', { class: 'muted' }, ` · ${groupTest.via}`) : null,
          groupTest.error ? h('span', { style: 'color:var(--err)' }, ` · ${groupTest.error}`) : null),
        ...(groupTest.posts || []).map((p) => h('div', { style: 'margin-top:8px' },
          h('b', null, p.author || '?'), ': ', p.text, ' ', h('a', { href: p.url, target: '_blank', rel: 'noopener noreferrer' }, '↗'))))),
    h('div', { class: 'card' },
      h('div', { class: 'row small muted', style: 'margin-bottom:8px' },
        t('groupsShown', visible.length, groups.length - removedCount),
        removedCount ? h('button', { class: 'link', onclick: () => { showRemoved = !showRemoved; render(); } }, t(showRemoved ? 'hideRemoved' : 'showRemoved', removedCount)) : null),
      visible.length
      ? h('table', null, h('tr', null, ['groups', 'status', 'readBy', 'lastScan', ''].map((k) => h('th', null, k && t(k)))), rows)
      : h('div', { class: 'muted' }, t('noPublicGroups'))));
}

// ---------- sources (Reddit API, Hacker News, Mastodon, Bluesky, RSS) ----------

let feedEdit = null; // null | 'new' | source id
let feedType = 'reddit';
let feedTest = null; // { id, result }

function feedForm(src, types) {
  const type = src ? src.type : feedType;
  const def = types.find((x) => x.type === type);
  const inputs = {};
  const name = h('input', { type: 'text', value: src?.name || '', placeholder: def.label, class: 'grow' });
  const fields = def.fields.map((f) => {
    const multi = ['queries', 'subreddits', 'hashtags', 'urls', 'channels', 'forums', 'communities', 'tags'].includes(f.key);
    const el = f.secret
      ? h('input', { type: 'password', placeholder: src?.secretsSet?.includes(f.key) ? '•••••••• ' + t('keepSecret') : '' })
      : multi ? h('textarea', { style: 'min-height:56px', placeholder: t('sp_' + f.key) }, src?.config?.[f.key] || '')
      : h('input', { type: 'text', value: src?.config?.[f.key] || '', placeholder: t('sp_' + f.key) });
    inputs[f.key] = el;
    return h('div', { class: 'field' }, h('label', null, t('sf_' + f.key) + (f.required ? '' : ' ' + t('optional'))), el);
  });
  const interval = h('input', { type: 'number', min: 2, value: src?.intervalMin ?? 15, style: 'width:80px' });
  const proxy = h('input', { type: 'checkbox', checked: !!src?.useProxy });
  const save = async () => {
    const config = Object.fromEntries(Object.entries(inputs).map(([k, el]) => [k, el.value.trim()]));
    const body = { name: name.value.trim(), config, intervalMin: Number(interval.value), useProxy: proxy.checked };
    try {
      if (src) await api('/sources/' + src.id, { method: 'PATCH', body });
      else await api('/sources', { method: 'POST', body: { type, ...body } });
      feedEdit = null; say(t('saved'));
    } catch (e) { say(e.message, true); }
  };
  return h('div', null,
    !src && h('div', { class: 'field' }, h('label', null, t('chType')),
      h('select', { style: 'width:auto', onchange: (e) => { feedType = e.target.value; render(); } },
        types.map((x) => h('option', { value: x.type, selected: x.type === type }, x.label)))),
    h('div', { class: 'muted small', style: 'margin-top:6px' }, t('sh_' + type)),
    h('div', { class: 'field' }, h('label', null, t('chName')), name),
    ...fields,
    h('div', { class: 'row', style: 'margin-top:10px' },
      h('b', { class: 'small' }, t('every')), interval, h('span', { class: 'small' }, t('minutes')),
      def.proxy && h('label', { class: 'small row', style: 'gap:6px;cursor:pointer' }, proxy, t('viaProxy')),
      h('span', { class: 'grow' }),
      h('button', { class: 'btn', onclick: () => { feedEdit = null; render(); } }, t('cancel')),
      h('button', { class: 'primary', onclick: save }, t('save'))));
}

async function renderFeeds() {
  const [sources, types] = await Promise.all([api('/sources'), api('/source-types')]);
  const label = (type) => types.find((x) => x.type === type)?.label || type;
  const cards = sources.map((src) => {
    if (feedEdit === src.id) return h('div', { class: 'card' }, h('h2', null, src.name), feedForm(src, types), notice());
    const patch = async (body) => { await api('/sources/' + src.id, { method: 'PATCH', body }); render(); };
    const test = feedTest?.id === src.id ? feedTest.result : null;
    const summary = Object.entries(src.config).filter(([, v]) => v).map(([k, v]) => `${t('sf_' + k)}: ${String(v).replace(/\n/g, ', ')}`).join(' · ');
    return h('div', { class: 'card' },
      h('div', { class: 'row' },
        h('h2', { style: 'margin:0' }, src.name), h('span', { class: 'muted small' }, label(src.type)),
        h('span', { class: 'grade ' + (!src.enabled ? 'low' : src.lastStatus === 'error' ? 'medium' : 'high'), style: 'margin-left:0' },
          !src.enabled ? t('off') : src.lastStatus === 'error' ? t('failing') : src.lastStatus ? t('on') : t('gs_waiting')),
        h('span', { class: 'grow' })),
      h('div', { class: 'small', style: 'margin-top:8px' }, summary),
      h('div', { class: 'small muted', style: 'margin-top:4px' },
        `${t('every')} ${src.intervalMin} ${t('minutes')}${src.useProxy ? ' · ' + t('viaProxy') : ''} · ${t('lastScan')}: ${ago(src.lastRunAt)}`,
        src.lastStatus === 'ok' ? ` · ${src.lastCount ?? 0} ${t('posts')}` : '',
        src.lastError && h('div', { style: 'color:var(--err)' }, errText(src.lastError))),
      h('div', { class: 'row', style: 'margin-top:10px' },
        h('button', { class: 'btn', onclick: async (e) => {
          e.target.disabled = true; e.target.textContent = t('checking');
          try { feedTest = { id: src.id, result: await api(`/sources/${src.id}/test`, { method: 'POST' }) }; }
          catch (err) { feedTest = { id: src.id, result: { error: err.message } }; }
          render();
        } }, t('check')),
        h('button', { class: 'btn', onclick: async (e) => {
          e.target.disabled = true;
          const r = await api(`/sources/${src.id}/run`, { method: 'POST' }).catch((err) => ({ error: err.message }));
          say(r.ok ? `${r.posts} ${t('posts')} · ${r.matched} ${t('leads')}` : errText(r.error), !r.ok);
        } }, t('runNow')),
        h('button', { class: 'btn', onclick: () => { feedEdit = src.id; flash.msg = ''; render(); } }, t('edit')),
        h('button', { class: 'btn', onclick: () => patch({ enabled: !src.enabled }) }, src.enabled ? t('pause') : t('resume')),
        h('button', { class: 'btn', onclick: async (e) => {
          if (!e.target.dataset.armed) { e.target.dataset.armed = '1'; e.target.textContent = t('remove') + '?'; return; }
          await api('/sources/' + src.id, { method: 'DELETE' }); render();
        } }, t('remove'))),
      test && h('div', { class: 'small', style: 'margin-top:10px' },
        test.error ? h('span', { style: 'color:var(--err)' }, test.error)
          : [h('b', null, `${test.count} ${t('posts')}`), ...test.posts.map((p) => h('div', { style: 'margin-top:6px' },
              h('b', null, p.author || '?'), ` · ${p.where} · `, p.text, ' ', h('a', { href: p.url, target: '_blank', rel: 'noopener noreferrer' }, '↗')))]));
  });
  main.replaceChildren(
    h('div', { class: 'card' },
      h('h2', null, t('feeds')), h('div', { class: 'muted small' }, t('feedsHint')),
      feedEdit === 'new' ? feedForm(null, types)
        : h('div', { class: 'row', style: 'margin-top:10px' }, h('button', { class: 'primary', onclick: () => { feedEdit = 'new'; flash.msg = ''; render(); } }, t('addSource'))),
      typeof feedEdit !== 'number' && notice()),
    ...(cards.length ? cards : [h('div', { class: 'empty' }, t('noSources'))]));
}

// ---------- accounts (server-side collection) ----------

async function renderAccounts() {
  const [accounts, proxies] = await Promise.all([api('/accounts'), api('/proxies')]);
  const proxyName = (id) => { const p = proxies.find((x) => x.id === id); return p ? (p.label || `${p.host}:${p.port}`) + (p.country ? ` [${p.country}]` : '') : ''; };

  const label = h('input', { type: 'text', placeholder: t('accountLabel'), class: 'grow' });
  const country = h('input', { type: 'text', placeholder: t('country'), maxlength: 2, style: 'width:140px' });
  const create = async () => {
    if (!label.value.trim()) return;
    await api('/accounts', { method: 'POST', body: { platform: 'facebook', label: label.value.trim(), country: country.value.trim() || null } });
    render();
  };

  const cards = await Promise.all(accounts.map(async (a) => {
    const targets = await api(`/accounts/${a.id}/targets`);
    const links = h('textarea', { placeholder: t('groupLinks') });
    const patch = async (body) => { await api('/accounts/' + a.id, { method: 'PATCH', body }); render(); };
    return h('div', { class: 'card' },
      h('div', { class: 'row' },
        h('h2', { style: 'margin:0' }, a.label),
        h('span', { class: 'grade ' + (a.status === 'ok' && a.hasSession ? 'high' : 'medium'), style: 'margin-left:0' }, t(a.hasSession ? 'as_' + a.status : 'as_nosession')),
        h('span', { class: 'muted small grow' }, a.country || '')),
      h('div', { class: 'small', style: 'margin-top:8px' },
        h('b', null, t('session') + ': '), a.hasSession ? `${t('sessionFrom')} ${ago(a.sessionUpdatedAt)}` : t('noSession')),
      h('div', { class: 'row small', style: 'margin-top:6px' },
        h('b', null, t('proxyMode') + ':'),
        h('select', { style: 'width:auto', onchange: (e) => patch({ proxyMode: e.target.value }) },
          ['sticky', 'rotate', 'none'].map((m) => h('option', { value: m, selected: a.proxyMode === m }, t('pm_' + m)))),
        a.proxyId && h('span', { class: 'muted' }, '→ ' + proxyName(a.proxyId)),
        h('b', null, t('every')),
        h('input', { type: 'number', min: 5, value: a.intervalMin, style: 'width:80px', onchange: (e) => patch({ intervalMin: Number(e.target.value) }) }),
        h('span', null, t('minutes'))),
      h('div', { class: 'small muted', style: 'margin-top:6px' }, `${t('lastScan')}: ${ago(a.lastRunAt)}`,
        a.lastError && h('span', { style: 'color:var(--err)' }, ` · ${t('lastError')}: ${errText(a.lastError)}`)),
      h('div', { class: 'field' }, links,
        h('div', { class: 'row', style: 'margin-top:8px' },
          h('button', { class: 'btn', onclick: async () => {
            await api(`/accounts/${a.id}/targets`, { method: 'POST', body: { links: links.value.split('\n') } }); render();
          } }, t('addGroups')))),
      h('div', { class: 'chips' }, targets.map((g) => h('span', { class: 'chip' },
        h('a', { href: `https://www.facebook.com/groups/${encodeURIComponent(g.external_id)}/`, target: '_blank', rel: 'noopener noreferrer', style: 'color:inherit;text-decoration:none' }, g.name || g.external_id),
        h('button', { title: t('remove'), onclick: async () => { await api('/targets/' + g.id, { method: 'DELETE' }); render(); } }, '×')))),
      h('div', { class: 'row', style: 'margin-top:12px' },
        a.status === 'ok'
          ? h('button', { class: 'btn', onclick: () => patch({ status: 'paused' }) }, t('pause'))
          : h('button', { class: 'btn', onclick: () => patch({ status: 'ok' }) }, t('resume')),
        h('button', { class: 'btn', onclick: async (e) => {
          if (!e.target.dataset.armed) { e.target.dataset.armed = '1'; e.target.textContent = t('deleteAccount') + '?'; return; }
          await api('/accounts/' + a.id, { method: 'DELETE' }); render();
        } }, t('deleteAccount'))));
  }));

  main.replaceChildren(
    h('div', { class: 'card' }, h('h2', null, t('newAccount')), h('div', { class: 'muted small' }, t('accountsHint')),
      h('div', { class: 'row', style: 'margin-top:10px' }, label, country, h('button', { class: 'primary', onclick: create }, t('create')))),
    ...(cards.length ? cards : [h('div', { class: 'empty' }, t('noAccounts'))]));
}

// ---------- alerts (notification channels) ----------

const CHANNEL_FIELDS = {
  telegram: [['token', 'password', '123456:ABC…'], ['chatId', 'text', '123456789 / -1001234567890']],
  discord: [['url', 'password', 'https://discord.com/api/webhooks/…']],
  slack: [['url', 'password', 'https://hooks.slack.com/services/…']],
  ntfy: [['url', 'text', 'https://ntfy.sh/your-long-random-topic'], ['token', 'password', 'tk_… (optional)']],
  webhook: [['url', 'password', 'https://hook.eu1.make.com/…'], ['headerName', 'text', 'X-Api-Key (optional)'], ['headerValue', 'password', '']],
  openbot: [['url', 'text', 'https://hooks.openbot.run/…'], ['secret', 'password', 'whsec_…'], ['batch', 'checkbox', '']],
  email: [['host', 'text', 'smtp.gmail.com'], ['port', 'number', '587'], ['secure', 'checkbox', ''], ['user', 'text', ''], ['pass', 'password', ''], ['from', 'text', 'leads@example.com'], ['to', 'text', 'me@example.com']],
};
let channelEdit = null; // null | 'new' | channel id
let newType = 'telegram';
let tgChats = null;

function channelForm(ch, phrases) {
  const type = ch ? ch.type : newType;
  const inputs = {};
  const name = h('input', { type: 'text', value: ch?.name || '', placeholder: t('ch_' + type), class: 'grow' });
  const fields = CHANNEL_FIELDS[type].map(([key, kind, ph]) => {
    const isSecret = kind === 'password';
    const el = kind === 'checkbox'
      ? h('input', { type: 'checkbox', checked: !!ch?.config?.[key] })
      : h('input', { type: kind, value: isSecret ? '' : ch?.config?.[key] ?? '', placeholder: isSecret && ch?.secretsSet?.includes(key) ? '•••••••• ' + t('keepSecret') : ph });
    inputs[key] = el;
    return h('div', { class: 'field' }, h('label', null, t('cf_' + key)), el);
  });
  const chosen = new Set(ch?.phrases || []);
  const phraseBoxes = phrases.map((p) => {
    const box = h('input', { type: 'checkbox', checked: chosen.has(p), onchange: (e) => (e.target.checked ? chosen.add(p) : chosen.delete(p)) });
    return h('label', { class: 'chip', style: 'cursor:pointer' }, box, ' ', p);
  });
  const grade = h('select', { style: 'width:auto' }, ['low', 'medium', 'high'].map((g) => h('option', { value: g, selected: (ch?.minGrade || 'low') === g }, t('min_' + g))));
  const detect = type === 'telegram' && h('button', { class: 'btn', onclick: async () => {
    try {
      tgChats = (await api('/telegram/detect', { method: 'POST', body: inputs.token.value.trim() ? { token: inputs.token.value.trim() } : { channelId: ch?.id } })).chats;
      if (!tgChats.length) return say(t('noChats'), true);
      say('');
    } catch (e) { say('Telegram: ' + e.message, true); }
  } }, t('detect'));
  const save = async () => {
    const config = {};
    for (const [k, el] of Object.entries(inputs)) config[k] = el.type === 'checkbox' ? el.checked : el.value.trim();
    const body = { name: name.value.trim(), config, phrases: phrases.filter((p) => chosen.has(p)), minGrade: grade.value };
    try {
      if (ch) await api('/channels/' + ch.id, { method: 'PATCH', body });
      else await api('/channels', { method: 'POST', body: { type, ...body } });
      channelEdit = null; tgChats = null; say(t('saved'));
    } catch (e) { say(e.message, true); }
  };
  return h('div', null,
    !ch && h('div', { class: 'field' }, h('label', null, t('chType')),
      h('select', { style: 'width:auto', onchange: (e) => { newType = e.target.value; tgChats = null; render(); } },
        Object.keys(CHANNEL_FIELDS).map((k) => h('option', { value: k, selected: k === type }, t('ch_' + k))))),
    h('div', { class: 'field' }, h('label', null, t('chName')), name),
    ...fields,
    detect && h('div', { class: 'row', style: 'margin-top:6px' }, detect, h('span', { class: 'muted small' }, t('tgHint'))),
    type === 'openbot' && h('div', { class: 'muted small', style: 'margin-top:6px;white-space:pre-line' }, t('obHint')),
    type === 'ntfy' && h('div', { class: 'muted small', style: 'margin-top:6px' }, t('ntfyHint')),
    tgChats?.length > 0 && h('div', { class: 'chips' }, tgChats.map((c) =>
      h('button', { class: 'btn', onclick: () => { inputs.chatId.value = c.id; } }, `${c.type === 'private' ? t('private') : t('group')}: ${c.name || c.id}`))),
    h('div', { class: 'field' }, h('label', null, t('chPhrases')), h('div', { class: 'muted small' }, t('chPhrasesHint')),
      phrases.length ? h('div', { class: 'chips' }, phraseBoxes) : h('div', { class: 'muted small' }, t('noPhrasesYet'))),
    h('div', { class: 'row', style: 'margin-top:10px' }, h('b', { class: 'small' }, t('minGrade')), grade, h('span', { class: 'grow' }),
      h('button', { class: 'btn', onclick: () => { channelEdit = null; tgChats = null; render(); } }, t('cancel')),
      h('button', { class: 'primary', onclick: save }, t('save'))));
}

async function renderAlerts() {
  const [channels, s] = await Promise.all([api('/channels'), api('/settings')]);
  const cards = channels.map((c) => {
    if (channelEdit === c.id) return h('div', { class: 'card' }, h('h2', null, c.name), channelForm(c, s.phrases), notice());
    const patch = async (body) => { await api('/channels/' + c.id, { method: 'PATCH', body }); render(); };
    return h('div', { class: 'card' },
      h('div', { class: 'row' },
        h('h2', { style: 'margin:0' }, c.name),
        h('span', { class: 'muted small' }, t('ch_' + c.type)),
        h('span', { class: 'grade ' + (!c.enabled ? 'low' : c.lastError ? 'medium' : 'high'), style: 'margin-left:0' }, !c.enabled ? t('off') : c.lastError ? t('failing') : t('on')),
        h('span', { class: 'grow' })),
      h('div', { class: 'small', style: 'margin-top:8px' },
        h('b', null, t('chPhrases') + ': '), c.phrases.length ? c.phrases.join(', ') : t('allPhrases'),
        ' · ', h('b', null, t('minGrade') + ': '), t('min_' + c.minGrade)),
      h('div', { class: 'small muted', style: 'margin-top:4px' }, `${t('lastSent')}: ${ago(c.lastSentAt)}`,
        c.queued ? ` · ${t('chQueued', c.queued)}` : '', c.dropped ? h('span', { style: 'color:var(--err)' }, ` · ${t('chDropped', c.dropped)}`) : '',
        c.lastError && h('div', { style: 'color:var(--err)' }, errText(c.lastError))),
      h('div', { class: 'row', style: 'margin-top:10px' },
        h('button', { class: 'btn', onclick: async () => {
          try { await api(`/channels/${c.id}/test`, { method: 'POST' }); say(t('testSent')); } catch (e) { say(e.message, true); }
        } }, t('sendTest')),
        h('button', { class: 'btn', onclick: () => { channelEdit = c.id; tgChats = null; flash.msg = ''; render(); } }, t('edit')),
        h('button', { class: 'btn', onclick: () => patch({ enabled: !c.enabled }) }, c.enabled ? t('pause') : t('resume')),
        h('button', { class: 'btn', onclick: async (e) => {
          if (!e.target.dataset.armed) { e.target.dataset.armed = '1'; e.target.textContent = t('remove') + '?'; return; }
          await api('/channels/' + c.id, { method: 'DELETE' }); render();
        } }, t('remove'))));
  });
  main.replaceChildren(
    h('div', { class: 'card' },
      h('h2', null, t('alerts')), h('div', { class: 'muted small' }, t('alertsHint')),
      channelEdit === 'new'
        ? channelForm(null, s.phrases)
        : h('div', { class: 'row', style: 'margin-top:10px' }, h('button', { class: 'primary', onclick: () => { channelEdit = 'new'; flash.msg = ''; render(); } }, t('addChannel'))),
      typeof channelEdit !== 'number' && notice()),
    ...(cards.length ? cards : [h('div', { class: 'empty' }, t('noChannels'))]));
}

// ---------- proxies ----------

let proxyResult = null;
async function renderProxies() {
  const proxies = await api('/proxies');
  const lines = h('textarea', { placeholder: 'socks5://user:pass@1.2.3.4:1080\nproxy.example.com:8000:user:pass', style: 'min-height:90px' });
  const country = h('input', { type: 'text', placeholder: t('country'), style: 'width:140px', maxlength: 2 });
  const label = h('input', { type: 'text', placeholder: t('label'), style: 'width:180px' });
  const add = async () => {
    const list = lines.value.split('\n').map((l) => l.trim()).filter(Boolean);
    if (!list.length) return;
    const res = await fetch('/api/proxies', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ proxies: list, country: country.value.trim() || null, label: label.value.trim() || null }) }).then((r) => r.json());
    proxyResult = res;
    render();
  };
  const check = async (e, path) => {
    e.target.disabled = true; e.target.textContent = t('checking');
    try { await api(path, { method: 'POST' }); } catch (err) { say(err.message, true); }
    render();
  };
  const rows = proxies.map((p) => h('tr', null,
    h('td', null, p.label || ''), h('td', null, `${p.scheme}://${p.host}:${p.port}`), h('td', null, p.username || ''),
    h('td', null, p.country || ''),
    h('td', null,
      p.healthy
        ? h('span', { class: 'grade high', style: 'margin-left:0' }, p.latencyMs != null ? `${t('healthy')} · ${p.latencyMs} ms` : t('healthy'))
        : h('span', null, h('span', { class: 'grade medium', style: 'margin-left:0' }, t('down')), ' ',
            h('button', { class: 'link', onclick: async () => { await api('/proxies/' + p.id, { method: 'PATCH', body: { healthy: true } }); render(); } }, t('markHealthy'))),
      (p.lastError || p.checkedAt) && h('div', { class: 'small muted' }, p.checkedAt ? `${t('checked')} ${ago(p.checkedAt)}` : '',
        p.lastError && h('span', { style: 'color:var(--err)' }, ` · ${errText(p.lastError)}`))),
    h('td', null,
      h('button', { class: 'link', onclick: (e) => check(e, `/proxies/${p.id}/check`) }, t('check')), ' · ',
      h('button', { class: 'link', onclick: async () => { await api('/proxies/' + p.id, { method: 'DELETE' }); render(); } }, t('remove')))));
  main.replaceChildren(
    h('div', { class: 'card' },
      h('h2', null, t('proxies')), h('div', { class: 'muted small' }, t('proxiesHint')),
      h('div', { class: 'field' }, lines, h('div', { class: 'muted small' }, t('proxiesFormats'))),
      h('div', { class: 'row', style: 'margin-top:8px' }, country, label, h('button', { class: 'primary', onclick: add }, t('addProxies'))),
      proxyResult && h('div', { class: 'small', style: 'margin-top:8px' },
        `${t('added')}: ${proxyResult.added?.length ?? 0}`,
        ...(proxyResult.errors || []).map((e) => h('div', { style: 'color:var(--err)' }, `${e.input} — ${e.error}`)))),
    h('div', { class: 'card' }, proxies.length
      ? h('div', null,
          h('div', { class: 'row' }, h('span', { class: 'muted small grow' }, t('proxyCheckHint')),
            h('button', { class: 'btn', onclick: (e) => check(e, '/proxies/check') }, t('checkAll'))),
          h('table', null, h('tr', null, ['label', 'address', 'user', 'countryCol', 'status', ''].map((k) => h('th', null, k && t(k)))), rows))
      : h('div', { class: 'muted' }, t('noProxies'))),
    notice());
}

// ---------- collectors & groups ----------

async function renderSources() {
  const [collectors, targets] = await Promise.all([api('/collectors'), api('/targets')]);
  main.replaceChildren(
    h('div', { class: 'card' }, h('h2', null, t('collectors')),
      collectors.length
        ? h('table', null, collectors.map((c) => h('tr', null,
            h('td', null, h('b', null, c.name)), h('td', null, c.kind + (c.version ? ' ' + c.version : '')),
            h('td', null, `${t('lastSeen')}: ${ago(c.last_seen)}`), h('td', null, `${c.posts_total} ${t('posts')} · ${c.leads_total} ${t('leads')}`))))
        : h('div', { class: 'muted' }, t('noCollectors'))),
    h('div', { class: 'card' }, h('h2', null, `${t('groups')} (${targets.length})`),
      targets.length
        ? h('table', null, targets.map((g) => h('tr', null,
            h('td', null, g.platform), h('td', null, g.name || g.external_id),
            h('td', null, `${t('lastScan')}: ${ago(g.last_scan_at)}`), h('td', null, `${g.last_post_count ?? 0} ${t('postsSeen')}`))))
        : h('div', { class: 'muted' }, t('noGroups'))));
}

// ---------- footer: version, licence and where the source code is (on every view, the sign-in page too) ----------

let about = null; // { version, source } from /api/health, which needs no token
function renderFooter() {
  $('#footer').replaceChildren(
    `Leadhowl${about?.version ? ' v' + about.version : ''} · AGPL-3.0-only · ${t('noWarranty')}`,
    about?.source ? ' · ' : null,
    about?.source ? h('a', { href: about.source, target: '_blank', rel: 'noopener noreferrer' }, t('sourceCode')) : null);
}
fetch('/api/health').then((r) => r.json()).then((j) => { about = j; renderFooter(); }).catch(() => { /* the footer stays without the version and the link */ });

// ---------- shell ----------

const RENDER = { feeds: renderFeeds, inbox: renderInbox, phrases: renderPhrases, publicGroups: renderPublicGroups, accounts: renderAccounts, alerts: renderAlerts, proxies: renderProxies, sources: renderSources };

async function render() {
  document.documentElement.lang = lang;
  renderFooter();
  if (!token) return renderLogin();
  $('#nav').replaceChildren(...VIEWS.map((v) => h('button', { class: v === view ? 'on' : '',
    onclick: () => { view = v; location.hash = v; flash.msg = ''; render(); } }, t(v))));
  $('#headerRight').replaceChildren(
    h('select', { onchange: (e) => { setLang(e.target.value); render(); }, style: 'width:auto' },
      LANGS.map((l) => h('option', { value: l, selected: l === lang }, l.toUpperCase()))),
    h('button', { class: 'btn', onclick: () => { token = null; store.set('lh.token', null); render(); } }, t('signOut')));
  try {
    await RENDER[view]();
  } catch (e) {
    if (token) main.replaceChildren(h('div', { class: 'empty', style: 'color:var(--err)' }, e.message || t('offline')));
  }
}

render();
