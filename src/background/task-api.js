const OWNER_ID = "arash-owner";
const TENANT_SCOPE = "project:arash-ai";
const CAPABILITY_ID = "system.heartbeat";
const TASK_LABEL = "ARASH AI manual read-only health check";
const MAX_TASK_LIFETIME_MS = 15 * 60 * 1000;

export async function authenticateOwner(request, configuredToken) {
  if (typeof configuredToken !== "string" || configuredToken.length < 32) {
    return { ok: false, status: 503, reason: "OWNER_AUTH_NOT_CONFIGURED" };
  }
  const header = request.headers.get("authorization") || "";
  const match = /^Bearer ([A-Za-z0-9._~-]{32,512})$/.exec(header);
  if (!match) return { ok: false, status: 401, reason: "UNAUTHORIZED" };
  const encoder = new TextEncoder();
  const supplied = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(match[1])));
  const expected = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(configuredToken)));
  let difference = 0;
  for (let i = 0; i < supplied.length; i += 1) difference |= supplied[i] ^ expected[i];
  return difference === 0
    ? { ok: true, ownerId: OWNER_ID }
    : { ok: false, status: 401, reason: "UNAUTHORIZED" };
}

export function validateIdempotencyKey(value) {
  return typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/.test(value);
}

export function makeTaskSpec(ownerId, idempotencyKey, taskExpiresAt) {
  if (ownerId !== OWNER_ID) throw new Error("OWNER_SCOPE_DENIED");
  if (!validateIdempotencyKey(idempotencyKey)) throw new Error("INVALID_IDEMPOTENCY_KEY");
  if (!Number.isSafeInteger(taskExpiresAt)) throw new Error("INVALID_TASK_EXPIRY");
  return {
    owner_id: OWNER_ID,
    tenant_scope: TENANT_SCOPE,
    capability_id: CAPABILITY_ID,
    task_label: TASK_LABEL,
    autonomy_tier: 0,
    idempotency_key: idempotencyKey,
    max_attempts: 1,
    task_expires_at: taskExpiresAt
  };
}

export async function digestTaskSpec(spec) {
  const canonical = JSON.stringify({
    owner_id: spec.owner_id,
    tenant_scope: spec.tenant_scope,
    capability_id: spec.capability_id,
    task_label: spec.task_label,
    autonomy_tier: spec.autonomy_tier,
    idempotency_key: spec.idempotency_key,
    max_attempts: spec.max_attempts,
    task_expires_at: spec.task_expires_at
  });
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical));
  return "sha256:" + [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function validateTaskExpiry(value, now = Date.now()) {
  return Number.isSafeInteger(value) && value > now && value <= now + MAX_TASK_LIFETIME_MS;
}

export const TASK_API_POLICY = Object.freeze({
  ownerId: OWNER_ID,
  tenantScope: TENANT_SCOPE,
  capabilityId: CAPABILITY_ID,
  autonomyTier: 0,
  maxTaskLifetimeMs: MAX_TASK_LIFETIME_MS
});
