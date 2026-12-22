-- Durable worker registry. Schema only; do not apply to production without reviewed migration and approval.
CREATE TABLE IF NOT EXISTS carlyx_workers (
  id uuid PRIMARY KEY,
  kind varchar(16) NOT NULL CHECK (kind IN ('browser','android')),
  environment varchar(32) NOT NULL CHECK (environment IN ('browser','android_virtual','android_device','android_emulator')),
  state varchar(16) NOT NULL CHECK (state IN ('ready','offline','revoked','unhealthy')),
  scopes text[] NOT NULL DEFAULT '{}',
  endpoint_url text,
  credential_digest char(64) NOT NULL UNIQUE CHECK (credential_digest ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz,
  revoked_at timestamptz,
  CHECK ((kind = 'browser' AND environment = 'browser') OR (kind = 'android' AND environment IN ('android_virtual','android_device','android_emulator'))),
  CHECK (cardinality(scopes) <= 16)
);
CREATE INDEX IF NOT EXISTS carlyx_workers_selection_idx ON carlyx_workers (environment, state, last_seen_at) WHERE revoked_at IS NULL;
