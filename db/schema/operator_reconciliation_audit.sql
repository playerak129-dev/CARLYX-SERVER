-- Proposal only. Apply only through a reviewed migration after staging tests and backups.
-- Human audit records are immutable. This schema never authorizes or triggers execution.

CREATE TABLE carlyx_operator_reconciliation_audit (
  decision_id uuid PRIMARY KEY,
  ledger_key char(64) NOT NULL REFERENCES carlyx_worker_command_ledger(ledger_key),
  command_id uuid NOT NULL,
  worker_id uuid NOT NULL,
  mission_id uuid NOT NULL,
  action_digest char(71) NOT NULL CHECK (action_digest ~ '^sha256:[a-f0-9]{64}$'),
  actor_id uuid NOT NULL,
  resolution text NOT NULL CHECK (resolution IN (
    'confirm_not_executed', 'confirm_completed', 'confirm_failed', 'escalate'
  )),
  rationale text NOT NULL CHECK (length(btrim(rationale)) BETWEEN 8 AND 1000),
  decided_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX carlyx_operator_reconciliation_one_resolution_per_ledger_idx
  ON carlyx_operator_reconciliation_audit (ledger_key)
  WHERE resolution <> 'escalate';
CREATE INDEX carlyx_operator_reconciliation_audit_ledger_idx
  ON carlyx_operator_reconciliation_audit (ledger_key, created_at DESC);

CREATE TABLE carlyx_operator_reconciliation_evidence (
  decision_id uuid NOT NULL REFERENCES carlyx_operator_reconciliation_audit(decision_id),
  evidence_index smallint NOT NULL CHECK (evidence_index BETWEEN 0 AND 11),
  evidence_digest char(71) NOT NULL CHECK (evidence_digest ~ '^sha256:[a-f0-9]{64}$'),
  PRIMARY KEY (decision_id, evidence_index),
  UNIQUE (decision_id, evidence_digest)
);

CREATE OR REPLACE FUNCTION carlyx_require_reconciliation_evidence()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.resolution <> 'escalate' AND NOT EXISTS (
    SELECT 1 FROM carlyx_operator_reconciliation_evidence WHERE decision_id = NEW.decision_id
  ) THEN RAISE EXCEPTION 'operator_decision_requires_evidence'; END IF;
  RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER carlyx_operator_decision_requires_evidence
AFTER INSERT ON carlyx_operator_reconciliation_audit
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION carlyx_require_reconciliation_evidence();

CREATE OR REPLACE FUNCTION carlyx_reject_audit_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'operator_audit_is_append_only'; END;
$$;
CREATE TRIGGER carlyx_operator_audit_no_update_delete
BEFORE UPDATE OR DELETE ON carlyx_operator_reconciliation_audit
FOR EACH ROW EXECUTE FUNCTION carlyx_reject_audit_mutation();
CREATE TRIGGER carlyx_operator_audit_no_truncate
BEFORE TRUNCATE ON carlyx_operator_reconciliation_audit
FOR EACH STATEMENT EXECUTE FUNCTION carlyx_reject_audit_mutation();
CREATE TRIGGER carlyx_operator_evidence_no_update_delete
BEFORE UPDATE OR DELETE ON carlyx_operator_reconciliation_evidence
FOR EACH ROW EXECUTE FUNCTION carlyx_reject_audit_mutation();
CREATE TRIGGER carlyx_operator_evidence_no_truncate
BEFORE TRUNCATE ON carlyx_operator_reconciliation_evidence
FOR EACH STATEMENT EXECUTE FUNCTION carlyx_reject_audit_mutation();

-- Runtime role: INSERT/SELECT only on both tables. Never grant UPDATE, DELETE,
-- TRUNCATE, TRIGGER, or ownership. Authentication and tenant ownership stay in Core.
