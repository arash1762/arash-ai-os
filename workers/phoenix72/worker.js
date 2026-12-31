const MODEL = "@cf/google/gemma-4-26b-a4b-it";
const MAX_MESSAGE = 12000;
const MEMORY_LIMIT = 50;
const SESSION_HOURS = 12;
const NOVA_DISABLED_PATHS = new Set([
  "/api/dashboard/workshops",
  "/api/dashboard/workshops/detail",
  "/api/dashboard/workshops/manage",
  "/api/dashboard/location",
  "/api/dashboard/service-data",
  "/api/dashboard/service-records",
  "/api/dashboard/service-records/review",
  "/api/dashboard/service-analytics"
]);

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    try {
      if (url.pathname === "/" && request.method === "GET") {
        return new Response("ARASH AI OS Phoenix 72 is running 🚀", {
          headers: { "content-type": "text/plain; charset=utf-8" }
        });
      }

      if (url.pathname === "/webhook" && request.method === "POST") {
        if (!env.BOT_TOKEN || !env.PHOENIX_OWNER_CHAT_ID || !env.DB || !env.AI) {
          return json({ error: "Service is not fully configured" }, 503);
        }

        if (env.PHOENIX_TELEGRAM_WEBHOOK_SECRET) {
          const supplied = request.headers.get("X-Telegram-Bot-Api-Secret-Token") || "";
          if (!safeEqual(supplied, env.PHOENIX_TELEGRAM_WEBHOOK_SECRET)) {
            return new Response("Unauthorized", { status: 401 });
          }
        }

        const update = await request.json();
        if (update.message) await handleTelegramMessage(update.message, env);
        return json({ ok: true });
      }

      if (url.pathname === "/api/analytics" || url.pathname.startsWith("/api/workshop/") || NOVA_DISABLED_PATHS.has(url.pathname)) {
        return json({ error: "Not found" }, 404);
      }

      if (url.pathname === "/api/analytics") { return await handleAnalytics(request, env); }

      // NOVA dashboard API: separate authentication from the admin API key.
      if (url.pathname.startsWith("/api/dashboard/") || url.pathname.startsWith("/api/workshop/") || url.pathname.startsWith("/api/commerce/")) {
        const response = await handleDashboardApi(request, env, url);
        return applyDashboardCors(response, request.headers.get("Origin") || "", env);
      }

      // Existing Phoenix admin API authentication.
      if (url.pathname.startsWith("/api/")) {
        if (!env.PHOENIX_API_KEY || !safeEqual(
          request.headers.get("Authorization") || "",
          `Bearer ${env.PHOENIX_API_KEY}`
        )) {
          return json({ error: "Unauthorized" }, 401);
        }

        if (!env.DB || !env.AI) {
          return json({ error: "Service is not fully configured" }, 503);
        }

        if (url.pathname === "/api/health" && request.method === "GET") {
          return json({
            status: "running",
            ai: Boolean(env.AI),
            database: Boolean(env.DB),
            telegram: Boolean(env.BOT_TOKEN),
            ownerConfigured: Boolean(env.PHOENIX_OWNER_CHAT_ID),
            dashboard: Boolean(
              env.PHOENIX_DASHBOARD_PASSWORD &&
              env.PHOENIX_SESSION_SECRET &&
              env.PHOENIX_DASHBOARD_ORIGIN
            ),
            project: "ARASH AI OS",
            codename: "Phoenix 72"
          });
        }

        if (url.pathname === "/api/automation/status" && request.method === "GET") {
          const ownerId = requireOwnerId(env);
          const [heartbeat, counts, recent] = await Promise.all([
            env.DB.prepare("SELECT worker_name,status,last_started_at,last_completed_at,last_error,runs,jobs_claimed,jobs_succeeded,jobs_failed,updated_at FROM agent_heartbeats WHERE worker_name = ?").bind("arash-ai-os-staging").first(),
            env.DB.prepare("SELECT status,COUNT(*) AS count FROM agent_jobs WHERE owner_id = ? GROUP BY status").bind(ownerId).all(),
            env.DB.prepare("SELECT id,project,job_type,status,attempts,max_attempts,last_error,created_at,updated_at,completed_at FROM agent_jobs WHERE owner_id = ? ORDER BY created_at DESC LIMIT 10").bind(ownerId).all()
          ]);
          return json({ ok: true, engine: "d1-leased-queue", heartbeat: heartbeat || null, counts: counts.results || [], recent_jobs: recent.results || [] });
        }

        if (url.pathname === "/api/automation/jobs" && request.method === "POST") {
          const body = await readJson(request);
          const project = ["arash-ai", "nova", "phoenix72"].includes(body.project) ? body.project : "arash-ai";
          if (body.job_type !== "system_health_check") return json({ error: "Unsupported job type" }, 400);
          const id = crypto.randomUUID();
          const now = Math.floor(Date.now() / 1000);
          await env.DB.prepare("INSERT INTO agent_jobs (id,owner_id,project,job_type,payload_json,status,available_at,dedupe_key) VALUES (?,?,?,?,?,'queued',?,?)").bind(id, requireOwnerId(env), project, "system_health_check", "{}", now, "manual:" + id).run();
          return json({ ok: true, job_id: id, status: "queued" }, 202);
        }

        if (url.pathname === "/api/chat" && request.method === "POST") {
          return await handleApiChat(request, env);
        }

        if (url.pathname === "/api/memories" && request.method === "GET") {
          const ownerId = requireOwnerId(env);
          const limit = clampInt(url.searchParams.get("limit"), 1, MEMORY_LIMIT, 30);
          const result = await env.DB.prepare(
            `SELECT id, category, content, keywords, importance, created_at, updated_at
             FROM memories WHERE chat_id = ?
             ORDER BY importance DESC, updated_at DESC LIMIT ?`
          ).bind(ownerId, limit).all();

          return json({ ok: true, memories: result.results || [] });
        }

        if (url.pathname === "/api/memories" && request.method === "POST") {
          const body = await request.json();
          const ownerId = requireOwnerId(env);
          const content = cleanText(body.content, 1500);
          if (!content) return json({ error: "content is required" }, 400);

          const result = await saveMemory(env, ownerId, {
            action: body.action === "update" ? "update" : "add",
            existing_id: body.id,
            content,
            category: body.category,
            importance: body.importance,
            keywords: body.keywords
          });

          return json(result, result.ok ? 200 : 400);
        }

        const deleteMatch = url.pathname.match(/^\/api\/memories\/(\d+)$/);
        if (deleteMatch && request.method === "DELETE") {
          const ownerId = requireOwnerId(env);
          const id = Number(deleteMatch[1]);
          const result = await env.DB.prepare(
            "DELETE FROM memories WHERE id = ? AND chat_id = ?"
          ).bind(id, ownerId).run();

          return json({
            ok: true,
            deleted: (result.meta?.changes || 0) > 0
          });
        }

        return json({ error: "Not found" }, 404);
      }

      return new Response("Not found", { status: 404 });

    } catch (error) {
      console.error("Worker error:", error?.stack || error);
      return json({ error: "Internal server error" }, 500);
    }
  },
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(runBackgroundEngine(env, controller).catch(error => {
      console.error("Background engine invocation failed:", error?.stack || error);
    }));
  }
};

