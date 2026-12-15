# Changelog

Notable changes to Leadhowl, newest first. The layout follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

**Upgrade notes.** Database migrations run automatically when the server starts and are forward-only: an updated database does not work with an older version. Back up the database before you update (see [Updating](README.md#updating)).

## 0.1.0 - first public release

An early version, still in development. What it does today:

### Reading

- Open Facebook groups are read by the server without an account: one plain HTTP request per group, optionally through the proxy pool, with a daily proxy transfer limit that can be spread over the day, and longer intervals for quiet groups.
- Closed Facebook groups are read through an account that is a member: by the browser extension in your own browser, or by the optional headless worker with one fixed (sticky) proxy per account.
- One group list for open and closed groups, with CSV import, automatic hand-over of closed groups to member accounts, an optional trial period for new groups, removal of groups that bring no leads, and an alert time check with post-to-alert latency statistics.
- Other sources read by the server: Reddit (official API), X (official API), Telegram channels, Hacker News, Mastodon, Bluesky, Lemmy, Discourse, Stack Exchange and RSS/Atom.

### Matching

- Phrase matching that tolerates extra words, any word order and word endings, with exclusions and a rule-based intent grade (English, Polish and German signals).
- Optional AI filter that scores matched posts 0 to 100 against your description of the business. Providers: Anthropic (Claude), OpenAI, Google Gemini, Mistral, Groq, DeepSeek, xAI, OpenRouter, TypeSafe (Jev), Ollama or any OpenAI-compatible endpoint, or a signed-in command-line tool on a native install.

### Alerts

- Channels: Telegram, Discord, Slack, ntfy, e-mail, webhook and OpenBot routines, each with its own phrases and minimum intent grade.
- An alert queue that retries channels which could not take a lead, for up to 24 hours.
- Watchdog: stall notices to the channels, a heartbeat URL and `GET /healthz`.

### Your data

- Delete a lead from the panel inbox (**Delete**) or with `DELETE /api/leads/:id`. Its queued alerts go with it.
- Automatic retention: **Delete leads after N days** removes leads still in New or Hidden; saved and contacted leads stay until you delete them.
- A deleted post does not come back: only a SHA-256 hash of the lead ID is kept, so the same post is not stored or alerted again.

### Server and panel

- Web panel in English and Polish: inbox, phrases, groups, sources, accounts, alert channels, proxy pool and collectors.
- The version and a link to the source code in the panel footer and in `GET /api/health`, which needs no token. `LEADHOWL_SOURCE_URL` points the link at a modified copy's source.
- One proxy pool (HTTP, HTTPS and SOCKS5; SOCKS5 is experimental) with scheduled health checks.
- Three token roles. The admin token (`LEADHOWL_API_TOKEN`) opens the panel and the whole API. The optional collector token (`LEADHOWL_COLLECTOR_TOKEN`) can only send posts in. The optional worker token (`LEADHOWL_WORKER_TOKEN`) can send posts and claim accounts; once it is set, the admin token can no longer claim accounts.
- The server refuses to start when `LEADHOWL_API_TOKEN` or `LEADHOWL_SECRET` is shorter than 24 characters or looks like a placeholder.
- Proxy passwords, channel and source secrets, AI keys and Facebook sessions are stored encrypted with `LEADHOWL_SECRET`. If that value changes, the panel says which stored secret cannot be read instead of failing silently.
- Docker Compose install with Postgres. The panel is published on `127.0.0.1` unless `LEADHOWL_BIND` says otherwise; a native run listens on `127.0.0.1` unless `HOST` says otherwise.

### Browser extension

- Reads Facebook groups only, in your own browser with your own session. Its standing host access is limited to facebook.com, the Telegram API and the local machine; any other address is asked for one at a time.
- Works alone, with its own inbox and alerts (desktop notification, Telegram, one webhook), or as a collector for a server, with an outbox for the time the server is down.
- Read-only: it never posts, comments, reacts, joins groups or messages anyone.
- Shows its version, the licence, a link to the source code and a non-affiliation note. `npm run build:extension` puts the licence text into the build.
