# Background autonomy implementation status

## Implemented in this branch

- Pure task-state transition and policy helpers; no network, timer, credential, or side-effect code.
- Fail-closed authorization checks for trusted identity, tenant scope, capability allowlist, expiry, attempt budget, autonomy tier, kill switch, and Tier 2 reversibility/idempotency guards.
- Expired-lease recovery: requeue only when there is explicit proof that no side effect began; otherwise mark indeterminate.
- Idempotency decision rules and bounded retry calculation.
- D1/SQLite schema draft for durable task state and append-only audit events.
- Node built-in tests and CI workflow; SQLite migration is validated against an in-memory database.

## Explicitly not implemented or enabled

- No D1 binding or migration has been applied.
- No n8n workflow was edited or activated.
- No worker, cron trigger, queue consumer, or Telegram notification was started.
- No production resource, live database, secret, credential, or external channel was accessed or changed.
- No claim is made that background jobs currently execute unattended.

## VPS findings (read-only)

The current n8n installation has one active Telegram webhook bridge that checks NOVA health and returns a response. The other two workflows are inactive. No scheduled trigger was found in the workflow inventory. The Compose deployment runs only n8n, with a 0.75 CPU and 850 MB memory limit. This is not sufficient evidence for a durable background worker, and adding a second always-on process before measuring capacity would be unsafe.

The next integration step is to review and test an atomic D1 claim/lease adapter against an explicitly approved staging database, then connect a harmless Tier 0 scheduled task. The live n8n deployment remains untouched until that test and review pass.

## Cloudflare staging audit (read-only)

- The existing `arash-ai-os-staging` Worker has a D1 binding named `DB` to `phoenix72-staging`, and its Cron schedule list is empty.
- `phoenix72-staging` is a shared database containing Phoenix control-plane tables as well as NOVA workshop/customer and commerce tables. It is not an acceptable place for a new autonomous-job store because the Worker binding would expose a broad mixed-data surface.
- The separate `arash-ai-memory` database also contains workshop/customer-related tables and is not suitable for a new job queue.
- The newer `Arash AI` Cloudflare account currently exposes `nova-pilot-staging-db` and NOVA staging Workers; that database belongs to the NOVA staging environment and must not be repurposed for agent operational state.
- Therefore, the next safe runtime slice needs a dedicated, isolated staging D1 database for ARASH AI operational jobs, plus a separate binding and Cron schedule on an approved staging Worker. No database or Worker setting was changed during this audit.

- The Cloudflare Workers Builds preview for this PR failed before deployment with `Preview ai binding is defined more than once`. The build used `npx wrangler preview`; deployment state was `Not deployed`. This is a Preview/build-configuration blocker, not a successful runtime test, and no Worker version was deployed.

## Isolated staging runtime — created with owner approval

- Created D1 database `arash-ai-autonomy-staging` in the Arash AI Cloudflare account, EU jurisdiction / EEUR primary, read replication disabled. Database ID is managed in the Cloudflare account; it is not embedded in source documentation.
- Applied the task, append-only audit, runtime tick, and idempotent effect schema to that new database only.
- Uploaded a separate Worker `arash-ai-background-staging` with exactly one D1 binding named `DB` to the new database. It has no AI, KV, NOVA, Phoenix, or external-service bindings.
- Configured a five-minute Cron trigger. The Worker exposes only a read-only `GET /health` endpoint; all other HTTP requests return 404.
- The only executable capability is the fixed Tier 0 `system.heartbeat` task for the ARASH AI project scope. It cannot run arbitrary code, invoke a model, access customer records, send messages, or perform writes outside the staging task/audit/tick tables.
- Seeded one test task, `task-heartbeat-001`, with a bounded expiry and three-attempt maximum. The first scheduled run is pending verification by reading the tick, task, effect, and audit records after Cron fires.
- No existing Worker, NOVA database, Phoenix database, production resource, secret, billing plan, or n8n workflow was modified. No paid plan was enabled.

## Remaining verification

- Confirm the scheduled invocation writes a completed runtime tick.
- Confirm the seeded heartbeat task reaches `completed` exactly once and has the expected append-only audit trail.
- Add a dedicated runtime test harness for simulated lease expiry, overlapping ticks, and interrupted execution before enabling any capability beyond this fixed Tier 0 heartbeat.
