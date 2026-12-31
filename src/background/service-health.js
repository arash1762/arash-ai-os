const NOVA_HEALTH_URL = "https://nova-pilot-staging.arash-ai.workers.dev/health";
const PHOENIX_HEALTH_URL = "https://arash-ai-os-staging.arash-tavakoli-arta-ba3.workers.dev/";
const HEALTH_INTERVAL_MS = 15 * 60 * 1000;

export function healthPulseTaskFor(now = Date.now()) {
  if (!Number.isFinite(now)) throw new Error("INVALID_HEALTH_PULSE_TIME");
  const bucket = Math.floor(now / HEALTH_INTERVAL_MS);
  return {
    taskId: `health-pulse-${bucket}`,
    idempotencyKey: `health-pulse:${bucket}`,
    expiresAt: (bucket + 1) * HEALTH_INTERVAL_MS + 10 * 60 * 1000
  };
}

async function probe(url, validate, fetchImpl, now, timeoutMs) {
  const startedAt = now();
  try {
    const response = await fetchImpl(url, {
      method: "GET",
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs)
    });
    const data = await validate(response);
    return {
      ok: Boolean(response.ok && data.ok),
      http_status: response.status,
      ...data.fields,
      duration_ms: Math.max(0, now() - startedAt)
    };
  } catch {
    return {
      ok: false,
      http_status: null,
      error_code: "NETWORK_OR_TIMEOUT",
      duration_ms: Math.max(0, now() - startedAt)
    };
  }
}

export async function collectServiceHealth({
  fetchImpl = fetch,
  novaFetchImpl = fetchImpl,
  phoenixFetchImpl = fetchImpl,
  now = Date.now,
  timeoutMs = 5000
} = {}) {
  const [nova, phoenix] = await Promise.all([
    probe(NOVA_HEALTH_URL, async (response) => {
      let body = null;
      try { body = await response.json(); } catch { /* malformed response is unhealthy */ }
      const databaseOk = body?.database === true;
      return {
        ok: body?.status === "running" && body?.product === "NOVA" && databaseOk,
        fields: { database_ok: databaseOk }
      };
    }, novaFetchImpl, now, timeoutMs),
    probe(PHOENIX_HEALTH_URL, async (response) => {
      let body = "";
      try { body = await response.text(); } catch { /* unreadable response is unhealthy */ }
      return {
        ok: body.includes("Phoenix 72 is running"),
        fields: {}
      };
    }, phoenixFetchImpl, now, timeoutMs)
  ]);
  return { nova, phoenix, checked_at: now() };
}


export function createServiceBindingFetch(service) {
  if (!service || typeof service.fetch !== "function") {
    throw new Error("SERVICE_BINDING_UNAVAILABLE");
  }
  return (url, options = {}) => service.fetch(new Request(url, options));
}