async function runBackgroundEngine(env, controller) {
  if (!env.DB || !env.PHOENIX_OWNER_CHAT_ID) return;
  const ownerId = String(env.PHOENIX_OWNER_CHAT_ID);
  const now = Math.floor(Date.now() / 1000);
  const workerName = "arash-ai-os-staging";
  await env.DB.prepare("INSERT INTO agent_heartbeats (worker_name,status,last_started_at,last_error) VALUES (?,'running',?,'') ON CONFLICT(worker_name) DO UPDATE SET status='running',last_started_at=excluded.last_started_at,last_error='',updated_at=CURRENT_TIMESTAMP").bind(workerName, now).run();
  let claimedCount = 0, succeededCount = 0, failedCount = 0;
  try {
    const bucket = Math.floor(now / 900);
    await env.DB.prepare("INSERT OR IGNORE INTO agent_jobs (id,owner_id,project,job_type,payload_json,status,available_at,dedupe_key) VALUES (?, ?, 'arash-ai', 'system_health_check', '{}', 'queued', ?, ?)").bind(crypto.randomUUID(), ownerId, now, "scheduled-health:" + bucket).run();
    const candidates = await env.DB.prepare("SELECT id FROM agent_jobs WHERE owner_id = ? AND available_at <= ? AND (status IN ('queued','retry') OR (status = 'running' AND lease_until IS NOT NULL AND lease_until < ?)) ORDER BY priority ASC, created_at ASC LIMIT 3").bind(ownerId, now, now).all();
    for (const candidate of (candidates.results || [])) {
      const job = await env.DB.prepare("UPDATE agent_jobs SET status='running',attempts=attempts+1,lease_until=?,started_at=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND owner_id=? AND ((status IN ('queued','retry') AND available_at<=?) OR (status='running' AND lease_until IS NOT NULL AND lease_until<?)) RETURNING id,project,job_type,payload_json,attempts,max_attempts").bind(now + 180, new Date(now * 1000).toISOString(), candidate.id, ownerId, now, now).first();
      if (!job) continue;
      claimedCount++;
      await env.DB.prepare("INSERT INTO agent_job_events (id,job_id,event_type,details) VALUES (?,?,?,?)").bind(crypto.randomUUID(), job.id, "claimed", "Scheduled worker claimed the job").run();
      try {
        if (job.job_type !== "system_health_check") throw new Error("Unsupported job type");
        const [probe, tableRows] = await Promise.all([
          env.DB.prepare("SELECT 1 AS ok").first(),
          env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('memories','conversations','tasks','notes','transactions','tool_registry','tool_runs','ceo_approvals','ceo_permissions') ORDER BY name").all()
        ]);
        const required = ["memories","conversations","tasks","notes","transactions","tool_registry","tool_runs","ceo_approvals","ceo_permissions"];
        const found = new Set((tableRows.results || []).map(row => row.name));
        const missing = required.filter(table => !found.has(table));
        const result = { ok: probe?.ok === 1 && missing.length === 0, checked_at: new Date().toISOString(), worker: workerName, runtime: { d1: probe?.ok === 1, ai: Boolean(env.AI), telegram: Boolean(env.BOT_TOKEN), dashboard: Boolean(env.PHOENIX_DASHBOARD_PASSWORD && env.PHOENIX_SESSION_SECRET) }, tables_found: Array.from(found), missing_tables: missing, cron: controller?.cron || "" };
        if (!result.ok) throw new Error("Health check failed; missing tables: " + missing.join(", "));
        await env.DB.prepare("UPDATE agent_jobs SET status='succeeded',lease_until=NULL,result_json=?,last_error='',completed_at=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND owner_id=?").bind(JSON.stringify(result), new Date().toISOString(), job.id, ownerId).run();
        await env.DB.prepare("INSERT INTO agent_job_events (id,job_id,event_type,details) VALUES (?,?,?,?)").bind(crypto.randomUUID(), job.id, "succeeded", "Staging system health check passed").run();
        succeededCount++;
      } catch (jobError) {
        const message = String(jobError?.message || jobError).slice(0, 500);
        const dead = Number(job.attempts) >= Number(job.max_attempts);
        const delay = Math.min(3600, 15 * Math.pow(2, Math.max(0, Number(job.attempts) - 1)));
        await env.DB.prepare("UPDATE agent_jobs SET status=?,available_at=?,lease_until=NULL,last_error=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND owner_id=?").bind(dead ? "dead" : "retry", now + delay, message, job.id, ownerId).run();
        await env.DB.prepare("INSERT INTO agent_job_events (id,job_id,event_type,details) VALUES (?,?,?,?)").bind(crypto.randomUUID(), job.id, dead ? "dead" : "retry", message).run();
        failedCount++;
      }
    }
    await env.DB.prepare("UPDATE agent_heartbeats SET status='idle',last_completed_at=?,last_error='',runs=runs+1,jobs_claimed=jobs_claimed+?,jobs_succeeded=jobs_succeeded+?,jobs_failed=jobs_failed+?,updated_at=CURRENT_TIMESTAMP WHERE worker_name=?").bind(Math.floor(Date.now()/1000), claimedCount, succeededCount, failedCount, workerName).run();
  } catch (error) {
    const message = String(error?.message || error).slice(0, 500);
    await env.DB.prepare("UPDATE agent_heartbeats SET status='error',last_completed_at=?,last_error=?,runs=runs+1,updated_at=CURRENT_TIMESTAMP WHERE worker_name=?").bind(Math.floor(Date.now()/1000), message, workerName).run();
    throw error;
  }
}
// --------------------------------------------------
// GENERAL HELPERS
// --------------------------------------------------

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store"
    }
  });
}

