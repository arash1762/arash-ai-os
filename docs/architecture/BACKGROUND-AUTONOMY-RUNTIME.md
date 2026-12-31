# ARASH AI — Background Autonomy Runtime

Status: design and acceptance contract; not yet implemented or running.
Related: `docs/phoenix72/EXECUTION-SAFETY-FOUNDATION.md`, Draft PR #6.

## Product requirement

ARASH AI must continue authorized work when Arash is not present in the chat or the mobile app is closed. A chat turn is an input channel, not the lifetime of an agent. The system must be able to accept a goal, plan bounded work, execute safe steps in the background, persist progress, recover after interruption, and report a concise outcome when the user returns or when a configured notification channel is authorized.

This is controlled autonomy, not unrestricted agency. The agent may independently perform only actions covered by an explicit policy and bounded task mandate.

## Reuse-first runtime placement

- Reuse the existing VPS, Docker/n8n runtime, Cloudflare resources, and existing connected integrations where they already provide the required capability.
- Do not introduce a new paid scheduler, queue, database, model provider, or always-on service.
- First inventory the existing n8n workflows, webhook triggers, worker process, persistence, backups, and monitoring. Do not read or print secrets.
- If the existing runtime cannot provide durable jobs, leases, and safe recovery, document the gap and stop for owner approval rather than provisioning infrastructure.
- n8n may orchestrate triggers and integrations, but every privileged action must still call the Phoenix Execution Gateway. Workflow configuration is not an authorization boundary.

## Runtime lifecycle

1. **Intake** — accept a user-approved standing goal or a one-off task. Store its scope, owner, allowed capabilities, prohibited actions, expiry, and completion criteria.
2. **Plan** — create small, independently verifiable steps. Each step has preconditions, expected outputs, risk class, timeout, retry policy, and evidence requirement.
3. **Schedule** — wake on an approved schedule, webhook/event, dependency completion, or retry deadline. Do not poll external systems aggressively.
4. **Lease** — atomically claim a task with a lease expiry and heartbeat. A second worker must not execute the same active step.
5. **Authorize** — re-evaluate identity, scope, policy, approvals, and budget immediately before each side effect through the Execution Gateway.
6. **Execute** — run one bounded step; persist a checkpoint and redacted evidence after each completed step.
7. **Recover** — after crash/timeout, inspect durable state. Resume only when the previous step is known not to have caused a side effect; otherwise mark indeterminate and require reconciliation.
8. **Verify** — run the step's acceptance check; do not treat tool invocation success as task success.
9. **Close or escalate** — mark completed, blocked, failed, expired, or awaiting approval. Preserve a reason and next action.
10. **Report** — deliver a concise digest through an already authorized channel; if no channel is approved, keep the report in the task inbox for the next user session.

## Task state machine

`draft -> approved -> queued -> leased -> running -> verifying -> completed`

Other terminal or paused states:
- `awaiting_approval`
- `blocked`
- `failed`
- `indeterminate`
- `cancelled`
- `expired`

Only the owner or a policy-authorized controller may approve, expand, cancel, or resume a task. A model cannot approve its own plan or elevate its permissions.

## Autonomy tiers

### Tier 0 — Observe
Read authorized status, inspect logs/CI, summarize, and detect anomalies. No external side effects.

### Tier 1 — Prepare
Create local analysis, code changes on authorized non-protected branches, tests, documentation, and Draft PRs. No merge or deploy.

### Tier 2 — Bounded execution
Run explicitly pre-authorized reversible operations within a narrow resource scope, with idempotency, audit, and rollback/reconciliation plans.

### Tier 3 — Approval required
Production deploys/writes, database migrations on live data, secrets, permission/security changes, purchases/costs, public publishing, customer/supplier messages, destructive operations, and any action outside the task mandate. Pause and request explicit approval from Arash.

Default tier is 0. Tiers 1 and 2 require a standing task mandate with exact repository/resource scope and expiry. Tier 3 is never auto-approved by a standing mandate.

## Scheduling and concurrency rules

