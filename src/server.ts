import "dotenv/config";
import { readFile } from "node:fs/promises";
import { timingSafeEqual } from "node:crypto";
import { randomUUID } from "node:crypto";
import Fastify from "fastify";
import { createDatabasePool } from "./db/pool.js";
import { checkDatabase } from "./db/health.js";
import { PostgresMissionRepository } from "./missions/postgres-repository.js";
import { MissionService } from "./missions/service.js";
import { MISSION_STATUSES } from "./missions/types.js";
import type { MissionStatus } from "./missions/types.js";
import { AdapterRegistry } from "./adapters/registry.js";
import { VirtualMasterAdapter } from "./adapters/virtual-master/adapter.js";
import { OpenAICompatiblePlannerProvider } from "./planner/openai-compatible-provider.js";
import { FallbackPlannerProvider } from "./planner/fallback-provider.js";
import { validatePlannerDraft } from "./planner/contracts.js";
import { FixedWindowRateLimiter } from "./planner/rate-limit.js";
import { PlannerService } from "./planner/service.js";
import { resolveApprovalExpiry } from "./security/approval-expiry.js";
import { AgentService } from "./agents/service.js";
import { usesDeviceCredentialRoute } from "./security/agent-route-auth.js";
import { createOperatorSessionToken, isOperatorId, verifyOperatorSessionToken } from "./security/operator-session.js";
import { PostgresOperatorAuditStore } from "./workers/postgres-operator-audit.js";
import { PostgresWorkerRegistry } from "./workers/postgres-registry.js";
import type { OperatorDecisionInput } from "./workers/operator-reconciliation.js";

const app = Fastify({
  logger: { level: process.env.LOG_LEVEL ?? "info" },
  bodyLimit: 1024 * 1024,
});

const databaseUrl = process.env.DATABASE_URL;
const pool = databaseUrl ? createDatabasePool(databaseUrl) : null;
const repository = pool ? new PostgresMissionRepository(pool) : null;
const missions = repository ? new MissionService(repository, repository) : null;
const agents = pool ? new AgentService(pool) : null;
const operatorAudit = pool ? new PostgresOperatorAuditStore(pool) : null;
// Worker heartbeat activation is opt-in and does not expose provisioning or task execution.
const workerHeartbeatsEnabled = process.env.WORKER_HEARTBEATS_ENABLED === "true";
const workerRegistry = pool && workerHeartbeatsEnabled ? new PostgresWorkerRegistry(pool) : null;
const apiToken = process.env.API_TOKEN;
const adapters = new AdapterRegistry();
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
const plannerRateLimiter = new FixedWindowRateLimiter(10, 60_000, 10_000);
const plannerProviders = [];
const plannerBaseUrl = process.env.PLANNER_API_BASE_URL;
const plannerApiKey = process.env.PLANNER_API_KEY;
const plannerModel = process.env.PLANNER_MODEL;
if (plannerBaseUrl && plannerApiKey && plannerModel) {
  plannerProviders.push(new OpenAICompatiblePlannerProvider({ baseUrl: plannerBaseUrl, apiKey: plannerApiKey, model: plannerModel, providerId: process.env.PLANNER_PROVIDER_ID ?? "primary" }));
}
const plannerFallbackBaseUrl = process.env.PLANNER_FALLBACK_API_BASE_URL;
const plannerFallbackApiKey = process.env.PLANNER_FALLBACK_API_KEY;
const plannerFallbackModel = process.env.PLANNER_FALLBACK_MODEL;
if (plannerFallbackBaseUrl && plannerFallbackApiKey && plannerFallbackModel) {
  plannerProviders.push(new OpenAICompatiblePlannerProvider({ baseUrl: plannerFallbackBaseUrl, apiKey: plannerFallbackApiKey, model: plannerFallbackModel, providerId: process.env.PLANNER_FALLBACK_PROVIDER_ID ?? "fallback" }));
}
const planner = plannerProviders.length
  ? new PlannerService(new FallbackPlannerProvider(plannerProviders, validatePlannerDraft))
  : null;
adapters.register(new VirtualMasterAdapter());

