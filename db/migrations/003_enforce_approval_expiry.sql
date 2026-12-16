BEGIN;

-- Legacy approvals without an expiry are invalidated rather than grandfathered.
UPDATE mission_approvals
SET expires_at = decided_at
WHERE expires_at IS NULL;

ALTER TABLE mission_approvals
  ALTER COLUMN expires_at SET NOT NULL;

CREATE INDEX IF NOT EXISTS idx_mission_approvals_pending_digest
  ON mission_approvals (mission_id, action_digest, decided_at DESC)
  WHERE decision = 'approved' AND consumed_at IS NULL;

COMMIT;
