-- Proposal only. Apply after worker_command_ledger.sql and operator_reconciliation_audit.sql.
CREATE TABLE carlyx_evidence_artifact (
 artifact_id uuid PRIMARY KEY, decision_id uuid NOT NULL, actor_id uuid NOT NULL,
 evidence_digest char(71) NOT NULL CHECK(evidence_digest~'^sha256:[a-f0-9]{64}$'),
 media_type text NOT NULL CHECK(media_type='text/plain; charset=utf-8'),
 source_kind text NOT NULL CHECK(source_kind IN('worker_result','operator_observation')),
 source_ref varchar(128) NOT NULL CHECK(source_ref~'^[A-Za-z0-9._:-]{1,128}$'),
 content_bytes bytea NOT NULL CHECK(octet_length(content_bytes) BETWEEN 1 AND 65536),
 created_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT carlyx_evidence_artifact_audited_digest_fk FOREIGN KEY(decision_id,evidence_digest)
  REFERENCES carlyx_operator_reconciliation_evidence(decision_id,evidence_digest),
 CONSTRAINT carlyx_evidence_artifact_decision_fk FOREIGN KEY(decision_id)
  REFERENCES carlyx_operator_reconciliation_audit(decision_id),
 UNIQUE(decision_id,evidence_digest)
);
CREATE INDEX carlyx_evidence_artifact_decision_idx ON carlyx_evidence_artifact(decision_id,created_at);
CREATE OR REPLACE FUNCTION carlyx_reject_evidence_artifact_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'evidence_artifact_is_append_only'; END; $$;
CREATE TRIGGER carlyx_evidence_artifact_no_update_delete BEFORE UPDATE OR DELETE ON carlyx_evidence_artifact
 FOR EACH ROW EXECUTE FUNCTION carlyx_reject_evidence_artifact_mutation();
CREATE TRIGGER carlyx_evidence_artifact_no_truncate BEFORE TRUNCATE ON carlyx_evidence_artifact
 FOR EACH STATEMENT EXECUTE FUNCTION carlyx_reject_evidence_artifact_mutation();
-- Runtime role: SELECT/INSERT only; no UPDATE/DELETE/TRUNCATE/ownership.
