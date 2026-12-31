import sqlite3
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MIGRATIONS = ROOT / "migrations"


class AgentJobsMigrationTest(unittest.TestCase):
    def test_expansion_preserves_jobs_events_and_constraints(self):
        db = sqlite3.connect(":memory:")
        db.execute("PRAGMA foreign_keys = ON")
        db.executescript((MIGRATIONS / "0001_agent_jobs.sql").read_text())

        db.execute(
            """INSERT INTO agent_jobs
               (id, owner_id, project, job_type, payload_json, status, attempts,
                max_attempts, priority, available_at, dedupe_key, last_error,
                result_json, created_at, updated_at, started_at, completed_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            ("job-a", "owner-a", "arash-ai", "system_health_check", "{}", "succeeded",
             1, 5, 100, 1000, "dedupe-a", "", '{"ok":true}', "created-a",
             "updated-a", "started-a", "completed-a"),
        )
        db.execute(
            """INSERT INTO agent_jobs
               (id, owner_id, project, job_type, payload_json, status, attempts,
                max_attempts, priority, available_at, dedupe_key)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            ("job-b", "owner-a", "nova", "system_health_check", "{}", "queued",
             0, 5, 50, 2000, "dedupe-b"),
        )
        db.executemany(
            "INSERT INTO agent_job_events (id, job_id, event_type, details) VALUES (?, ?, ?, ?)",
            [("event-a", "job-a", "claimed", "claim details"),
             ("event-b", "job-a", "succeeded", "done"),
             ("event-c", "job-b", "queued", "waiting")],
        )

        db.executescript((MIGRATIONS / "0002_expand_agent_job_types.sql").read_text())

        self.assertEqual(db.execute("SELECT COUNT(*) FROM agent_jobs").fetchone()[0], 2)
        self.assertEqual(db.execute("SELECT COUNT(*) FROM agent_job_events").fetchone()[0], 3)
        preserved = db.execute(
            "SELECT id, owner_id, project, status, attempts, dedupe_key, result_json "
            "FROM agent_jobs WHERE id='job-a'"
        ).fetchone()
        self.assertEqual(
            preserved,
            ("job-a", "owner-a", "arash-ai", "succeeded", 1, "dedupe-a", '{"ok":true}'),
        )
        self.assertEqual(db.execute("PRAGMA foreign_key_check").fetchall(), [])
        fk = db.execute("PRAGMA foreign_key_list(agent_job_events)").fetchone()
        self.assertEqual(fk[2], "agent_jobs")
        indexes = {row[1] for row in db.execute("PRAGMA index_list(agent_jobs)")}
        self.assertTrue({"idx_agent_jobs_ready", "idx_agent_jobs_lease"}.issubset(indexes))

        db.execute(
            "INSERT INTO agent_jobs (id, owner_id, project, job_type, available_at) "
            "VALUES ('job-c', 'owner-a', 'arash-ai', 'queue_health_check', 3000)"
        )
        with self.assertRaises(sqlite3.IntegrityError):
            db.execute(
                "INSERT INTO agent_jobs (id, owner_id, project, job_type, available_at) "
                "VALUES ('job-d', 'owner-a', 'arash-ai', 'arbitrary_code', 3000)"
            )
        db.close()

    def test_worker_enforces_permissions_at_enqueue_and_execution(self):
        worker = (ROOT / "worker.js").read_text()
        self.assertIn("authorizeBackgroundJob(env, ownerId, project, body.job_type, payload)", worker)
        self.assertIn("authorizeBackgroundJob(env, ownerId, job.project, job.job_type, payload)", worker)
        self.assertIn("if (!permission || Number(permission.allowed) !== 1)", worker)
        self.assertIn("if (Number(permission.requires_approval) === 1)", worker)
        self.assertIn("status = 'approved'", worker)
        self.assertIn('"permission_denied"', worker)
        self.assertIn('system_health_check: "read_project_data"', worker)
        self.assertIn('queue_health_check: "read_project_data"', worker)
        self.assertIn("job_type_not_authorized", worker)


if __name__ == "__main__":
    unittest.main()
