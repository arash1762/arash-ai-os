# Phoenix 72 — Execution Safety Foundation

Status: implementation specification and acceptance contract (not a claim of deployed functionality).
Branch: feat/phoenix72-execution-safety-foundation

## Scope and non-goals

This document defines the first safe implementation slice for Phoenix 72 inside the existing ARASH AI OS. It is intentionally limited to control-plane design, interfaces, and testable invariants. It does not authorize new data access, production changes, secret access, new services, paid model providers, or changes to NOVA customer data.

The first implementation must reuse the existing runtime, storage, and connector permissions. If an existing component cannot satisfy an invariant, fail closed and report the missing capability; do not silently broaden permissions.

## Execution pipeline

Every tool/action invocation must pass through this ordered pipeline:

1. Normalize the request into an immutable execution envelope.
2. Resolve the authenticated principal and tenant/workspace context from trusted server-side identity, never from user-supplied payload fields.
3. Resolve the registered capability and its declared input/output schema.
4. Evaluate policy against principal, capability, resource scope, operation, environment, and approval state.
5. Reserve an idempotency key before side effects.
6. Append an audit event for the authorization decision.
7. Invoke the capability only after an allow decision and successful reservation.
8. Append completion/failure audit event with a redacted result summary.
9. Return a bounded result; never return secrets or unrelated tenant/customer data.

Any missing identity, policy, scope, capability, or audit dependency is a deny-by-default condition. No direct tool execution path may bypass this gateway.

## Core contracts

### Execution envelope

Required fields:
- execution_id: server-generated unique identifier
- idempotency_key: caller-supplied stable key or server-generated key, scoped to principal + tenant + capability
- principal_id: trusted authenticated identity
- tenant_id: trusted tenant/workspace scope where applicable
- capability_id and capability_version
- operation and resource_scope
- environment: local | test | staging | production
- requested_at and correlation_id
- input_digest: digest of canonicalized input; do not persist raw sensitive input by default

Never accept principal_id, tenant_id, environment, or approval state as authoritative when supplied only by the caller.

### Policy decision

Return a structured decision:
- effect: allow | deny
- policy_id and policy_version
- reason_code
- required_approval (boolean)
- obligations: bounded constraints such as row scope, field allowlist, rate limit, or output redaction

High-impact actions (production writes, external messages, purchases, permission changes, secret operations, destructive operations) must remain denied unless a separate explicit owner approval is present and validated by the host. This specification does not grant that approval.

### Idempotency

Use a uniqueness constraint on (principal_id, tenant_id, capability_id, idempotency_key). Persist request digest and execution state:
- reserved
- running
- succeeded
- failed
- indeterminate

Rules:
- Same key + same digest + succeeded: return the stored bounded result; do not execute again.
- Same key + different digest: reject with IDEMPOTENCY_CONFLICT.
- Same key + running/reserved: return IN_PROGRESS; do not start a second worker.
- Timeout after side effect may have begun: mark indeterminate; require reconciliation, never blind retry.
- A retry is allowed only after a definitive failure known to have occurred before side effects, or after explicit reconciliation.

### Audit log

Append-only events:
- authorization_decision
- execution_reserved
- execution_started
- execution_succeeded
- execution_failed
- execution_indeterminate
- approval_checked

Minimum metadata: event_id, execution_id, timestamp, principal_id, tenant_id, capability_id/version, operation, environment, policy_id/version, decision/reason_code, idempotency_key hash, input_digest, outcome, duration_ms, correlation_id.

Do not log credentials, tokens, secret values, raw customer records, full prompts containing personal data, or unrestricted tool output. Redact by schema before persistence. Audit write failure must block side effects (fail closed). Access to audit records must itself be policy-checked and tenant-scoped.

### Memory isolation

Use physically or logically separate namespaces with explicit access policies:
- personal: user preferences and personal context; owner-only
- tenant_customer: customer/workshop records; tenant-scoped and purpose-limited
- project_operational: project configuration, capability registry, technical runbooks
- execution_ephemeral: short-lived task state with TTL

