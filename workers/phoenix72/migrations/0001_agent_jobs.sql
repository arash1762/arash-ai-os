CREATE TABLE IF NOT EXISTS agent_jobs (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  project TEXT NOT NULL CHECK(project IN ('arash-ai','nova','phoenix72')),
  job_type TEXT NOT NULL CHECK(job_type IN ('system_health_check')),
  payload_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','running','retry','succeeded','dead','cancelled')),
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  priority INTEGER NOT NULL DEFAULT 100,
  available_at INTEGER NOT NULL,
  lease_until INTEGER,
  dedupe_key TEXT,
  last_error TEXT NOT NULL DEFAULT '',
  result_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  started_at TEXT,
  completed_at TEXT,
  UNIQUE(owner_id,dedupe_key)
);
CREATE INDEX IF NOT EXISTS idx_agent_jobs_ready ON agent_jobs(status,available_at,priority,created_at);
CREATE INDEX IF NOT EXISTS idx_agent_jobs_lease ON agent_jobs(status,lease_until);
CREATE TABLE IF NOT EXISTS agent_heartbeats (
  worker_name TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'starting',
  last_started_at INTEGER,
  last_completed_at INTEGER,
  last_error TEXT NOT NULL DEFAULT '',
  runs INTEGER NOT NULL DEFAULT 0,
  jobs_claimed INTEGER NOT NULL DEFAULT 0,
  jobs_succeeded INTEGER NOT NULL DEFAULT 0,
  jobs_failed INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS agent_job_events (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(job_id) REFERENCES agent_jobs(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_agent_job_events_job ON agent_job_events(job_id,created_at);
