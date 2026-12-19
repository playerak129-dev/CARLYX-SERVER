-- Proposal only. Apply through a reviewed migration after staging validation and backups.
-- Approval is one-time, short-lived, operator-bound, and never dispatches work.

CREATE TABLE carlyx_resume_approval (
  approval_id uuid PRIMARY KEY,
  ledger_key char(64) NOT NULL REFERENCES carlyx_worker_command_ledger(ledger_key),
  decision_id uuid NOT NULL UNIQUE REFERENCES carlyx_operator_reconciliation_audit(decision_id),
  actor_id uuid NOT NULL,
  action_digest char(71) NOT NULL CHECK (action_digest ~ '^sha256:[a-f0-9]{64}$'),
  payload_digest char(71) NOT NULL CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  issued_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  CHECK (expires_at > issued_at AND expires_at <= issued_at + interval '5 minutes'),
  CHECK (consumed_at IS NULL OR (consumed_at >= issued_at AND consumed_at <= expires_at))
);

CREATE INDEX carlyx_resume_approval_pending_idx
  ON carlyx_resume_approval (ledger_key, expires_at)
  WHERE consumed_at IS NULL;

CREATE OR REPLACE FUNCTION carlyx_guard_resume_approval()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR TG_OP = 'TRUNCATE' THEN
    RAISE EXCEPTION 'resume_approval_is_append_only_except_consumption';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD.consumed_at IS NOT NULL OR NEW.consumed_at IS NULL OR
       NEW.approval_id IS DISTINCT FROM OLD.approval_id OR
       NEW.ledger_key IS DISTINCT FROM OLD.ledger_key OR
       NEW.decision_id IS DISTINCT FROM OLD.decision_id OR
       NEW.actor_id IS DISTINCT FROM OLD.actor_id OR
       NEW.action_digest IS DISTINCT FROM OLD.action_digest OR
       NEW.payload_digest IS DISTINCT FROM OLD.payload_digest OR
       NEW.issued_at IS DISTINCT FROM OLD.issued_at OR
       NEW.expires_at IS DISTINCT FROM OLD.expires_at OR
       NEW.consumed_at > NEW.expires_at THEN
      RAISE EXCEPTION 'invalid_resume_approval_mutation';
    END IF;
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

CREATE TRIGGER carlyx_resume_approval_update_guard
BEFORE UPDATE OR DELETE ON carlyx_resume_approval
FOR EACH ROW EXECUTE FUNCTION carlyx_guard_resume_approval();
CREATE TRIGGER carlyx_resume_approval_no_truncate
BEFORE TRUNCATE ON carlyx_resume_approval
FOR EACH STATEMENT EXECUTE FUNCTION carlyx_guard_resume_approval();

-- Runtime role: SELECT/INSERT plus UPDATE(consumed_at) only.
-- Never grant DELETE, TRUNCATE, ownership, or trigger privileges.
