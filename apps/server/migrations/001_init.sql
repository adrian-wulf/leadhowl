-- Leadhowl initial schema.

CREATE TABLE IF NOT EXISTS proxies (
  id          SERIAL PRIMARY KEY,
  label       TEXT,
  scheme      TEXT NOT NULL CHECK (scheme IN ('http', 'https', 'socks4', 'socks5')),
  host        TEXT NOT NULL,
  port        INTEGER NOT NULL CHECK (port BETWEEN 1 AND 65535),
  username    TEXT,
  password    TEXT,            -- AES-256-GCM, key from LEADHOWL_SECRET
  country     CHAR(2),
  healthy     BOOLEAN NOT NULL DEFAULT TRUE,
  checked_at  TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (scheme, host, port, username)
);

-- A signed-in identity on a platform (e.g. one Facebook account).
CREATE TABLE IF NOT EXISTS accounts (
  id          SERIAL PRIMARY KEY,
  platform    TEXT NOT NULL,                       -- facebook (the only platform read with an account)
  label       TEXT NOT NULL,
  country     CHAR(2),
  proxy_mode  TEXT NOT NULL DEFAULT 'sticky' CHECK (proxy_mode IN ('sticky', 'rotate', 'none')),
  proxy_id    INTEGER REFERENCES proxies(id) ON DELETE SET NULL,   -- pinned proxy for sticky mode
  status      TEXT NOT NULL DEFAULT 'ok',          -- ok | needs-login | paused
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- What to watch: a Facebook group, a subreddit, a search query…
CREATE TABLE IF NOT EXISTS targets (
  id          SERIAL PRIMARY KEY,
  platform    TEXT NOT NULL,
  account_id  INTEGER REFERENCES accounts(id) ON DELETE CASCADE,
  external_id TEXT NOT NULL,                       -- group id, subreddit name…
  name        TEXT,
  enabled     BOOLEAN NOT NULL DEFAULT TRUE,
  last_scan_at TIMESTAMPTZ,
  UNIQUE (platform, external_id)
);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS leads (
  id          TEXT PRIMARY KEY,                    -- "<platform>:<post id>"
  platform    TEXT NOT NULL,
  target_id   INTEGER REFERENCES targets(id) ON DELETE SET NULL,
  where_name  TEXT,
  author      TEXT,
  url         TEXT NOT NULL,
  text        TEXT NOT NULL,
  phrase      TEXT NOT NULL,
  intent      JSONB NOT NULL,
  posted_at   TIMESTAMPTZ,
  found_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  status      TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'saved', 'contacted', 'hidden')),
  note        TEXT NOT NULL DEFAULT '',
  collector   TEXT                                 -- which collector reported it
);
CREATE INDEX IF NOT EXISTS leads_status_found ON leads (status, found_at DESC);
