import test from "node:test";
import assert from "node:assert/strict";
import {
  authenticateOwner, digestTaskSpec, makeTaskSpec,
  validateIdempotencyKey, validateTaskExpiry
} from "../../src/background/task-api.js";

const token = "staging-owner-token-0123456789-abcdefghijkl";

test("owner authentication fails closed when secret is absent or malformed", async () => {
  const request = new Request("https://worker.test/api/tasks");
  assert.deepEqual(await authenticateOwner(request, undefined), {
    ok: false, status: 503, reason: "OWNER_AUTH_NOT_CONFIGURED"
  });
  assert.equal((await authenticateOwner(request, token)).reason, "UNAUTHORIZED");
});

test("owner authentication accepts only the configured bearer token", async () => {
  const good = new Request("https://worker.test/api/tasks", {
    headers: { authorization: `Bearer ${token}` }
  });
  const bad = new Request("https://worker.test/api/tasks", {
    headers: { authorization: "Bearer wrong-token-which-is-long-enough-123456" }
  });
  assert.equal((await authenticateOwner(good, token)).ok, true);
  assert.equal((await authenticateOwner(bad, token)).status, 401);
});

test("idempotency keys are bounded and reject unsafe characters", () => {
  assert.equal(validateIdempotencyKey("manual-check:20261231"), true);
  assert.equal(validateIdempotencyKey("short"), false);
  assert.equal(validateIdempotencyKey("bad key 123"), false);
  assert.equal(validateIdempotencyKey("x".repeat(129)), false);
});

test("task spec is fixed to the one deployed Tier 0 capability", () => {
  const spec = makeTaskSpec("arash-owner", "manual-check:20261231", 2_000_000);
  assert.equal(spec.capability_id, "system.heartbeat");
  assert.equal(spec.tenant_scope, "project:arash-ai");
  assert.equal(spec.autonomy_tier, 0);
  assert.equal(spec.max_attempts, 1);
  assert.throws(() => makeTaskSpec("other-owner", "manual-check:20261231", 2_000_000), /OWNER_SCOPE_DENIED/);
});

test("approval digest binds all task-defining fields", async () => {
  const spec = makeTaskSpec("arash-owner", "manual-check:20261231", 2_000_000);
  const digest = await digestTaskSpec(spec);
  assert.match(digest, /^sha256:[a-f0-9]{64}$/);
  assert.notEqual(digest, await digestTaskSpec({ ...spec, task_expires_at: 2_000_001 }));
  assert.notEqual(digest, await digestTaskSpec({ ...spec, idempotency_key: "manual-check:20261232" }));
});

test("task expiry is bounded to the configured lifetime", () => {
  assert.equal(validateTaskExpiry(10_000, 0), true);
  assert.equal(validateTaskExpiry(0, 0), false);
  assert.equal(validateTaskExpiry(901_000, 0), false);
});

import worker from "../../src/background/worker.js";

test("owner task detail route is matched and fails closed before database access", async () => {
  const response = await worker.fetch(
    new Request("https://worker.test/api/tasks/12345678-1234-1234-1234-123456789abc"),
    {}
  );
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "OWNER_AUTH_NOT_CONFIGURED" });
});


test("public health route fails closed without owner authentication", async () => {
  const response = await worker.fetch(new Request("https://worker.test/health"), {});
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "OWNER_AUTH_NOT_CONFIGURED" });
});
