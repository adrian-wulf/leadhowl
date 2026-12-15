-- Collectors (browser extensions, server workers) that report posts, and when we last heard from them.
CREATE TABLE IF NOT EXISTS collectors (
  name        TEXT PRIMARY KEY,
  kind        TEXT NOT NULL DEFAULT 'extension',
  version     TEXT,
  last_seen   TIMESTAMPTZ NOT NULL DEFAULT now(),
  posts_total BIGINT NOT NULL DEFAULT 0,
  leads_total BIGINT NOT NULL DEFAULT 0
);

ALTER TABLE targets ADD COLUMN IF NOT EXISTS last_post_count INTEGER;
ALTER TABLE targets ADD COLUMN IF NOT EXISTS collector TEXT;