- Every task has owner, tenant/workspace, task_id, step_id, schedule, expiry, priority, max runtime, max attempts, and cost ceiling (zero unless separately approved).
- Use bounded concurrency and per-capability rate limits. Prevent overlapping runs for the same task/resource unless explicitly safe.
- Use durable leases and heartbeats; expired leases do not automatically imply a step is safe to replay.
- Add exponential backoff with jitter for transient failures, a maximum attempt count, and a dead-letter/blocked state.
- Stop loops on repeated identical failures, unexpected scope changes, rate-limit signals, or missing evidence.
- Support quiet hours and notification throttling; never send external notifications unless the channel and message class are authorized.
- A kill switch must stop new work and request safe cancellation of running work. In-flight ambiguous side effects become indeterminate, not silently retried.

## Memory and checkpoints

- Persist task plans, state transitions, step outputs, evidence references, and resume checkpoints in a project-operational namespace.
- Keep personal memory and tenant/customer memory isolated as specified in the Phoenix execution safety foundation.
- Store only the minimum data needed to resume. Prefer IDs, hashes, and references over copying customer records or secrets.
- Checkpoints must be versioned and validated before resume; incompatible state is blocked for review.
- Task context is not authority: every resumed step rechecks permissions and current policy.

## Agent coordination

- A coordinator owns task state and delegates bounded subtasks to specialist agents/models.
- Each delegated task has a single owner, explicit inputs/outputs, deadline, and capability allowlist.
- Specialist agents return proposals and evidence; they cannot grant permissions, approve actions, or directly invoke privileged tools outside the gateway.
- The coordinator reconciles conflicting results, validates evidence, and records attribution for each action.
- Avoid uncontrolled agent-to-agent loops. Set maximum delegation depth, message count, and total task runtime.

## Observability and user control

For every task, expose:
- goal and current status
- current step and last successful checkpoint
- next scheduled wake-up
- elapsed time and attempt count
- actions taken, evidence links, and verification results
- blocked reason and approval needed
- cancellation/pause control

Audit all state transitions and tool actions. Redact personal/customer data and secrets. A user-facing report must distinguish verified facts, inferred findings, and unresolved blockers.

## Minimum acceptance tests

1. A queued task executes while no chat session is active.
2. Closing the mobile app does not cancel a durable approved task.
3. Restarting the worker resumes from a verified checkpoint without repeating completed side effects.
4. Two workers racing for one task produce one lease holder and one execution.
5. Expired lease with ambiguous side effect becomes indeterminate and is not auto-replayed.
6. Task expiry and max-attempt limits stop further execution.
7. A task cannot exceed its capability allowlist, resource scope, runtime, or approved cost ceiling.
8. Tier 3 action pauses and requests explicit owner approval.
9. A model/delegated agent cannot approve its own action or escalate its tier.
10. Kill switch stops new work and safely handles in-flight work.
11. No notification is sent through an unapproved channel.
12. Cross-tenant and personal/customer memory isolation remains enforced after restart and delegation.
13. Every completed task has verification evidence; a successful tool call alone is insufficient.
14. Worker crash at every state transition is tested for safe recovery.

## First implementation slice

1. Read-only inventory of existing VPS/n8n deployment and repository source; never access secrets.
2. Identify existing durable storage and scheduler/trigger support. Do not create infrastructure.
3. Add task state machine and policy contract tests using local/test fixtures.
4. Implement one harmless background task (for example, repository CI/status monitoring) with Tier 0 permissions.
5. Demonstrate execution with no chat session, restart recovery, deduplication, and an audit trail.
6. Only then add Tier 1 repository work, gated by explicit branch and PR scope.
7. Keep production, live customer data, external messaging, costs, and deployment actions blocked.

## Honest status

This document is a design contract, not evidence of a running background agent. Background execution is not achieved merely by writing a workflow or leaving a chat open. It requires a durable worker/trigger, persisted task state, safe lease/recovery behavior, gateway-enforced permissions, and observable evidence. No runtime, workflow, secret, production resource, or paid service was changed by adding this document.
