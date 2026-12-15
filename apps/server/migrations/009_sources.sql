-- Sources read by the server itself: Reddit (official API), Hacker News, Mastodon, Bluesky, RSS/Atom.
CREATE TABLE IF NOT EXISTS sources (
  id           SERIAL PRIMARY KEY,
  type         TEXT NOT NULL,
  name         TEXT NOT NULL,
  config       JSONB NOT NULL DEFAULT '{}',   -- secret fields AES-GCM sealed
  interval_min INTEGER NOT NULL DEFAULT 15 CHECK (interval_min >= 2),
  use_proxy    BOOLEAN NOT NULL DEFAULT FALSE,
  enabled      BOOLEAN NOT NULL DEFAULT TRUE,
  runs         INTEGER NOT NULL DEFAULT 0,
  last_run_at  TIMESTAMPTZ,
  last_status  TEXT,                          -- ok | error
  last_error   TEXT,
  last_count   INTEGER,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
