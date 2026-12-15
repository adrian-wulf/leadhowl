# Contributing

Thanks for helping. Leadhowl is small on purpose; a change that keeps it small is the easiest to merge. Everyone taking part follows the [code of conduct](CODE_OF_CONDUCT.md).

## Setup

You need Node.js 22.9 or newer and Docker (for the database).

```bash
git clone https://github.com/adrian-wulf/leadhowl.git
cd leadhowl
npm ci
cp .env.example .env
```

Fill in `.env`:

- `POSTGRES_PASSWORD` (`openssl rand -hex 24`), `LEADHOWL_SECRET` and `LEADHOWL_API_TOKEN` (`openssl rand -hex 32` each). The server refuses a token or secret shorter than 24 characters or one that looks like a placeholder.
- `DATABASE_URL`: replace `SAME_PASSWORD` with the `POSTGRES_PASSWORD` value. If you set `LEADHOWL_DB_PORT` because port 5432 is taken, use that port here too.

Then:

```bash
npm run db:up        # Postgres in Docker, published on 127.0.0.1
npm run dev:server   # the server with --watch, reads .env; http://localhost:8787
```

A native server listens on `127.0.0.1` unless `HOST` is set. The browser extension builds with `npm run build:extension` (output in `dist/extension`).

`LEADHOWL_FACEBOOK_URL` and `LEADHOWL_COOKIE_DOMAIN` are test hooks that point the readers at local stand-in pages. Leave them unset in real use.

## Tests

```bash
npm run build:extension   # first: two core tests check the built extension
npm test                  # every package
```

- Without a built extension, two core tests are skipped with "run npm run build:extension first".
- The worker's browser tests are skipped unless `CHROMIUM_PATH` points to a Chrome or Chromium binary, for example:
  - macOS: `CHROMIUM_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" npm test`
  - Linux: `CHROMIUM_PATH=/usr/bin/google-chrome npm test`
  - Windows (PowerShell): `$env:CHROMIUM_PATH = "C:\Program Files\Google\Chrome\Application\chrome.exe"; npm test`
- The server's database smoke test runs only when `TEST_DATABASE_URL` names a throwaway Postgres database, for example `TEST_DATABASE_URL=postgres://leadhowl:<password>@localhost:5432/leadhowl_test npm test -w @leadhowl/server`. It creates its own schema and drops it at the end. Never point it at the database with your leads.
- Tests use local stand-ins. They must never call Facebook, a proxy or a paid API.

**CI** runs on every push to `main` and every pull request: on Node 22 and 24, `npm ci`, `npm run build:extension`, a check that Chrome is present (so browser tests cannot be skipped silently), and `npm test` with a Postgres 17 service as `TEST_DATABASE_URL`. A second job builds both Docker images.

## Layout

- `packages/core`: phrase matching, intent grade, page readers, Facebook page data parser, proxy pool, notifiers. No dependencies; runs in the extension, the server, the worker and the tests.
- `apps/server`: Fastify API, scanners, sources, web panel (`public/`), SQL migrations (`migrations/`).
- `apps/extension`: the browser extension (works alone or as a collector for the server).
- `apps/worker`: the optional headless-browser reader for groups that need an account.

## Conventions

- **Tests come with the change.**
- **Code and comments in English.**
- **User-facing text in English and Polish.** The panel's strings are in `apps/server/public/i18n.js`, the extension's in `apps/extension/lib/i18n.js`. Tests check that every string exists in both languages (`apps/server/test/i18n.test.js`, `packages/core/test/core.test.js`).
- **Migrations are forward-only.** A schema change is a new file in `apps/server/migrations/` (next number, for example `016_….sql`). Never edit a migration that has been published: the server records applied migrations by file name and does not run a changed file again.
- **No new dependencies without a reason.** Say in the pull request why the dependency is needed. `packages/core` stays dependency-free.
- **Secrets stay sealed.** Anything secret is stored with `seal()` and never returned by the API or written to logs.
- **Keep it niche-neutral.** No defaults that fit one trade or one language only; make it a setting. (The built-in intent rules are a known exception: they started from one trade. Improvements are welcome.)

## House rules for contributions

Leadhowl reads and notifies. These rules match the [legal notice](README.md#legal-notice-and-responsible-use), and changes that break them will not be merged:

- No posting, commenting, reacting, joining groups or messaging, on any platform.
- No support for fake, bought, rented or borrowed accounts.
- No CAPTCHA solving, no checkpoint handling, no login automation. An account that is asked to sign in again stops until its owner signs in.
- No changes to the worker's browser fingerprint.
- Nothing fetched about people beyond the matched post. The author's name and profile link come from the post itself; no profile visits, friend lists or contact details.

## Issues

- Search the existing issues first. One problem per issue.
- For a bug: what you did, what you expected, what happened, the version (panel footer or `GET /api/health`) or commit, and how you run it (Docker, native, extension only). The issue templates ask for these.
- Remove tokens, cookies, proxy credentials and other people's personal data (names, profile links, post texts) from logs and screenshots before you paste them.
- Security problems go through [SECURITY.md](SECURITY.md), not public issues.

## Licence

Leadhowl is licensed under the GNU Affero General Public License, version 3 only (AGPL-3.0-only); see [LICENSE](LICENSE). Contributions are licensed under AGPL-3.0-only; you keep your copyright. There is no contributor licence agreement and no sign-off requirement.
