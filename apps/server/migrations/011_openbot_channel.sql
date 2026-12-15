-- OpenBot webhook routines as a channel type (signed with the routine secret).
ALTER TABLE channels DROP CONSTRAINT IF EXISTS channels_type_check;
ALTER TABLE channels ADD CONSTRAINT channels_type_check
  CHECK (type IN ('telegram', 'discord', 'slack', 'ntfy', 'webhook', 'openbot', 'email'));
