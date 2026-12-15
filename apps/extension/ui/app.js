import { getConfig, setConfig, getLeads, patchLead, clearLeads, getKey, DEFAULTS } from '../lib/store.js';
import { norm, tokens, GRADE_RANK } from '../lib/match.js';
import { telegramCall } from '../lib/telegram.js';
import { testServer, normalizeUrl, listAccounts, sendFacebookSession, isLocalHost } from '../lib/server.js';
import { t, tErr, setLang, langOf, LANGS } from '../lib/i18n.js';

// ---------- DOM helpers (no innerHTML: post text is untrusted) ----------

function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, '');
    else if (k === 'href' && !/^(https?:|blob:|mailto:|#|\/)/i.test(String(v))) continue; // scraped links: never javascript: or data:
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid);
  return el;
}
const $ = (s) => document.querySelector(s);
const main = $('#main');

const SOURCE_URL = 'https://github.com/adrian-wulf/leadhowl'; // a modified copy should point this at its own source
const SRC = { facebook: 'Facebook' };
const STATUSES = ['new', 'saved', 'contacted', 'hidden', 'all'];

function ago(ts) {
  if (!ts) return '';
  const m = Math.round((Date.now() - ts) / 60000);
  if (m < 1) return t('justNow');
  if (m < 60) return t('minAgo', m);
  if (m < 60 * 24) return t('hAgo', Math.round(m / 60));
  return t('dAgo', Math.round(m / 1440));
}

function highlighted(text, phrase) {
  const words = tokens(phrase);
  const frag = document.createDocumentFragment();
  for (const part of text.split(/([\p{L}\p{N}]+)/u)) {
    const n = norm(part);
    const hit = n && words.some((w) => (w.length < 4 ? n === w : n.startsWith(w)));
    frag.append(hit ? h('mark', null, part) : part);
  }
  return frag;
}

// ---------- state ----------

let cfg = DEFAULTS;
let leads = [];
let view = 'inbox';
const filter = { status: 'new', source: '', grade: '', q: '' };
const expanded = new Set();

async function saveCfg() {
  await setConfig(cfg);
}

// ---------- inbox ----------

