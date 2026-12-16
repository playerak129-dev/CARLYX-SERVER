BEGIN;

CREATE TABLE IF NOT EXISTS agent_pairing_challenges (
  id UUID PRIMARY KEY,
  code_digest CHAR(64) NOT NULL UNIQUE,
  device_label TEXT NOT NULL CHECK (char_length(device_label) BETWEEN 1 AND 80),
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (expires_at > created_at)
);

CREATE INDEX IF NOT EXISTS idx_agent_pairing_challenges_expiry
  ON agent_pairing_challenges (expires_at)
  WHERE consumed_at IS NULL;

CREATE TABLE IF NOT EXISTS agent_devices (
  id UUID PRIMARY KEY,
  device_label TEXT NOT NULL CHECK (char_length(device_label) BETWEEN 1 AND 80),
  platform TEXT NOT NULL CHECK (platform IN ('android')),
  os_version TEXT NOT NULL CHECK (char_length(os_version) BETWEEN 1 AND 40),
  agent_version TEXT NOT NULL CHECK (char_length(agent_version) BETWEEN 1 AND 40),
  token_digest CHAR(64) NOT NULL UNIQUE,
  scopes TEXT[] NOT NULL DEFAULT ARRAY['heartbeat:write']::TEXT[],
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_agent_devices_active
  ON agent_devices (created_at DESC)
  WHERE revoked_at IS NULL;

COMMIT;
