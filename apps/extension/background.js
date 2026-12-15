import { getConfig, hasLeads, putLeads, getKey, setKey } from './lib/store.js';
import { evaluate } from './lib/match.js';
import { extractPage } from './lib/extract.js';
import { extractPosts } from './lib/fbdata.js';
import { sendAlerts } from './lib/alerts.js';
import { sendBatch, flushOutbox } from './lib/server.js';
import { t, setLang, langOf } from './lib/i18n.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- scan task list ----------

// The extension reads Facebook groups only; every other source runs on the server.
// A config stored by an older version may still carry other source keys: they are ignored.
function buildJobs(cfg, meta) {
  const jobs = [];
  const fb = cfg.sources?.facebook;

  if (fb?.on) {
    for (const g of fb.groups || []) {
      jobs.push({
        source: 'facebook', kind: 'tab', site: 'facebook', label: 'Facebook: ' + (g.name || g.id), groupId: g.id,
        // The first scan of a group goes deep; later ones read only the top of the feed (newest posts).
        scrolls: Date.now() - (meta.groupSeen?.[g.id] || 0) < 3 * 3600 * 1000 ? 1 : undefined,
        url: `https://www.facebook.com/groups/${g.id}/?sorting_setting=CHRONOLOGICAL`,
      });
    }
  }
  return jobs;
}

// ---------- scan tab ----------

let scraperCount = 0;

/**
 * Merges what the rendered page showed with the posts Facebook shipped as data in the same page.
 * The data is there even when the scan window is covered by another window (Chrome stops drawing a
 * covered page, so the feed never loads further), and it carries the post time and a stable ID.
 */
export function mergeFacebookItems(domItems, dataPosts, where) {
  const key = (t) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  const fromData = dataPosts.filter((p) => p.body && p.postId).map((p) => ({
    id: p.postId, url: p.url || '', text: p.body, author: p.authorName || '', authorUrl: p.authorUrl || undefined, where, ts: p.postedAt || null,
  }));
  const seen = new Set(fromData.map((p) => key(p.text)));
  const ids = new Set(fromData.map((p) => String(p.id)));
  return [...fromData, ...domItems.filter((it) => !ids.has(String(it.id)) && !seen.has(key(it.text)))];
}

