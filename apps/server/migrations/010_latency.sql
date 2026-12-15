-- When the first alert for a lead was delivered: post -> found -> alerted latency stats.
ALTER TABLE leads ADD COLUMN IF NOT EXISTS alerted_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS leads_found_at ON leads (found_at DESC);
