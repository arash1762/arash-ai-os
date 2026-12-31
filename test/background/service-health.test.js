import test from "node:test";
import assert from "node:assert/strict";
import { collectServiceHealth, createServiceBindingFetch, healthPulseTaskFor } from "../../src/background/service-health.js";

test("health pulse identity is deterministic within a 15-minute bucket", () => {
  const first = healthPulseTaskFor(1_800_000);
  const second = healthPulseTaskFor(2_699_999);
  assert.deepEqual(first, second);
  assert.notEqual(first.taskId, healthPulseTaskFor(2_700_000).taskId);
});

test("health pulse rejects invalid time", () => {
  assert.throws(() => healthPulseTaskFor(Number.NaN), /INVALID_HEALTH_PULSE_TIME/);
});

test("service health probe accepts only the expected NOVA readiness response and Phoenix liveness marker", async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    if (url.includes("nova-pilot-staging")) {
      return new Response(JSON.stringify({ status: "running", product: "NOVA", database: true }), { status: 200 });
    }
    return new Response("ARASH AI OS Phoenix 72 is running 🚀", { status: 200 });
  };
  let clock = 100;
  const result = await collectServiceHealth({ fetchImpl, now: () => clock++, timeoutMs: 1000 });
  assert.equal(result.nova.ok, true);
  assert.equal(result.nova.database_ok, true);
  assert.equal(result.phoenix.ok, true);
  assert.equal(calls.length, 2);
  assert.ok(calls.every(call => call.options.method === "GET" && call.options.cache === "no-store"));
});

test("health probe reports database readiness failure without leaking response bodies", async () => {
  const fetchImpl = async (url) => {
    if (url.includes("nova-pilot-staging")) {
      return new Response(JSON.stringify({ status: "running", product: "NOVA", database: false, customer: "private" }), { status: 200 });
    }
    return new Response("unavailable", { status: 503 });
  };
  const result = await collectServiceHealth({ fetchImpl, now: () => 100 });
  assert.equal(result.nova.ok, false);
  assert.equal(result.nova.database_ok, false);
  assert.equal(result.phoenix.ok, false);
  assert.equal(JSON.stringify(result).includes("private"), false);
  assert.equal(JSON.stringify(result).includes("unavailable"), false);
});

test("network failures become bounded unhealthy summaries", async () => {
  const result = await collectServiceHealth({
    fetchImpl: async () => { throw new Error("secret-bearing network error"); },
    now: () => 100
  });
  assert.equal(result.nova.ok, false);
  assert.equal(result.phoenix.ok, false);
  assert.equal(result.nova.error_code, "NETWORK_OR_TIMEOUT");
  assert.equal(JSON.stringify(result).includes("secret-bearing"), false);
});


test("NOVA can be checked through a dedicated internal service binding", async () => {
  let internalCalls = 0;
  const fetchImpl = async () => new Response("ARASH AI OS Phoenix 72 is running 🚀", { status: 200 });
  const novaFetchImpl = async (url, options) => {
    internalCalls += 1;
    assert.ok(url.includes("nova-pilot-staging"));
    assert.equal(options.method, "GET");
    return new Response(JSON.stringify({ status: "running", product: "NOVA", database: true }), { status: 200 });
  };
  const result = await collectServiceHealth({ fetchImpl, novaFetchImpl, now: () => 100 });
  assert.equal(internalCalls, 1);
  assert.equal(result.nova.ok, true);
  assert.equal(result.phoenix.ok, true);
});


test("service binding adapter constructs a Request for the downstream Worker", async () => {
  let received;
  const fetcher = createServiceBindingFetch({
    fetch: async (request) => {
      received = request;
      return new Response(JSON.stringify({ status: "running", product: "NOVA", database: true }), { status: 200 });
    }
  });
  const response = await fetcher("https://nova-pilot-staging/health", { method: "GET", cache: "no-store" });
  assert.equal(response.status, 200);
  assert.ok(received instanceof Request);
  assert.equal(new URL(received.url).pathname, "/health");
  assert.equal(received.method, "GET");
});

test("service binding adapter fails closed when the binding is missing", () => {
  assert.throws(() => createServiceBindingFetch(null), /SERVICE_BINDING_UNAVAILABLE/);
});
