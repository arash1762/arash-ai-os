/**
 * Pure policy/state helpers for ARASH AI background tasks.
 * No I/O, credentials, timers, or side effects. Persistence/worker adapters
 * must call these checks before claiming or invoking any capability.
 */

export const TASK_STATES = Object.freeze([
  "draft", "approved", "queued", "leased", "running", "verifying",
  "completed", "awaiting_approval", "blocked", "failed",
  "indeterminate", "cancelled", "expired"
]);

const TRANSITIONS = Object.freeze({
  draft: ["approved", "cancelled", "expired"],
  approved: ["queued", "awaiting_approval", "blocked", "cancelled", "expired"],
  queued: ["leased", "blocked", "cancelled", "expired"],
  leased: ["running", "queued", "indeterminate", "blocked", "cancelled", "expired"],
  running: ["verifying", "awaiting_approval", "blocked", "failed", "indeterminate", "cancelled"],
  verifying: ["completed", "awaiting_approval", "blocked", "failed", "indeterminate"],
  awaiting_approval: ["queued", "cancelled", "expired", "blocked"],
  blocked: ["queued", "awaiting_approval", "cancelled", "expired"],
  failed: ["queued", "cancelled", "expired"],
  indeterminate: ["awaiting_approval", "blocked", "cancelled"],
  completed: [],
  cancelled: [],
  expired: []
});

const TERMINAL = new Set(["completed", "cancelled", "expired"]);

export function transitionTask(task, nextState, { now = Date.now() } = {}) {
  if (!task || !TASK_STATES.includes(task.state)) throw new Error("INVALID_TASK_STATE");
  if (!TASK_STATES.includes(nextState)) throw new Error("INVALID_NEXT_STATE");
  if (!TRANSITIONS[task.state].includes(nextState)) {
    throw new Error(`ILLEGAL_TRANSITION:${task.state}->${nextState}`);
  }
  return { ...task, state: nextState, stateVersion: (task.stateVersion ?? 0) + 1, updatedAt: now };
}

export function recoverExpiredLease(task, { now = Date.now(), sideEffectDefinitelyNotStarted } = {}) {
  if (!task || !["leased", "running"].includes(task.state)) {
    throw new Error("TASK_HAS_NO_ACTIVE_LEASE");
  }
  if (!Number.isFinite(task.leaseExpiresAt) || task.leaseExpiresAt > now) {
    throw new Error("LEASE_NOT_EXPIRED");
  }
  // Requeue only with positive evidence that no side effect could have started.
  const safeToReplay = task.state === "leased" && sideEffectDefinitelyNotStarted === true;
  const state = safeToReplay ? "queued" : "indeterminate";
  return {
    ...transitionTask(task, state, { now }),
    leaseOwner: null,
    leaseTokenHash: null,
    leaseExpiresAt: null,
    heartbeatAt: null,
    nextRunAt: safeToReplay ? now : null
  };
}

export function authorizeBackgroundStep(task, context, now = Date.now()) {
  const deny = (reason) => ({ effect: "deny", reason });
  if (!task || !context || context.principalTrusted !== true) return deny("UNTRUSTED_PRINCIPAL");
  if (task.state !== "queued") return deny("TASK_NOT_QUEUED");
  if (!task.taskId || !task.ownerId || !task.capabilityId) return deny("INCOMPLETE_TASK_SCOPE");
  if (!Array.isArray(task.capabilityAllowlist) || !task.capabilityAllowlist.includes(task.capabilityId)) {
    return deny("CAPABILITY_NOT_ALLOWLISTED");
  }
  if (context.tenantScope !== task.tenantScope) return deny("TENANT_SCOPE_MISMATCH");
  if (!Number.isFinite(task.expiresAt) || task.expiresAt <= now) return deny("TASK_EXPIRED");
  if (!Number.isInteger(task.attemptCount) || !Number.isInteger(task.maxAttempts) ||
      task.maxAttempts < 1 || task.attemptCount >= task.maxAttempts) return deny("ATTEMPT_BUDGET_EXHAUSTED");
  if (![0, 1, 2, 3].includes(task.autonomyTier)) return deny("INVALID_AUTONOMY_TIER");
  if (task.autonomyTier === 3 &&
      !(context.ownerApprovalValidated === true &&
        context.approvalMatchesTask === true &&
        context.approvalNotExpired === true)) {
    return deny("EXPLICIT_APPROVAL_REQUIRED");
  }
  if (task.autonomyTier === 2 &&
      (task.boundedReversible !== true || task.rollbackPlanPresent !== true || !task.idempotencyKey)) {
    return deny("TIER_2_GUARDS_MISSING");
  }
  if (context.killSwitchEnabled === true) return deny("KILL_SWITCH_ENABLED");
  return { effect: "allow", reason: "POLICY_CHECKS_PASSED" };
}

