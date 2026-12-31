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
