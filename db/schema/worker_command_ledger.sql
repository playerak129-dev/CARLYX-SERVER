-- Schema definition only. Do not execute against production without explicit approval.
-- Apply through a reviewed migration after backups and staging validation.

CREATE TABLE IF NOT EXISTS carlyx_worker_command_ledger (
  ledger_key char(64) PRIMARY KEY,
  worker_id uuid NOT NULL,
  mission_id uuid NOT NULL,
  action_id uuid NOT NULL,
  idempotency_key varchar(128) NOT NULL,
  command_id uuid NOT NULL UNIQUE,
  action_digest varchar(71) NOT NULL CHECK (action_digest ~ '^sha256:[a-f0-9]{64}$'),
  payload_digest varchar(71) NOT NULL CHECK (payload_digest ~ '^sha256:[a-f0-9]{64}$'),
  command_payload jsonb NOT NULL,
  status varchar(16) NOT NULL CHECK (status IN ('reserved','accepted','completed','failed','needs_user')),
  result_payload jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  UNIQUE (worker_id, mission_id, action_id, idempotency_key),
  CHECK ((result_payload IS NULL AND completed_at IS NULL) OR
         (result_payload IS NOT NULL AND completed_at IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS carlyx_worker_command_ledger_status_created_idx
  ON carlyx_worker_command_ledger (status, created_at);
