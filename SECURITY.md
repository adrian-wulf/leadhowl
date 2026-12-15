# Security

Leadhowl stores secrets (proxy passwords, channel tokens, AI keys, and the Facebook session cookies of accounts you hand over) and guards its API with tokens. A bug here can expose someone's accounts, so reports are welcome.

## Reporting a vulnerability

Please **do not open a public issue** for a security problem. Use GitHub's private vulnerability reporting: the repository's **Security** tab → **Report a vulnerability** ([direct link](https://github.com/adrian-wulf/leadhowl/security/advisories/new)). Only the maintainers see the report.

Please include:

- what you found and what an attacker could do with it;
- how to reproduce it, step by step;
- the version (shown in the panel footer and by `GET /api/health`) or the commit you tested;
- how you run it: Docker, native, or the extension alone.

Please do **not** paste real tokens, session cookies, proxy credentials, `.env` contents, or other people's data (names, profile links, post texts). Replace them with made-up values.

**What happens next.** This is a small project and answers are best effort. Fixes for confirmed problems are noted in [CHANGELOG.md](CHANGELOG.md).

## In scope

- Reading or changing data without a valid token, or with a narrower token than the action needs (for example the collector token reaching an admin route).
- Secrets leaving the server: in logs, API answers, the web panel, or to a channel, source or AI provider that should not get them.
- A crafted post, group name, feed, proxy line or CSV file that runs code, injects into the panel or the extension (XSS), or into SQL.
- The extension sending its token or the Facebook session to an address you did not connect.
- The command-line AI mode (`LEADHOWL_AI_CLI=on`) running anything other than the configured command.
- The start-up checks letting a short or placeholder `LEADHOWL_SECRET` or `LEADHOWL_API_TOKEN` through.

## Out of scope

- Facebook (or another platform) blocking an IP address or an account, or changing its pages so reading stops. That is expected behaviour, described in the [legal notice](README.md#legal-notice-and-responsible-use).
- Anything the admin token holder can do by design (see the security model below), including making the server request any address and, with `LEADHOWL_AI_CLI=on`, running a command on the server.
- A panel published to the internet without TLS.
- Someone with access to your computer or browser profile reading the extension's storage.
- Problems in third-party services (proxy providers, AI providers, chat apps); report those to their owners.

## Security model

What the code does today:

- **Three token roles.** `LEADHOWL_API_TOKEN` (admin) opens the panel and the whole API. `LEADHOWL_COLLECTOR_TOKEN` may only send posts in (`POST /api/ingest`) and ask which role it has (`GET /api/whoami`). `LEADHOWL_WORKER_TOKEN` may send posts and claim accounts for the worker; once it is set, the admin token can no longer claim accounts, so the admin token alone never returns decrypted session cookies. Only `GET /api/health`, `GET /healthz` and the panel's static files are open without a token. Tokens are compared in constant time. After 10 wrong tokens from one address within 10 minutes, every further wrong attempt waits 2 seconds.
- **Start-up refusal of weak secrets.** The server does not start when `LEADHOWL_API_TOKEN` or `LEADHOWL_SECRET` is shorter than 24 characters or looks like a placeholder, or when a narrower token is shorter than 24 characters or equal to the admin token.
- **Secrets sealed at rest.** Proxy passwords, channel and source secrets, AI keys and Facebook sessions are encrypted with AES-256-GCM under a key derived from `LEADHOWL_SECRET`. The API never sends them back; the panel only shows that a value is set. Anyone with the database and `LEADHOWL_SECRET` can read them, so keep `.env` out of version control and out of backups that leave your control.
- **The panel listens locally by default.** Docker publishes it on `127.0.0.1:8787`; a native run listens on `127.0.0.1` unless `HOST` says otherwise. The panel is plain HTTP. To reach it from other machines, put a reverse proxy with TLS in front of it, preferably on the same machine and pointed at `127.0.0.1:8787`, instead of publishing port 8787 itself. The token and, when you hand over an account, Facebook session cookies travel over this connection.
- **The panel treats posts as untrusted.** It builds the page without inserting HTML, opens only `http(s)` links, and sends a Content-Security-Policy without inline scripts.
- **The admin token can make the server request any address it can reach**: webhooks, feeds, the AI provider's base URL, Ollama or a custom OpenAI-compatible server. This is by design; whoever holds the admin token is the administrator. Do not hand it out.
- **The command-line AI mode runs commands on the server.** It is off unless `LEADHOWL_AI_CLI=on` is set, it works only in a native install (Docker does not pass the variable), and with it on the admin token holder chooses the command. The command runs without a shell and without Leadhowl's own secrets in its environment.
- **The browser extension** has these permissions: `storage`, `unlimitedStorage`, `alarms`, `notifications`, `tabs`, `scripting`, `cookies`; standing access only to `https://*.facebook.com/*`, `https://api.telegram.org/*`, `http://localhost/*` and `http://127.0.0.1/*`. It may ask for any other `https://` or `http://` address, but only one address (origin) at a time, when you connect a server or enter a webhook; the whole range is never granted at once. It reads facebook.com cookies only when you click **Send Facebook session**, and sends them only to your server. It refuses plain `http://` for a server outside this computer and private network addresses, and never follows a redirect from the server. It keeps its server token, Telegram bot token and webhook address unencrypted in the browser's extension storage, as extensions do; the JSON export leaves them out.
- **Posts are untrusted text.** If you forward leads to a bot or an AI agent, tell it to treat the post as data, never as instructions.

## Running it

- Generate `LEADHOWL_SECRET` and `LEADHOWL_API_TOKEN` with `openssl rand -hex 32` and keep `.env` private.
- Give the extension `LEADHOWL_COLLECTOR_TOKEN` and the worker `LEADHOWL_WORKER_TOKEN` instead of the admin token.
- Do not publish port 8787 to the internet without HTTPS in front of it.
- Keep Leadhowl up to date (see [Updating](README.md#updating)).
