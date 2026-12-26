import type { RegisteredWorker } from "./registry.js";
import type { WorkerTransportConfig } from "./transport.js";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const DEFAULT_MAX_HEARTBEAT_AGE_MS = 90_000;
const ALLOWED_FUTURE_CLOCK_SKEW_MS = 30_000;

export interface WorkerTransportEndpoint {
  endpoint: string;
  allowedHosts: readonly string[];
}

export interface WorkerTransportEndpointProvider {
  /** Returns only Core-provisioned endpoint metadata; never planner-supplied values. */
  resolve(worker: RegisteredWorker): Promise<WorkerTransportEndpoint | null>;
}

export interface WorkerTransportSecretProvider {
  /** Returns the current opaque worker credential from a trusted secret store. */
  getBearerToken(workerId: string): Promise<string | null>;
}

/**
 * Builds ephemeral outbound transport configuration from two separate trusted
 * sources: Core-owned endpoint metadata and a secret provider. Credentials are
 * never persisted in the worker registry, cached here, or included in errors.
 *
 * This is an adapter boundary only. Production callers must inject a real
 * secret provider (for example, the hosting platform's secret manager).
 */
export function createWorkerTransportConfigResolver(dependencies: {
  endpoints: WorkerTransportEndpointProvider;
  secrets: WorkerTransportSecretProvider;
  timeoutMs?: number;
  maxHeartbeatAgeMs?: number;
  now?: () => number;
}): (worker: RegisteredWorker) => Promise<WorkerTransportConfig | null> {
  const timeoutMs = dependencies.timeoutMs ?? 15_000;
  const maxHeartbeatAgeMs = dependencies.maxHeartbeatAgeMs ?? DEFAULT_MAX_HEARTBEAT_AGE_MS;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 500 || timeoutMs > 30_000) {
    throw new Error("worker_transport_timeout_invalid");
  }
  if (!Number.isSafeInteger(maxHeartbeatAgeMs) || maxHeartbeatAgeMs < 1_000 || maxHeartbeatAgeMs > 300_000) {
    throw new Error("worker_heartbeat_age_invalid");
  }

  return async worker => {
    if (!worker || !UUID_PATTERN.test(worker.id) || worker.state !== "ready" ||
        worker.kind !== "browser" || worker.environment !== "browser") return null;

    const heartbeatAt = Date.parse(worker.lastSeenAt);
    const now = dependencies.now?.() ?? Date.now();
    if (!Number.isFinite(heartbeatAt) || !Number.isFinite(now) ||
        heartbeatAt > now + ALLOWED_FUTURE_CLOCK_SKEW_MS ||
        now - heartbeatAt > maxHeartbeatAgeMs) return null;

    try {
      const metadata = await dependencies.endpoints.resolve(worker);
      if (!metadata || typeof metadata.endpoint !== "string" ||
          !Array.isArray(metadata.allowedHosts) || metadata.allowedHosts.length !== 1 ||
          typeof metadata.allowedHosts[0] !== "string") return null;

      let endpoint: URL;
      try { endpoint = new URL(metadata.endpoint); } catch { return null; }
      const allowedHost = metadata.allowedHosts[0].toLowerCase();
      if (endpoint.protocol !== "https:" || endpoint.hostname.toLowerCase() !== allowedHost ||
          endpoint.pathname !== "/internal/execute" || endpoint.username || endpoint.password ||
          endpoint.search || endpoint.hash || (endpoint.port !== "" && endpoint.port !== "443")) return null;

      const token = await dependencies.secrets.getBearerToken(worker.id);
      if (typeof token !== "string" || !TOKEN_PATTERN.test(token)) return null;

      return {
        endpoint: endpoint.toString(),
        bearerToken: token,
        allowedHosts: [allowedHost],
        timeoutMs,
      };
    } catch {
      // Fail closed without returning or logging secret-provider error details.
      return null;
    }
  };
}
