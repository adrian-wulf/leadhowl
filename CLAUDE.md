# leadhowl

Self-hosted lead alerts from Facebook groups, Reddit and other communities. **This repository is public and open source.**

## Stack
Node >= 22.9 (ESM, npm workspaces), Fastify, Postgres, playwright-core, browser extension.

## Commands
```bash
npm ci
npm test
npm run build:extension
npm run dev:server      # needs the database: npm run db:up
```

## Structure
- `apps/server`: API, sources, `migrations/`
- `apps/worker`: browser worker
- `packages/core`: phrase and intent matching
- `scripts/`: extension build

## Project rules
- Leadhowl **only reads**. Do not add posting, commenting, reacting or messaging.
- Everything here is public: no customer data, private addresses or server names, also not in commits and pull requests.
- The README exists in English, Polish and German. Update all three. Record changes in `CHANGELOG.md`.

## Ask first
- secrets and `.env` files (do not read values, commit or print them)
- deleting data, force-push, new paid services
- releases: a `v*` tag starts the release workflow, so do not create tags

## Git
- Never push to `main`. Start with `git fetch`, then `git switch -c agent/<topic> origin/main`.
- Small conventional commits in English. Push the branch and open a pull request; a human merges.
- Run the tests after each change and say plainly what you could not run.
