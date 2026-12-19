-- Proposal only. Apply only through a reviewed migration after staging tests and backups.
-- Text-only evidence storage; this schema does not fetch URLs or authorize execution.
CREATE TABLE carlyx_evidence_artifact (
  ledger_key char(64) NOT NULL REFERENCES carlyx_worker_command_ledger(ledger_key),
  evidence_digest char(71) NOT NULL CHECK (evidence_digest ~ '^sha256:[a-f0-9]{64}$'),
  actor_id uuid NOT NULL,
  content text NOT NULL,
  byte_length integer NOT NULL CHECK (byte_length BETWEEN 1 AND 65536),
  source_url text,
  captured_at timestamptz NOT NULL,
  stored_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (ledger_key, evidence_digest),
  CHECK (octet_length(convert_to(content, 'UTF8')) = byte_length),
  CHECK (source_url IS NULL OR (length(source_url) BETWEEN 1 AND 2048 AND source_url LIKE 'https://%'))
);
CREATE INDEX carlyx_evidence_artifact_ledger_idx ON carlyx_evidence_artifact (ledger_key, stored_at DESC);
CREATE OR REPLACE FUNCTION carlyx_reject_evidence_vault_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'evidence_vault_is_append_only';
END;
$$;
CREATE TRIGGER carlyx_evidence_vault_no_update_delete
BEFORE UPDATE OR DELETE ON carlyx_evidence_artifact
FOR EACH ROW EXECUTE FUNCTION carlyx_reject_evidence_vault_mutation();
CREATE TRIGGER carlyx_evidence_vault_no_truncate
BEFORE TRUNCATE ON carlyx_evidence_artifact
FOR EACH STATEMENT EXECUTE FUNCTION carlyx_reject_evidence_vault_mutation();
-- Runtime role: SELECT/INSERT only. Never grant UPDATE, DELETE, TRUNCATE,
-- trigger privileges, or table ownership. Keep this table Core-only.
