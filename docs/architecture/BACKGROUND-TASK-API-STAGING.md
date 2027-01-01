# ARASH AI staging task API

## Deployment gate

This API is implemented on `feat/owner-approved-task-api-staging` and is intended to stack on PR #9. It is not deployed yet. The Worker returns `503 OWNER_AUTH_NOT_CONFIGURED` until a high-entropy `BACKGROUND_OWNER_TOKEN` secret (at least 32 characters) is configured on the staging Worker. The Worker's public `workers.dev` hostname is disabled and no inbound service binding is configured, so these routes are not reachable yet. Before activation, connect an authenticated control-plane Worker through a private service binding or an Access-protected custom route; do not enable an unauthenticated public hostname. Do not put the token in source code, D1, logs, PR descriptions, or chat messages.

## Authentication

All `/api/tasks*` and `/api/approvals` routes require:

```http
Authorization: Bearer <BACKGROUND_OWNER_TOKEN>
Content-Type: application/json
```

The token authenticates the single configured owner principal `arash-owner`. Missing secret fails closed with 503; missing or invalid token returns 401. Request bodies are capped at 4 KiB.

## Create a single-use approval

`POST /api/approvals`

```json
{ "idempotency_key": "manual-health-check-20261231-001" }
```

The server fixes the action to `system.heartbeat`, scope to `project:arash-ai`, autonomy tier to 0, and task label to a server-defined value. It returns an approval ID, a canonical SHA-256 digest of every task-defining field, a task expiry (15 minutes), and an approval expiry (5 minutes).

## Consume approval and enqueue

`POST /api/tasks`

```json
{
  "approval_id": "<approval_id returned above>",
  "idempotency_key": "manual-health-check-20261231-001",
  "task_expires_at": 1800000000000
}
```

Use the exact `task_expires_at` returned by the approval endpoint. The D1 batch conditionally consumes the approval and inserts the task/audit events atomically. An approval is owner-, scope-, action-, digest-, and expiry-bound; it cannot be consumed twice. Same idempotency key + same digest returns the existing task; same key + different digest returns 409. Tasks are limited to one attempt and the existing fixed read-only health-check runner.

## Read task status

- `GET /api/tasks` — latest 20 tasks owned by the authenticated principal in the fixed project scope.
- `GET /api/tasks/<uuid>` — one owner-scoped task summary.

## Safety boundary

- Only `system.heartbeat` is exposed; no arbitrary payload, code, model prompt, external messaging, publishing, spending, or NOVA/Phoenix business-data mutation.
- No Tier 2/3 capability is enabled. The approval table's action constraint deliberately permits only `system.heartbeat`.
- Approval records and approval events are append-only except for the one-time consumed fields. Task and approval audit ledgers are protected from update/delete.
- The API is not active until both the private ingress path and staging secret are provisioned. Do not deploy the migration or Worker before review and ingress/auth setup.
- Production remains out of scope.