function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) {
    return false;
  }

  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function requireOwnerId(env) {
  if (!env.PHOENIX_OWNER_CHAT_ID) {
    throw new Error("Owner is not configured");
  }
  return String(env.PHOENIX_OWNER_CHAT_ID);
}

function cleanText(value, max = MAX_MESSAGE) {
  if (typeof value !== "string") return "";
  return value.replace(/\u0000/g, "").trim().slice(0, max);
}

function isValidISODate(value) {
  if (typeof value !== "string" || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00.000Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function clampInt(value, min, max, fallback) {
  const n = Number(value);
  return Number.isFinite(n)
    ? Math.max(min, Math.min(max, Math.floor(n)))
    : fallback;
}

// --------------------------------------------------
// NOVA DASHBOARD SECURITY
// --------------------------------------------------

const PHOENIX_PREVIEW_ORIGIN = "https://phoenix-commerce-foundation.phoenix72-command-center.pages.dev";
function allowedDashboardOrigins(env) {
  return [env.PHOENIX_DASHBOARD_ORIGIN || "", PHOENIX_PREVIEW_ORIGIN, "https://automation-orders-staging.phoenix72-command-center.pages.dev", "https://9b24ecdc.phoenix72-command-center.pages.dev", "https://arash1762.github.io", "https://phoenix72-command-center.pages.dev"].filter(Boolean);
}
function applyDashboardCors(response, origin, env) {
  if (!allowedDashboardOrigins(env).includes(origin)) return response;
  const headers = new Headers(response.headers);
  headers.set("access-control-allow-origin", origin);
  headers.set("access-control-allow-methods", "GET, POST, PATCH, DELETE, OPTIONS");
  headers.set("access-control-allow-headers", "Authorization, Content-Type");
  headers.set("vary", "Origin");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
function dashboardHeaders(origin, env) {
  return {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "access-control-allow-origin": origin || env.PHOENIX_DASHBOARD_ORIGIN || "",
    "access-control-allow-methods": "GET, POST, PATCH, DELETE, OPTIONS",
    "access-control-allow-headers": "Authorization, Content-Type",
    "vary": "Origin"
  };
}

function dashboardJson(data, status, env) {
  return new Response(JSON.stringify(data), {
    status: status || 200,
    headers: dashboardHeaders("", env)
  });
}

function base64urlEncode(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);

  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function base64urlDecode(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  const binary = atob(padded);

  return Uint8Array.from(binary, char => char.charCodeAt(0));
}

async function signSession(payload, secret) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );

  const data = base64urlEncode(
    new TextEncoder().encode(JSON.stringify(payload))
  );

  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(data)
  );

  return data + "." + base64urlEncode(new Uint8Array(signature));
}