export function idempotencyDecision(existing, requestDigest) {
  if (!existing) return { action: "reserve" };
  if (existing.requestDigest !== requestDigest) return { action: "reject", reason: "IDEMPOTENCY_CONFLICT" };
  if (existing.state === "succeeded") return { action: "replay_result" };
  if (["reserved", "running"].includes(existing.state)) return { action: "in_progress" };
  if (existing.state === "indeterminate") return { action: "reconcile_required" };
  if (existing.state === "failed" && existing.sideEffectDefinitelyNotStarted === true) {
    return { action: "retry_after_reconciliation" };
  }
  return { action: "reject", reason: "RETRY_NOT_PROVEN_SAFE" };
}

export function calculateRetryAt({
  attemptCount, maxAttempts, now = Date.now(), baseDelayMs = 1000,
  maxDelayMs = 60 * 60 * 1000, jitter = 0.5, sideEffectDefinitelyNotStarted
}) {
  if (sideEffectDefinitelyNotStarted !== true) throw new Error("AMBIGUOUS_SIDE_EFFECT_NO_RETRY");
  if (!Number.isInteger(attemptCount) || attemptCount < 1 ||
      !Number.isInteger(maxAttempts) || attemptCount >= maxAttempts) {
    throw new Error("RETRY_BUDGET_EXHAUSTED");
  }
  if (!Number.isFinite(jitter) || jitter < 0 || jitter > 1) throw new Error("INVALID_JITTER");
  const exponential = Math.min(maxDelayMs, baseDelayMs * (2 ** (attemptCount - 1)));
  return now + Math.round(exponential * (1 + jitter));
}

export function isTerminalTaskState(state) {
  return TERMINAL.has(state);
}


/**
 * Classify a persisted task after a worker restart. Requeue only a lease
 * that provably never entered running; running work is ambiguous and must
 * become indeterminate. A verifying task with a durable output digest can
 * be safely finalized without repeating its effect.
 */
export function decideRuntimeRecovery(task, now = Date.now()) {
  if (!task || typeof task !== "object") throw new Error("INVALID_RECOVERY_TASK");
  if (task.state === "verifying" && typeof task.outputDigest === "string" && task.outputDigest.length > 0) {
    return { action: "complete", reason: "DURABLE_OUTPUT_VERIFIED" };
  }
  if (!["leased", "running"].includes(task.state)) return { action: "none", reason: "NO_RECOVERABLE_STATE" };
  if (!Number.isFinite(task.leaseExpiresAt) || task.leaseExpiresAt > now) {
    return { action: "none", reason: "LEASE_NOT_EXPIRED" };
  }
  if (task.state === "leased" && task.sideEffectStartedAt == null) {
    return { action: "requeue", reason: "SIDE_EFFECT_PROVEN_NOT_STARTED" };
  }
  return { action: "indeterminate", reason: "SIDE_EFFECT_MAY_HAVE_STARTED" };
}