const prototypeAccessKey = process.env.PROTOTYPE_ACCESS_KEY;
const uiSessionSeconds = 8 * 60 * 60;
const uiLoginBuckets = new Map<string, { count: number; resetAt: number }>();
function constantTimeStringEqual(left: string | undefined, right: string | undefined): boolean {
  if (!left || !right) return false;
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}
const configuredOperatorId = isOperatorId(process.env.OPERATOR_ID) ? process.env.OPERATOR_ID : null;
function getUiSessionOperatorId(request: { headers: { cookie?: string } }): string | null {
  if (!prototypeAccessKey || !configuredOperatorId) return null;
  const cookie = request.headers.cookie?.split(";").map(part => part.trim()).find(part => part.startsWith("carlyx_session="));
  if (!cookie) return null;
  const value = cookie.slice("carlyx_session=".length);
  const verifiedId = verifyOperatorSessionToken(value, prototypeAccessKey, Math.floor(Date.now() / 1000), uiSessionSeconds);
  return verifiedId === configuredOperatorId ? verifiedId : null;
}
function hasUiSession(request: { headers: { cookie?: string } }): boolean {
  return getUiSessionOperatorId(request) !== null;
}
function sameOrigin(request: { method: string; headers: { origin?: string; host?: string } }): boolean {
  const origin = request.headers.origin;
  if (!origin) return request.method === "GET" || request.method === "HEAD";
  const host = request.headers.host ?? "";
  return origin === `https://${host}` || (process.env.NODE_ENV !== "production" && origin === `http://${host}`);
}

function validBearer(value: string | undefined): boolean {
  if (!apiToken || !value) return false;
  const expected = Buffer.from(apiToken);
  const supplied = Buffer.from(value);
  return expected.length === supplied.length && timingSafeEqual(expected, supplied);
}

app.get("/health", async () => ({
  status: "ok", service: "carlyx-core", version: "0.1.0",
  persistence: pool ? "postgres" : "disabled", timestamp: new Date().toISOString(),
}));
app.get("/health/ready", async (_request, reply) => {
  if (!pool) return reply.code(503).send({ status: "not_ready", reason: "DATABASE_URL is not configured." });
  const ready = await checkDatabase(pool);
  return reply.code(ready ? 200 : 503).send({ status: ready ? "ready" : "not_ready", database: ready ? "connected" : "unavailable" });
});
app.get("/", async (_request, reply) => {
  const page = await readFile(new URL("../web/index.html", import.meta.url));
  return reply.type("text/html; charset=utf-8").header("Cache-Control", "no-store").send(page);
});

app.get("/app.js", async (_request, reply) => {
  const script = await readFile(new URL("../web/app.js", import.meta.url));
  return reply.type("text/javascript; charset=utf-8").header("Cache-Control", "no-store").send(script);
});