async function verifySession(token, secret) {
  try {
    if (typeof token !== "string" || token.length > 2000) return null;

    const parts = token.split(".");
    if (parts.length !== 2) return null;

    const [data, signature] = parts;

    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"]
    );

    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      base64urlDecode(signature),
      new TextEncoder().encode(data)
    );

    if (!valid) return null;

    const payload = JSON.parse(
      new TextDecoder().decode(base64urlDecode(data))
    );

    if (
      !payload.sub ||
      !Number.isFinite(payload.exp) ||
      payload.exp <= Math.floor(Date.now() / 1000)
    ) {
      return null;
    }

    return payload;
  } catch {
    return null;
  }
}

async function createDashboardSession(env) {
  const ownerId = requireOwnerId(env);
  const now = Math.floor(Date.now() / 1000);

  return signSession({
    sub: ownerId,
    iat: now,
    exp: now + SESSION_HOURS * 60 * 60
  }, env.PHOENIX_SESSION_SECRET);
}

async function requireDashboardSession(request, env) {
  const authorization = request.headers.get("Authorization") || "";
  if (!authorization.startsWith("Bearer ")) return null;

  const token = authorization.slice(7);
  const payload = await verifySession(token, env.PHOENIX_SESSION_SECRET);

  if (!payload || payload.sub !== requireOwnerId(env)) return null;
  return payload;
}

// --------------------------------------------------
// NOVA DASHBOARD API
// --------------------------------------------------

async function workshopPasswordHash(password, saltText) {
  const salt = base64urlDecode(saltText);
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: 210000 }, key, 256);
  return [...new Uint8Array(bits)].map(b => b.toString(16).padStart(2, "0")).join("");
}

