-- Groups earn their place: a group that brings no lead during its trial is taken off the watch list
-- (kept, marked removed, so an import does not bring it back), and the next waiting group takes its turn.
ALTER TABLE targets ADD COLUMN IF NOT EXISTS trial_at timestamptz;      -- first read that reached the group
ALTER TABLE targets ADD COLUMN IF NOT EXISTS ok_reads integer NOT NULL DEFAULT 0; -- reads that saw the group's posts
ALTER TABLE targets ADD COLUMN IF NOT EXISTS last_lead_at timestamptz;  -- last lead of medium or high intent
ALTER TABLE targets ADD COLUMN IF NOT EXISTS removed_at timestamptz;
ALTER TABLE targets ADD COLUMN IF NOT EXISTS removed_reason text;       -- no-leads | quiet | closed | manual

UPDATE targets t SET last_lead_at = l.last
FROM (SELECT target_id, max(found_at) AS last FROM leads
      WHERE status <> 'hidden' AND intent->>'grade' IN ('medium', 'high') GROUP BY target_id) l
WHERE l.target_id = t.id AND t.last_lead_at IS NULL;

-- Groups watched now: their trial started with their first lead, or starts now.
UPDATE targets t SET trial_at = LEAST(now(), (SELECT min(found_at) FROM leads WHERE target_id = t.id))
WHERE t.public_watch AND t.enabled AND t.trial_at IS NULL;

-- Groups that were read and then paused were paused by someone: the refill must not bring them back.
UPDATE targets SET removed_at = now(), removed_reason = 'manual'
WHERE public_watch AND NOT enabled AND removed_at IS NULL AND last_scan_at IS NOT NULL;