app.addHook("preHandler", async (request, reply) => {
  const pathname = request.url.split("?")[0] ?? request.url;
  if (pathname.startsWith("/ui/")) {
    if (pathname === "/ui/session") return;
    if (!sameOrigin(request)) return reply.code(403).send({ error: "origin_rejected" });
    if (!hasUiSession(request)) return reply.code(401).send({ error: "ui_session_required" });
    if (request.method === "POST" && pathname === "/ui/planner/draft") {
      const operatorId = getUiSessionOperatorId(request) ?? "unknown";
      const retryAfter = plannerRateLimiter.consume(`ui:${operatorId}`);
      if (retryAfter !== null) return reply.code(429).header("Retry-After", String(retryAfter)).send({ error: "planner_rate_limited" });
    }
    if (!pool || !agents || !missions || !repository) {
      const isSafeRead = request.method === "GET" &&
        ["/ui/system", "/ui/missions", "/ui/activity"].includes(pathname);
      const isPlannerDraft = request.method === "POST" && pathname === "/ui/planner/draft";
      if (!isSafeRead && !isPlannerDraft) {
        return reply.code(503).send({ error: "database_unavailable", message: "Server persistence is disabled. Use local prototype drafts until DATABASE_URL is configured." });
      }
    }
    return;
  }
  if (!pathname.startsWith("/v1/")) return;
  const now = Date.now();
  const key = request.ip;
  const bucket = rateBuckets.get(key);
  if (!bucket || bucket.resetAt <= now) rateBuckets.set(key, { count: 1, resetAt: now + 60_000 });
  else if (bucket.count >= 60) return reply.code(429).header("Retry-After", String(Math.ceil((bucket.resetAt - now) / 1000))).send({ error: "rate_limited" });
  else bucket.count += 1;
  if (rateBuckets.size > 10_000) for (const [ip, value] of rateBuckets) if (value.resetAt <= now) rateBuckets.delete(ip);
  const isPairingRequest = request.method === "POST" && pathname === "/v1/agents/pair";
  const isDeviceCredentialRequest = usesDeviceCredentialRoute(request.method, pathname);
  const isWorkerCredentialRequest = request.method === "POST" && /^\/v1\/workers\/[0-9a-f-]{36}\/heartbeat$/i.test(pathname);
  const isAgentCredentialRequest = isPairingRequest || isDeviceCredentialRequest || isWorkerCredentialRequest;
  if (!isAgentCredentialRequest && !validBearer(request.headers.authorization?.startsWith("Bearer ") ? request.headers.authorization.slice(7) : undefined)) {
    return reply.code(401).send({ error: "unauthorized", message: "A valid API bearer token is required." });
  }
  if (request.method === "POST" && pathname === "/v1/planner/draft") {
    const retryAfter = plannerRateLimiter.consume(`api:${request.ip}`);
    if (retryAfter !== null) return reply.code(429).header("Retry-After", String(retryAfter)).send({ error: "planner_rate_limited" });
  }
  if (!pool || !agents) {
    return reply.code(503).send({ error: "database_unavailable", message: "Agent persistence is not configured." });
  }
  if (!isAgentCredentialRequest && (!missions || !repository)) {
    return reply.code(503).send({ error: "database_unavailable", message: "Mission persistence is not configured." });
  }
});

app.get("/ui/session", async request => ({ authenticated: hasUiSession(request), operatorId: getUiSessionOperatorId(request) }));
app.post<{ Body: { accessKey: string } }>("/ui/session", {
  schema: { body: { type: "object", additionalProperties: false, required: ["accessKey"], properties: {
    accessKey: { type: "string", minLength: 24, maxLength: 256 },
  } } },
}, async (request, reply) => {
  if (!sameOrigin(request)) return reply.code(403).send({ error: "origin_rejected" });
  const now = Date.now();
  if (uiLoginBuckets.size > 10_000) {
    for (const [ip, value] of uiLoginBuckets) if (value.resetAt <= now) uiLoginBuckets.delete(ip);
  }
  const bucket = uiLoginBuckets.get(request.ip);
  if (!bucket || bucket.resetAt <= now) uiLoginBuckets.set(request.ip, { count: 1, resetAt: now + 15 * 60_000 });
  else if (bucket.count >= 10) return reply.code(429).header("Retry-After", String(Math.ceil((bucket.resetAt - now) / 1000))).send({ error: "login_rate_limited" });
  else bucket.count += 1;
  if (!prototypeAccessKey) return reply.code(503).send({ error: "prototype_access_not_configured" });
  if (prototypeAccessKey.length < 24) return reply.code(503).send({ error: "prototype_access_key_too_short" });
  if (!configuredOperatorId) return reply.code(503).send({ error: "operator_identity_not_configured" });
  if (!constantTimeStringEqual(request.body.accessKey, prototypeAccessKey)) {
    return reply.code(401).send({ error: "invalid_access_key" });
  }
  const expiresAt = Math.floor(Date.now() / 1000) + uiSessionSeconds;
  const value = createOperatorSessionToken(configuredOperatorId, expiresAt, prototypeAccessKey);
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  reply.header("Set-Cookie", `carlyx_session=${value}; Path=/; HttpOnly${secure}; SameSite=Strict; Max-Age=${uiSessionSeconds}`);
  return { authenticated: true, operatorId: configuredOperatorId, expiresAt: new Date(expiresAt * 1000).toISOString() };
});
app.delete("/ui/session", async (request, reply) => {
  if (!sameOrigin(request)) return reply.code(403).send({ error: "origin_rejected" });
  if (!hasUiSession(request)) return reply.code(401).send({ error: "ui_session_required" });
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  reply.header("Set-Cookie", `carlyx_session=; Path=/; HttpOnly${secure}; SameSite=Strict; Max-Age=0`);
  return { authenticated: false };
});

