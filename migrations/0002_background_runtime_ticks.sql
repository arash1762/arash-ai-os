-- Runtime tick and idempotent effect records for the isolated staging Worker.
-- This migration is intended only for arash-ai-autonomy-staging.

CREATE TABLE IF NOT EXISTS background_runtime_ticks (
  tick_id TEXT PRIMARY KEY,
  worker_name TEXT NOT NULL,
  cron_expression TEXT NOT NULL,
  scheduled_at INTEGER NOT NULL,
  started_at INTEGER NOT NULL,
  finished_at INTEGER,
  status TEXT NOT NULL CHECK (status IN ('started','completed','failed')),
  claimed_task_id TEXT,
  error_code TEXT
);

CREATE INDEX IF NOT EXISTS idx_background_runtime_ticks_started
  ON background_runtime_ticks(started_at DESC);

CREATE TABLE IF NOT EXISTS background_task_effects (
  task_id TEXT PRIMARY KEY REFERENCES background_tasks(task_id) ON DELETE RESTRICT,
  effect_name TEXT NOT NULL CHECK (effect_name = 'system.heartbeat'),
  executed_at INTEGER NOT NULL
);

CREATE TRIGGER IF NOT EXISTS background_task_effects_no_update
BEFORE UPDATE ON background_task_effects
BEGIN
  SELECT RAISE(ABORT, 'BACKGROUND_EFFECTS_IMMUTABLE');
END;

CREATE TRIGGER IF NOT EXISTS background_task_effects_no_delete
BEFORE DELETE ON background_task_effects
BEGIN
  SELECT RAISE(ABORT, 'BACKGROUND_EFFECTS_IMMUTABLE');
END;
