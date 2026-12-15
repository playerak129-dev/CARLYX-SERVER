BEGIN;

CREATE TABLE IF NOT EXISTS missions (
  id UUID PRIMARY KEY,
  goal TEXT NOT NULL CHECK (char_length(goal) BETWEEN 1 AND 10000),
  status TEXT NOT NULL DEFAULT 'created' CHECK (status IN ('created','interviewing','planned','awaiting_approval','running','verifying','completed','paused','blocked','failed')),
  approval_required BOOLEAN NOT NULL DEFAULT TRUE,
  approval_granted_at TIMESTAMPTZ,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  CHECK (approval_granted_at IS NULL OR approval_required = TRUE)
);

CREATE TABLE IF NOT EXISTS mission_steps (
  id UUID PRIMARY KEY,
  mission_id UUID NOT NULL REFERENCES missions(id) ON DELETE CASCADE,
  position INTEGER NOT NULL CHECK (position >= 0),
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 500),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','running','succeeded','failed','skipped')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  input JSONB NOT NULL DEFAULT '{}'::jsonb,
  output JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (mission_id, position)
);

CREATE TABLE IF NOT EXISTS mission_events (
  id UUID PRIMARY KEY,
  mission_id UUID NOT NULL REFERENCES missions(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  from_status TEXT,
  to_status TEXT NOT NULL CHECK (to_status IN ('created','interviewing','planned','awaiting_approval','running','verifying','completed','paused','blocked','failed')),
  reason TEXT,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('user','system','agent')),
  actor_id TEXT,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS mission_approvals (
  id UUID PRIMARY KEY,
  mission_id UUID NOT NULL REFERENCES missions(id) ON DELETE CASCADE,
  action_digest TEXT NOT NULL,
  decision TEXT NOT NULL CHECK (decision IN ('approved','rejected')),
  decided_by TEXT NOT NULL,
  decided_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ,
  UNIQUE (mission_id, action_digest)
);

CREATE INDEX IF NOT EXISTS idx_missions_status_updated ON missions (status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_mission_steps_mission_position ON mission_steps (mission_id, position);
CREATE INDEX IF NOT EXISTS idx_mission_events_mission_time ON mission_events (mission_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_mission_approvals_mission_time ON mission_approvals (mission_id, decided_at DESC);

COMMIT;