type OperatorDecisionBody = Omit<OperatorDecisionInput, "ledgerKey" | "actorId" | "decisionId" | "decidedAt">;
app.post<{ Params: { ledgerKey: string }; Body: OperatorDecisionBody }>("/ui/worker-commands/:ledgerKey/reconciliation-decisions", {
  schema: {
    params: { type: "object", additionalProperties: false, required: ["ledgerKey"], properties: {
      ledgerKey: { type: "string", pattern: "^[a-f0-9]{64}$" },
    } },
    body: { type: "object", additionalProperties: false, required: [
      "commandId", "workerId", "missionId", "actionDigest",
      "resolution", "evidenceDigests", "rationale",
    ], properties: {
      commandId: { type: "string", format: "uuid" },
      workerId: { type: "string", format: "uuid" },
      missionId: { type: "string", format: "uuid" },
      actionDigest: { type: "string", pattern: "^sha256:[a-f0-9]{64}$" },
      resolution: { type: "string", enum: ["confirm_not_executed", "confirm_completed", "confirm_failed", "escalate"] },
      evidenceDigests: { type: "array", maxItems: 12, items: { type: "string", pattern: "^sha256:[a-f0-9]{64}$" } },
      rationale: { type: "string", minLength: 8, maxLength: 1000 },
    } },
  },
}, async (request, reply) => {
  const actorId = getUiSessionOperatorId(request);
  if (!actorId) return reply.code(401).send({ error: "ui_session_required" });
  if (!operatorAudit) return reply.code(503).send({ error: "database_unavailable" });
  const decisionId = randomUUID();
  const result = await operatorAudit.recordDecision({
    ...request.body, ledgerKey: request.params.ledgerKey, actorId,
    decisionId, decidedAt: new Date().toISOString(),
  });
  if (result.recorded) return reply.code(201).send({ recorded: true, decisionId });
  const status = result.reason === "ledger_row_missing" ? 404
    : result.reason === "candidate_not_reconcilable" || result.reason === "ledger_already_resolved" || result.reason === "decision_id_conflict" ? 409
      : 400;
  return reply.code(status).send({ error: result.reason });
});
app.post<{ Body: { deviceLabel: string } }>("/ui/agents/pairing-challenges", {
  schema: { body: { type: "object", additionalProperties: false, required: ["deviceLabel"], properties: {
    deviceLabel: { type: "string", minLength: 1, maxLength: 80 },
  } } },
}, async (request, reply) => {
  const challenge = await agents!.createPairingChallenge(request.body.deviceLabel);
  return reply.code(201).send({ challengeId: challenge.id, code: challenge.code, expiresAt: challenge.expiresAt });
});

app.get("/ui/agents", async () => ({ devices: await agents!.listDevices() }));

app.post<{ Params: { id: string } }>("/ui/agents/:id/revoke", {
  schema: { params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } } },
}, async (request, reply) => {
  const revoked = await agents!.revoke(request.params.id);
  return revoked ? { revoked: true } : reply.code(404).send({ error: "agent_not_found_or_already_revoked" });
});


app.post<{ Params: { id: string } }>("/ui/agents/:id/diagnostics", {
  schema: { params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } } },
}, async (request, reply) => {
  try {
    const command = await agents!.enqueueDiagnostics(request.params.id);
    return reply.code(202).send({ command });
  } catch (error) {
    if (error instanceof Error && error.message === "agent_not_found_or_revoked") {
      return reply.code(404).send({ error: "agent_not_found_or_revoked" });
    }
    throw error;
  }
});

app.get("/ui/agent-commands", async () => ({ commands: await agents!.listCommands() }));

