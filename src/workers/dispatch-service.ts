import type { RegisteredWorker } from "./registry.js";
import { prepareWorkerDispatch, type CoreAuthorizedAction, type DispatchDecision } from "./dispatcher.js";
import type { CommandLedger } from "./ledger.js";
import { sendWorkerCommand, type WorkerTransportConfig, type WorkerTransportOutcome } from "./transport.js";

export type DispatchServiceOutcome =
  | { status: "not_dispatchable"; decision: Exclude<DispatchDecision, { dispatchable: true }> }
  | { status: "already_reserved" | "idempotency_conflict" }
  | { status: "worker_configuration_unavailable"; workerId: string; ledgerKey: string }
  | { status: "transport_failed"; workerId: string; ledgerKey: string; reason: Exclude<WorkerTransportOutcome, { ok: true }>["reason"] }
  | { status: "result_recorded"; workerId: string; ledgerKey: string; resultStatus: "completed" | "failed" | "needs_user" }
  | { status: "acknowledged"; workerId: string; ledgerKey: string }
  | { status: "result_not_recorded"; workerId: string; ledgerKey: string };

/**
 * Coordinates one already-authorized action. It is deliberately not mounted on
 * an HTTP route: the only caller must be Core's authorization/approval path.
 * A durable ledger reservation is committed before any outbound network call.
 */
export class WorkerDispatchService {
  constructor(
    private readonly dependencies: {
      listWorkers: () => Promise<readonly RegisteredWorker[]>;
      ledger: CommandLedger;
      resolveTransport: (worker: RegisteredWorker) => Promise<WorkerTransportConfig | null>;
      send?: typeof sendWorkerCommand;
      now?: () => number;
    },
  ) {}

  async dispatch(action: CoreAuthorizedAction): Promise<DispatchServiceOutcome> {
    const now = this.dependencies.now?.() ?? Date.now();
    const workers = await this.dependencies.listWorkers();
    const decision = prepareWorkerDispatch(action, workers, now);
    if (!decision.dispatchable) return { status: "not_dispatchable", decision };

    const reservation = await this.dependencies.ledger.reserve(decision.command);
    if (!reservation.accepted) {
      return { status: reservation.reason };
    }

    // Resolve secrets only after Core selection and durable idempotency reservation.
    const config = await this.dependencies.resolveTransport(decision.worker);
    if (!config) {
      // Keep the reservation: this action must be reconciled, not silently retried.
      return { status: "worker_configuration_unavailable", workerId: decision.worker.id, ledgerKey: reservation.key };
    }

    const send = this.dependencies.send ?? sendWorkerCommand;
    const outcome = await send(decision.command, config);
    if (!outcome.ok) {
      // A timeout/network error is an uncertain execution outcome. Never auto-retry.
      return { status: "transport_failed", workerId: decision.worker.id, ledgerKey: reservation.key, reason: outcome.reason };
    }
    if (outcome.result.status === "accepted") {
      const recorded = await this.dependencies.ledger.recordAccepted(reservation.key, outcome.result);
      return recorded
        ? { status: "acknowledged", workerId: decision.worker.id, ledgerKey: reservation.key }
        : { status: "result_not_recorded", workerId: decision.worker.id, ledgerKey: reservation.key };
    }
    const recorded = await this.dependencies.ledger.recordResult(reservation.key, outcome.result);
    return recorded
      ? { status: "result_recorded", workerId: decision.worker.id, ledgerKey: reservation.key, resultStatus: outcome.result.status }
      : { status: "result_not_recorded", workerId: decision.worker.id, ledgerKey: reservation.key };
  }
}
