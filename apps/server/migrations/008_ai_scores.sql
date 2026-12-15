-- Optional AI filter: score 0-100 and a one-sentence reason per lead.
ALTER TABLE leads ADD COLUMN IF NOT EXISTS ai_score INTEGER;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS ai_reason TEXT;