class Scraper {
  constructor(cfg) {
    this.slot = scraperCount++ % 4;
    this.cfg = cfg;
    this.tabId = null;
    this.windowId = null;
  }
  async ensure() {
    if (this.tabId != null) {
      try {
        await chrome.tabs.get(this.tabId);
        return;
      } catch {
        this.tabId = this.windowId = null;
      }
    }
    if (this.cfg.scanMode === 'window') {
      try {
        // Each scan window is shifted, so one never fully covers another: Chrome stops drawing a fully covered window.
        const w = await chrome.windows.create({ url: 'about:blank', focused: false, type: 'normal', width: 1100, height: 900, left: 40 + this.slot * 160, top: 40 + this.slot * 50 });
        this.windowId = w.id;
        this.tabId = w.tabs[0].id;
        return;
      } catch { /* no window could be opened: fall back to a tab */ }
    }
    const t = await chrome.tabs.create({ url: 'about:blank', active: false });
    this.tabId = t.id;
  }
  async load(url, timeout = 30000) {
    await this.ensure();
    const tabId = this.tabId;
    const loaded = new Promise((res) => {
      const fin = () => {
        chrome.tabs.onUpdated.removeListener(onUpd);
        clearTimeout(timer);
        res();
      };
      const onUpd = (id, info) => id === tabId && info.status === 'complete' && fin();
      chrome.tabs.onUpdated.addListener(onUpd);
      const timer = setTimeout(fin, timeout);
    });
    await chrome.tabs.update(tabId, { url });
    await loaded;
    await sleep(3500); // the SPA keeps rendering after "complete"
  }
  async run(job) {
    await this.load(job.url);
    const read = async () => {
      const run = chrome.scripting.executeScript({
        target: { tabId: this.tabId },
        func: extractPage,
        args: [job.site, { scrolls: job.scrolls ?? this.cfg.scrolls, wait: 1800 }],
      });
      // The longest honest read is about two minutes; a page that never answers must not block later scans.
      let timer;
      const late = new Promise((res) => { timer = setTimeout(() => res([{ result: { error: 'timeout', items: [] } }]), 240_000); });
      const [res] = await Promise.race([run, late]).finally(() => clearTimeout(timer));
      return res?.result || { error: 'no-result', items: [] };
    };
    const withData = async (res) => {
      if (job.site !== 'facebook' || res.error) return res;
      try {
        const [blocks] = await chrome.scripting.executeScript({
          target: { tabId: this.tabId },
          func: () => [...document.querySelectorAll('script[type="application/json"]')].map((s) => s.textContent).filter((t) => t.includes('"post_id"') && t.length < 4_000_000).slice(0, 60),
        });
        const found = new Map();
        const budget = { stories: 3000, nodes: 60_000_000 };
        for (const text of blocks?.result || []) { try { extractPosts(JSON.parse(text), found, budget); } catch { /* not JSON */ } }
        let posts = [...found.values()];
        // Suggested posts from other groups ride along in the same data.
        if (/^\d+$/.test(job.groupId || '')) posts = posts.filter((p) => !p.groupId || p.groupId === job.groupId);
        for (const p of posts) p.url ||= `https://www.facebook.com/groups/${job.groupId}/posts/${p.postId}/`;
        const where = (res.pageTitle || '').replace(/\s*\|\s*Facebook\s*$/i, '').replace(/^\(\d+\+?\)\s*/, '') || job.label.replace(/^Facebook: /, '');
        const before = res.items.length;
        res.items = mergeFacebookItems(res.items, posts, where);
        if (res.diag) { res.diag.fromData = posts.length; res.diag.fromPage = before; }
      } catch { /* the page went away: keep what the reader returned */ }
      return res;
    };
    try {
      return await withData(await read());
    } catch {
      // The page redirected during the read (e.g. to the login page) or the tab was replaced.
      await sleep(4000);
      const [active] = this.windowId != null ? await chrome.tabs.query({ windowId: this.windowId }) : [];
      if (active) this.tabId = active.id;
      else await this.load(job.url);
      return withData(await read());
    }
  }
  async close() {
    try {
      if (this.windowId != null) await chrome.windows.remove(this.windowId);
      else if (this.tabId != null) await chrome.tabs.remove(this.tabId);
    } catch { /* already closed */ }
    this.tabId = this.windowId = null;
  }
}

const errText = (code) => (t('err_' + code) === 'err_' + code ? code : t('err_' + code));

// ---------- scan ----------

let running = false;

