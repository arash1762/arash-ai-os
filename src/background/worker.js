import { collectServiceHealth, createServiceBindingFetch, healthPulseTaskFor } from "./service-health.js";
import { decideRuntimeRecovery } from "./task-state.js";
import { authenticateOwner, digestTaskSpec, makeTaskSpec, validateTaskExpiry } from "./task-api.js";

const WORKER_NAME = "arash-ai-background-staging";
const ALLOWED_CAPABILITY = "system.heartbeat";
const ALLOWED_OWNER = "arash-owner";
const ALLOWED_SCOPE = "project:arash-ai";

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
  });
}

async function sha256(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function audit(db, taskId, eventType, fromState, toState, now, metadata = {}) {
  await db.prepare(`
    INSERT INTO background_task_audit
      (event_id, task_id, event_type, actor_id, from_state, to_state, metadata_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    crypto.randomUUID(), taskId, eventType, WORKER_NAME, fromState, toState,
    JSON.stringify(metadata), now
  ).run();
}

async function transition(db, taskId, fromState, toState, now, extraSql = "", extraValues = []) {
  const result = await db.prepare(`
    UPDATE background_tasks
       SET state = ?, state_version = state_version + 1, updated_at = ?
       ${extraSql}
     WHERE task_id = ? AND state = ?
     RETURNING task_id
  `).bind(toState, now, ...extraValues, taskId, fromState).first();
  if (!result) throw new Error("TASK_STATE_RACE");
}


async function recoverStaleTasks(db, now) {
  const stale = await db.prepare(`
    SELECT task_id, state, lease_expires_at, side_effect_started_at, output_digest
      FROM background_tasks
     WHERE (state IN ('leased','running') AND lease_expires_at <= ?)
        OR (state = 'verifying' AND output_digest IS NOT NULL)
     ORDER BY updated_at ASC
     LIMIT 25
  `).bind(now).all();

  for (const task of stale.results || []) {
    const decision = decideRuntimeRecovery({
      state: task.state,
      leaseExpiresAt: task.lease_expires_at,
      sideEffectStartedAt: task.side_effect_started_at,
      outputDigest: task.output_digest
    }, now);

    if (decision.action === "requeue") {
      const changed = await db.prepare(`
        UPDATE background_tasks
           SET state = 'queued',
               state_version = state_version + 1,
               lease_owner = NULL,
               lease_token_hash = NULL,
               lease_expires_at = NULL,
               heartbeat_at = NULL,
               next_run_at = ?,
               last_error_code = 'LEASE_EXPIRED_BEFORE_EFFECT',
               updated_at = ?
         WHERE task_id = ?
           AND state = 'leased'
           AND lease_expires_at <= ?
           AND side_effect_started_at IS NULL
         RETURNING task_id
      `).bind(now, now, task.task_id, now).first();
      if (changed) {
        await audit(db, task.task_id, "lease_recovered_safe", "leased", "queued", now, {
          reason: decision.reason
        });
      }
    } else if (decision.action === "indeterminate") {
      const changed = await db.prepare(`
        UPDATE background_tasks
           SET state = 'indeterminate',
               state_version = state_version + 1,
               lease_owner = NULL,
               lease_token_hash = NULL,
               lease_expires_at = NULL,
               heartbeat_at = NULL,
               last_error_code = 'LEASE_EXPIRED_AFTER_START',
               updated_at = ?
         WHERE task_id = ?
           AND state = 'running'
           AND lease_expires_at <= ?
         RETURNING task_id
      `).bind(now, task.task_id, now).first();
      if (changed) {
        await audit(db, task.task_id, "task_indeterminate", "running", "indeterminate", now, {
          reason: decision.reason
        });
      }
    } else if (decision.action === "complete") {
      const changed = await db.prepare(`
        UPDATE background_tasks
           SET state = 'completed',
               state_version = state_version + 1,
               updated_at = ?
         WHERE task_id = ?
           AND state = 'verifying'
           AND output_digest IS NOT NULL
         RETURNING task_id
      `).bind(now, task.task_id).first();
      if (changed) {
        await audit(db, task.task_id, "task_completed", "verifying", "completed", now, {
          recovered_after_restart: true
        });
      }
    }
  }
}

async function ensureScheduledHealthPulse(db, now) {
  const scheduled = healthPulseTaskFor(now);
  const inputDigest = "sha256:" + await sha256("arash-ai-health-pulse:v1:nova-api:phoenix-staging");
  await db.prepare(`
    INSERT OR IGNORE INTO background_tasks (
      task_id, owner_id, tenant_scope, task_label, capability_id,
      capability_allowlist_json, autonomy_tier, state, idempotency_key,
      input_digest, attempt_count, max_attempts, next_run_at, expires_at,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, 0, 'queued', ?, ?, 0, 3, ?, ?, ?, ?)
  `).bind(
    scheduled.taskId, ALLOWED_OWNER, ALLOWED_SCOPE,
    "ARASH AI / NOVA / Phoenix read-only health pulse",
    ALLOWED_CAPABILITY, JSON.stringify([ALLOWED_CAPABILITY]),
    scheduled.idempotencyKey, inputDigest, now, scheduled.expiresAt, now, now
  ).run();
}

async function runHeartbeatTask(db, task, tickId, now, novaService) {
  const allowed = JSON.parse(task.capability_allowlist_json);
  if (
    task.owner_id !== ALLOWED_OWNER ||
    task.tenant_scope !== ALLOWED_SCOPE ||
    task.capability_id !== ALLOWED_CAPABILITY ||
    !Array.isArray(allowed) ||
    allowed.length !== 1 ||
    allowed[0] !== ALLOWED_CAPABILITY ||
    task.autonomy_tier !== 0
  ) {
    throw new Error("BACKGROUND_POLICY_DENIED");
  }

  const leaseToken = crypto.randomUUID();
  const leaseTokenHash = await sha256(leaseToken);
  const leased = await db.prepare(`
    UPDATE background_tasks
       SET state = 'leased',
           state_version = state_version + 1,
           attempt_count = attempt_count + 1,
           lease_owner = ?,
           lease_token_hash = ?,
           lease_expires_at = ?,
           heartbeat_at = ?,
           updated_at = ?
     WHERE task_id = ?
       AND state = 'queued'
       AND capability_id = ?
       AND owner_id = ?
       AND tenant_scope = ?
       AND autonomy_tier = 0
       AND attempt_count < max_attempts
       AND next_run_at <= ?
       AND expires_at > ?
     RETURNING task_id
  `).bind(
    WORKER_NAME, leaseTokenHash, now + 60_000, now, now,
    task.task_id, ALLOWED_CAPABILITY, ALLOWED_OWNER, ALLOWED_SCOPE, now, now
  ).first();

  if (!leased) return false;
  let lastEventAt = now;
  const eventAt = () => {
    lastEventAt = Math.max(Date.now(), lastEventAt + 1);
    return lastEventAt;
  };

  try {
    const leasedAt = eventAt();
    await audit(db, task.task_id, "task_leased", "queued", "leased", leasedAt, { worker: WORKER_NAME, tickId });

    const startedAt = eventAt();
    await transition(
      db, task.task_id, "leased", "running", startedAt,
      ", heartbeat_at = ?, side_effect_started_at = ?",
      [startedAt, startedAt]
    );
    await audit(db, task.task_id, "task_started", "leased", "running", startedAt, { capability: ALLOWED_CAPABILITY });

    // Fixed HTTPS GETs only. Responses are reduced to health booleans and timing;
    // no credentials, customer records, or response bodies are retained.
    const health = await collectServiceHealth({ novaFetchImpl: createServiceBindingFetch(novaService) });
    const snapshotAt = eventAt();
    await audit(db, task.task_id, "service_health_snapshot", "running", "running", snapshotAt, health);

    // The local heartbeat effect remains idempotent and immutable.
    const effectAt = eventAt();
    await db.prepare(`
      INSERT OR IGNORE INTO background_task_effects (task_id, effect_name, executed_at)
      VALUES (?, ?, ?)
    `).bind(task.task_id, ALLOWED_CAPABILITY, effectAt).run();

    const outputDigest = "sha256:" + await sha256(JSON.stringify(health));
    const verifyingAt = eventAt();
    await transition(
      db, task.task_id, "running", "verifying", verifyingAt,
      ", output_digest = ?, lease_owner = NULL, lease_token_hash = NULL, lease_expires_at = NULL, heartbeat_at = ?",
      [outputDigest, verifyingAt]
    );
    await audit(db, task.task_id, "task_verified", "running", "verifying", verifyingAt, {
      effect: ALLOWED_CAPABILITY,
      nova_ok: health.nova.ok,
      phoenix_ok: health.phoenix.ok
    });

    const completedAt = eventAt();
    await transition(db, task.task_id, "verifying", "completed", completedAt);
    await audit(db, task.task_id, "task_completed", "verifying", "completed", completedAt, { effect: ALLOWED_CAPABILITY });
    await db.prepare("UPDATE background_runtime_ticks SET claimed_task_id = ? WHERE tick_id = ?")
      .bind(task.task_id, tickId).run();
    return true;
  } catch (error) {
    const failureAt = eventAt();
    // Once a local effect may have started, do not replay automatically.
    await db.prepare(`
      UPDATE background_tasks
         SET state = 'indeterminate',
             state_version = state_version + 1,
             lease_owner = NULL,
             lease_token_hash = NULL,
             lease_expires_at = NULL,
             heartbeat_at = NULL,
             last_error_code = ?,
             updated_at = ?
       WHERE task_id = ? AND state IN ('leased','running','verifying')
    `).bind(
      error?.message === "BACKGROUND_POLICY_DENIED" ? "POLICY_DENIED" : "EXECUTION_UNCERTAIN",
      failureAt, task.task_id
    ).run();
    await audit(db, task.task_id, "task_indeterminate", "running", "indeterminate", failureAt, {
      code: error?.message === "BACKGROUND_POLICY_DENIED" ? "POLICY_DENIED" : "EXECUTION_UNCERTAIN"
    });
    throw error;
  }
}



async function readJsonBody(request) {
  const declaredLength = Number(request.headers.get("content-length") || 0);
  if (declaredLength > 4096) return { ok: false, error: "BODY_TOO_LARGE" };
  if (!request.body) return { ok: false, error: "INVALID_BODY" };
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > 4096) {
        await reader.cancel();
        return { ok: false, error: "BODY_TOO_LARGE" };
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try {
    const value = JSON.parse(new TextDecoder().decode(bytes));
    if (!value || typeof value !== "object" || Array.isArray(value)) return { ok: false, error: "INVALID_BODY" };
    return { ok: true, value };
  } catch { return { ok: false, error: "INVALID_JSON" }; }
}

async function requireOwner(request, env) {
  const auth = await authenticateOwner(request, env.BACKGROUND_OWNER_TOKEN);
  if (!auth.ok) return { response: json({ error: auth.reason }, auth.status) };
  return { ownerId: auth.ownerId };
}

async function createTaskApproval(request, env) {
  const principal = await requireOwner(request, env);
  if (principal.response) return principal.response;
  const parsed = await readJsonBody(request);
  if (!parsed.ok) return json({ error: parsed.error }, 400);
  const now = Date.now();
  let spec;
  try { spec = makeTaskSpec(principal.ownerId, parsed.value.idempotency_key, now + 15 * 60 * 1000); }
  catch (error) { return json({ error: error.message }, 400); }
  const payloadDigest = await digestTaskSpec(spec);
  const approvalId = crypto.randomUUID();
  const approvalExpiresAt = now + 5 * 60 * 1000;
  await env.DB.batch([
    env.DB.prepare(`
      INSERT INTO background_task_approvals
        (approval_id, owner_id, tenant_scope, action_type, payload_digest, status, created_at, expires_at)
      VALUES (?, ?, ?, ?, ?, 'approved', ?, ?)
    `).bind(approvalId, principal.ownerId, ALLOWED_SCOPE, ALLOWED_CAPABILITY, payloadDigest, now, approvalExpiresAt),
    env.DB.prepare(`
      INSERT INTO background_task_approval_events
        (event_id, approval_id, event_type, actor_id, task_id, created_at)
      VALUES (?, ?, 'created', ?, NULL, ?)
    `).bind(crypto.randomUUID(), approvalId, principal.ownerId, now)
  ]);
  return json({
    approval_id: approvalId,
    action_type: ALLOWED_CAPABILITY,
    payload_digest: payloadDigest,
    task_expires_at: spec.task_expires_at,
    approval_expires_at: approvalExpiresAt,
    single_use: true
  }, 201);
}

async function createApprovedTask(request, env) {
  const principal = await requireOwner(request, env);
  if (principal.response) return principal.response;
  const parsed = await readJsonBody(request);
  if (!parsed.ok) return json({ error: parsed.error }, 400);
  const { idempotency_key: key, task_expires_at: taskExpiresAt, approval_id: approvalId } = parsed.value;
  const now = Date.now();
  if (typeof approvalId !== "string" || !/^[0-9a-f-]{36}$/i.test(approvalId)) return json({ error: "INVALID_APPROVAL_ID" }, 400);
  if (!validateTaskExpiry(taskExpiresAt, now)) return json({ error: "INVALID_TASK_EXPIRY" }, 400);
  let spec;
  try { spec = makeTaskSpec(principal.ownerId, key, taskExpiresAt); }
  catch (error) { return json({ error: error.message }, 400); }
  const payloadDigest = await digestTaskSpec(spec);
  const existing = await env.DB.prepare(`
    SELECT task_id, state, input_digest
      FROM background_tasks
     WHERE owner_id = ? AND tenant_scope = ? AND capability_id = ? AND idempotency_key = ?
  `).bind(principal.ownerId, ALLOWED_SCOPE, ALLOWED_CAPABILITY, key).first();
  if (existing) {
    if (existing.input_digest !== payloadDigest) return json({ error: "IDEMPOTENCY_CONFLICT" }, 409);
    return json({ task_id: existing.task_id, state: existing.state, idempotent_replay: true }, 200);
  }

  const taskId = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare(`
      UPDATE background_task_approvals
         SET consumed_at = ?, consumed_by_task_id = ?
       WHERE approval_id = ? AND owner_id = ? AND tenant_scope = ?
         AND action_type = ? AND payload_digest = ? AND status = 'approved'
         AND consumed_at IS NULL AND expires_at > ?
         AND NOT EXISTS (
           SELECT 1 FROM background_tasks
            WHERE owner_id = ? AND tenant_scope = ? AND capability_id = ? AND idempotency_key = ?
         )
       RETURNING approval_id
    `).bind(now, taskId, approvalId, principal.ownerId, ALLOWED_SCOPE, ALLOWED_CAPABILITY, payloadDigest, now,
      principal.ownerId, ALLOWED_SCOPE, ALLOWED_CAPABILITY, key),
    env.DB.prepare(`
      INSERT INTO background_tasks (
        task_id, owner_id, tenant_scope, task_label, capability_id,
        capability_allowlist_json, autonomy_tier, state, idempotency_key,
        input_digest, attempt_count, max_attempts, next_run_at, expires_at,
        created_at, updated_at
      )
      SELECT ?, ?, ?, ?, ?, ?, 0, 'queued', ?, ?, 0, 1, ?, ?, ?, ?
       WHERE EXISTS (
         SELECT 1 FROM background_task_approvals
          WHERE approval_id = ? AND consumed_by_task_id = ? AND consumed_at = ?
       )
      ON CONFLICT(owner_id, tenant_scope, capability_id, idempotency_key) DO NOTHING
    `).bind(
      taskId, principal.ownerId, ALLOWED_SCOPE, "ARASH AI manual read-only health check",
      ALLOWED_CAPABILITY, JSON.stringify([ALLOWED_CAPABILITY]), key, payloadDigest,
      now, taskExpiresAt, now, now, approvalId, taskId, now
    ),
    env.DB.prepare(`
      INSERT INTO background_task_audit
        (event_id, task_id, event_type, actor_id, from_state, to_state, metadata_json, created_at)
      SELECT ?, ?, 'task_queued', ?, NULL, 'queued', ?, ?
       WHERE EXISTS (SELECT 1 FROM background_tasks WHERE task_id = ?)
    `).bind(
      crypto.randomUUID(), taskId, principal.ownerId,
      JSON.stringify({ capability: ALLOWED_CAPABILITY, approval_id: approvalId, payload_digest: payloadDigest }),
      now, taskId
    ),
    env.DB.prepare(`
      INSERT INTO background_task_approval_events
        (event_id, approval_id, event_type, actor_id, task_id, created_at)
      SELECT ?, ?, 'consumed', ?, ?, ?
       WHERE EXISTS (
         SELECT 1 FROM background_task_approvals
          WHERE approval_id = ? AND consumed_by_task_id = ? AND consumed_at = ?
       )
    `).bind(crypto.randomUUID(), approvalId, principal.ownerId, taskId, now, approvalId, taskId, now)
  ]);

  const created = await env.DB.prepare(`
    SELECT task_id, state, input_digest
      FROM background_tasks
     WHERE owner_id = ? AND tenant_scope = ? AND capability_id = ? AND idempotency_key = ?
  `).bind(principal.ownerId, ALLOWED_SCOPE, ALLOWED_CAPABILITY, key).first();
  if (created) {
    if (created.input_digest !== payloadDigest) return json({ error: "IDEMPOTENCY_CONFLICT" }, 409);
    return json({ task_id: created.task_id, state: created.state, idempotent_replay: created.task_id !== taskId }, 202);
  }
  return json({ error: "APPROVAL_INVALID_EXPIRED_CONSUMED_OR_PAYLOAD_MISMATCH" }, 403);
}

async function listOwnerTasks(request, env) {
  const principal = await requireOwner(request, env);
  if (principal.response) return principal.response;
  const rows = await env.DB.prepare(`
    SELECT task_id, task_label, capability_id, state, attempt_count, max_attempts,
           expires_at, last_error_code, created_at, updated_at
      FROM background_tasks
     WHERE owner_id = ? AND tenant_scope = ?
     ORDER BY created_at DESC LIMIT 20
  `).bind(principal.ownerId, ALLOWED_SCOPE).all();
  return json({ tasks: rows.results || [] });
}

async function getOwnerTask(request, env, taskId) {
  const principal = await requireOwner(request, env);
  if (principal.response) return principal.response;
  const task = await env.DB.prepare(`
    SELECT task_id, task_label, capability_id, state, attempt_count, max_attempts,
           expires_at, last_error_code, created_at, updated_at
      FROM background_tasks
     WHERE task_id = ? AND owner_id = ? AND tenant_scope = ?
  `).bind(taskId, principal.ownerId, ALLOWED_SCOPE).first();
  return task ? json({ task }) : json({ error: "NOT_FOUND" }, 404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/approvals" && request.method === "POST") return createTaskApproval(request, env);
    if (url.pathname === "/api/tasks" && request.method === "POST") return createApprovedTask(request, env);
    if (url.pathname === "/api/tasks" && request.method === "GET") return listOwnerTasks(request, env);
    const taskMatch = /^\/api\/tasks\/([0-9a-f-]{36})$/i.exec(url.pathname);
    if (taskMatch && request.method === "GET") return getOwnerTask(request, env, taskMatch[1]);
    if (url.pathname.startsWith("/api/")) return json({ error: "not_found" }, 404);
    if (request.method === "GET" && url.pathname === "/health") {
      const principal = await requireOwner(request, env);
      if (principal.response) return principal.response;
      const [latest, latestHealthRow] = await Promise.all([
        env.DB.prepare(`
          SELECT worker_name, cron_expression, scheduled_at, finished_at, status, claimed_task_id
            FROM background_runtime_ticks
           ORDER BY started_at DESC LIMIT 1
        `).first(),
        env.DB.prepare(`
          SELECT metadata_json, created_at
            FROM background_task_audit
           WHERE event_type = 'service_health_snapshot'
           ORDER BY created_at DESC LIMIT 1
        `).first()
      ]);
      let latestHealth = null;
      if (latestHealthRow) {
        try {
          latestHealth = { ...JSON.parse(latestHealthRow.metadata_json), recorded_at: latestHealthRow.created_at };
        } catch { latestHealth = { ok: false, error_code: "INVALID_HEALTH_AUDIT" }; }
      }
      return json({ ok: true, service: WORKER_NAME, latestTick: latest ?? null, latestHealth });
    }
    return json({ error: "not_found" }, 404);
  },

  async scheduled(controller, env) {
    const now = Date.now();
    const tickId = `${controller.scheduledTime}:${controller.cron}`;
    const inserted = await env.DB.prepare(`
      INSERT OR IGNORE INTO background_runtime_ticks
        (tick_id, worker_name, cron_expression, scheduled_at, started_at, status)
      VALUES (?, ?, ?, ?, ?, 'started')
    `).bind(tickId, WORKER_NAME, controller.cron, controller.scheduledTime, now).run();

    if (!inserted.meta || inserted.meta.changes === 0) return;

    try {
      await recoverStaleTasks(env.DB, now);
      await ensureScheduledHealthPulse(env.DB, now);
      const candidate = await env.DB.prepare(`
        SELECT task_id, owner_id, tenant_scope, capability_id,
               capability_allowlist_json, autonomy_tier
          FROM background_tasks
         WHERE state = 'queued'
           AND capability_id = ?
           AND owner_id = ?
           AND tenant_scope = ?
           AND autonomy_tier = 0
           AND attempt_count < max_attempts
           AND next_run_at <= ?
           AND expires_at > ?
         ORDER BY next_run_at, created_at
         LIMIT 1
      `).bind(ALLOWED_CAPABILITY, ALLOWED_OWNER, ALLOWED_SCOPE, now, now).first();

      let claimed = false;
      if (candidate) claimed = await runHeartbeatTask(env.DB, candidate, tickId, now, env.NOVA_API);

      await env.DB.prepare(`
        UPDATE background_runtime_ticks
           SET status = 'completed', finished_at = ?, claimed_task_id = COALESCE(claimed_task_id, ?)
         WHERE tick_id = ?
      `).bind(Date.now(), claimed ? candidate.task_id : null, tickId).run();
    } catch (error) {
      await env.DB.prepare(`
        UPDATE background_runtime_ticks
           SET status = 'failed', finished_at = ?, error_code = ?
         WHERE tick_id = ?
      `).bind(Date.now(), "SCHEDULED_EXECUTION_FAILED", tickId).run();
      throw error;
    }
  }
};
