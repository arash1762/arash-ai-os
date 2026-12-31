-- Expand the background queue's allowlist without losing queued jobs or audit history.
-- Rebuild both sides of the FK so agent_job_events continues to reference the new parent table.
CREATE TABLE agent_jobs_new (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  project TEXT NOT NULL CHECK(project IN ('arash-ai','nova','phoenix72')),
  job_type TEXT NOT NULL CHECK(job_type IN ('system_health_check','queue_health_check')),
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

INSERT INTO agent_jobs_new (
  id, owner_id, project, job_type, payload_json, status, attempts, max_attempts,
  priority, available_at, lease_until, dedupe_key, last_error, result_json,
  created_at, updated_at, started_at, completed_at
)
SELECT
  id, owner_id, project, job_type, payload_json, status, attempts, max_attempts,
  priority, available_at, lease_until, dedupe_key, last_error, result_json,
  created_at, updated_at, started_at, completed_at
FROM agent_jobs;

CREATE TABLE agent_job_events_new (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(job_id) REFERENCES agent_jobs_new(id) ON DELETE CASCADE
);

INSERT INTO agent_job_events_new (id, job_id, event_type, details, created_at)
SELECT id, job_id, event_type, details, created_at
FROM agent_job_events;

DROP TABLE agent_job_events;
DROP TABLE agent_jobs;

ALTER TABLE agent_jobs_new RENAME TO agent_jobs;
ALTER TABLE agent_job_events_new RENAME TO agent_job_events;

CREATE INDEX idx_agent_jobs_ready ON agent_jobs(status, available_at, priority, created_at);
CREATE INDEX idx_agent_jobs_lease ON agent_jobs(status, lease_until);
CREATE INDEX idx_agent_job_events_job ON agent_job_events(job_id, created_at);
