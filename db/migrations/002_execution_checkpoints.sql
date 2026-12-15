BEGIN;
CREATE TABLE IF NOT EXISTS mission_execution_checkpoints (
  mission_id UUID NOT NULL REFERENCES missions(id) ON DELETE CASCADE,
  action_id TEXT NOT NULL CHECK (char_length(action_id) BETWEEN 1 AND 200),
  status TEXT NOT NULL CHECK (status IN ('pending','awaiting_approval','running','succeeded','failed','blocked')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  evidence TEXT,
  reason TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (mission_id, action_id)
);
CREATE INDEX IF NOT EXISTS idx_execution_checkpoints_status_updated
  ON mission_execution_checkpoints (status, updated_at DESC);
COMMIT;
