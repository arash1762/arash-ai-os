-- D1/SQLite schema for durable ARASH AI background task state.
-- Apply only to an explicitly approved staging database after review.
-- Store references/digests, not raw prompts, credentials, or customer records.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS background_tasks (
  task_id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  tenant_scope TEXT NOT NULL,
  task_label TEXT NOT NULL CHECK (length(task_label) BETWEEN 1 AND 160),
  capability_id TEXT NOT NULL,
  capability_allowlist_json TEXT NOT NULL CHECK (json_valid(capability_allowlist_json)),
  autonomy_tier INTEGER NOT NULL CHECK (autonomy_tier BETWEEN 0 AND 3),
  state TEXT NOT NULL CHECK (state IN (
    'draft','approved','queued','leased','running','verifying','completed',
    'awaiting_approval','blocked','failed','indeterminate','cancelled','expired'
  )),
  state_version INTEGER NOT NULL DEFAULT 0 CHECK (state_version >= 0),
  idempotency_key TEXT NOT NULL,
  input_digest TEXT NOT NULL,
  output_digest TEXT,
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  max_attempts INTEGER NOT NULL DEFAULT 3 CHECK (max_attempts BETWEEN 1 AND 20),
  next_run_at INTEGER,
  expires_at INTEGER NOT NULL,
  lease_owner TEXT,
  lease_token_hash TEXT,
  lease_expires_at INTEGER,
  heartbeat_at INTEGER,
  side_effect_started_at INTEGER,
  checkpoint_json TEXT CHECK (checkpoint_json IS NULL OR json_valid(checkpoint_json)),
  last_error_code TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(owner_id, tenant_scope, capability_id, idempotency_key),
  CHECK (
    (state IN ('leased','running') AND lease_owner IS NOT NULL AND lease_token_hash IS NOT NULL AND lease_expires_at IS NOT NULL)
    OR
    (state NOT IN ('leased','running'))
  )
);

CREATE INDEX IF NOT EXISTS idx_background_tasks_due
  ON background_tasks(state, next_run_at, expires_at)
  WHERE state = 'queued';

CREATE INDEX IF NOT EXISTS idx_background_tasks_expired_leases
  ON background_tasks(state, lease_expires_at)
  WHERE state IN ('leased','running');

CREATE TABLE IF NOT EXISTS background_task_audit (
  event_id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES background_tasks(task_id) ON DELETE RESTRICT,
  event_type TEXT NOT NULL CHECK (length(event_type) BETWEEN 1 AND 80),
  actor_id TEXT NOT NULL,
  from_state TEXT,
  to_state TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(metadata_json)),
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_background_task_audit_task_time
  ON background_task_audit(task_id, created_at);

-- Audit history is append-only; application code must never update/delete events.
CREATE TRIGGER IF NOT EXISTS background_task_audit_no_update
BEFORE UPDATE ON background_task_audit
BEGIN
  SELECT RAISE(ABORT, 'BACKGROUND_AUDIT_APPEND_ONLY');
END;

CREATE TRIGGER IF NOT EXISTS background_task_audit_no_delete
BEFORE DELETE ON background_task_audit
BEGIN
  SELECT RAISE(ABORT, 'BACKGROUND_AUDIT_APPEND_ONLY');
END;
