import test from "node:test";
import assert from "node:assert/strict";
import {
  authorizeBackgroundStep, calculateRetryAt, idempotencyDecision,
  recoverExpiredLease, transitionTask, isTerminalTaskState, decideRuntimeRecovery
} from "../../src/background/task-state.js";

const baseTask = (overrides = {}) => ({
  taskId: "task-1", ownerId: "owner-1", tenantScope: "project:arash-ai",
  capabilityId: "repo.status.read", capabilityAllowlist: ["repo.status.read"],
  state: "queued", stateVersion: 0, expiresAt: 5000,
  attemptCount: 0, maxAttempts: 3, autonomyTier: 0,
  idempotencyKey: "idem-1", ...overrides
});

test("only declared state transitions are accepted", () => {
  const next = transitionTask(baseTask(), "leased", { now: 100 });
  assert.equal(next.state, "leased");
  assert.equal(next.stateVersion, 1);
  assert.throws(() => transitionTask(baseTask({ state: "completed" }), "queued"), /ILLEGAL_TRANSITION/);
});

test("terminal states are terminal", () => {
  for (const state of ["completed", "cancelled", "expired"]) assert.equal(isTerminalTaskState(state), true);
  assert.equal(isTerminalTaskState("queued"), false);
});

test("expired lease is requeued only with explicit proof no side effect started", () => {
  const leased = baseTask({ state: "leased", leaseExpiresAt: 50, leaseOwner: "worker-a", leaseTokenHash: "hash" });
  const recovered = recoverExpiredLease(leased, { now: 100, sideEffectDefinitelyNotStarted: true });
  assert.equal(recovered.state, "queued");
  assert.equal(recovered.leaseOwner, null);
  assert.equal(recovered.nextRunAt, 100);
});

test("expired lease with unknown side-effect status becomes indeterminate", () => {
  const leased = baseTask({ state: "leased", leaseExpiresAt: 50 });
  assert.equal(recoverExpiredLease(leased, { now: 100 }).state, "indeterminate");
});

test("expired running task is never blindly replayed", () => {
  const running = baseTask({ state: "running", leaseExpiresAt: 50 });
  assert.equal(recoverExpiredLease(running, { now: 100, sideEffectDefinitelyNotStarted: true }).state, "indeterminate");
});

test("authorization fails closed for untrusted identity and tenant mismatch", () => {
  const task = baseTask();
  assert.equal(authorizeBackgroundStep(task, { principalTrusted: false, tenantScope: task.tenantScope }, 10).reason, "UNTRUSTED_PRINCIPAL");
  assert.equal(authorizeBackgroundStep(task, { principalTrusted: true, tenantScope: "tenant:other" }, 10).reason, "TENANT_SCOPE_MISMATCH");
});

test("authorization denies capability escalation, expiry, and exhausted attempts", () => {
  const context = { principalTrusted: true, tenantScope: "project:arash-ai" };
  assert.equal(authorizeBackgroundStep(baseTask({ capabilityId: "repo.write" }), context, 10).reason, "CAPABILITY_NOT_ALLOWLISTED");
  assert.equal(authorizeBackgroundStep(baseTask({ expiresAt: 10 }), context, 10).reason, "TASK_EXPIRED");
  assert.equal(authorizeBackgroundStep(baseTask({ attemptCount: 3 }), context, 10).reason, "ATTEMPT_BUDGET_EXHAUSTED");
});

test("Tier 3 requires a task-matching, validated, unexpired owner approval", () => {
  const task = baseTask({ autonomyTier: 3 });
  const context = { principalTrusted: true, tenantScope: task.tenantScope };
  assert.equal(authorizeBackgroundStep(task, context, 10).reason, "EXPLICIT_APPROVAL_REQUIRED");
  assert.equal(authorizeBackgroundStep(task, { ...context, ownerApprovalValidated: true, approvalMatchesTask: true, approvalNotExpired: true }, 10).effect, "allow");
});

test("Tier 2 requires reversible scope, rollback plan, and idempotency", () => {
  const task = baseTask({ autonomyTier: 2 });
  const context = { principalTrusted: true, tenantScope: task.tenantScope };
  assert.equal(authorizeBackgroundStep(task, context, 10).reason, "TIER_2_GUARDS_MISSING");
  assert.equal(authorizeBackgroundStep({ ...task, boundedReversible: true, rollbackPlanPresent: true }, context, 10).effect, "allow");
});

test("kill switch blocks queued work", () => {
  const task = baseTask();
  assert.equal(authorizeBackgroundStep(task, { principalTrusted: true, tenantScope: task.tenantScope, killSwitchEnabled: true }, 10).reason, "KILL_SWITCH_ENABLED");
});

test("idempotency distinguishes replay, conflict, in-progress, and indeterminate", () => {
  assert.deepEqual(idempotencyDecision(null, "d1"), { action: "reserve" });
  assert.deepEqual(idempotencyDecision({ requestDigest: "d1", state: "succeeded" }, "d1"), { action: "replay_result" });
  assert.deepEqual(idempotencyDecision({ requestDigest: "d1", state: "running" }, "d1"), { action: "in_progress" });
  assert.deepEqual(idempotencyDecision({ requestDigest: "d1", state: "indeterminate" }, "d1"), { action: "reconcile_required" });
  assert.deepEqual(idempotencyDecision({ requestDigest: "d1", state: "succeeded" }, "d2"), { action: "reject", reason: "IDEMPOTENCY_CONFLICT" });
});

test("retry uses bounded exponential backoff and refuses ambiguous side effects", () => {
  assert.equal(calculateRetryAt({ attemptCount: 2, maxAttempts: 4, now: 100, baseDelayMs: 100, jitter: 0, sideEffectDefinitelyNotStarted: true }), 300);
  assert.throws(() => calculateRetryAt({ attemptCount: 1, maxAttempts: 4, sideEffectDefinitelyNotStarted: false }), /AMBIGUOUS_SIDE_EFFECT_NO_RETRY/);
  assert.throws(() => calculateRetryAt({ attemptCount: 4, maxAttempts: 4, sideEffectDefinitelyNotStarted: true }), /RETRY_BUDGET_EXHAUSTED/);
});


test("runtime recovery requeues only an expired lease with proof no effect began", () => {
  assert.deepEqual(
    decideRuntimeRecovery({ state: "leased", leaseExpiresAt: 50, sideEffectStartedAt: null }, 100),
    { action: "requeue", reason: "SIDE_EFFECT_PROVEN_NOT_STARTED" }
  );
  assert.deepEqual(
    decideRuntimeRecovery({ state: "leased", leaseExpiresAt: 150, sideEffectStartedAt: null }, 100),
    { action: "none", reason: "LEASE_NOT_EXPIRED" }
  );
});

test("runtime recovery never replays running work after lease expiry", () => {
  assert.deepEqual(
    decideRuntimeRecovery({ state: "running", leaseExpiresAt: 50, sideEffectStartedAt: 10 }, 100),
    { action: "indeterminate", reason: "SIDE_EFFECT_MAY_HAVE_STARTED" }
  );
});

test("runtime recovery finalizes verifying work only with a durable output digest", () => {
  assert.deepEqual(
    decideRuntimeRecovery({ state: "verifying", outputDigest: "sha256:abc" }, 100),
    { action: "complete", reason: "DURABLE_OUTPUT_VERIFIED" }
  );
  assert.deepEqual(
    decideRuntimeRecovery({ state: "verifying", outputDigest: null }, 100),
    { action: "none", reason: "NO_RECOVERABLE_STATE" }
  );
});
