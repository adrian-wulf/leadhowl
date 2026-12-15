-- Proxy health checks: the server tries every proxy on a schedule.
ALTER TABLE proxies ADD COLUMN IF NOT EXISTS fail_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE proxies ADD COLUMN IF NOT EXISTS latency_ms INTEGER;
ALTER TABLE proxies ADD COLUMN IF NOT EXISTS last_error TEXT;
