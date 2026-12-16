// Facebook posts from the JSON Facebook ships to the browser: the <script type="application/json">
// blocks in the page HTML. Reading that data instead of the
// rendered DOM survives layout and class-name changes, and needs no browser for public groups.

const MAX_HTML_CHARS = 8_000_000; // a group page is about 1.5 million
const MAX_STORIES = 3000; // story nodes examined per page
// JSON nodes walked while reading story fields, per page. Far above what a real page needs (a few million at
// most); a page built to exhaust it costs about two seconds instead of minutes.
const MAX_NODES = 60_000_000;

const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v) => typeof v === 'string' && v.length > 0;
const isNum = (v) => typeof v === 'number';
const hasText = (v) => isObj(v) && isStr(v.text);
const isActors = (v) => Array.isArray(v) && v.length > 0 && isObj(v[0]) && isStr(v[0].name);
const isPermalink = (v) => isStr(v) && /\/(posts|permalink)\//.test(v);

/** Depth-first search for the first value under `key` accepted by `ok`. */
function findFirst(root, key, ok, budget = { nodes: 20000 }) {
  const stack = [root];
  let left = Math.min(20000, budget.nodes); // per search, and never more than the page has left
  while (stack.length && left-- > 0) {
    budget.nodes--;
    const node = stack.pop();
    if (Array.isArray(node)) { for (let i = node.length - 1; i >= 0; i--) stack.push(node[i]); continue; }
    if (!isObj(node)) continue;
    if (key in node && ok(node[key])) return node[key];
    const vals = Object.values(node);
    for (let i = vals.length - 1; i >= 0; i--) stack.push(vals[i]);
  }
  return null;
}

/** Profile link of a post author: Facebook's own link when it gives one, else built from the numeric ID. */
function authorLink(actor) {
  for (const u of [actor.url, actor.profile_url]) if (isStr(u) && /^https:\/\/(www\.)?facebook\.com\//.test(u)) return u;
  return isStr(actor.id) && /^\d{5,20}$/.test(actor.id) ? `https://www.facebook.com/profile.php?id=${actor.id}` : null;
}

function toPost(story, budget) {
  const msg = hasText(story.message) ? story.message : findFirst(story, 'message', hasText, budget);
  const actors = isActors(story.actors) ? story.actors : findFirst(story, 'actors', isActors, budget);
  const actor = actors?.[0];
  const created = findFirst(story, 'creation_time', isNum, budget);
  const to = isObj(story.to) ? story.to : findFirst(story, 'to', (v) => isObj(v) && isStr(v.id), budget);
  return {
    postId: story.post_id,
    body: msg?.text.trim() ?? '',
    authorName: actor && isStr(actor.name) ? actor.name : null,
    authorUrl: actor ? authorLink(actor) : null,
    url: findFirst(story, 'wwwURL', isPermalink, budget) ?? findFirst(story, 'permalink_url', isPermalink, budget) ?? findFirst(story, 'url', isPermalink, budget),
    postedAt: created ? created * 1000 : null,
    groupId: to && isStr(to.id) ? to.id : null,
  };
}

const richness = (p) => p.body.length + (p.authorName ? 50 : 0) + (p.postedAt ? 50 : 0) + (p.url ? 50 : 0);
const merge = (weaker, stronger) => !weaker ? stronger : {
  ...stronger,
  body: stronger.body || weaker.body,
  authorName: stronger.authorName ?? weaker.authorName,
  authorUrl: stronger.authorUrl ?? weaker.authorUrl,
  url: stronger.url ?? weaker.url,
  postedAt: stronger.postedAt ?? weaker.postedAt,
  groupId: stronger.groupId ?? weaker.groupId,
};

/** Every feed story in one parsed JSON document, keyed by post id. */
export function extractPosts(doc, into = new Map(), budget = { stories: MAX_STORIES, nodes: MAX_NODES }) {
  const stack = [doc];
  while (stack.length) {
    const node = stack.pop();
    // Pushed one by one: spreading a huge array into push() overflows the call stack.
    if (Array.isArray(node)) { for (let i = 0; i < node.length; i++) stack.push(node[i]); continue; }
    if (!isObj(node)) continue;
    // A real page holds a few dozen stories, each repeated a few times. The budget keeps a page
    // built of tens of thousands of nested stories from blocking the process for minutes.
    if (isStr(node.post_id) && (isObj(node.comet_sections) || hasText(node.message)) && budget.stories-- > 0 && budget.nodes > 0) {
      const post = toPost(node, budget);
      const prev = into.get(post.postId);
      // The same story appears several times at different levels of detail; keep the richest.
      into.set(post.postId, !prev || richness(post) > richness(prev) ? merge(prev, post) : merge(post, prev));
    }
    for (const k in node) stack.push(node[k]);
  }
  return into;
}

/** JSON blocks embedded in the page HTML. Only blocks that mention posts are parsed. */
export function parseHtmlJson(html) {
  const docs = [];
  const page = String(html).slice(0, MAX_HTML_CHARS);
  const OPEN = '<script type="application/json"';
  // Plain indexOf, not a lazy regex: an unclosed tag repeated many times made the regex quadratic.
  for (let at = page.indexOf(OPEN); at !== -1; ) {
    const start = page.indexOf('>', at + OPEN.length);
    const end = start === -1 ? -1 : page.indexOf('</script>', start);
    if (end === -1) break;
    const body = page.slice(start + 1, end);
    if (body.includes('"post_id"')) { try { docs.push(JSON.parse(body)); } catch { /* ignore */ } }
    at = page.indexOf(OPEN, end);
  }
  return docs;
}

// One pass, so "&amp;lt;" becomes "&lt;" and not "<"; an invalid code point stays as text.
const NAMED = { amp: '&', quot: '"', lt: '<', gt: '>' };
const decodeEntities = (s) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|quot|lt|gt));/gi, (m, h, d, n) => {
  if (n) return NAMED[n.toLowerCase()];
  const cp = h ? parseInt(h, 16) : Number(d);
  return cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
});