Rules:
- No implicit cross-namespace retrieval or vector search.
- Every memory read requires a namespace + principal + tenant + purpose check.
- Customer data must never be copied into personal memory.
- Personal memory must never be used to enrich another tenant's customer context.
- Retrieval results must preserve provenance and tenant labels; reject mixed-scope result sets.
- Logs store references/digests, not memory payloads.

### Hybrid model router

The router selects only from already configured and authorized model endpoints. No new provider, credential, account, or paid service is introduced by this design.

Routing inputs: task class, data classification, required tool capability, latency/cost budget already configured, and provider availability.

Rules:
- Classify data before routing. Sensitive/customer data may go only to endpoints already approved for that classification; otherwise use a permitted local/private route or refuse.
- The router cannot grant tool permissions. Model output is an untrusted proposal; all tool calls return through the Execution Gateway.
- Prefer deterministic/local route for structured extraction and policy-sensitive decisions where available.
- Use stronger configured model only when task complexity warrants it and policy allows the data transfer.
- Record model identifier, route reason, data class, and latency/cost metadata without recording raw sensitive prompts.
- On provider failure, fallback only to an equally or more restrictive authorized route; otherwise fail closed.

## Security invariants

1. No tool side effect without an allow decision and durable audit reservation.
2. No cross-tenant read/write, including via cache, search, embeddings, retries, or error paths.
3. No duplicate side effect for the same idempotency key.
4. No secret values in logs, model prompts, traces, or user-facing errors.
5. No model response can bypass policy or invoke a capability directly.
6. Audit failure, identity failure, policy failure, or ambiguous execution state blocks automatic execution.
7. Customer and personal memory remain isolated in every retrieval and write path.
8. Production/high-impact operations remain denied absent a separately validated owner approval.

## Minimum acceptance tests

- Missing/invalid principal => denied; capability not invoked.
- Caller spoofs tenant_id/environment => trusted context wins; spoof rejected.
- Policy deny => no capability invocation; decision audited.
- Audit store unavailable => no side effect.
- Same idempotency key + same payload submitted concurrently => exactly one capability invocation.
- Same key + different payload => conflict and no second invocation.
- Timeout after side effect begins => indeterminate; automatic retry blocked.
- Tenant A queries Tenant B identifiers through direct lookup, search, cache, vector retrieval, and export => zero records disclosed.
- Personal memory query cannot retrieve tenant/customer records and vice versa.
- Model requests a forbidden capability => gateway denies it regardless of model output.
- Sensitive task with no approved route => refusal; no provider call.
- Provider fallback cannot downgrade data protection.
- Logs are checked against seeded canary secrets and customer PII; no raw values appear.
- Audit read endpoints enforce principal and tenant scope.

## Implementation order

1. Inventory the actual existing gateway, identity source, policy registry, storage, and tool invocation call sites. Identify every bypass.
2. Add contract tests around the current interfaces before refactoring.
3. Implement policy enforcement at the single execution choke point.
4. Add durable idempotency reservation and append-only redacted audit events using existing storage.
5. Enforce memory namespace checks at both write and retrieval boundaries.
6. Add routing as a pure selection layer over existing configured providers; route all tool calls back through the gateway.
7. Run tenant-isolation, privacy, replay, failure-injection, and regression suites.
8. Keep changes in a non-production branch and Draft PR until review and explicit approval.

## Current evidence and limitations

The current ARASH AI OS project master notes that Phoenix tool-registry rows are not proof of live execution. This specification therefore makes no claim that an Execution Gateway, audit store, idempotency store, memory isolation, or Hybrid router is currently implemented. Before coding runtime changes, the actual source tree and invocation paths must be accessible and inspected. If the repository connector cannot read the source tree, stop rather than inventing code or claiming tests passed.