app.get("/ui/system", async () => ({
  database: pool ? "connected" : "disabled",
  plannerConfigured: Boolean(planner),
  adapters: await Promise.all(adapters.list().map(async adapter => ({
    providerId: adapter.providerId, kind: adapter.kind, status: await adapter.status(),
  }))),
}));
app.get<{ Querystring: { limit?: number } }>("/ui/missions", {
  schema: { querystring: { type: "object", additionalProperties: false, properties: {
    limit: { type: "integer", minimum: 1, maximum: 100 },
  } } },
}, async request => repository
  ? repository.list({ limit: request.query.limit ?? 100 })
  : { items: [], nextCursor: undefined });
app.post<{ Body: { goal: string; deadline?: string; priority?: "Basse" | "Normale" | "Haute" | "Critique"; constraints?: string } }>("/ui/missions", {
  schema: { body: { type: "object", additionalProperties: false, required: ["goal"], properties: {
    goal: { type: "string", minLength: 3, maxLength: 10000 },
    deadline: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
    priority: { type: "string", enum: ["Basse", "Normale", "Haute", "Critique"] },
    constraints: { type: "string", maxLength: 3000 },
  } } },
}, async (request, reply) => {
  if (!missions) return reply.code(503).send({ error: "database_unavailable", message: "Server persistence is disabled. Save this draft locally in the browser." });
  const metadata = {
    deadline: request.body.deadline ?? null,
    priority: request.body.priority ?? "Normale",
    constraints: request.body.constraints?.trim() ?? "",
  };
  const mission = await missions!.create(request.body.goal, metadata);
  return reply.code(201).send({ mission });
});
app.get("/ui/activity", async () => {
  if (!pool) return { events: [] };
  const result = await pool.query(
    `SELECT e.id, e.mission_id, e.event_type, e.from_status, e.to_status, e.reason,
            e.actor_type, e.actor_id, e.occurred_at, m.goal AS mission_goal
     FROM mission_events e
     INNER JOIN missions m ON m.id = e.mission_id
     ORDER BY e.occurred_at DESC, e.id DESC
     LIMIT 100`,
  );
  return { events: result.rows.map(row => ({
    id: String(row.id), missionId: String(row.mission_id),
    type: row.event_type, fromStatus: row.from_status ?? undefined,
    toStatus: row.to_status, reason: row.reason ?? undefined,
    actorType: row.actor_type, actorId: row.actor_id ?? undefined,
    occurredAt: new Date(row.occurred_at as Date | string).toISOString(),
    missionGoal: String(row.mission_goal),
  })) };
});
app.get<{ Params: { id: string } }>("/ui/missions/:id/events", {
  schema: { params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } } },
}, async (request, reply) => {
  const mission = await repository!.findById(request.params.id);
  if (!mission) return reply.code(404).send({ error: "not_found" });
  return { events: await repository!.listEvents(request.params.id, 100) };
});
app.post<{ Body: { goal: string; context?: Record<string, unknown> } }>("/ui/planner/draft", {
  schema: { body: { type: "object", additionalProperties: false, required: ["goal"], properties: {
    goal: { type: "string", minLength: 3, maxLength: 10000 },
    context: { type: "object", additionalProperties: false, maxProperties: 4, properties: {
      deadline: { type: ["string", "null"], maxLength: 10 },
      priority: { type: "string", enum: ["Basse", "Normale", "Haute", "Critique"] },
      constraints: { type: "string", maxLength: 3000 },
      clarificationAnswers: { type: "object", maxProperties: 4, additionalProperties: { type: "string", maxLength: 1000 } },
    } },
  } } },
}, async (request, reply) => {
  if (!planner) return reply.code(503).send({ error: "planner_not_configured", message: "A model provider must be configured before AI planning is available." });
  try {
    const result = await planner.createDraft({ goal: request.body.goal, context: request.body.context });
    return { ...result, executionStarted: false };
  } catch (error) {
    request.log.error({ err: error }, "UI planner draft failed");
    const providerMessage = error instanceof Error ? error.message : "";
    if (providerMessage.includes("(HTTP 403)")) {
      return reply.code(502).send({ error: "planner_access_denied", message: "Le fournisseur IA refuse l'accès (HTTP 403). Vérifie les crédits prépayés Neon AI Gateway et l'accès autorisé au modèle configuré. Aucune action externe n'a été exécutée." });
    }
    if (providerMessage.includes("(HTTP 401)")) {
      return reply.code(502).send({ error: "planner_credentials_rejected", message: "Le fournisseur IA a refusé les identifiants configurés. Vérifie le jeton Neon AI Gateway côté serveur. Aucune action externe n'a été exécutée." });
    }
    return reply.code(502).send({ error: "planner_provider_failed", message: "Le fournisseur IA n'a pas répondu correctement. Réessaie plus tard. Aucune action externe n'a été exécutée." });
  }
});

