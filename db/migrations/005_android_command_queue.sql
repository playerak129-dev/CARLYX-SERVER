BEGIN;

ALTER TABLE agent_devices
  ALTER COLUMN scopes SET DEFAULT ARRAY['heartbeat:write','commands:poll','commands:result']::TEXT[];

UPDATE agent_devices
SET scopes = ARRAY(
  SELECT DISTINCT scope
  FROM unnest(scopes || ARRAY['commands:poll','commands:result']::TEXT[]) AS scope
);

CREATE TABLE IF NOT EXISTS agent_commands (
  id UUID PRIMARY KEY,
  device_id UUID NOT NULL REFERENCES agent_devices(id) ON DELETE CASCADE,
  command_type TEXT NOT NULL CHECK (command_type IN ('device_diagnostics')),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(payload) = 'object'),
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','claimed','succeeded','failed','expired')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  claimed_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  result JSONB,
  error_code TEXT,
  CHECK (expires_at > created_at)
);

CREATE INDEX IF NOT EXISTS idx_agent_commands_poll
  ON agent_commands (device_id, created_at)
  WHERE status = 'queued';

CREATE INDEX IF NOT EXISTS idx_agent_commands_expiry
  ON agent_commands (expires_at)
  WHERE status IN ('queued','claimed');

COMMIT;
