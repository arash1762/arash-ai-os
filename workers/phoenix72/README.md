# ARASH AI OS — Background Engine (staging)

This branch captures the staging Worker implementation deployed to Cloudflare on 2026-12-31.

## Scope

- D1-backed durable job queue with leases, bounded retries, and event history.
- Five-minute Cron trigger.
- Periodic `system_health_check` job (deduplicated to one per 15-minute bucket), plus an authenticated, read-only `queue_health_check` job.
- Authenticated API endpoints:
  - `GET /api/automation/status`
  - `POST /api/automation/jobs` (allowlists only `system_health_check` and `queue_health_check`)
- Worker invocation logs and traces enabled at conservative sampling rates.

## Staging resources

- Worker: `arash-ai-os-staging`
- D1: `phoenix72-staging`
- Production Worker and production D1 were not modified.

## Safety boundary

The runner executes only the allowlisted, read-only `system_health_check` and `queue_health_check` jobs. Both are mapped to `read_project_data`; permissions are checked both when a job is enqueued and again immediately before execution. Missing or denied permissions fail closed, and denied queued jobs are marked dead with a `permission_denied` event. If a capability is configured to require approval, the job must carry an approval ID matching an approved CEO approval for the same owner, project, and action type. The queue check reports aggregate counts only; it does not expose customer or business records. It does not execute arbitrary code, send messages, publish content, spend money, mutate NOVA business data, or invoke external tools. Additional job types must first be added through a reviewed D1 schema migration and then implemented with permission and approval checks, tests, and an auditable event trail. Migration `0002_expand_agent_job_types.sql` rebuilds the parent and event tables together, preserving existing rows and the foreign-key relationship.

## Deployment

Deploy only with the staging Wrangler environment after review. Do not copy the staging D1 ID or Cron settings into production without a separate migration and approval.