app.post<{ Body: { deviceLabel: string } }>("/v1/agents/pairing-challenges", {
  schema: { body: { type: "object", additionalProperties: false, required: ["deviceLabel"], properties: {
    deviceLabel: { type: "string", minLength: 1, maxLength: 80 },
  } } },
}, async (request, reply) => {
  const challenge = await agents!.createPairingChallenge(request.body.deviceLabel);
  return reply.code(201).send({ challengeId: challenge.id, code: challenge.code, expiresAt: challenge.expiresAt });
});

app.post<{ Body: { code: string; platform: "android"; osVersion: string; agentVersion: string; metadata?: Record<string, unknown> } }>("/v1/agents/pair", {
  schema: { body: { type: "object", additionalProperties: false, required: ["code", "platform", "osVersion", "agentVersion"], properties: {
    code: { type: "string", minLength: 32, maxLength: 128 },
    platform: { type: "string", const: "android" },
    osVersion: { type: "string", minLength: 1, maxLength: 40 },
    agentVersion: { type: "string", minLength: 1, maxLength: 40 },
    metadata: { type: "object", maxProperties: 20 },
  } } },
}, async (request, reply) => {
  const device = await agents!.pair(request.body);
  if (!device) return reply.code(401).send({ error: "pairing_code_invalid_or_expired" });
  return reply.code(201).send({ device });
});

app.get("/v1/agents", async () => ({ devices: await agents!.listDevices() }));

app.post<{ Params: { id: string } }>("/v1/agents/:id/revoke", {
  schema: { params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } } },
}, async (request, reply) => {
  const revoked = await agents!.revoke(request.params.id);
  return revoked ? { revoked: true } : reply.code(404).send({ error: "agent_not_found_or_already_revoked" });
});

app.post<{ Params: { id: string }; Body: { agentVersion: string } }>("/v1/agents/:id/heartbeat", {
  schema: {
    params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
    body: { type: "object", additionalProperties: false, required: ["agentVersion"], properties: {
      agentVersion: { type: "string", minLength: 1, maxLength: 40 },
    } },
  },
}, async (request, reply) => {
  const token = request.headers.authorization?.startsWith("Bearer ") ? request.headers.authorization.slice(7) : "";
  const identity = await agents!.authenticate(token);
  if (!identity || identity.id !== request.params.id) return reply.code(401).send({ error: "agent_unauthorized" });
  const updated = await agents!.heartbeat(identity.id, request.body.agentVersion);
  return updated ? { status: "online", agentId: identity.id, serverTime: new Date().toISOString() } : reply.code(401).send({ error: "agent_revoked" });
});


app.get<{ Params: { id: string } }>("/v1/agents/:id/commands", {
  schema: { params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } } },
}, async (request, reply) => {
  const token = request.headers.authorization?.startsWith("Bearer ") ? request.headers.authorization.slice(7) : "";
  const identity = await agents!.authenticate(token);
  if (!identity || identity.id !== request.params.id || !identity.scopes.includes("commands:poll")) {
    return reply.code(401).send({ error: "agent_unauthorized" });
  }
  const command = await agents!.claimNextCommand(identity.id);
  return { command };
});

