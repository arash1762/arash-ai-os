# Background autonomy implementation status

## Implemented

- Pure task-state and policy helpers: fail-closed identity/scope checks, capability allowlists, expiry, attempt budgets, autonomy tiers, kill-switch checks, and Tier 2 reversibility/idempotency guards.
- Durable D1 task state, append-only audit events, five-minute runtime ticks, immutable effect records, deterministic task idempotency, and a Tier 0 scheduled Worker.
- Dedicated isolated Cloudflare resources in the separate **Arash AI** account: Worker `arash-ai-background-staging` and D1 `arash-ai-autonomy-staging` (EU jurisdiction). The Worker is bound only to this operational D1.
- The Worker runs a local heartbeat task and, on a fixed 15-minute cadence, schedules a read-only health pulse for the isolated NOVA pilot API and the Phoenix 72 staging Worker.
- Health probes use fixed HTTPS GET URLs, bounded timeouts, no credentials, no customer/business data, and no response-body retention. Only status booleans, HTTP status codes, and elapsed milliseconds are stored in append-only audit metadata.
- `GET /health` exposes only the latest runtime tick and aggregate service-health summary. All other HTTP routes remain unavailable.
- The seeded first heartbeat task completed. Subsequent Cron ticks are being recorded as completed in D1.
- Node built-in CI validates task lifecycle, schema constraints, tick deduplication, effect idempotency, immutable audit/effect ledgers, and the bounded health-probe helpers.

## Explicitly not implemented or enabled

- No general-purpose task submission API or user-facing task manager.
- No arbitrary code execution, model invocation, customer-data access, NOVA business-data mutation, Phoenix data mutation, messaging, publishing, spending, or external account actions.
- No write-capable autonomy tier is enabled in the runtime.
- No n8n workflow was edited or activated; no VPS process was added.
- No Production Worker, Production D1, production secret, or live business data was changed.
- No automatic notifications are sent; health results are available through the read-only status endpoint and D1 audit trail.

## Resource boundaries

- `arash-ai-background-staging` is bound only to `arash-ai-autonomy-staging`.
- NOVA health is read from the isolated `nova-pilot-staging` API Worker in the separate Arash AI Cloudflare account.
- Phoenix health is a liveness-only check against the staging Worker root endpoint. Its authenticated `/api/health` route is intentionally not called because the background Worker has no Phoenix API credential.
- The existing `phoenix72-staging` database is not bound to the autonomy Worker. The mixed-use NOVA/Phoenix data store remains outside the agent's database permissions.
- The older `arash-ai-os-staging` Worker and the isolated NOVA staging resources remain separate from Production.

## Remaining work before broader autonomy

1. Verify the deployed service-health pulse end-to-end from D1 audit metadata and the read-only `/health` response.
2. Add lease-expiry, overlapping-tick, interrupted-execution, and kill-switch runtime tests.
3. Add a tightly authenticated task-submission interface with replay-safe idempotency before enabling operator-created tasks.
4. Implement single-use, expiring, payload-bound approvals and atomic approval consumption before any Tier 2/3 or write-capable operation.
5. Keep all external messaging, publishing, spending, production changes, and customer-data mutations behind explicit owner approval.
