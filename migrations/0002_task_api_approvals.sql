-- Single-use, expiring CEO approvals for the isolated staging task API.
-- Approval records are scoped to one owner, one tenant, one capability and one exact task digest.
CREATE TABLE IF NOT EXISTS background_task_approvals (
  approval_id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  tenant_scope TEXT NOT NULL,
  action_type TEXT NOT NULL CHECK (action_type = 'system.heartbeat'),
  payload_digest TEXT NOT NULL CHECK (length(payload_digest) = 71),
  status TEXT NOT NULL CHECK (status IN ('approved','revoked')),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL CHECK (expires_at > created_at),
  consumed_at INTEGER,
  consumed_by_task_id TEXT,
  CHECK (
    (consumed_at IS NULL AND consumed_by_task_id IS NULL)
    OR
    (consumed_at IS NOT NULL AND consumed_by_task_id IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_background_task_approvals_owner_expiry
  ON background_task_approvals(owner_id, tenant_scope, expires_at, status);

CREATE TRIGGER IF NOT EXISTS background_task_approvals_immutable_scope
BEFORE UPDATE ON background_task_approvals
WHEN
  NEW.approval_id != OLD.approval_id OR
  NEW.owner_id != OLD.owner_id OR
  NEW.tenant_scope != OLD.tenant_scope OR
  NEW.action_type != OLD.action_type OR
  NEW.payload_digest != OLD.payload_digest OR
  NEW.status != OLD.status OR
  NEW.created_at != OLD.created_at OR
  NEW.expires_at != OLD.expires_at OR
  (OLD.consumed_at IS NOT NULL AND (
    NEW.consumed_at != OLD.consumed_at OR
    NEW.consumed_by_task_id != OLD.consumed_by_task_id
  ))
BEGIN
  SELECT RAISE(ABORT, 'BACKGROUND_APPROVAL_IMMUTABLE');
END;

CREATE TRIGGER IF NOT EXISTS background_task_approvals_no_delete
BEFORE DELETE ON background_task_approvals
BEGIN
  SELECT RAISE(ABORT, 'BACKGROUND_APPROVAL_APPEND_ONLY');
END;

CREATE TABLE IF NOT EXISTS background_task_approval_events (
  event_id TEXT PRIMARY KEY,
  approval_id TEXT NOT NULL REFERENCES background_task_approvals(approval_id) ON DELETE RESTRICT,
  event_type TEXT NOT NULL CHECK (event_type IN ('created','consumed')),
  actor_id TEXT NOT NULL,
  task_id TEXT,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_background_task_approval_events_approval
  ON background_task_approval_events(approval_id, created_at);

CREATE TRIGGER IF NOT EXISTS background_task_approval_events_no_update
BEFORE UPDATE ON background_task_approval_events
BEGIN
  SELECT RAISE(ABORT, 'BACKGROUND_APPROVAL_AUDIT_APPEND_ONLY');
END;

CREATE TRIGGER IF NOT EXISTS background_task_approval_events_no_delete
BEFORE DELETE ON background_task_approval_events
BEGIN
  SELECT RAISE(ABORT, 'BACKGROUND_APPROVAL_AUDIT_APPEND_ONLY');
END;