app.post<{ Params: { id: string; commandId: string }; Body: { status: "succeeded" | "failed"; result: Record<string, unknown>; errorCode?: string } }>("/v1/agents/:id/commands/:commandId/result", {
  schema: {
    params: { type: "object", required: ["id", "commandId"], properties: {
      id: { type: "string", format: "uuid" }, commandId: { type: "string", format: "uuid" },
    } },
    body: { type: "object", additionalProperties: false, required: ["status", "result"], properties: {
      status: { type: "string", enum: ["succeeded", "failed"] },
      result: { type: "object", maxProperties: 20 },
      errorCode: { type: "string", maxLength: 80 },
    } },
  },
}, async (request, reply) => {
  const token = request.headers.authorization?.startsWith("Bearer ") ? request.headers.authorization.slice(7) : "";
  const identity = await agents!.authenticate(token);
  if (!identity || identity.id !== request.params.id || !identity.scopes.includes("commands:result")) {
    return reply.code(401).send({ error: "agent_unauthorized" });
  }
  const accepted = await agents!.completeCommand(identity.id, request.params.commandId, request.body.status, request.body.result, request.body.errorCode);
  return accepted ? { accepted: true } : reply.code(409).send({ error: "command_not_claimed_expired_or_revoked" });
});

app.post<{ Params: { id: string } }>("/v1/workers/:id/heartbeat", {
  schema: { params: { type: "object", additionalProperties: false, required: ["id"], properties: {
    id: { type: "string", format: "uuid" },
  } } },
}, async (request, reply) => {
  if (!workerHeartbeatsEnabled || !workerRegistry) return reply.code(503).send({ error: "worker_heartbeats_disabled" });
  const token = request.headers.authorization?.startsWith("Bearer ") ? request.headers.authorization.slice(7) : "";
  const identity = await workerRegistry.authenticate(token);
  if (!identity || identity.id !== request.params.id) return reply.code(401).send({ error: "worker_unauthorized" });
  const updated = await workerRegistry.heartbeat(identity.id);
  return updated
    ? { status: "ready", workerId: identity.id, serverTime: new Date().toISOString() }
    : reply.code(401).send({ error: "worker_revoked" });
});

app.get("/v1/adapters", async () => ({
  adapters: await Promise.all(adapters.list().map(async adapter => ({
    providerId: adapter.providerId, kind: adapter.kind, status: await adapter.status(),
  }))),
}));

app.post<{ Body: { goal: string; context?: Record<string, unknown> } }>("/v1/planner/draft", {
  schema: { body: { type: "object", additionalProperties: false, required: ["goal"], properties: {
    goal: { type: "string", minLength: 3, maxLength: 10000 },
    context: { type: "object", maxProperties: 30 },
  } } },
}, async (request, reply) => {
  if (!planner) return reply.code(503).send({ error: "planner_not_configured", message: "Configure PLANNER_API_BASE_URL, PLANNER_API_KEY and PLANNER_MODEL." });
  try {
    const result = await planner.createDraft({ goal: request.body.goal, context: request.body.context });
    return { ...result, executionStarted: false };
  } catch (error) {
    request.log.error({ err: error }, "Planner draft failed");
    return reply.code(502).send({ error: "planner_provider_failed", message: "The planning provider failed or returned invalid output. No action was executed." });
  }
});

app.post<{ Body: { goal?: string } }>("/v1/missions", {
  schema: { body: { type: "object", additionalProperties: false, required: ["goal"], properties: { goal: { type: "string", minLength: 1, maxLength: 10000 } } } },
}, async (request, reply) => {
  const mission = await missions!.create(request.body.goal!);
  return reply.code(201).send({ mission });
});

app.get<{ Querystring: { limit?: number; cursor?: string; status?: MissionStatus } }>("/v1/missions", {
  schema: { querystring: { type: "object", additionalProperties: false, properties: {
    limit: { type: "integer", minimum: 1, maximum: 100 }, cursor: { type: "string", maxLength: 2048 },
    status: { type: "string", enum: [...MISSION_STATUSES] },
  } } },
}, async (request) => repository!.list({
  limit: request.query.limit ?? 25, cursor: request.query.cursor, status: request.query.status,
}));

app.get<{ Params: { id: string } }>("/v1/missions/:id", {
  schema: { params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } } },
}, async (request, reply) => {
  const mission = await repository!.findById(request.params.id);
  if (!mission) return reply.code(404).send({ error: "not_found" });
  return { mission };
});

