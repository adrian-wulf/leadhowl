-- Link to the post author's profile, so the alert can show who asked.
ALTER TABLE leads ADD COLUMN IF NOT EXISTS author_url text NOT NULL DEFAULT '';