async function requireWorkshopSession(request, env) {
  const auth = request.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) return null;
  const payload = await verifySession(auth.slice(7), env.PHOENIX_SESSION_SECRET);
  if (!payload || payload.role !== "workshop" || !payload.wid || !Number.isInteger(payload.sv)) return null;
  const shop = await env.DB.prepare("SELECT id, name, username, city, phone, status, plan, service_limit, user_limit, session_version FROM workshops WHERE id = ?").bind(payload.wid).first();
  if (!shop || shop.status !== "active" || Number(shop.session_version) !== payload.sv) return null;
  return { payload, shop };
}

async function handleWorkshopApi(request, env, url) {
  const session = await requireWorkshopSession(request, env);
  if (!session) return dashboardJson({ error: "نشست تعمیرگاه معتبر نیست یا منقضی شده است." }, 401, env);
  const shop = session.shop;
  if (url.pathname === "/api/workshop/me" && request.method === "GET") {
    return dashboardJson({ ok: true, workshop: { id: shop.id, name: shop.name, username: shop.username, city: shop.city, phone: shop.phone, plan: shop.plan } }, 200, env);
  }
  if (url.pathname === "/api/workshop/profile" && request.method === "POST") {
    let body;
    try { body = await request.json(); } catch { return dashboardJson({ error: "اطلاعات ارسالی معتبر نیست." }, 400, env); }
    const name = cleanText(body.name, 120);
    const city = cleanText(body.city, 100);
    const phone = cleanText(body.phone, 40);
    if (!name || !city) return dashboardJson({ error: "نام تعمیرگاه و شهر الزامی است." }, 400, env);
    await env.DB.batch([
      env.DB.prepare("UPDATE workshops SET name = ?, city = ?, phone = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?").bind(name, city, phone, shop.id),
      env.DB.prepare("INSERT INTO workshop_audit (id, workshop_id, actor_type, actor_id, event_type, details) VALUES (?, ?, 'workshop', ?, 'profile_updated', ?)").bind(crypto.randomUUID(), shop.id, shop.id, JSON.stringify({name,city,phone}))
    ]);
    return dashboardJson({ ok: true, workshop: { id: shop.id, name, username: shop.username, city, phone, plan: shop.plan } }, 200, env);
  }

  if (url.pathname === "/api/workshop/service-records" && request.method === "GET") {
    const rows = await env.DB.prepare("SELECT id, customer_id, customer_name, customer_phone, vehicle_make, vehicle_model, vehicle_year, vehicle_trim, odometer_km, service_date, engine_oil_brand, engine_oil_product, engine_oil_viscosity, engine_oil_liters, oil_filter_brand, air_filter_brand, cabin_filter_brand, notes, created_at FROM service_records WHERE workshop_id = ? ORDER BY service_date DESC, created_at DESC LIMIT 300").bind(shop.id).all();
    return dashboardJson({ ok: true, records: rows.results || [] }, 200, env);
  }

  if (url.pathname === "/api/workshop/service-records" && request.method === "POST") {
    let body;
    try { body = await request.json(); } catch { return dashboardJson({ error: "اطلاعات سرویس معتبر نیست." }, 400, env); }
    const make = cleanText(body.vehicle_make, 100);
    const model = cleanText(body.vehicle_model, 100);
    const serviceDate = cleanText(body.service_date, 10);
    if (!make || !model || !isValidISODate(serviceDate)) return dashboardJson({ error: "سازنده، مدل خودرو و تاریخ معتبر سرویس الزامی است." }, 400, env);
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tehran", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    if (serviceDate > today) return dashboardJson({ error: "تاریخ سرویس نمی‌تواند در آینده باشد." }, 400, env);
    const usage=await env.DB.prepare("SELECT COUNT(*) AS count FROM service_records WHERE workshop_id=?").bind(shop.id).first();
    if(Number(usage?.count||0)>=Number(shop.service_limit||500))return dashboardJson({error:"سقف ثبت سرویس این طرح تکمیل شده است."},403,env);
    const numeric = (value, max = 1000000000) => {
      if (value === "" || value === null || value === undefined) return null;
      const n = Number(value);
      return Number.isFinite(n) && n >= 0 && n <= max ? n : null;
    };
    const year = numeric(body.vehicle_year, 2100);
    const odometer = numeric(body.odometer_km, 10000000);
    const oilLiters = numeric(body.engine_oil_liters, 1000);
    const gearLiters = numeric(body.gearbox_oil_liters, 1000);
    const customerName = cleanText(body.customer_name, 120);
    const custom --- TRUNCATED --- 173,293 chars