async function scan(trigger) {
  if (running) return;
  running = true;
  const keepAlive = setInterval(() => chrome.runtime.getPlatformInfo(), 20000);
  const cfg = await getConfig();
  setLang(langOf(cfg));
  const meta = await getKey('meta', {});
  const jobs = buildJobs(cfg, meta);
  const state = {
    running: true, trigger, startedAt: Date.now(), finishedAt: null, newCount: 0, alertErrors: [],
    jobs: jobs.map((j) => ({ label: j.label, source: j.source, status: 'pending', found: 0, matched: 0, error: null })),
  };
  const publish = () => setKey('scanState', state);
  const server = cfg.server.on && cfg.server.url && cfg.server.token ? cfg.server : null;
  const collector = server && (cfg.server.name || 'extension-' + chrome.runtime.id.slice(0, 6));
  if (server) {
    state.mode = 'server';
    state.outbox = await flushOutbox(server).catch(() => null);
  }
  await publish();

  const workers = Math.min(4, Math.max(1, Number(cfg.parallel) || 2));
  const scrapers = Array.from({ length: workers }, () => new Scraper(cfg));
  meta.groupSeen ||= {};
  const firstRun = !meta.firstScanAt;
  const cutoff = Date.now() - cfg.lookbackHours * 3600 * 1000;
  const allNew = [];

  let next = 0;
  const work = async (scraper) => {
    while (next < jobs.length) {
      const i = next++;
      const job = jobs[i];
      const js = state.jobs[i];
      js.status = 'running';
      await publish();
      try {
        const res = await scraper.run(job);
        if (res.error) throw new Error(errText(res.error));
        const items = res.items;
        let warn = res.warn;
        js.diag = res.diag || null;
        js.found = items.length;

        if (server) {
          // Collector mode: the server matches phrases, dedupes and notifies its channels.
          const posts = items.filter((it) => !it.ts || it.ts >= cutoff)
            .map(({ id, url, text, author, authorUrl, where, ts }) => ({ id: String(id), url, text, author, authorUrl, where, ts }));
          const res = await sendBatch(server, {
            collector, kind: 'extension', version: chrome.runtime.getManifest().version, platform: job.source,
            target: job.groupId ? { externalId: job.groupId, name: job.label.replace(/^Facebook: /, '') } : undefined,
            posts,
          });
          if (res.sent) {
            js.matched = res.matched;
            state.newCount += res.matched;
            for (const e of res.alertErrors || []) if (!state.alertErrors.includes(e)) state.alertErrors.push(e);
          } else {
            state.outbox = (state.outbox || 0) + 1;
            warn = 'queued';
          }
        } else {
          const cand = [];
          for (const it of items) {
            if (it.ts && it.ts < cutoff) continue;
            const ev = evaluate(it.text, cfg);
            if (!ev) continue;
            cand.push({
              id: `${job.source}:${it.id}`, source: job.source, where: it.where || job.label, author: it.author || '',
              url: it.url, text: it.text, ts: it.ts || null, foundAt: Date.now(),
              phrase: ev.phrase, intent: ev.intent, status: 'new', note: '',
            });
          }
          js.matched = cand.length;
          const known = cand.length ? await hasLeads(cand.map((c) => c.id)) : new Set();
          const fresh = cand.filter((c) => !known.has(c.id));
          if (fresh.length) {
            await putLeads(fresh);
            allNew.push(...fresh);
            state.newCount = allNew.length;
            // Alert as soon as a lead is found, not at the end of the scan.
            const errs = await sendAlerts(fresh, cfg).catch((e) => [String(e?.message || e)]);
            for (const e of errs) if (!state.alertErrors.includes(e)) state.alertErrors.push(e);
          }
        }
        js.status = 'ok';
        if (job.groupId) meta.groupSeen[job.groupId] = Date.now();
        if (warn) js.error = errText(warn);
      } catch (e) {
        js.status = 'error';
        js.error = String(e?.message || e);
      }
      await publish();
    }
  };

  try {
    await Promise.all(scrapers.map(work));
  } finally {
    await Promise.all(scrapers.map((sc) => sc.close()));
    clearInterval(keepAlive);
    if (firstRun && jobs.length) meta.firstScanAt = Date.now();
    meta.lastScanAt = Date.now();
    await setKey('meta', meta);
    state.running = false;
    state.finishedAt = Date.now();
    await publish();
    running = false;
  }
}

// ---------- schedule and events ----------

async function schedule() {
  const cfg = await getConfig();
  const cur = await chrome.alarms.get('scan');
  const period = Math.max(5, Number(cfg.intervalMin) || 20);
  if (!cfg.autoScan) return chrome.alarms.clear('scan');
  if (!cur || cur.periodInMinutes !== period) chrome.alarms.create('scan', { delayInMinutes: period, periodInMinutes: period });
}

async function boot() {
  // The service worker may have been killed mid-scan: do not leave a dangling "running" state.
  const st = await getKey('scanState', null);
  if (st?.running && !running) await setKey('scanState', { ...st, running: false, finishedAt: Date.now(), interrupted: true });
  // Search results kept by older versions that read sources other than Facebook.
  await chrome.storage.local.remove('serp');
  await schedule();
}
chrome.runtime.onInstalled.addListener(boot);
chrome.runtime.onStartup.addListener(boot);

chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === 'scan') scan('auto');
});
chrome.storage.onChanged.addListener((ch, area) => {
  if (area === 'local' && ch.config) schedule();
});

async function openApp() {
  const url = chrome.runtime.getURL('ui/app.html');
  const [tab] = await chrome.tabs.query({ url });
  if (tab) {
    await chrome.tabs.update(tab.id, { active: true });
    await chrome.windows.update(tab.windowId, { focused: true });
  } else await chrome.tabs.create({ url });
}
chrome.action.onClicked.addListener(openApp);
chrome.notifications.onClicked.addListener(openApp);

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg?.type === 'scan') {
    scan('manual');
    reply({ ok: true });
  } else if (msg?.type === 'fbgroups') {
    (async () => {
      const s = new Scraper({ scanMode: 'tab', scrolls: 6 });
      try {
        reply(await s.run({ site: 'fbgroups', url: 'https://www.facebook.com/groups/joins/' }));
      } catch (e) {
        reply({ error: String(e?.message || e), items: [] });
      } finally {
        await s.close();
      }
    })();
    return true; // async reply
  }
});
