-- Public Facebook groups read by the server itself: no account, no browser, one HTTP request
-- per group through the proxy pool.
ALTER TABLE targets ADD COLUMN IF NOT EXISTS public_watch BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE targets ADD COLUMN IF NOT EXISTS last_status TEXT;   -- ok | private | login-wall | empty | error
ALTER TABLE targets ADD COLUMN IF NOT EXISTS last_error TEXT;
ALTER TABLE targets ADD COLUMN IF NOT EXISTS last_try_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS targets_public_due ON targets (last_try_at NULLS FIRST) WHERE public_watch;