/** Group id, name and privacy from a group page. */
export function parseGroupInfo(html) {
  const fbId = html.match(/"groupID":"(\d+)"/)?.[1] ?? html.match(/fb:\/\/group\/\?id=(\d+)/)?.[1] ?? html.match(/"group_id":"(\d+)"/)?.[1] ?? null;
  const title = html.match(/<meta property="og:title" content="([^"]+)"/)?.[1] ?? html.match(/<title>([^<]+)<\/title>/)?.[1] ?? null;
  const name = title ? decodeEntities(title).replace(/\s*\|\s*Facebook\s*$/i, '').trim() : null;
  const privacy = /Public group|Öffentliche Gruppe|Grupa publiczna/i.test(html) ? 'public'
    : /Private group|Private Gruppe|Grupa prywatna/i.test(html) ? 'private' : null;
  return { fbId, name: name && !/^(Facebook|Log in|Anmelden|Zaloguj)/i.test(name) ? name : null, privacy };
}

/**
 * Posts of one group page. `groupUrl` fills in missing permalinks; stories from other groups
 * (suggestions) are dropped when the group id is known.
 */
export function postsFromGroupHtml(html, groupUrl) {
  const info = parseGroupInfo(html);
  const found = new Map();
  const budget = { stories: MAX_STORIES, nodes: MAX_NODES };
  for (const d of parseHtmlJson(html)) extractPosts(d, found, budget);
  let posts = [...found.values()].filter((p) => p.body);
  if (info.fbId) posts = posts.filter((p) => !p.groupId || p.groupId === info.fbId);
  for (const p of posts) p.url ??= `${groupUrl.replace(/\/+$/, '')}/posts/${p.postId}/`;
  return { info, posts };
}
