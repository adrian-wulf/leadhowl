// A tiny stand-in for a Facebook group page, shaped like the real DOM the reader expects.
// Without session cookies it serves a login form, like Facebook does.
import http from 'node:http';

const POSTS = {
  '111': [
    { id: '9001', author: 'Ann Smith', text: 'Hi all, I need a good gas engineer in Leeds this week, boiler stopped. Any recommendations?' },
    { id: '9002', author: 'Bob Lee', text: 'Lovely sunset over the park tonight, sharing a photo with everyone in the group.' },
    { id: '9003', author: 'Gas Pros Ltd', text: 'We are hiring a gas engineer, full time, apply now via our website.' },
  ],
  '222': [
    { id: '9101', author: 'Cara Jones', text: 'Does anyone know a gas engineer near Bradford? Need a boiler service.' },
  ],
};

const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export function startFixture() {
  const hits = [];
  const server = http.createServer((req, res) => {
    const cookies = req.headers.cookie || '';
    const m = req.url.match(/^\/groups\/([^/?]+)/);
    hits.push({ url: req.url, signedIn: /c_user=/.test(cookies) && /xs=/.test(cookies) });
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    if (!/c_user=/.test(cookies) || !/xs=/.test(cookies)) {
      return res.end('<!doctype html><title>Log in | Facebook</title><form id="login_form"><input name="email"><input name="pass" type="password"></form>');
    }
    // A closed group the account is not a member of: a "Join group" page without a feed.
    if (m && m[1] === 'closed') return res.end('<!doctype html><title>Closed group | Facebook</title><div role="main"><h1>Closed group</h1><div role="button">Join group</div></div>');
    if (!m || !POSTS[m[1]]) { res.statusCode = 404; return res.end('<title>Not found</title>'); }
    const gid = encodeURIComponent(m[1]); // only the numeric keys of POSTS get here
    const units = POSTS[gid].map((p) => `
      <div>
        <h2><a href="/groups/${gid}/user/1/">${esc(p.author)}</a></h2>
        <a role="link" href="/groups/${gid}/posts/${p.id}/">2h</a>
        <div data-ad-rendering-role="story_message"><div dir="auto">${esc(p.text)}</div></div>
      </div>`).join('');
    res.end(`<!doctype html><title>Group ${gid} | Facebook</title><div role="main"><div role="feed">${units}</div></div>`);
  });
  const host = process.env.FIXTURE_HOST || '127.0.0.1';
  return new Promise((ok) => server.listen(Number(process.env.FIXTURE_PORT || 0), host, () => ok({ server, hits, url: `http://127.0.0.1:${server.address().port}` })));
}

export const SESSION = [
  { name: 'c_user', value: '100001', domain: '.facebook.com', path: '/', expires: -1, httpOnly: false, secure: false, sameSite: 'Lax' },
  { name: 'xs', value: 'secret-session', domain: '.facebook.com', path: '/', expires: -1, httpOnly: true, secure: false, sameSite: 'Lax' },
];

// Run directly to serve the fixture for manual / end-to-end tests.
if (import.meta.url === `file://${process.argv[1]}`) {
  const { url } = await startFixture();
  console.log(url);
}
