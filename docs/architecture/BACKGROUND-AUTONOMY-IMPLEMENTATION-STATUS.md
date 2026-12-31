# Background autonomy implementation status

## Existing staging runtime (verified 2026-12-31)

- Pure task-state and policy helpers: fail-closed identity/scope checks, capability allowlists, expiry, attempt budgets, autonomy tiers, kill-switch checks, and Tier 2 reversibility/idempotency guards.
- Dedicated isolated Cloudflare resources in the separate **Arash AI** account: Worker `arash-ai-background-staging` and D1 `arash-ai-autonomy-staging` (EU jurisdiction). The Worker is bound only to this operational D1.
- The Worker has a five-minute Cron trigger, a read-only `GET /health` route, and one fixed Tier 0 capability: `system.heartbeat`.
- The seeded first heartbeat task completed. Subsequent Cron ticks were observed as completed in D1. The audit and effect ledgers are append-only and effect execution is idempotent.
- The Worker has no AI, KV, Phoenix, or customer-data binding. Its only application-service binding is the fixed read-only NOVA staging health target; no NOVA D1 binding exists. No production resource or live business data was changed.

## Follow-up health monitoring — deployed to isolated staging

- The existing Tier 0 heartbeat task now creates a fixed read-only service-health pulse every 15 minutes.
- Probe only the isolated NOVA pilot API readiness endpoint through a dedicated internal service binding and Phoenix 72 staging Worker liveness endpoint through HTTPS GET, using a five-second timeout and no credentials.
- Retain only aggregate booleans, HTTP status codes, and elapsed milliseconds in append-only audit metadata. Do not retain response bodies, customer data, or secrets.
- The Worker code exposes a read-only `GET /health` response with the latest aggregate snapshot; its workers.dev public subdomain remains disabled.
- CI tests cover deterministic scheduling, healthy and unhealthy responses, network failures, response-data redaction, and conservative restart recovery.
- No D1 schema migration is required for this slice. No task submission API or write-capable operation is introduced.

## Explicitly not implemented or enabled

- General-purpose task submission API or user-facing task manager.
- Arbitrary code execution, model invocation, customer-data access, NOVA business-data mutation, Phoenix data mutation, messaging, publishing, spending, or external account actions.
- Write-capable autonomy tiers, approval consumption, or operator-created tasks.
- n8n workflow edits, VPS process changes, and automatic notifications.
- Production Worker, Production D1, production secrets, or live business data changes.

## Resource boundaries

- `arash-ai-background-staging` is bound only to `arash-ai-autonomy-staging`.
- NOVA staging health is checked through a dedicated service binding to the isolated `nova-pilot-staging` API Worker; no NOVA D1 binding or credential is granted.
- Phoenix health is a liveness-only check against the staging Worker root endpoint. Its authenticated `/api/health` route is intentionally not called because the background Worker has no Phoenix API credential.
- The existing `phoenix72-staging` database is not bound to the autonomy Worker. The mixed-use NOVA/Phoenix data store remains outside the agent's database permissions.
- The older `arash-ai-os-staging` Worker and the isolated NOVA staging resources remain separate from Production.

## Remaining work before broader autonomy

1. Verified end-to-end on 2026-12-31 with an automatic 15-minute pulse: NOVA returned HTTP 200 with database readiness true, Phoenix staging returned HTTP 200, the task completed in one attempt with one immutable effect, and the audit sequence was chronologically correct.
2. Add lease-expiry, overlapping-tick, interrupted-execution, and kill-switch runtime tests.
3. Staging implementation in PR #10 adds a bearer-authenticated owner task API, fixed Tier 0 capability allowlist, five-minute single-use approvals bound to a canonical task digest, atomic approval consumption + enqueue, owner-scoped reads, and idempotency conflict handling. It is not deployed; the Worker fails closed until `BACKGROUND_OWNER_TOKEN` is provisioned as a secret.
4. The current approval schema intentionally authorizes only `system.heartbeat`. Generalized approvals for Tier 2/3, write-capable actions, rollback plans, and business-data access remain unimplemented and prohibited.
5. Keep all external messaging, publishing, spending, production changes, and customer-data mutations behind explicit owner approval.
