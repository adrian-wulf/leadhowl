# Leadhowl

**English** · [Polski](README.pl.md) · [Deutsch](README.de.md)

Self-hosted lead alerts from Facebook groups, Reddit and other communities. Get a ping when someone asks for what you sell. Read-only, open source.

You give Leadhowl phrases your customers would write ("can anyone recommend a gas engineer", "looking for a bookkeeper") and the groups and communities to watch. It reads new posts, matches them against your phrases, grades whether the author is asking or advertising, can let an AI model score them, and sends the matches to Telegram, Discord, Slack, ntfy, e-mail or a webhook. You open the post and reply yourself.

By [Wulf Code it](https://wulf-code.eu).

> [!WARNING]
> **Read this before you install.** Leadhowl is not affiliated with, endorsed by or connected to Meta, Facebook or any other platform it reads. Reading Facebook automatically, with or without an account, **breaks Facebook's terms**, and depending on where you live and what you do with the posts it may also break the law (for example data-protection law such as the GDPR). You run it at your own risk, and how you use it is your responsibility. Details: [Legal notice](#legal-notice-and-responsible-use).

> **Status: 0.1, early.** Facebook groups work end to end on the server (open groups without an account, closed groups through a member account) and through the browser extension. Not yet tested at scale.

**Leadhowl only reads. It never posts, comments, reacts, joins groups or messages anyone.**

## Contents

- [What reads what](#what-reads-what)
- [Requirements](#requirements)
- [Quick start: server](#quick-start-server)
- [Quick start: browser extension](#quick-start-browser-extension)
- [What it costs](#what-it-costs)
- [Facebook groups on the server](#facebook-groups-on-the-server)
- [Proxies](#proxies)
- [Matching: phrases, exclusions and intent](#matching-phrases-exclusions-and-intent)
- [AI filter (optional)](#ai-filter-optional)
- [Alerts](#alerts)
- [Other sources (server)](#other-sources-server)
- [Accounts and the worker (optional)](#accounts-and-the-worker-optional)
- [The browser extension](#the-browser-extension)
- [Tokens and API](#tokens-and-api)
- [Configuration reference](#configuration-reference)
- [Your data](#your-data)
- [Troubleshooting](#troubleshooting)
- [Features](#features)
- [Roadmap](#roadmap)
- [Repository layout](#repository-layout)
- [Legal notice and responsible use](#legal-notice-and-responsible-use)
- [Licence](#licence)

## What reads what

Four parts read posts. Three of them read Facebook groups:

1. **The server reads open (public) Facebook groups without an account.** One plain HTTP request per group, no browser and no session, optionally through your proxies. The posts are taken from the data Facebook embeds in the page.
2. **The server reads other sources:** Reddit, X, Telegram channels, Hacker News, Mastodon, Bluesky, Lemmy, Discourse, Stack Exchange and RSS/Atom feeds. Some need your own keys; see [Other sources](#other-sources-server).
3. **The browser extension reads groups you are a member of**, in your own Chrome (or another Chromium browser), with your own Facebook session. It either alerts by itself (desktop notification, Telegram, one webhook) or sends the posts it reads to your server, which does the matching and alerting.
4. **The optional worker reads closed groups on the server**, in a headless browser, with a Facebook session you hand over from the extension.

```
 READERS                                     SERVER (Docker)                ALERTS
+------------------------------------+      +-------------------------+     +------------------+
| server: open Facebook groups,      |----->| phrase matching         |---->| Telegram         |
| plain HTTP, no account, proxies    |      | exclusions              |     | Discord, Slack   |
+------------------------------------+      | intent grade            |     | ntfy             |
| server: Reddit, X, Telegram, HN,   |----->| AI filter (optional)    |     | e-mail           |
| Mastodon, Bluesky, Lemmy, ...      |      | inbox (Postgres)        |     | webhook, OpenBot |
+------------------------------------+      | alert queue             |     +------------------+
| extension: groups you belong to,   |----->| web panel               |
| your browser, your session         |      +-------------------------+
+------------------------------------+
| worker (optional): closed groups,  |----->
| headless browser, your session,    |
| one fixed proxy per account        |
+------------------------------------+

 Extension alone, no server:
 your browser reads your groups -> matches locally -> desktop notification, Telegram, one webhook
```

## Requirements

| What | Needed for |
|---|---|
| git | getting the code |
| Docker with Compose v2 (`docker compose`) | the server |
| Node.js 22.9 or newer | building the extension, or running the server natively |
| Chrome, or another Chromium-based browser | the extension |

## Quick start: server

**1. Get the code and create `.env`:**

```bash
git clone https://github.com/adrian-wulf/leadhowl.git
cd leadhowl
cp .env.example .env
```

**2. Fill in three values in `.env`.** Everything else is optional.

| Variable | What it is | Generate it with |
|---|---|---|
| `POSTGRES_PASSWORD` | password of the database Docker creates | `openssl rand -hex 24` |
| `LEADHOWL_SECRET` | encryption key for every secret stored in the database | `openssl rand -hex 32` |
| `LEADHOWL_API_TOKEN` | admin token: you sign in to the panel with it | `openssl rand -hex 32` |

Without openssl, use Node.js: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.

- The server does not start when `LEADHOWL_SECRET` or `LEADHOWL_API_TOKEN` is shorter than 24 characters or looks like a placeholder (for example `change-me-change-me-change-me`). It prints which one and exits.
- Keep a copy of `LEADHOWL_SECRET`. If it changes or gets lost, every stored secret (proxy passwords, channel tokens, AI keys, Facebook sessions) becomes unreadable. See [Changing LEADHOWL_SECRET](#changing-leadhowl_secret).
- `POSTGRES_PASSWORD` is used when the database is first created. Changing it in `.env` later does not change it in the existing database.

**3. Start it:**

```bash
docker compose up -d --build
curl http://localhost:8787/api/health
```

The health answer looks like `{"ok":true,"name":"leadhowl","version":"0.1.0","source":"https://github.com/adrian-wulf/leadhowl"}`. The server starts only after the database is ready, so if `curl` cannot connect right after the first start, wait a few seconds and try again.

**4. Open the panel** at `http://localhost:8787` and sign in with `LEADHOWL_API_TOKEN`. The panel is in English or Polish: it follows your browser, and you can switch in the header. Then:

1. **Phrases:** add the phrases your customers would write, and under **Always ignore** the words that mark posts you never want (for example `hiring`).
2. **Groups:** paste group links, open and closed, one per line, and click **Add groups**.
3. **Alerts:** click **Add channel**, fill it in and click **Send test**.
4. Recommended before you add many groups: on **Groups**, in the **Alert time check** card, set **Proxy transfer limit per day** and **Groups watched at once**. Both are off (0) until you set them. See [Proxies](#proxies).
5. Optional: **Proxies**, **Sources**, the **AI filter** on the **Phrases** tab, **Accounts** for closed groups.

**Ports.** Docker publishes the panel on `127.0.0.1:8787` and the database on `127.0.0.1:5432`, so both are reachable from this computer only.

- If a local Postgres already uses port 5432, `docker compose up` fails because the port is taken. Set `LEADHOWL_DB_PORT` in `.env` (for example `LEADHOWL_DB_PORT=5433`).
- `PORT` in `.env` changes the panel's port on this computer (default 8787). Inside the container it stays 8787.
- `LEADHOWL_BIND` decides the address the panel is published on (default `127.0.0.1`). To reach the panel from other machines, the recommended way is a reverse proxy with TLS (HTTPS) on the same machine, pointing at `127.0.0.1:8787`. If you set `LEADHOWL_BIND=0.0.0.0`, put HTTPS in front of it: the token and, if you hand over an account, Facebook session cookies travel over this port.

To run the server without Docker (Node.js and a database you run), see [CONTRIBUTING.md](CONTRIBUTING.md#setup).

## Quick start: browser extension

The extension works alone (no server needed) or as a collector for your server.

**1. Build it:**

```bash
git clone https://github.com/adrian-wulf/leadhowl.git
cd leadhowl
npm run build:extension
```

No `npm install` is needed for this step: the build script uses only Node.js. The result is in `dist/extension`. Once the first version is tagged, every GitHub release will also carry a ready-built zip (`leadhowl-extension-<version>.zip`); unzip it and load that folder instead.

**2. Load it:** open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and choose `dist/extension`. Use the browser profile that is signed in to Facebook.

**3. Use it alone:**

1. **Phrases & groups:** add phrases and exclusions, then paste group links or click **Fetch my groups from Facebook**.
2. **Alerts & settings:** create a Telegram bot with [@BotFather](https://t.me/BotFather), paste its token, send `/start` to the bot (or add it to a group and send `/start` there), click **Detect chat**, then **Send test**. Desktop notifications are on by default.
3. Click **Scan now**. With **Scan automatically** on, scans repeat every 20 minutes while the browser is open and the computer is awake.

**The scan window must stay visible.** By default a scan opens group pages in a separate browser window. Do not cover that window completely with other windows: the browser stops drawing a fully covered window, the page then loads only its first posts, and the scan reports "the scan window was covered, so the page loaded only its first posts".

**4. Or connect it to your server:**

1. In `.env` set `LEADHOWL_COLLECTOR_TOKEN` (generate it like the other tokens) and run `docker compose up -d` so the server picks it up.
2. In the extension: **Alerts & settings → Leadhowl server**: enter the **Server address** (for example `http://localhost:8787`) and, as **API token**, the collector token. Click **Connect**. For an address other than `localhost` or `127.0.0.1`, the browser asks once for permission to reach it.
3. The admin token (`LEADHOWL_API_TOKEN`) is needed in the extension only to hand over a Facebook session for the worker (**Send Facebook session**). The collector token can only send posts in, so a copy that leaks from the browser gives nothing else away.

A server outside your own network must use `https://`; the extension refuses plain `http://` for anything but this computer and private network addresses. Connected, the extension reads groups and sends the posts to the server; the matches appear in the server panel, not in the extension's inbox. If the server cannot be reached, the posts wait in the extension and go with the next scan.

## What it costs

Leadhowl has no paid edition. The only costs are optional third-party services: proxies, AI providers, and the machine you run it on.

| What | Extra cost | Works with |
|---|---|---|
| Phrases, exclusions, rule-based intent grade | none | extension alone and server |
| Groups you are a member of, read in your browser | none | extension alone, or extension + server |
| Open Facebook groups without an account, from the server's own IP | none, within the limits below | server |
| Open groups read regularly, more than a few | a rotating residential proxy (paid) | server |
| Closed groups read on the server (worker) | none; proxies optional | server + worker |
| Desktop notifications | none | extension alone |
| Telegram, one webhook | none | extension alone and server |
| Discord, Slack, ntfy, e-mail, OpenBot, several channels with their own phrases | none from Leadhowl (e-mail needs an SMTP account) | server |
| Reddit, Telegram channels, Hacker News, Mastodon, Bluesky, Lemmy, Discourse, Stack Exchange, RSS | none from Leadhowl; Reddit and Bluesky need your own credentials | server |
| X | a paid X developer plan | server |
| AI filter with a local model (Ollama, LM Studio) | none (your hardware) | server |
| AI filter with a hosted provider | the provider's prices | server |

### Limits of reading open groups without a proxy

Facebook limits how many logged-out page requests one IP address may make. From a single home IP, expect on the order of a hundred group reads a day, arriving in bursts: a few dozen reads, then the login page for several hours. When the server's own IP gets the login page, Leadhowl rests it for 30 minutes at a time and tries again.

For regular reading of more than a few groups, a rotating residential proxy is in practice required. Datacenter proxies are generally shown the login page on the first read.

## Facebook groups on the server

Panel → **Groups**. Paste every group link here, open and closed; the server works out which is which.

- **Adding groups.** Paste links (`https://www.facebook.com/groups/<id or name>`) or bare group IDs, one per line, and click **Add groups**. Up to 5000 at a time. **Import CSV…** takes any CSV, TSV or text export: every row with a group link or a numeric ID is added, and the first other cell that is text (not a link or a number) becomes its name.
- **Open groups** are read without an account: one request per group, every *N* minutes (**every … min**, default 10, from 2 to 1440), with up to *parallel* groups read at the same time (default 3, from 1 to 20). One request sees only the posts Facebook embeds in the first page, so a busy group needs a short interval.
- **Closed groups** are handed to an account automatically: the signed-in account with the fewest groups. The worker reads them. If that account is not a member, the next account is tried; with none left the group shows "closed — add an account that is a member". The **Read by** column lets you pick the account by hand. See [Accounts and the worker](#accounts-and-the-worker-optional).
- **The first read of a group only fills the inbox**, so you are not flooded with old posts. Alerts are for posts that appear after it.
- **Quiet groups are read less often.** Each group remembers the posts it showed last time. A read with nothing new doubles that group's interval, up to ×8 by default (**Read quiet groups less often, up to**, from 1 to 32); a new post brings it back to normal.
- **Post age.** Posts older than 24 hours are ignored, from every source (**Ignore posts older than**, from 0 to 720 hours, 0 = no limit).
- **Check a group** reads one group now, without storing posts or leads (its transfer still counts), and shows what the server sees. Useful to test a proxy list.
- **Alert time check** (top of the page): set the target (**Alert within**, default 40 minutes) and the panel shows open and closed groups, healthy proxies, the measured time of one full cycle and the worst case from post to alert (interval + cycle). It warns when the worst case is over the target (and which *parallel* value or interval would fix it), when groups were not read within the target, and when groups are failing. Below it: post → found → alert times per source over the last 7 days (median and 90th percentile), measured from the time shown on the post.
- `LEADHOWL_PUBLIC_SCAN=off` in `.env` turns the open-group reader off.

### Groups earn their place

These settings are in the **Alert time check** card. All are off (0) by default.

- **Groups watched at once** (0 = all, up to 5000): the rest wait in a queue.
- **Trial** (hours, 0 = off, up to 720): a group's trial starts with the first read that reaches it. A group that was read at least 3 times and brought no lead of medium or high intent (or no lead the AI filter passed) during its trial is removed, and the next waiting group starts. A closed group that still has no account after the trial is removed too.
- **Remove a proven group after** (days, 0 = never, up to 365): a group that once brought leads is removed after this many days without a new one.
- **Waiting groups first / last, when the name contains:** comma-separated name fragments (for example `jobs, hiring` first, `buy and sell` last). They only order the waiting groups; nothing is removed by name.
- Removed groups stay in the list with the reason (shown with **Show removed**) and a button to bring them back. Importing them again does not bring them back. Pausing a group by hand also takes it out of the rotation.

The trial depends on the intent grade, which knows only some languages and started from one trade: read the limit in [Matching](#matching-phrases-exclusions-and-intent) before you turn it on.

## Proxies

Panel → **Proxies**: one pool for everything. Paste one proxy per line, optionally with a country (two letters, for example `GB`) and a label, and click **Add proxies**.

| Format | Example |
|---|---|
| `host:port:user:pass` | `proxy.example.net:8000:user:secret` |
| `http://user:pass@host:port` | `http://user:secret@proxy.example.net:8000` |
| `https://user:pass@host:port` | `https://user:secret@proxy.example.net:8443` |
| `socks5://user:pass@host:port` | `socks5://user:secret@proxy.example.net:1080` |

User and password are optional. Passwords are stored encrypted and never sent back to the browser. SOCKS5 works but is marked experimental: the server uses an HTTP library whose SOCKS5 support is still experimental, so HTTP proxies are the well-trodden path. SOCKS4 is not supported.

**How proxies are used:**

- **Open groups rotate** through the healthy proxies. A proxy that gets Facebook's login page or an error rests for 30 minutes; the read moves on to the next proxy (up to three tries per group read).
- **A rotating gateway** (a proxy address that gives a new IP per request; recognised by `rotat` in the user name or the label, for example a user name ending in `-rotate`) is used instead of the other proxies and is never rested. A pool with a single proxy is not rested either.
- **The server's own IP first.** By default the server reads from its own IP and uses proxies only while Facebook makes that IP rest (**Read from this server's own IP first**, on by default). This saves proxy transfer. If you turn it off, the server tries its own IP once when every proxy got the login page, as long as **When every proxy gets the login page, try once from this server's own IP** is on (it is by default).
- **Accounts get a sticky proxy:** the same proxy every time, from the account's country first. If it fails, the account pauses instead of switching IP. See [Accounts and the worker](#accounts-and-the-worker-optional).
- **Sources** can go through the pool too (Reddit, Telegram, Discourse and RSS: tick **through the proxy pool**).

**Daily budget.** On **Groups** → **Alert time check**, **Proxy transfer limit per day** is in MB. **It is 0 (no limit) until you set it; we recommend setting it**, together with **Groups watched at once**. With **Spread the daily proxy limit over the day** (on by default) a 24th of the limit opens every hour, counted from midnight UTC, so the evening still has transfer. When the allowance is used up, groups are read only from the server's own IP until it opens again; OpenBot channels get a notice once a day when the whole limit is used. The card shows today's and the last 30 days' transfer and how often each group gets read within the limit.

**Health check.** The server checks every proxy every 10 minutes (`LEADHOWL_PROXY_CHECK_MINUTES`, 0 = off) by requesting `LEADHOWL_PROXY_CHECK_URL` (default `https://www.gstatic.com/generate_204`) through it. Any HTTP answer counts as working. Two failures in a row mark a proxy down; one success brings it back and resumes accounts that were paused because of it. **Check**, **Check all** and **Mark working** in **Proxies** do it by hand.

### Buying proxies and a cost example

1. Choose a **rotating residential** proxy (home addresses, a new address per request) or a mobile one. Datacenter proxies are generally shown the login page on the first read; when that happens to every proxy, the panel says so.
2. Panel → **Proxies**: paste the lines in one of the formats above, then **Check all**.
3. Panel → **Groups** → **Alert time check**: set **Proxy transfer limit per day**, so a plan billed by transfer is not used up in one day, and **Groups watched at once**.

**Transfer.** One read of a group downloads about 200 KB (compressed). Example: 20 groups every 10 minutes is 20 × 144 reads a day × 0.2 MB, about 600 MB a day at most. The real proxy transfer is usually lower, because quiet groups are read less often and the server's own IP is used first while Facebook allows it.

## Matching: phrases, exclusions and intent

Panel → **Phrases** (in the extension: **Phrases & groups**).

- **Phrases** are what your customers write. Each phrase is a separate alternative. A phrase matches when all its words appear in the post close together (up to six other words in between), in any order. Case and accents are ignored, and word endings are tolerated: words of five letters or more match by their stem, so `need gas engineer` matches "I need a good gas engineer", and Polish `polecicie księgową` matches other forms of the same words. Four-letter words also match longer words that start with them (`need` matches "needs"); words shorter than four letters must match exactly.
- **Always ignore** (exclusions): a post containing an exclusion is dropped even if it matches a phrase. An exclusion matches when each of its words appears anywhere in the post, also inside a longer word (`intern` catches "internship").
- **Intent grade.** Every match gets a grade from built-in rules: **Request** (high), **Possible** (medium; the extension calls it **Maybe**) or **Noise** (low). A first-person request ("I'm looking for", "can anyone recommend", "szukam", "ich suche") adds 3 points and a question mark 1; offer signals ("we offer", "DM me", "my portfolio") subtract 2 each and ad-tone signals ("your business") 1 each. 3 points or more is a request, 1 or 2 is possible. The grade decides which leads reach channels with a minimum grade and whether a group survives its trial.

> [!IMPORTANT]
> The built-in intent rules know English, Polish and German only, and their signal lists started from one trade (web development). For other languages or trades, keep your channels on **everything**, leave the group trial off, or use the [AI filter](#ai-filter-optional).

## AI filter (optional)

Panel → **Phrases** → **AI filter (optional)**. Describe what you sell and to whom in **What you sell and to whom**. A language model then reads each post that matched a phrase and scores 0 to 100 how likely the author is a customer. Leads below **Minimum score** (default 60) go to **Hidden** and send no alert; the score and a one-sentence reason show in the inbox. A lead that passes reaches every channel that takes its phrase, whatever the channel's minimum grade.

- Only posts that matched a phrase are sent, so the cost follows the number of leads, not the number of posts read. The model gets the group name, the matched phrase and the post text (up to 2000 characters), not the author's name.
- If the provider fails, leads are alerted as usual and the error shows in the panel: the filter never drops a lead silently.
- **Try a post** scores a pasted post with the current settings. **load models** lists the models your key can use; the model field also takes any model ID by hand.
- Results depend on the model you pick. Try a few real posts before you rely on it.

Pick a provider and paste its key (stored encrypted, one per provider, so switching keeps them), or set its environment variable in `.env`:

| Provider | Key or setting |
|---|---|
| Anthropic (Claude) | `ANTHROPIC_API_KEY` |
| OpenAI | `OPENAI_API_KEY` |
| Google Gemini | `GEMINI_API_KEY` |
| Mistral, Groq, DeepSeek, xAI | `MISTRAL_API_KEY`, `GROQ_API_KEY`, `DEEPSEEK_API_KEY`, `XAI_API_KEY` |
| OpenRouter | `OPENROUTER_API_KEY` (many models with one key) |
| TypeSafe (Jev) | `TYPESAFE_API_KEY`; see [below](#jev-typesafe-step-by-step) |
| Ollama (local) | no key; default `http://localhost:11434/v1` |
| OpenAI-compatible (custom URL) | the server's base URL, usually ending in `/v1` (LM Studio, vLLM, LocalAI, a company gateway), key optional |
| Command-line tool (subscription) | a command-line tool installed and signed in on the server's machine; see below |

**Ollama and Docker.** From the Docker container, Ollama on the same machine is usually `http://host.docker.internal:11434/v1`. On Linux, Ollama must listen on an address the container can reach (start it with `OLLAMA_HOST=0.0.0.0`); keep port 11434 closed in your firewall.

**Command-line tools.** The provider *Command-line tool* runs a program on the server (presets for Gemini CLI and Codex CLI): the prompt goes to its input, and the JSON answer is read from its output. Because it runs programs on the server, it is off unless `LEADHOWL_AI_CLI=on` is set, and it works only in a native install (`npm run dev:server`, see [CONTRIBUTING.md](CONTRIBUTING.md#setup)): the Docker image does not contain your tool or its login, and Docker does not pass this variable to the container. With it on, whoever holds the admin token can choose the command the server runs. The command runs without a shell and without Leadhowl's own secrets in its environment. Each provider's terms decide whether a consumer subscription may be used this way; check them.

### Jev (TypeSafe) step by step

Jev is one of the options. It is a classifier, not a chat model: for each post it picks one of three answers and gives each a probability. The score is the probability of the first answer ("customer") × 100. Leadhowl sends one request per post.

1. Get a key at [console.typesafe.ai/keys](https://console.typesafe.ai/keys).
2. Panel → **Phrases** → **AI filter**: **Provider** "TypeSafe (Jev)", model `jev-1.14.0`, paste the key.
3. In **What you sell and to whom**, describe the business in 2 to 4 sentences: what you do, who is a customer, who is not.
4. Set **Minimum score** and tick **on**. The default is 60; because Jev's score is a probability, a lower start (for example 30) may suit it better. Adjust it with **Try a post**.

**What Jev sorts by.** Under this heading you can describe each of the three answers in your own words, in any language. An empty field keeps the built-in text (shown in grey).

| Answer | What to write | Example for a plumber |
|---|---|---|
| **Passes (counts as a lead)** | who is a lead for you | "The author has a leak or is planning a renovation and is looking for a plumber, or asks for a recommendation or a price." |
| **Rejected: an offer or an ad** | who is advertising | "The author offers plumbing services, sells equipment or is looking for a job." |
| **Rejected: anything else** | everything else | "Questions about fixing something yourself, group announcements, other topics." |

Tips:

- Write concretely and from the author's point of view ("The author is looking for…", "The author offers…").
- Put borderline cases where you want them to go, for example "a question about the price alone also passes".
- Check the settings with **Try a post**: paste a real post and look at the score.
- Too many ads pass: raise the minimum score. Good posts get hidden: lower it, or make the first answer more precise.

## Alerts

Panel → **Alerts** → **Add channel**. Add as many channels as you like. Each channel can take only some phrases (none ticked = every phrase) and a **Minimum** grade: **everything**, **possible and requests** or **requests only**.

| Channel | What you enter |
|---|---|
| Telegram | bot token from [@BotFather](https://t.me/BotFather), then **Detect chat** (private chat or group) |
| Discord | channel webhook URL (Channel settings → Integrations → Webhooks) |
| Slack | incoming webhook URL |
| ntfy (phone push) | topic URL, for example `https://ntfy.sh/your-long-random-topic`, and an access token for a protected topic |
| Webhook | any URL; optional header name and value (for example for authentication); see [Webhook payload](#webhook-payload) |
| OpenBot | URL and signing secret of a webhook routine on [OpenBot](https://openbot.run); optionally one event per scan |
| E-mail (SMTP) | SMTP host, port, TLS, user, password, from, to; one e-mail per batch of leads |

Tokens, webhook URLs, the ntfy token, header values, signing secrets and passwords are stored encrypted and never sent back to the browser.

**ntfy:** on a public ntfy server the topic name is the only protection. Anyone who knows it can read your alerts, which contain the author's name and the post. Use a long random topic name, a protected topic with a token, or your own ntfy server.

**What a message looks like** (Telegram, Discord, Slack; e-mail uses the same text):

```
🔔 "recommend gas engineer" · Example Home Repairs Group
https://www.facebook.com/groups/example-home-repairs/posts/1111111111111111/

Alex Example: Can anyone recommend a gas engineer for a boiler service next week?
```

The post text is cut at 700 characters in these messages (3000 in ntfy). An e-mail with one lead has the subject `Leadhowl: "<phrase>" · <group>`; with several, `Leadhowl: <n> new leads`.

### Alert queue

Every lead waits in a queue per channel until the channel takes it. When a channel fails (host offline, wrong token), its leads are tried again after 1, 5, 15, 60 and 180 minutes, then every 6 hours. A lead is given up after 8 failed tries, and a lead still not delivered after 24 hours expires. The channel card shows how many leads wait and how many were not delivered in the last 7 days.

### Know when it stops

- **Stall notice.** When no group or source has been read for 3 hours (`LEADHOWL_STALL_HOURS`, 0 = off), every enabled channel except e-mail gets a short message, and another one ("Leadhowl: reading again.") when reading resumes. E-mail channels get no notices. Typical causes: every proxy resting or down, the daily proxy limit used up, Facebook showing the login page to every address.
- **Heartbeat.** Set `LEADHOWL_HEARTBEAT_URL` to a push URL from an uptime monitor (for example [healthchecks.io](https://healthchecks.io) or Uptime Kuma). Leadhowl calls it every 5 minutes while reading works. When the calls stop, because reading stalled, the database is down or the whole machine is off, that monitor alerts you. This is the only check that still works when the server itself is down.
- **`GET /healthz`** needs no token and answers 200 while the database responds and reading is not stalled, 503 otherwise. Point an uptime monitor at it. Docker's own health check uses `/api/health` (database only), and the containers restart by themselves (`restart: unless-stopped`).

### Webhook payload

The **Webhook** channel sends one `POST` per lead with `Content-Type: application/json`, plus your optional header. There is no signature on this channel. The field names up to and including `timestamp` follow the webhook of Groups Watcher, another tool that watches Facebook groups, so automations built for it (n8n, Make, Zapier) keep working; the rest are Leadhowl's own.

```json
{
  "message": "New post in Example Home Repairs Group",
  "data": {
    "group_name": "Example Home Repairs Group",
    "group_id": "example-home-repairs",
    "group_url": "https://www.facebook.com/groups/example-home-repairs/",
    "poster_name": "Alex Example",
    "poster_url": "https://www.facebook.com/alex.example",
    "post_url": "https://www.facebook.com/groups/example-home-repairs/posts/1111111111111111/",
    "post_id": "1111111111111111",
    "post_type": "regular_post",
    "body": "Can anyone recommend a gas engineer for a boiler service next week?",
    "images": [],
    "videos": [],
    "timestamp": "2026-12-15T09:41:07.000Z",
    "posted_at": "2026-12-15T09:32:00.000Z",
    "platform": "facebook",
    "phrase": "recommend gas engineer",
    "label": "High",
    "reason": "recommend, can anyone",
    "intent": "high",
    "intent_score": 4,
    "intent_reason": "request: recommend, can anyone"
  }
}
```

- `poster_url` is the author's profile link as shown on the post, so you can see who asked before you reply. It is empty when the reader got none: posts from the other sources, and posts read by the worker.
- `group_url` is filled for Facebook groups only. `group_id` is the Facebook group ID, or `source:<n>` for the other sources. `posted_at` is `null` when the source gives no time. `label` is `High`, `Medium` or `Low`.
- Stall notices reach a webhook as `{ "message": "...", "data": { "type": "notice", "kind": "stalled", "timestamp": "..." } }` (`kind` is `stalled` or `recovered`).

**OpenBot** gets the same fields inside a signed event:

- `leadhowl.lead`: one lead. `data` holds `lead_id`, the fields above, `ai_score` and `ai_reason`.
- `leadhowl.leads`: with **One event per scan with all new leads** ticked, up to 100 leads in one event: `data` is `{ "count": n, "leads": [ ... ] }`.
- `leadhowl.notice`: Leadhowl's own messages (stall, recovery, used-up proxy limit): `data` is `{ "kind": "...", "message": "..." }`.
- The event itself is `{ "type": "leadhowl.lead", "occurredAt": "<ISO time>", "data": { ... } }`.

Headers sent with every OpenBot request:

| Header | Value |
|---|---|
| `X-OpenBot-Timestamp` | Unix time in seconds |
| `X-OpenBot-Delivery-Id` | `leadhowl-` followed by 32 hex characters derived from the lead IDs, so a repeat of the same leads has the same ID |
| `X-OpenBot-Signature` | `sha256=` followed by the lowercase hex HMAC-SHA256 of `<timestamp>.<delivery id>.<body>`, keyed with the signing secret |

When the OpenBot host answers 429 or 503, Leadhowl retries once after a short pause, and after that the alert queue takes over.

**The extension's own webhook** (extension without a server) sends a simpler body for each group scan that found new leads: `{ "event": "new_leads", "count": 1, "leads": [ ... ] }`, where each lead has `id`, `source`, `where`, `author`, `url`, `text`, `ts` and `foundAt` (milliseconds since 1970), `phrase`, `intent` (`score`, `grade`, `signals`), `status` and `note`. It has no signature and no extra header.

## Other sources (server)

Panel → **Sources** → **Add source**. Each source has its own settings and interval (**every … min**, default 15, minimum 2). Matches go through the same phrases, exclusions, AI filter and alerts. The first read of a new source fills the inbox without sending alerts. **Run now** reads a source immediately. `LEADHOWL_SOURCES=off` turns all of them off.

| Source | What it reads | Needs | Proxy pool |
|---|---|---|---|
| Reddit | newest posts in chosen subreddits, or Reddit search (within the subreddits if given) | an app at reddit.com/prefs/apps (type "script"): its ID and secret | yes |
| X (Twitter) | recent search (last 7 days), reposts skipped | a bearer token from a paid developer plan at developer.x.com (the free plan cannot search) | no |
| Telegram | public channels through their t.me/s/ web preview | nothing; only channels with a public username have a preview | yes |
| Hacker News | stories and comments matching a query (Algolia search API) | nothing | no |
| Mastodon | a hashtag timeline on any instance | nothing | no |
| Bluesky | post search | your handle and an app password (Settings → Privacy and security → App passwords), never your main password | no |
| Lemmy | newest posts of communities and/or search, any instance | nothing | no |
| Discourse | newest posts of any public Discourse forum | nothing | yes |
| Stack Exchange | newest questions on a site, by tag and/or search | nothing; an optional free key from stackapps.com raises the limit from 300 to 10,000 requests a day | no |
| RSS / Atom | any feed: Google Alerts, forums, blogs, job boards | the feed URL | yes |

**Reddit** is read through Reddit's official API only. Check Reddit's Data API terms: commercial use may need Reddit's approval.

Requests to Reddit, Telegram, Lemmy, Discourse and RSS feeds identify themselves with the User-Agent `Leadhowl/<version> (self-hosted social listening; +<source link>)`. Source secrets are stored encrypted and never sent back to the browser.

## Accounts and the worker (optional)

> [!CAUTION]
> This is the riskiest mode for the account. A session you hand over is full access to that Facebook account. Expect re-login prompts, and possibly a restricted or disabled account. Use only your own account.

Instead of keeping a browser open on your computer, the **worker** reads closed groups on the server, in a headless browser:

```bash
docker compose --profile worker up -d --build
```

1. Panel → **Accounts** → **New Facebook account**: give it a name and a country (two letters). The country decides which proxy it gets first.
2. Give it groups: either paste closed groups on **Groups** (they are handed to an account automatically), or paste links in the account's card and click **Add groups**.
3. In the extension, in the browser profile signed in to that Facebook account: **Alerts & settings → Leadhowl server**, connected with the admin token, pick the account and click **Send Facebook session**. The extension reads that profile's facebook.com cookies only at this moment and sends them only to your server. The server stores them encrypted with `LEADHOWL_SECRET`. Use HTTPS when the server is not on your own network.
4. The worker asks the server every 60 seconds for accounts that are due (each account every 20 minutes by default, minimum 5), opens their groups one after another (4 seconds apart) and reports the posts like any other collector.

**Proxy per account.** The account card's **Proxy** setting is **sticky (same IP)** by default: the first time, the account gets the least-used healthy proxy, from its own country first, and keeps it. If that proxy fails, the account shows "proxy down" and pauses instead of switching to another IP; it resumes when the proxy works again. **rotating** and **direct** are the other choices. With no proxies in the pool, the worker connects directly.

**When Facebook asks to sign in again,** the account shows "needs sign-in" and stops. Sign in to Facebook in your browser yourself and send the session again. Leadhowl never enters a password and never handles checkpoints.

**Language of the account.** Use Facebook in English, Polish or German on worker accounts: the worker expands long posts by clicking "See more", and it knows that button only in those languages. In other languages long posts stay cut and phrases in the hidden part are missed.

Worker settings (`.env`): `LEADHOWL_WORKER_PARALLEL` (accounts read at the same time, default 1), `LEADHOWL_POLL_SECONDS` (60), `LEADHOWL_SCROLLS` (how often each group page is scrolled, 2), `LEADHOWL_PAGE_DELAY_MS` (4000), `LEADHOWL_WORKER_NAME` (`worker`). Set `LEADHOWL_WORKER_TOKEN` to give the worker its own token: then only the worker can fetch decrypted sessions, and the admin token cannot.

SOCKS5 proxies with a user name and password work for the worker too: the browser cannot use them directly, so the worker bridges them through a local proxy bound to 127.0.0.1.

## The browser extension

The extension reads Facebook groups only. Reddit, X and the other sources exist on the server only.

**Tabs:** **Inbox**, **Phrases & groups**, **Alerts & settings**, and the **Scan now** button.

**Settings** (**Alerts & settings**):

| Setting | Default | What it does |
|---|---|---|
| Scan automatically, every (minutes) | on, 20 | minimum 5; scans run only while the browser is open and the computer is awake |
| How far back (hours) | 72 | older posts are skipped where the page shows a date |
| Page scrolls | 3 | more scrolls, more posts per group, longer scan |
| Windows scanning at once | 2 | 1 to 4; more windows, a faster cycle, more traffic from one account |
| Where to open pages during a scan | separate background window | the other choice is an inactive tab in the current window |
| Language | follows the browser | English or Polish |

**Alerts without a server:** desktop notifications (on by default), Telegram, and one webhook; **Notify about** sets the minimum grade. **Data:** **Export CSV**, **Export JSON (with settings)** (tokens and the webhook address are left out) and **Clear inbox**. The bottom of the page shows the version, the licence, a link to the source code and the non-affiliation note.

### Extension permissions

| Permission or host | Why | When it is used |
|---|---|---|
| `storage`, `unlimitedStorage` | settings, the local inbox and the outbox for the server | always |
| `alarms` | the scan timer | when automatic scans are on |
| `notifications` | desktop alerts | when a new lead is found and desktop notifications are on |
| `tabs`, `scripting` | open group pages in the scan window and read the posts on them | during a scan, and for **Fetch my groups from Facebook** |
| `cookies` | read the facebook.com cookies of this profile | only when you click **Send Facebook session**, and sent only to your server |
| `https://*.facebook.com/*` | read group pages | during a scan |
| `https://api.telegram.org/*` | send Telegram alerts | when a Telegram bot is set |
| `http://localhost/*`, `http://127.0.0.1/*` | reach a Leadhowl server on this computer | when connected to such a server |
| optional `https://*/*`, `http://*/*` | reach your server or webhook at another address | never granted as a whole: the browser asks for each address (origin) when you connect a server or enter a webhook |

## Tokens and API

| Token | Who uses it | What it may call |
|---|---|---|
| `LEADHOWL_API_TOKEN` (admin) | you, in the panel; scripts | everything, except the worker routes once a worker token is set |
| `LEADHOWL_COLLECTOR_TOKEN` (optional) | browser extensions | `POST /api/ingest` and `GET /api/whoami` only |
| `LEADHOWL_WORKER_TOKEN` (optional) | the worker | `POST /api/ingest`, `GET /api/whoami`, `POST /api/worker/claim`, `POST /api/worker/report` |

- The narrower tokens must be at least 24 characters and differ from the admin token, or the server does not start.
- Send the token as `Authorization: Bearer <token>`. After 10 wrong tokens from one address within 10 minutes, every further wrong attempt waits 2 seconds. A correct token is never delayed.
- Open without a token: `GET /api/health` (database check, version and source link: `{"ok":true,"name":"leadhowl","version":"0.1.0","source":"..."}`), `GET /healthz` (see [Know when it stops](#know-when-it-stops)) and the panel's static files.

Main routes (admin token unless noted):

| Method | Route | What it does |
|---|---|---|
| `GET` | `/api/leads?status=new` | inbox: `new`, `saved`, `contacted`, `hidden` or `all`; returns the newest 300 for that status |
| `PATCH` | `/api/leads/:id` | set `status` and/or `note` |
| `DELETE` | `/api/leads/:id` | delete one lead for good (see [Your data](#your-data)); `404` when there is no such lead |
| `GET`, `PUT` | `/api/settings` | phrases, exclusions, group settings, post age, lead retention, AI filter (keys are write-only) |
| `GET`, `POST` | `/api/public-groups` | the group list; `POST { "links": [...] }` or `{ "groups": [{ "link": "...", "name": "..." }] }`, up to 5000 |
| `PATCH` | `/api/public-groups/:id` | pause or resume a group, choose the account that reads it |
| `GET` | `/api/public-groups/health` | the alert time check |
| `POST` | `/api/public-groups/test` | read one group now without saving: `{ "link": "..." }` |
| `GET`, `POST` | `/api/proxies` | the proxy pool; `POST { "proxies": ["host:port:user:pass"], "country": "GB", "label": "..." }` |
| `PATCH`, `DELETE` | `/api/proxies/:id` | change or remove one proxy |
| `POST` | `/api/proxies/check`, `/api/proxies/:id/check` | health check now |
| `GET`, `POST` | `/api/channels` | alert channels (secrets are write-only); `POST /api/channels/:id/test` sends a test |
| `PATCH`, `DELETE` | `/api/channels/:id` | change or remove one channel |
| `GET`, `POST` | `/api/sources` | other sources; `POST /api/sources/:id/test` (read only), `/run` (read, store, alert) |
| `PATCH`, `DELETE` | `/api/sources/:id` | change or remove one source |
| `GET`, `POST` | `/api/accounts` | accounts for the worker; `PUT /api/accounts/:id/session` takes a session |
| `PATCH`, `DELETE` | `/api/accounts/:id` | change or remove one account |
| `POST` | `/api/ai/test`, `/api/ai/models` | score a sample post; list the models a key can use |
| `GET` | `/api/stats/latency?days=7` | post → found → alert times per source (1 to 90 days) |
| `GET` | `/api/collectors`, `/api/targets` | which collectors reported, which groups and sources were read |
| `POST` | `/api/ingest` | admin, collector or worker token. Collectors send raw posts: `{ "collector", "platform", "target": { "externalId", "name" }, "posts": [{ "id", "url", "text", "author", "authorUrl", "where", "ts" }] }`, up to 500 posts and 1 MiB of JSON per request; the server matches, stores and alerts |

## Configuration reference

All in `.env`; `.env.example` lists every setting with its default. The variables only tests use (`TEST_DATABASE_URL`, `LEADHOWL_FACEBOOK_URL`, `LEADHOWL_COOKIE_DOMAIN`) are described in [CONTRIBUTING.md](CONTRIBUTING.md). In Docker, the variables are passed to the containers one by one (see `docker-compose.yml`), not as a whole file.

| Variable | Default | What it does |
|---|---|---|
| `POSTGRES_PASSWORD` | (required for Docker) | database password, set when the database is first created |
| `DATABASE_URL` | (required natively) | `postgres://leadhowl:<password>@localhost:5432/leadhowl` for native runs; Docker builds its own |
| `LEADHOWL_DB_PORT` | `5432` | Docker: the port on 127.0.0.1 where Postgres is published |
| `LEADHOWL_SECRET` | (required) | encryption key for stored secrets; at least 24 characters, not a placeholder |
| `LEADHOWL_API_TOKEN` | (required) | admin token; at least 24 characters, not a placeholder |
| `LEADHOWL_COLLECTOR_TOKEN` | empty | token that may only send posts in |
| `LEADHOWL_WORKER_TOKEN` | empty | token for the worker; when set, only it can fetch decrypted sessions |
| `PORT` | `8787` | Docker: the panel's port on this computer. Native: the port the server listens on |
| `LEADHOWL_BIND` | `127.0.0.1` | Docker: the address the panel is published on |
| `HOST` | `127.0.0.1` | native runs: the address the server listens on (the Docker image sets `0.0.0.0` inside the container) |
| `LOG_LEVEL` | `info` | `fatal`, `error`, `warn`, `info`, `debug`, `trace` or `silent` |
| `LEADHOWL_PUBLIC_SCAN` | `on` | `off` turns the open-group reader off |
| `LEADHOWL_SOURCES` | `on` | `off` turns the other sources off |
| `LEADHOWL_PROXY_CHECK_MINUTES` | `10` | minutes between proxy health checks; `0` = off |
| `LEADHOWL_PROXY_CHECK_URL` | `https://www.gstatic.com/generate_204` | address requested through each proxy to check it |
| `LEADHOWL_STALL_HOURS` | `3` | hours without any read before the stall notice; `0` = off |
| `LEADHOWL_HEARTBEAT_URL` | empty | URL called every 5 minutes while reading works |
| `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, `MISTRAL_API_KEY`, `GROQ_API_KEY`, `DEEPSEEK_API_KEY`, `XAI_API_KEY`, `OPENROUTER_API_KEY`, `TYPESAFE_API_KEY` | empty | AI provider keys (can also be pasted in the panel) |
| `LEADHOWL_AI_CLI` | `off` | `on` allows the command-line AI provider; native install only |
| `LEADHOWL_WORKER_NAME` | `worker` | the worker's name in the list of collectors |
| `LEADHOWL_WORKER_PARALLEL` | `1` | accounts the worker reads at the same time |
| `LEADHOWL_POLL_SECONDS` | `60` | seconds between the worker's requests for due accounts |
| `LEADHOWL_SCROLLS` | `2` | how often the worker scrolls each group page |
| `LEADHOWL_PAGE_DELAY_MS` | `4000` | pause between two groups of one account |
| `LEADHOWL_SERVER_URL` | `http://server:8787` | the server's address as the worker sees it; a native worker needs for example `http://localhost:8787` |
| `CHROMIUM_PATH` | empty | native worker runs and the worker's browser tests: path to a Chrome or Chromium binary |
| `LEADHOWL_SOURCE_URL` | `https://github.com/adrian-wulf/leadhowl` | link to the source code of the copy you run; shown in the panel footer and `/api/health`, and sent in the sources' User-Agent. Point it at your fork if you run a modified copy |

In Docker the worker receives `LEADHOWL_WORKER_TOKEN` if set, otherwise the admin token, as its own `LEADHOWL_API_TOKEN`.

## Your data

**What is stored where:**

| Data | Where | How long |
|---|---|---|
| Leads: post text, link, group name, author name and profile link, matched phrase, intent grade, AI score and reason, status, your note, times | the server's Postgres database (Docker volume `db`) | forever, unless you set **Delete leads after … days** or delete them |
| Groups and sources: IDs, names, read status, the IDs of the last 100 posts seen per group | the database | until you remove them |
| Settings: phrases, exclusions, channel settings, proxies, accounts | the database | until you remove them |
| Secrets: proxy passwords, channel and source secrets, AI keys, Facebook sessions | the database, sealed with `LEADHOWL_SECRET` (AES-256-GCM) | until you remove them |
| Keys of deleted leads | the database: only a SHA-256 hash of the lead ID | indefinitely |
| Extension: settings (including the Telegram token, webhook address and server token, unencrypted), its inbox, and posts waiting for an unreachable server (up to 100 batches) | the browser's extension storage, in that profile | until you clear the inbox or remove the extension |

**What leaves your server:** alert channels get the post, its link, the group name, the author's name and, for webhooks and OpenBot, the author's profile link. The AI provider gets the group name, the matched phrase and the post text, not the author. Requests through a proxy pass through your proxy provider. Nothing is sent to the authors of Leadhowl.

**Retention.** **Groups** → **Alert time check** → **Delete leads after … days (0 = never)** (default 0, up to 3650). Once an hour, and at start, the server deletes leads older than that which are still in **New** or **Hidden**. **Saved** and **Contacted** leads stay until you delete them yourself.

**Deleting one lead.** In the inbox, click **Delete**, then **Really delete?**. Or call `DELETE /api/leads/<id>` (the ID looks like `facebook:<post id>`; URL-encode it). The lead and its queued alerts are removed. What remains is only a SHA-256 hash of the lead ID, so the same post is not stored or alerted again when a collector sees it later; no text, name, link or group name remains. A lead deleted directly in the database (with `psql`) leaves no such hash, so that post can come back.

**Finding what you hold about a person.** The inbox lists the newest 300 leads per status, and its search box searches the post text, group name and note of those, not the author's name. To find leads by author, query the database, for example:

```bash
docker compose exec db psql -U leadhowl -c "SELECT id, found_at, where_name FROM leads WHERE author ILIKE '%Alex Example%'"
```

Then delete them with the panel or `DELETE /api/leads/<id>`, so the hash is recorded.

### Backup

```bash
docker compose exec -T db pg_dump -U leadhowl leadhowl > ~/leadhowl-backup.sql
```

Keep `.env` with the backup: without the same `LEADHOWL_SECRET`, the stored secrets in it cannot be read. Restore into a fresh install by starting only the database (`docker compose up -d db`), then `docker compose exec -T db psql -U leadhowl leadhowl < ~/leadhowl-backup.sql`, then `docker compose up -d`.

### Updating

Back up first: database migrations run automatically at start and only forward, so an updated database does not work with an older version.

```bash
git pull
docker compose up -d --build
# if you run the worker:
docker compose --profile worker up -d --build
```

Without `--build` Docker keeps running the old image. For the extension: `npm run build:extension`, then click the reload button on the extension's card in `chrome://extensions` (or load the new release zip).

### Uninstalling and erasing everything

```bash
docker compose --profile worker down -v --rmi local
```

This stops the containers and deletes the database volume (every lead, setting and secret) and the images built from this folder. Then delete the folder, including `.env`. Remove the extension in `chrome://extensions`; that deletes its storage. **Clear inbox** in the extension deletes only its leads.

### Changing LEADHOWL_SECRET

Every stored secret is sealed with `LEADHOWL_SECRET`. If the value changes (for example `.env` was recreated from `.env.example` while the database was kept), those secrets cannot be read. The panel then shows "A stored secret cannot be read: was LEADHOWL_SECRET changed? Put the old value back, or enter this secret again." on the channel, proxy, account or source concerned, and on the AI card "The saved API key cannot be read". Leads are still read and stored; channels with an unreadable secret keep their leads queued (up to 24 hours) and the other channels still deliver.

Fix it in one of two ways: put the old value back in `.env` and run `docker compose up -d`, or enter every secret again (channel tokens, proxy lines, AI keys, source secrets, and **Send Facebook session** for each account).

## Troubleshooting

| What you see | What to do |
|---|---|
| Groups show "login page — add proxies", or "login page — Facebook rejected the proxies"; or the error "all proxies are resting after Facebook login walls" | Facebook shows its login page to these addresses. Each one rests 30 minutes and is then tried again. Add rotating residential proxies, read fewer groups (**Groups watched at once**) or less often (**every … min**). If the panel says "Facebook rejected every proxy", the proxies are almost certainly datacenter proxies. |
| "Today's proxy transfer limit (… MB) is used up", or the error "daily proxy transfer limit reached" | The panel message means the whole day's limit is used: until midnight UTC groups are read only from the server's own IP. The error alone means spreading is holding back the rest of the limit; more of it opens every hour. Raise **Proxy transfer limit per day**, or read fewer groups or less often (a longer interval). |
| Sign-in: "The server rejected this token." | Use the exact `LEADHOWL_API_TOKEN` from `.env`. After changing `.env`, run `docker compose up -d` so the container gets the new value. |
| Sign-in: "This token only sends posts to the server (collector or worker token). The panel needs the admin token, LEADHOWL_API_TOKEN." | Sign in with the admin token (`LEADHOWL_API_TOKEN`). The narrower tokens cannot open the panel. |
| Sign-in: "Cannot reach the server." | Check that the server runs (`docker compose ps`) and answers `curl http://localhost:8787/api/health`. |
| Extension: "This token can only send posts. Handing over a session needs the admin token." | To click **Send Facebook session**, connect the extension with the admin token for that step, then switch back to the collector token. |
| "A stored secret cannot be read: was LEADHOWL_SECRET changed?…" | See [Changing LEADHOWL_SECRET](#changing-leadhowl_secret). |
| Extension scan: "the scan window was covered, so the page loaded only its first posts" | Keep the scan window at least partly visible during scans. |
| `docker compose up` fails because port 5432 or 8787 is already in use | Set `LEADHOWL_DB_PORT` (database) or `PORT` (panel) in `.env` to a free port. |
| The server exits at start with "… is too short" or "… looks like a placeholder" | Generate the value with `openssl rand -hex 32` and put it in `.env`. |
| A group shows "closed — add an account that is a member" | The group is closed. Add a worker account that is a member (see [Accounts and the worker](#accounts-and-the-worker-optional)), or read it with the extension. |
| An account shows "needs sign-in" | Sign in to Facebook in the browser yourself, then **Send Facebook session** again. |

## Features

- Server reads open Facebook groups without an account, with a proxy pool, rotating gateways, health checks, a daily proxy transfer limit spread over the day, and quiet groups read less often.
- One group list for open and closed groups: CSV import, automatic hand-over of closed groups to member accounts, trial and automatic removal, a queue ordered by name, alert time check and latency statistics.
- Optional worker for closed groups: headless browser, session handed over from the extension, one fixed proxy per account, pause instead of IP switch.
- Other sources on the server: Reddit, X, Telegram channels, Hacker News, Mastodon, Bluesky, Lemmy, Discourse, Stack Exchange, RSS/Atom.
- Phrase matching that tolerates extra words, any word order and word endings; exclusions; rule-based intent grade (English, Polish, German).
- Optional AI filter with many providers, a local model or a command-line tool.
- Alerts to Telegram, Discord, Slack, ntfy, e-mail, webhooks and OpenBot routines, each with its own phrases and minimum grade; an alert queue with retries; stall notices, heartbeat, `/healthz`.
- Inbox with statuses, notes, deletion and automatic retention; deleted posts do not come back.
- Three token roles, secrets sealed at rest, start-up refusal of weak secrets, panel published on 127.0.0.1 by default.
- Browser extension that works alone or as a collector for the server.
- Panel and extension in English and Polish. Version and source link in the panel, the extension and `/api/health`.

## Roadmap

Open items, in no fixed order and with no dates: they are ideas, not promises. Suggestions and discussion belong in [GitHub issues](https://github.com/adrian-wulf/leadhowl/issues).

- Server inbox: paging past the newest 300, search across all leads, export.
- Intent rules you can configure, instead of built-in lists.
- The worker reading the post data embedded in the page, as the extension does, so long posts do not depend on a button label.
- German user interface.

## Repository layout

```
apps/server        API, web panel (public/), scanners, sources, Postgres migrations
apps/extension     browser extension (works alone or as a collector)
apps/worker        optional server-side reader (headless Chromium)
packages/core      shared: phrase matching, intent grade, page readers, proxy pool, notifiers
scripts/           build helpers (build-extension.mjs)
```

`npm test` runs the tests of every package. Setup, tests and rules for changes: [CONTRIBUTING.md](CONTRIBUTING.md). Security reports: [SECURITY.md](SECURITY.md).

## Legal notice and responsible use

This section is plain on purpose. It is not legal advice. If your business depends on this tool, ask a lawyer in your country.

### What Leadhowl does not do

- It does not post, comment, react, join groups or send messages, on any platform.
- It does not solve CAPTCHAs, does not handle Facebook checkpoints and does not automate logins. A worker account that is asked to sign in again stops ("needs sign-in") until you sign in yourself and hand over a new session.
- It has no features for fake, bought or rented accounts.
- It fetches nothing about people beyond the matched post. The author's name and profile link come from the post itself.

### What Leadhowl does

- **Open Facebook groups (server).** It requests public group pages without a session, with a browser-like User-Agent and browser-like request headers. When an address gets Facebook's login page, Leadhowl rests that address for 30 minutes and continues through your other proxies (up to three tries per group read) and, depending on your settings, the server's own IP. A rotating gateway gives a new address per request and is not rested. How often and how much it reads (interval, parallel reads, number of groups, daily proxy limit) is yours to set.
- **Browser extension.** It opens group pages in your browser, signed in with your account, and reads the posts on them.
- **Worker.** It opens group pages in a headless browser with the session cookies you handed over, through one fixed proxy per account if you have proxies.
- Meta's terms forbid collecting data from Facebook by automated means without Meta's permission. All three ways do that. There is no official API for this and Meta has not approved it.

### The other sources

- **Official APIs with your credentials:** Reddit (your app's ID and secret), X (your bearer token), Bluesky (your handle and app password). Stack Exchange's API works with an optional key.
- **Public endpoints without keys:** Hacker News (Algolia's search API), Mastodon hashtag timelines, Lemmy, Discourse forums, RSS/Atom feeds, and Stack Exchange without a key.
- **Telegram:** public channel preview pages (t.me/s/…), read as HTML, not through an API.
- Leadhowl reads them at the interval you set. Staying within each service's limits and terms, and each site's rules, is up to you. Reddit's Data API terms may require approval for commercial use.

### What can happen

- Facebook can block your IP addresses, restrict or permanently disable an account you use with Leadhowl, and send a cease-and-desist letter to you or your company or take legal action.
- Reading public pages can stop working any day: it relies on how Facebook builds its pages, not on a contract.
- Proxy providers have their own terms; some forbid this use.

### Personal data

- Posts contain personal data: names, profile links, what people wrote. When you run Leadhowl, **you** decide why and how that data is processed, so under the GDPR (and similar laws) you are the controller, not the authors of this software. The authors of Leadhowl do not run your copy and hold none of its data.
- That brings duties:
  - **A lawful basis** for collecting and using the data.
  - **Minimisation:** watch only what you need. Narrow phrases, exclusions, the post age limit and the AI filter keep what is stored small.
  - **Retention:** keep leads only as long as you need them. Set **Delete leads after … days**; delete single leads with **Delete**. See [Your data](#your-data).
  - **Answering requests:** people may ask what you hold about them or ask you to delete it. [Your data](#your-data) shows how to find and delete their leads.
  - **Care when passing leads on** to other services: a chat app, an AI provider, a bot. Each channel and provider gets the data listed in [Your data](#your-data).
- Closed groups are not public. What you read there through your account is still other people's personal data.

### House rules of this project

- **Read and notify only.** Leadhowl will not gain posting, commenting, reacting, joining or messaging features.
- **Public posts, or groups you are a member of.** Do not use it to get into communities that did not let you in.
- **Only accounts that are yours.** No bought, rented, borrowed or fake accounts.
- **Go easy.** The more groups and the shorter the interval, the more requests go to Facebook and the sooner it reacts. Set a daily proxy limit and a number of groups watched at once.
- **Answer like a person.** A lead is a person who asked for help. Reply yourself, once, where they asked. Do not build mass messaging or automated contact on top of this.
- **No profiling.** Do not use it to track individuals or to build dossiers on people.

### Trademarks

Facebook and Meta are trademarks of Meta Platforms, Inc. All other product names and trademarks belong to their owners; their use here is descriptive and implies no endorsement.

### Contact

Platforms, rights holders and people asking about their data can open an [issue](https://github.com/adrian-wulf/leadhowl/issues) (please put no personal data in it) or use the private form under the repository's **Security** tab → **Report a vulnerability** ([direct link](https://github.com/adrian-wulf/leadhowl/security/advisories/new)). Requests about data held in a particular copy of Leadhowl go to whoever runs that copy.

### No warranty

Leadhowl comes with no warranty of any kind, and its authors are not liable for what you do with it or for what happens to your accounts, IP addresses or business (sections 15 and 16 of the [licence](LICENSE)).

## Licence

Leadhowl is licensed under the GNU Affero General Public License, version 3 only (AGPL-3.0-only). See [LICENSE](LICENSE).

Copyright (C) 2026 Wulf Code it

You may use, study, change and share it. If you run a modified version for other people over a network, you must offer them its source code: set `LEADHOWL_SOURCE_URL` to your copy's source (the panel footer and `/api/health` show it), and in the extension change `SOURCE_URL` at the top of `apps/extension/ui/app.js`. Leadhowl comes with no warranty.
