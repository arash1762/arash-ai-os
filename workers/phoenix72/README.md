# ARASH AI OS — Background Engine (staging)

This branch captures the staging Worker implementation deployed to Cloudflare on 2026-12-31.

## Scope

- D1-backed durable job queue with leases, bounded retries, and event history.
- Five-minute Cron trigger.
- Periodic `system_health_check` job (deduplicated to one per 15-minute bucket).
- Authenticated, manually enqueueable `queue_health_check` job; reports aggregate queue counts, ready jobs, and expired leases only (no job payloads or customer data).
- Authenticated API endpoints:
  - `GET /api/automation/status`
  - `POST /api/automation/jobs` (allowlists `system_health_check` and `queue_health_check`)
- Worker invocation logs and traces enabled at conservative sampling rates.

## Staging resources

- Worker: `arash-ai-os-staging`
- D1: `phoenix72-staging`
- Production Worker and production D1 were not modified.

## Safety boundary

The runner executes only two allowlisted, read-only checks: `system_health_check` and `queue_health_check`. The queue check returns aggregate counts only. It does not execute arbitrary code, send messages, publish content, spend money, mutate NOVA business data, or invoke external tools. Additional job types must be added explicitly with permission and approval checks, tests, and an auditable event trail.

## Deployment

Deploy only with the staging Wrangler environment after review. Do not copy the staging D1 ID or Cron settings into production without a separate migration and approval.
