// Function injected into the tab by chrome.scripting.executeScript.
// It MUST be self-contained (no imports, no outside variables).
// It only reads the page: scrolls and (on Facebook) expands "See more". It never posts anything.

export async function extractPage(site, opts) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const clean = (t) => (t || '').replace(/[ \t ]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  const hash = (s) => {
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
    return h.toString(36);
  };
  const path = location.pathname;
  const out = new Map();
  const add = (item) => {
    if (!item.id || !item.text || item.text.length < 8) return;
    const prev = out.get(item.id);
    if (!prev || item.text.length > prev.text.length) out.set(item.id, { ...item, text: item.text.slice(0, 4000) });
  };

  // Labels of the "See more" button that expands a long post, per interface language.
  // To support another language, add its label here.
  const SEE_MORE = ['See more', 'Zobacz więcej', 'Wyświetl więcej', 'Mehr anzeigen'];
  const seeMore = new Set(SEE_MORE.map((l) => l.toLowerCase()));

  const loginWall =
    /^\/(login|checkpoint|signup)/.test(path) ||
    (site === 'facebook' && !!document.querySelector('form#login_form, input[name="pass"]'));
  if (loginWall) return { error: 'login', items: [] };

  const collectors = {
    async facebook() {
      const feed = document.querySelector('[role="feed"]');
      if (!feed) return;
      // Facebook inserts the real post link only on hover, so we simulate the hover.
      for (const unit of feed.children) {
        if (unit.innerText.length < 40 || unit.querySelector('a[href*="/posts/"], a[href*="/permalink/"]')) continue;
        for (const a of [...unit.querySelectorAll('a[role="link"]')].slice(0, 8)) {
          for (const t of ['pointerover', 'mouseover', 'focusin']) a.dispatchEvent(new MouseEvent(t, { bubbles: true }));
        }
      }
      await sleep(600);
      const where = document.title.replace(/\s*\|\s*Facebook\s*$/i, '').replace(/^\(\d+\+?\)\s*/, '');
      for (const unit of feed.children) {
        for (const b of unit.querySelectorAll('[role="button"]')) {
          if (seeMore.has((b.textContent || '').trim().toLowerCase())) b.click();
        }
        const msg = unit.querySelector(
          '[data-ad-preview="message"],[data-ad-comet-preview="message"],[data-ad-rendering-role="story_message"]'
        );
        let text = msg ? msg.innerText : '';
        if (!text) {
          const seen = new Set();
          text = [...unit.querySelectorAll('div[dir="auto"]')]
            .filter((d) => !d.querySelector('div[dir="auto"]'))
            .map((d) => d.innerText.trim())
            .filter((t) => t && !seen.has(t) && seen.add(t))
            .slice(0, 8)
            .join('\n');
        }
        text = clean(text);
        if (text.length < 15) continue;
        let url = location.origin + path;
        let id = null;
        for (const a of unit.querySelectorAll('a[href*="/posts/"], a[href*="/permalink/"]')) {
          const m = a.href.match(/\/(?:posts|permalink)\/([A-Za-z0-9]+)/);
          if (m) {
            id = m[1];
            url = a.href.split('?')[0];
            break;
          }
        }
        const author = clean(unit.querySelector('h2 a, h3 a, h4 a, h2 strong, h3 strong')?.innerText).slice(0, 80);
        add({ id: id || 'h' + hash(text.slice(0, 240)), url, text, author, where });
      }
    },
    fbgroups() {
      const skip = /^(feed|joins|discover|create|notifications|search|you|categories|browse)$/;
      for (const a of document.querySelectorAll('a[href*="/groups/"]')) {
        const m = a.href.match(/facebook\.com\/groups\/([^/?#]+)/);
        const name = clean(a.innerText).split('\n')[0];
        if (!m || skip.test(m[1]) || !name || name.length < 3) continue;
        add({ id: m[1], url: `https://www.facebook.com/groups/${m[1]}/`, text: name.padEnd(8, ' ') });
      }
    },
  };

  const collect = collectors[site];
  if (!collect) return { error: 'unknown-site', items: [] };
  // A Facebook group feed is virtualised (only posts near the viewport have content),
  // so we scroll in small steps and collect after each one.
  const fb = site === 'facebook';
  const scrolls = Math.min(15, Math.max(0, Math.floor(Number(opts?.scrolls ?? 3)) || 0));
  const rounds = scrolls * (fb ? 4 : 1);
  for (let i = 0; i < rounds; i++) {
    await collect();
    if (fb) window.scrollBy(0, Math.round(window.innerHeight * 1.2));
    else window.scrollTo(0, document.documentElement.scrollHeight);
    await sleep(fb ? 1100 : opts?.wait ?? 1800);
  }
  await collect();

  const items = [...out.values()].slice(0, 300);
  const warn = !items.length && site === 'facebook' && !document.querySelector('[role="feed"]') ? 'nofeed' : null;
  // What the page looked like when the read ended: enough to tell a feed that never rendered from a quiet group.
  const feedEl = site === 'facebook' ? document.querySelector('[role="feed"]') : null;
  const diag = feedEl ? {
    units: feedEl.children.length,
    withText: [...feedEl.children].filter((u) => u.innerText.length >= 40).length,
    visible: document.visibilityState, focus: document.hasFocus(),
    scrollY: Math.round(window.scrollY), pageH: document.documentElement.scrollHeight, viewH: window.innerHeight, rounds,
  } : null;
  return { items, warn, diag, pageTitle: document.title };
}
