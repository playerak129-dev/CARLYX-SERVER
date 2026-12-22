import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Pool } from "pg";
import type { EnvironmentKind } from "../adapters/types.js";
import type { RegisteredWorker, WorkerKind } from "./registry.js";

const TOKEN_BYTES = 32;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const SCOPE_PATTERN = /^[a-z][a-z0-9_.:-]{0,63}$/;
const ENVIRONMENTS = new Set<EnvironmentKind>(["browser","android_virtual","android_device","android_emulator"]);
function digest(token: string): string { return createHash("sha256").update(token, "utf8").digest("hex"); }

function validateEndpoint(value: unknown, kind: WorkerKind): string | null {
  if (value === null || value === undefined) return null;
  if (kind !== "browser" || typeof value !== "string" || value.length > 2048) throw new Error("worker_endpoint_invalid");
  let url: URL;
  try { url = new URL(value); } catch { throw new Error("worker_endpoint_invalid"); }
  const host = url.hostname.toLowerCase().replace(/\\.$/, "");
  const ipv4Parts = host.split(".");
  const isIpv4 = ipv4Parts.length === 4 && ipv4Parts.every(part => /^[0-9]{1,3}$/.test(part) && Number(part) <= 255);
  if (url.protocol !== "https:" || !host || url.username || url.password ||
      (url.port !== "" && url.port !== "443") || url.search || url.hash ||
      url.pathname !== "/internal/execute" || host === "localhost" ||
      host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") ||
      host.endsWith(".test") || host.endsWith(".invalid") || isIpv4 || host.includes(":")) {
    throw new Error("worker_endpoint_unsafe");
  }
  return url.toString();
}

export interface WorkerProvisionInput { kind: WorkerKind; environment: EnvironmentKind; scopes: string[]; endpoint?: string | null; }
export interface ProvisionedWorker { worker: RegisteredWorker; token: string; }

/** Durable worker metadata and one-time credentials. Outbound secrets stay in a separate trusted resolver. */
export class PostgresWorkerRegistry {
  constructor(private readonly pool: Pool) {}

  async provision(input: WorkerProvisionInput): Promise<ProvisionedWorker> {
    if (!input || !["browser","android"].includes(input.kind) || !ENVIRONMENTS.has(input.environment) ||
        (input.kind === "browser" && input.environment !== "browser") ||
        (input.kind === "android" && input.environment === "browser") ||
        !Array.isArray(input.scopes) || input.scopes.length > 16 ||
        !input.scopes.every(scope => typeof scope === "string" && SCOPE_PATTERN.test(scope)) ||
        new Set(input.scopes).size !== input.scopes.length) throw new Error("worker_provision_input_invalid");
    const endpoint = validateEndpoint(input.endpoint, input.kind);
    const id = randomUUID();
    const token = randomBytes(TOKEN_BYTES).toString("base64url");
    const result = await this.pool.query(
      "INSERT INTO carlyx_workers (id,kind,environment,state,scopes,endpoint_url,credential_digest) VALUES ($1,$2,$3,'offline',$4,$5,$6) RETURNING id,kind,environment,state,scopes,last_seen_at",
      [id,input.kind,input.environment,input.scopes,endpoint,digest(token)],
    );
    const row = result.rows[0] as WorkerRow | undefined;
    if (!row) throw new Error("worker_provision_failed");
    return { worker: mapWorker(row), token };
  }

  async authenticate(token: string): Promise<RegisteredWorker | null> {
    if (typeof token !== "string" || !TOKEN_PATTERN.test(token)) return null;
    const result = await this.pool.query(
      "SELECT id,kind,environment,state,scopes,last_seen_at FROM carlyx_workers WHERE credential_digest=$1 AND revoked_at IS NULL",
      [digest(token)],
    );
    const row = result.rows[0] as WorkerRow | undefined;
    return row ? mapWorker(row) : null;
  }

  async heartbeat(workerId: string): Promise<boolean> {
    const result = await this.pool.query(
      "UPDATE carlyx_workers SET state='ready',last_seen_at=NOW() WHERE id=$1 AND revoked_at IS NULL AND state <> 'revoked' RETURNING id",
      [workerId],
    );
    return result.rowCount === 1;
  }

  async revoke(workerId: string): Promise<boolean> {
    const result = await this.pool.query(
      "UPDATE carlyx_workers SET state='revoked',revoked_at=NOW() WHERE id=$1 AND revoked_at IS NULL RETURNING id",
      [workerId],
    );
    return result.rowCount === 1;
  }

  async list(): Promise<RegisteredWorker[]> {
    const result = await this.pool.query(
      "SELECT id,kind,environment,state,scopes,last_seen_at FROM carlyx_workers WHERE revoked_at IS NULL ORDER BY created_at DESC LIMIT 200",
    );
    return (result.rows as WorkerRow[]).map(mapWorker);
  }
}

interface WorkerRow {
  id: string; kind: WorkerKind; environment: EnvironmentKind;
  state: RegisteredWorker["state"]; scopes: string[]; last_seen_at: Date | string | null;
}
function mapWorker(row: WorkerRow): RegisteredWorker {
  const lastSeen = row.last_seen_at;
  return { id: row.id, kind: row.kind, environment: row.environment, state: row.state,
    scopes: row.scopes, lastSeenAt: lastSeen === null ? new Date(0).toISOString() :
      (lastSeen instanceof Date ? lastSeen : new Date(lastSeen)).toISOString() };
}
