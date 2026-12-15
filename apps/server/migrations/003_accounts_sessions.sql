-- Server-side collection: an account carries an encrypted browser session and its own groups.
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS session TEXT;                 -- AES-GCM sealed JSON cookies
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS session_updated_at TIMESTAMPTZ;
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS interval_min INTEGER NOT NULL DEFAULT 20 CHECK (interval_min >= 5);
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS last_run_at TIMESTAMPTZ;
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS last_error TEXT;
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS claimed_until TIMESTAMPTZ;   -- a worker is on it until then

-- One proxy can serve several accounts; an account has at most one pinned proxy (accounts.proxy_id).
