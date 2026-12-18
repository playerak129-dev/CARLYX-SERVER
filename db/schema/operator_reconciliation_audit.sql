-- Proposal only. Review and test on a disposable PostgreSQL database before use.
-- This table records human decisions; it does not authorize or trigger execution.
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
  evidence_digests text[] NOT NULL DEFAULT '{}',
  rationale text NOT NULL CHECK (length(btrim(rationale)) BETWEEN 8 AND 1000),
  decided_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (cardinality(evidence_digests) <= 12),
  CHECK (
    resolution = 'escalate' OR cardinality(evidence_digests) >= 1
  ),
  CHECK (array_position(evidence_digests, NULL) IS NULL)
);

CREATE INDEX carlyx_operator_reconciliation_audit_ledger_idx
  ON carlyx_operator_reconciliation_audit (ledger_key, created_at DESC);

-- Apply through a dedicated least-privilege migration role.
-- Runtime role should receive INSERT and SELECT only; never UPDATE or DELETE.
-- Add a database trigger rejecting UPDATE/DELETE before production adoption.
-- Evidence digests are references/integrity markers, not proof that evidence is trustworthy.