app.post<{ Params: { id: string }; Body: { actionDigest: string; decision: "approved" | "rejected"; expiresAt?: string } }>("/v1/missions/:id/approvals", {
  schema: {
    params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
    body: { type: "object", additionalProperties: false, required: ["actionDigest", "decision"], properties: {
      actionDigest: { type: "string", minLength: 1, maxLength: 256 },
      decision: { type: "string", enum: ["approved", "rejected"] },
      expiresAt: { type: "string", format: "date-time" },
    } },
  },
}, async (request, reply) => {
  const existing = await repository!.findById(request.params.id);
  if (!existing) return reply.code(404).send({ error: "not_found" });
  if (existing.status === "completed" || existing.status === "failed") {
    return reply.code(409).send({ error: "mission_terminal", message: "A terminal mission cannot receive new approvals." });
  }
  let expiresAt: string;
  try {
    expiresAt = resolveApprovalExpiry(request.body.expiresAt);
  } catch (error) {
    return reply.code(400).send({
      error: "invalid_approval_expiry",
      message: error instanceof Error ? error.message : "Approval expiry is invalid.",
    });
  }
  await repository!.recordDecision({
    id: randomUUID(), missionId: request.params.id, actionDigest: request.body.actionDigest,
    decision: request.body.decision, decidedBy: "api-token-holder", expiresAt,
  });
  return reply.code(201).send({ recorded: true, decision: request.body.decision, expiresAt });
});

app.get<{ Params: { id: string }; Querystring: { limit?: number } }>("/v1/missions/:id/events", {
  schema: {
    params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
    querystring: { type: "object", properties: { limit: { type: "integer", minimum: 1, maximum: 500 } } },
  },
}, async (request, reply) => {
  const mission = await repository!.findById(request.params.id);
  if (!mission) return reply.code(404).send({ error: "not_found" });
  return { events: await repository!.listEvents(request.params.id, request.query.limit ?? 100) };
});

app.post<{ Params: { id: string }; Body: { toStatus: MissionStatus; expectedVersion: number; reason?: string; actionDigest?: string } }>("/v1/missions/:id/transitions", {
  schema: {
    params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
    body: { type: "object", additionalProperties: false, required: ["toStatus", "expectedVersion"], properties: {
      toStatus: { type: "string", enum: [...MISSION_STATUSES] }, expectedVersion: { type: "integer", minimum: 1 },
      reason: { type: "string", maxLength: 2000 }, actionDigest: { type: "string", minLength: 1, maxLength: 256 },
    } },
  },
}, async (request, reply) => {
  try {
    const mission = await missions!.transition({
      missionId: request.params.id, toStatus: request.body.toStatus,
      expectedVersion: request.body.expectedVersion, reason: request.body.reason,
      actionDigest: request.body.actionDigest, actorType: "user",
    });
    return { mission };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Mission transition failed.";
    const status = message === "Mission not found." ? 404 : /changed since|concurrently/i.test(message) ? 409 : 400;
    return reply.code(status).send({ error: "transition_rejected", message });
  }
});

const rawPort = process.env.PORT ?? "3000";
if (!/^[0-9]+$/.test(rawPort)) throw new Error("PORT must contain only digits.");
const port = Number(rawPort);
const host = process.env.HOST ?? "0.0.0.0";
if (!Number.isSafeInteger(port) || port < 1 || port > 65535) throw new Error("PORT must be a valid TCP port.");

try { await app.listen({ port, host }); }
catch (error) {
  app.log.error(error, "Failed to start CARLYX CORE");
  if (pool) await pool.end();
  process.exitCode = 1;
}

let isShuttingDown = false;
const shutdown = async (signal: string) => {
  if (isShuttingDown) return;
  isShuttingDown = true;
  app.log.info({ signal }, "Shutting down CARLYX CORE");
  try {
    await app.close();
    if (pool) await pool.end();
  } catch (error) {
    app.log.error(error, "Error during graceful shutdown");
    process.exitCode = 1;
  }
};
process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));
