-- Deleted leads (by hand or by the "delete leads after N days" setting) leave no personal data.
-- Only a SHA-256 of the lead id ("<platform>:<post id>") is kept, so the same post is not stored
-- and alerted again when a collector sees it later.
CREATE TABLE IF NOT EXISTS removed_leads (
  key        text PRIMARY KEY,                    -- hex SHA-256 of leads.id
  removed_at timestamptz NOT NULL DEFAULT now()
);
