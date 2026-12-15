-- Notification channels. Each one can take only some phrases and a minimum intent grade.
CREATE TABLE IF NOT EXISTS channels (
  id           SERIAL PRIMARY KEY,
  type         TEXT NOT NULL CHECK (type IN ('telegram', 'discord', 'slack', 'ntfy', 'webhook', 'email')),
  name         TEXT NOT NULL,
  config       JSONB NOT NULL DEFAULT '{}',   -- secret fields AES-GCM sealed (see SECRET_FIELDS)
  phrases      TEXT[] NOT NULL DEFAULT '{}',  -- empty = every phrase
  min_grade    TEXT NOT NULL DEFAULT 'low' CHECK (min_grade IN ('low', 'medium', 'high')),
  enabled      BOOLEAN NOT NULL DEFAULT TRUE,
  last_sent_at TIMESTAMPTZ,
  last_error   TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- The single Telegram chat from earlier versions becomes the first channel (its token is already sealed).
INSERT INTO channels (type, name, config)
SELECT 'telegram', 'Telegram', jsonb_build_object('token', value->>'token', 'chatId', COALESCE(value->>'chatId', ''))
FROM settings WHERE key = 'telegram' AND COALESCE(value->>'token', '') <> '';
DELETE FROM settings WHERE key = 'telegram';