function renderInbox() {
  const counts = { new: 0, saved: 0, contacted: 0, hidden: 0, all: leads.length };
  leads.forEach((l) => counts[l.status]++);
  $('#newBadge').textContent = counts.new || '';

  const q = norm(filter.q);
  const list = leads
    .filter((l) => filter.status === 'all' || l.status === filter.status)
    .filter((l) => !filter.source || l.source === filter.source)
    .filter((l) => !filter.grade || GRADE_RANK[l.intent.grade] >= GRADE_RANK[filter.grade])
    .filter((l) => !q || norm(l.text + ' ' + l.where + ' ' + l.note).includes(q))
    .sort((a, b) => GRADE_RANK[b.intent.grade] - GRADE_RANK[a.intent.grade] || (b.ts || b.foundAt) - (a.ts || a.foundAt));

  const bar = h('div', { class: 'filters' },
    h('div', { class: 'tabs' }, STATUSES.map((k) =>
      h('button', { class: filter.status === k ? 'on' : '', onclick: () => { filter.status = k; render(); } }, `${t('st_' + k)} ${counts[k] || ''}`))),
    h('select', { onchange: (e) => { filter.grade = e.target.value; render(); } },
      h('option', { value: '' }, t('anyIntent')),
      h('option', { value: 'medium', selected: filter.grade === 'medium' }, t('mediumUp')),
      h('option', { value: 'high', selected: filter.grade === 'high' }, t('highOnly'))),
    h('input', { type: 'text', placeholder: t('searchInbox'), value: filter.q, style: 'width:200px',
      onchange: (e) => { filter.q = e.target.value; render(); } }));

  const cards = list.slice(0, 300).map((l) => {
    const long = l.text.length > 600 && !expanded.has(l.id);
    const text = long ? l.text.slice(0, 600) + '…' : l.text;
    const set = (status) => async () => { l.status = status; await patchLead(l.id, { status }); render(); };
    return h('div', { class: 'card lead' },
      h('div', { class: 'meta' },
        h('span', { class: 'src' }, SRC[l.source] || l.source),
        h('span', null, l.where), l.author && h('span', null, '· ' + l.author),
        h('span', null, '· ' + (l.ts ? ago(l.ts) : t('found', ago(l.foundAt)))),
        h('span', { class: 'grade ' + l.intent.grade, title: (l.intent.signals || []).join(', ') }, t('gr_' + l.intent.grade))),
      h('div', { class: 'text' }, highlighted(text, l.phrase),
        long && h('button', { class: 'link', onclick: () => { expanded.add(l.id); render(); } }, t('more'))),
      h('div', { class: 'muted small' }, t('matchedPhrase'), h('b', null, l.phrase)),
      h('textarea', { placeholder: t('notePh'), onchange: (e) => { l.note = e.target.value; patchLead(l.id, { note: l.note }); } }, l.note || ''),
      h('div', { class: 'actions', style: 'margin-top:10px' },
        h('a', { href: l.url, target: '_blank', rel: 'noopener noreferrer' }, t('openPost')),
        l.status !== 'saved' && h('button', { class: 'btn', onclick: set('saved') }, t('save')),
        l.status !== 'contacted' && h('button', { class: 'btn', onclick: set('contacted') }, t('contacted')),
        l.status !== 'new' && h('button', { class: 'btn', onclick: set('new') }, t('restore')),
        l.status !== 'hidden' && h('button', { class: 'btn', onclick: set('hidden') }, t('hide'))));
  });

  // Connected to a server: leads are matched and kept there, so this inbox stays empty by design.
  const onServer = cfg.server?.on && cfg.server.url;
  const empty = onServer
    ? h('span', null, t('emptyServer'), ' ', h('a', { href: cfg.server.url, target: '_blank', rel: 'noopener noreferrer' }, t('openServerPanel')))
    : !cfg.phrases.length ? t('emptyStart') : t('emptyFilter');
  main.replaceChildren(bar, ...(cards.length ? cards : [h('div', { class: 'empty' }, empty)]),
    list.length > 300 ? h('div', { class: 'muted small' }, t('shownOf', list.length)) : '');
}

// ---------- phrases and groups ----------

function chipEditor(title, hint, key, placeholder) {
  const add = async (input) => {
    const v = input.value.trim();
    if (!v || cfg[key].some((x) => norm(x) === norm(v))) return;
    cfg[key].push(v);
    input.value = '';
    await saveCfg();
    render();
  };
  const input = h('input', { type: 'text', placeholder, class: 'grow', onkeydown: (e) => e.key === 'Enter' && add(input) });
  return h('div', { class: 'card' },
    h('h2', null, title), h('div', { class: 'muted small' }, hint),
    h('div', { class: 'row', style: 'margin-top:10px' }, input, h('button', { class: 'btn', onclick: () => add(input) }, t('add'))),
    h('div', { class: 'chips' }, cfg[key].map((p, i) => h('span', { class: 'chip' }, p,
      h('button', { title: t('remove'), onclick: async () => { cfg[key].splice(i, 1); await saveCfg(); render(); } }, '×')))));
}

function sourceRow(key, title, hint, extra) {
  const s = cfg.sources[key];
  return h('div', { class: 'source' },
    h('label', { class: 'toggle' },
      h('input', { type: 'checkbox', checked: s.on, onchange: async (e) => { s.on = e.target.checked; await saveCfg(); render(); } }), title),
    h('div', { class: 'muted small' }, hint),
    s.on && extra);
}

