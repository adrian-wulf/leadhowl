-- Fewer proxy reads: each group remembers the posts it showed last time; a group that shows nothing
-- new is read less often (quiet_reads doubles its interval, up to a cap).
ALTER TABLE targets ADD COLUMN IF NOT EXISTS seen_posts text[] NOT NULL DEFAULT '{}';
ALTER TABLE targets ADD COLUMN IF NOT EXISTS quiet_reads integer NOT NULL DEFAULT 0;

-- Bytes downloaded per day, through proxies and from the server's own IP (for the daily proxy budget).
CREATE TABLE IF NOT EXISTS traffic (
  day   date   NOT NULL DEFAULT CURRENT_DATE,
  via   text   NOT NULL CHECK (via IN ('proxy', 'direct')),
  bytes bigint NOT NULL DEFAULT 0,
  reads integer NOT NULL DEFAULT 0,
  PRIMARY KEY (day, via)
);

-- Alert queue: one row per lead and channel. A channel that is down (OpenBot host offline, Telegram
-- error) keeps its leads and gets them later, with growing waits; after 24 hours a lead expires.
CREATE TABLE IF NOT EXISTS outbox (
  id          bigserial PRIMARY KEY,
  channel_id  integer NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  lead_id     text NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  status      text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed', 'expired')),
  attempts    integer NOT NULL DEFAULT 0,
  next_try_at timestamptz NOT NULL DEFAULT now(),
  last_error  text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  sent_at     timestamptz,
  UNIQUE (channel_id, lead_id)
);
CREATE INDEX IF NOT EXISTS outbox_due ON outbox (status, next_try_at);
