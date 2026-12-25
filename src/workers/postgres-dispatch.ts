import type { Pool } from "pg";
import type { RegisteredWorker } from "./registry.js";
import { PostgresWorkerRegistry } from "./postgres-registry.js";
import { PostgresCommandLedger } from "./postgres-ledger.js";
import { WorkerDispatchService } from "./dispatch-service.js";
import type { WorkerTransportConfig } from "./transport.js";

/**
 * Composition boundary for PostgreSQL-backed dispatch.
 *
 * This factory does not mount routes, start polling, provision workers, or
 * execute migrations. The caller must be a trusted Core authorization path.
 * Transport credentials must come from an external secret resolver; the
 * registry intentionally stores only a one-way credential digest.
 */
export function createPostgresWorkerDispatchService(
  pool: Pool,
  resolveTransport: (worker: RegisteredWorker) => Promise<WorkerTransportConfig | null>,
): WorkerDispatchService {
  if (!pool || typeof pool.connect !== "function" || typeof pool.query !== "function") {
    throw new Error("worker_dispatch_pool_invalid");
  }
  if (typeof resolveTransport !== "function") {
    throw new Error("worker_dispatch_secret_resolver_required");
  }

  const registry = new PostgresWorkerRegistry(pool);
  const ledger = new PostgresCommandLedger(pool);

  return new WorkerDispatchService({
    listWorkers: () => registry.list(),
    ledger,
    resolveTransport,
  });
}