function renderSearches() {
  const fb = cfg.sources.facebook;
  const parseGroup = (line) => {
    const m = line.match(/facebook\.com\/groups\/([^/?#\s]+)/) || line.match(/^([A-Za-z0-9.\-_]+)$/);
    return m ? m[1] : null;
  };
  const groupsBox = h('textarea', { placeholder: t('groupLinksPh') });
  const addGroups = async (items) => {
    for (const g of items) if (g.id && !fb.groups.some((x) => x.id === g.id)) fb.groups.push(g);
    await saveCfg();
    render();
  };
  const fetchBtn = h('button', { class: 'btn', onclick: async () => {
    fetchBtn.disabled = true;
    fetchBtn.textContent = t('fetching');
    const res = await chrome.runtime.sendMessage({ type: 'fbgroups' });
    if (res?.error || !res?.items?.length) {
      fetchBtn.textContent = res?.error === 'login' ? t('fetchLogin') : t('fetchNone');
      fetchBtn.disabled = false;
      return;
    }
    await addGroups(res.items.map((x) => ({ id: x.id, name: x.text.trim() })));
  } }, t('fetchGroups'));

  const fbExtra = h('div', { class: 'field' },
    groupsBox,
    h('div', { class: 'row', style: 'margin-top:8px' },
      h('button', { class: 'btn', onclick: () => addGroups(groupsBox.value.split('\n').map((l) => parseGroup(l.trim())).filter(Boolean).map((id) => ({ id, name: id }))) }, t('addGroups')),
      fetchBtn),
    h('div', { class: 'chips' }, fb.groups.map((g, i) => h('span', { class: 'chip' },
      h('a', { href: `https://www.facebook.com/groups/${g.id}/`, target: '_blank', rel: 'noopener noreferrer', style: 'color:inherit;text-decoration:none' }, g.name || g.id),
      h('button', { onclick: async () => { fb.groups.splice(i, 1); await saveCfg(); render(); } }, '×')))),
    fb.groups.length > 0 && h('div', { class: 'muted small', style: 'margin-top:6px' }, (() => {
      const mins = Math.ceil(fb.groups.length * 15 / 60 / Math.min(4, Math.max(1, cfg.parallel || 2)));
      return t('groupsCycle', fb.groups.length, mins, cfg.parallel || 2) + (mins > cfg.intervalMin ? t('groupsSlow', cfg.intervalMin) : '');
    })()));

  main.replaceChildren(
    chipEditor(t('phrases'), t('phrasesHint'), 'phrases', t('phrasesPh')),
    chipEditor(t('exclusions'), t('exclusionsHint'), 'exclusions', t('exclusionsPh')),
    h('div', { class: 'card' },
      h('h2', null, t('groups')),
      h('div', { class: 'muted small' }, t('groupsHint')),
      sourceRow('facebook', t('fbGroups'), t('fbGroupsHint'), fbExtra)));
}

// ---------- settings ----------

/** Asks Chrome once for access to the origin of `url`; true when granted (or already held). */
async function allowHost(url) {
  let perm;
  try { perm = { origins: [new URL(url).origin + '/*'] }; } catch { return false; }
  try { return (await chrome.permissions.contains(perm)) || (await chrome.permissions.request(perm)); } catch { return false; }
}

/** The settings as exported to a file: tokens and the webhook address stay out of it. */
function withoutSecrets(c) {
  const copy = structuredClone(c);
  if (copy.server) copy.server.token = '';
  if (copy.alerts) { copy.alerts.tgToken = ''; copy.alerts.webhook = ''; }
  return copy;
}

function download(name, mime, content) {
  const a = h('a', { href: URL.createObjectURL(new Blob([content], { type: mime })), download: name });
  a.click();
  URL.revokeObjectURL(a.href);
}
function exportCsv() {
  const cols = ['status', 'source', 'where', 'author', 'phrase', 'grade', 'postedAt', 'foundAt', 'url', 'note', 'text'];
  // A leading = + - @ would make a spreadsheet run the cell as a formula; an apostrophe keeps it text.
  const cell = (v) => '"' + String(v ?? '').replace(/^([=+\-@\t\r])/, "'$1").replace(/"/g, '""') + '"';
  const iso = (t) => (t ? new Date(t).toISOString() : '');
  const rows = leads.map((l) => [l.status, l.source, l.where, l.author, l.phrase, l.intent.grade, iso(l.ts), iso(l.foundAt), l.url, l.note, l.text].map(cell).join(','));
  download('leadhowl.csv', 'text/csv;charset=utf-8', '﻿' + cols.join(',') + '\n' + rows.join('\n'));
}

// Telegram: bot token + chat (private or group). The chat can be detected from recent messages to the bot.
const tg = { chats: null, msg: '' };
const tgCall = (method, body) => telegramCall(cfg.alerts.tgToken, method, body);
function telegramCard() {
  const a = cfg.alerts;
  const say = (m) => { tg.msg = m; render(); };
  const detect = async () => {
    if (!a.tgToken) return say(t('tgNeedToken'));
    try {
      const seen = new Map();
      for (const u of await tgCall('getUpdates')) {
        const c = (u.message || u.channel_post || u.my_chat_member || u.edited_message)?.chat;
        if (c) seen.set(c.id, { id: String(c.id), name: c.title || [c.first_name, c.last_name].filter(Boolean).join(' ') || c.username || '', type: c.type });
      }
      tg.chats = [...seen.values()];
      say(tg.chats.length ? '' : t('tgNoChats'));
    } catch (e) { say('Telegram: ' + e.message); }
  };
  const test = async () => {
    if (!a.tgToken || !a.tgChat) return say(t('tgNeedBoth'));
    try { await tgCall('sendMessage', { chat_id: a.tgChat, text: t('tgTestText') }); say(t('tgTestSent')); }
    catch (e) { say('Telegram: ' + e.message); }
  };
  const input = (key, props) => h('input', { type: 'text', value: a[key] ?? '', ...props,
    onchange: async (e) => { a[key] = e.target.value.trim(); await saveCfg(); } });
  return h('div', { class: 'card' },
    h('h2', null, 'Telegram'),
    h('div', { class: 'muted small' }, t('tgHint')),
    h('div', { class: 'field' }, h('label', null, t('tgToken')), input('tgToken', { type: 'password', placeholder: '123456:ABC…' })),
    h('div', { class: 'field' }, h('label', null, t('tgChat')),
      h('div', { class: 'row' }, h('div', { class: 'grow' }, input('tgChat', { placeholder: t('tgChatPh') })),
        h('button', { class: 'btn', onclick: detect }, t('detectChat')), h('button', { class: 'btn', onclick: test }, t('sendTest')))),
    tg.chats?.length > 0 && h('div', { class: 'chips' }, tg.chats.map((c) => h('button', { class: 'btn',
      onclick: async () => { a.tgChat = c.id; await saveCfg(); say(t('picked', c.name || c.id)); } },
      `${c.type === 'private' ? t('chatPrivate') : t('chatGroup')}: ${c.name || c.id}`))),
    tg.msg && h('div', { class: 'small', style: 'margin-top:8px' }, tg.msg));
}

// Collector mode: connect to a self-hosted Leadhowl server.
const srv = { msg: '', ok: null, accounts: null, sessionMsg: '' };
function serverCard() {
  const S = cfg.server;
  const say = (msg, ok = null) => { srv.msg = msg; srv.ok = ok; render(); };
  const input = (key, props) => h('input', { type: 'text', value: S[key] ?? '', ...props,
    onchange: async (e) => {
      let next = key === 'url' ? normalizeUrl(e.target.value) : e.target.value.trim();
      // A whole line copied from .env ("LEADHOWL_API_TOKEN=abc") is a common paste: keep only the value.
      if (key === 'token') next = next.replace(/^[A-Z_]+\s*=\s*/, '').replace(/^["']|["']$/g, '');
      // A new address or token is not used until Connect has checked it: otherwise the next scan
      // would send the token and the waiting posts to an address nobody confirmed.
      if (next !== S[key]) S.on = false;
      S[key] = next;
      await saveCfg();
      render();
    } });

  const connect = async () => {
    if (!S.url || !S.token) return say(t('needUrlToken'), false);
    let u;
    try { u = new URL(S.url); } catch { return say(t('badUrl'), false); }
    if (!/^https?:$/.test(u.protocol)) return say(t('badUrl'), false);
    // Plain http sends the token (and a Facebook session, if you send one) unencrypted: only on your own network.
    if (u.protocol === 'http:' && !isLocalHost(u.hostname)) return say(t('httpsOnly'), false);
    // The extension has no standing access to other sites: each server address needs a one-time Chrome permission.
    if (!(await allowHost(S.url))) return say(t('noPermission'), false);
    const res = await testServer(S);
    if (!res.ok) return say(res.error, false);
    S.on = true;
    await saveCfg();
    say(t('connectedMsg'), true);
  };
  const disconnect = async () => { S.on = false; await saveCfg(); say(t('disconnectedMsg')); };

  return h('div', { class: 'card' },
    h('h2', null, t('server'), S.on ? h('span', { class: 'grade high', style: 'margin-left:10px' }, t('connected')) : ''),
    h('div', { class: 'muted small' }, S.on
      ? t('serverOnHint')
      : t('serverOffHint')),
    h('div', { class: 'field' }, h('label', null, t('serverUrl')), input('url', { placeholder: t('serverUrlPh') })),
    h('div', { class: 'field' }, h('label', null, t('apiToken')), input('token', { type: 'password', placeholder: t('apiTokenPh') }),
      h('div', { class: 'muted small' }, t('apiTokenHint'))),
    h('div', { class: 'field' }, h('label', null, t('collectorName')), input('name', { placeholder: t('collectorNamePh') })),
    h('div', { class: 'row', style: 'margin-top:12px' },
      h('button', { class: 'primary', onclick: connect }, S.on ? t('checkConnection') : t('connect')),
      S.on && h('button', { class: 'btn', onclick: disconnect }, t('disconnect'))),
    srv.msg && h('div', { class: 'small', style: `margin-top:8px;color:${srv.ok === false ? 'var(--err)' : 'inherit'}` }, srv.msg),
    S.on && sessionBox(S));
}

// Hands this browser's Facebook session to a server account (for the server-side worker).
function sessionBox(S) {
  const load = async () => {
    try { srv.accounts = (await listAccounts(S)).filter((a) => a.platform === 'facebook'); srv.sessionMsg = ''; }
    catch (e) { srv.sessionMsg = e.status === 403 ? t('needAdminToken') : e.message; }
    render();
  };
  if (srv.accounts == null) { srv.accounts = []; load(); }
  const select = h('select', { style: 'width:auto' }, srv.accounts.map((a) => h('option', { value: a.id }, a.label)));
  const send = async () => {
    try {
      await sendFacebookSession(S, Number(select.value));
      srv.sessionMsg = t('sessionSent');
    } catch (e) { srv.sessionMsg = e.message === 'not-signed-in' ? t('noFbCookies') : e.message; }
    render();
  };
  return h('div', { class: 'field', style: 'border-top:1px solid var(--line);padding-top:12px' },
    h('label', null, t('fbSession')),
    h('div', { class: 'muted small' }, t('fbSessionHint')),
    srv.accounts.length
      ? h('div', { class: 'row', style: 'margin-top:8px' }, select, h('button', { class: 'btn', onclick: send }, t('sendSession')))
      : h('div', { class: 'muted small', style: 'margin-top:8px' }, t('createAccountFirst')),
    srv.sessionMsg && h('div', { class: 'small', style: 'margin-top:6px' }, srv.sessionMsg));
}

// Version, licence and a link to the source, so whoever uses a copy can find its code.
function aboutLine() {
  return h('div', { class: 'muted small about' },
    h('div', null, `Leadhowl v${chrome.runtime.getManifest().version} · AGPL-3.0-only · ${t('aboutNoWarranty')} · `,
      h('a', { href: SOURCE_URL, target: '_blank', rel: 'noopener noreferrer' }, t('aboutSource'))),
    h('div', null, t('aboutUnaffiliated')));
}

function renderSettings() {
  const bind = (obj, key, props = {}) => h('input', { type: 'text', value: obj[key] ?? '', ...props,
    onchange: async (e) => { obj[key] = props.type === 'number' ? Number(e.target.value) : e.target.value.trim(); await saveCfg(); } });
  const check = (obj, key, label) => h('label', { class: 'toggle' },
    h('input', { type: 'checkbox', checked: !!obj[key], onchange: async (e) => { obj[key] = e.target.checked; await saveCfg(); } }), label);
  const sel = (obj, key, opts) => h('select', { onchange: async (e) => { obj[key] = e.target.value; await saveCfg(); } },
    Object.entries(opts).map(([v, label]) => h('option', { value: v, selected: obj[key] === v }, label)));
  const field = (label, control, hint) => h('div', { class: 'field' }, h('label', null, label), control, hint && h('div', { class: 'muted small' }, hint));

  main.replaceChildren(
    h('div', { class: 'card' },
      h('h2', null, t('schedule')),
      h('div', { class: 'field' }, check(cfg, 'autoScan', t('autoScan'))),
      field(t('every'), bind(cfg, 'intervalMin', { type: 'number', min: 5, style: 'width:120px' }), t('everyHint')),
      field(t('lookback'), bind(cfg, 'lookbackHours', { type: 'number', min: 1, style: 'width:120px' }), t('lookbackHint')),
      field(t('scrolls'), bind(cfg, 'scrolls', { type: 'number', min: 0, max: 15, style: 'width:120px' }), t('scrollsHint')),
      field(t('parallel'), bind(cfg, 'parallel', { type: 'number', min: 1, max: 4, style: 'width:120px' }),
        t('parallelHint')),
      field(t('scanMode'), sel(cfg, 'scanMode', { window: t('scanWindow'), tab: t('scanTab') }),
        t('scanModeHint')),
      field(t('language'), h('select', { onchange: async (e) => { cfg.lang = e.target.value === 'auto' ? '' : e.target.value; await saveCfg(); applyLang(); render(); renderScan(); } },
        Object.entries(LANGS).map(([v, label]) => h('option', { value: v, selected: (cfg.lang || 'auto') === v }, label))))),
    serverCard(),
    telegramCard(),
    h('div', { class: 'card' },
      h('h2', null, t('otherAlerts')),
      h('div', { class: 'field' }, check(cfg.alerts, 'desktop', t('desktop'))),
      field(t('notifyAbout'), sel(cfg.alerts, 'minGrade', { high: t('minHigh'), medium: t('minMedium'), low: t('minLow') })),
      field(t('webhook'), h('div', { class: 'row' },
        h('input', { type: 'text', value: cfg.alerts.webhook ?? '', placeholder: 'https://…', onchange: async (e) => {
          cfg.alerts.webhook = e.target.value.trim();
          await saveCfg();
          if (cfg.alerts.webhook) await allowHost(cfg.alerts.webhook);
          render();
        } }),
        cfg.alerts.webhook && h('button', { class: 'btn', onclick: async (e) => { e.target.textContent = (await allowHost(cfg.alerts.webhook)) ? t('hostAllowed') : t('noPermission'); } }, t('allowHost'))),
        t('webhookHint'))),
    h('div', { class: 'card' },
      h('h2', null, t('data')),
      h('div', { class: 'muted small' }, t('dataHint', leads.length)),
      h('div', { class: 'row', style: 'margin-top:10px' },
        h('button', { class: 'btn', onclick: exportCsv }, t('exportCsv')),
        h('button', { class: 'btn', onclick: () => download('leadhowl.json', 'application/json', JSON.stringify({ config: withoutSecrets(cfg), leads }, null, 2)) }, t('exportJson')),
        h('button', { class: 'btn', onclick: async (e) => {
          if (e.target.dataset.armed) { await clearLeads(); leads = []; render(); }
          else { e.target.dataset.armed = '1'; e.target.textContent = t('clearConfirm'); }
        } }, t('clearInbox')))),
    aboutLine());
}

// ---------- scan panel ----------

const ICON = { pending: '·', running: '⟳', ok: '✓', error: '✕' };
let panelOpen = false;

async function renderScan() {
  const st = await getKey('scanState', null);
  const btn = $('#scanBtn');
  const info = $('#scanInfo');
  const panel = $('#scanPanel');
  btn.disabled = !!st?.running;
  btn.textContent = st?.running ? t('scanning') : t('scanNow');
  if (!st) { info.textContent = t('neverScanned'); panel.hidden = true; return; }

  const done = st.jobs.filter((j) => j.status === 'ok').length;
  const failed = st.jobs.filter((j) => j.status === 'error').length;
  const summary = st.running
    ? t('scanProgress', done + failed, st.jobs.length)
    : `${st.interrupted ? t('interrupted') : t('lastScan')} ${ago(st.finishedAt)} · ${t('sourcesDone', done, st.jobs.length)} · ${t('newN', st.newCount)}${st.mode === 'server' ? t('onServer') : ''}${failed ? ' · ' + t('errorsN', failed) : ''}${st.outbox ? ' · ' + t('queuedN', st.outbox) : ''}`;
  info.replaceChildren(h('button', { class: 'link', onclick: () => { panelOpen = !panelOpen; renderScan(); } }, summary));

  panel.hidden = !(panelOpen || st.running);
  if (panel.hidden) return;
  panel.replaceChildren(h('div', { class: 'card' },
    st.jobs.length === 0 && h('div', { class: 'muted' }, t('noJobs')),
    st.jobs.map((j) => h('div', { class: 'job ' + j.status },
      h('span', { class: 'st' }, ICON[j.status]), h('span', { class: 'lbl' }, j.label),
      j.error ? h('span', { class: 'err' }, tErr(j.error)) : j.status === 'ok' && h('span', { class: 'muted', title: j.diag ? JSON.stringify(j.diag) : '' }, t('jobResult', j.found, j.matched), j.diag?.visible === 'hidden' && j.found < 3 ? ` · ${t('windowCovered')}` : ''))),
    (st.alertErrors || []).map((e) => h('div', { class: 'job error' }, h('span', { class: 'st' }, '✕'), h('span', { class: 'err' }, t('alertErr') + e)))));
}

// ---------- start ----------

function applyLang() {
  setLang(langOf(cfg));
  document.documentElement.lang = langOf(cfg);
  const label = { inbox: 'navInbox', searches: 'navSearches', settings: 'navSettings' };
  document.querySelectorAll('#nav button[data-view]').forEach((b) => { b.firstChild.textContent = t(label[b.dataset.view]) + ' '; });
}

const VIEWS = { inbox: renderInbox, searches: renderSearches, settings: renderSettings };
function render() {
  document.querySelectorAll('#nav button').forEach((b) => b.classList.toggle('on', b.dataset.view === view));
  VIEWS[view]();
}

$('#nav').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-view]');
  if (b) { view = b.dataset.view; render(); }
});
$('#scanBtn').addEventListener('click', async () => {
  panelOpen = true;
  await chrome.runtime.sendMessage({ type: 'scan' });
});

chrome.storage.onChanged.addListener(async (ch) => {
  const keys = Object.keys(ch);
  if (keys.includes('scanState')) renderScan();
  // New leads from a background scan; our own status/note changes are already in memory.
  if (keys.some((k) => k.startsWith('L:') && !ch[k].oldValue)) {
    leads = await getLeads();
    if (view === 'inbox') render();
    else $('#newBadge').textContent = leads.filter((l) => l.status === 'new').length || '';
  }
});

cfg = await getConfig();
applyLang();
leads = await getLeads();
render();
renderScan();
setInterval(renderScan, 60000);
