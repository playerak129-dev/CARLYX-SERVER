import type { AdapterStatus, ApprovedAction, EnvironmentAdapter } from "../types.js";
import type { RegisteredWorker } from "../../workers/registry.js";
import { prepareWorkerDispatch } from "../../workers/dispatcher.js";
import type { CommandLedger } from "../../workers/ledger.js";
import { sendWorkerCommand, type WorkerTransportConfig, type WorkerTransportOutcome } from "../../workers/transport.js";
import type { WorkerCommand } from "../../workers/protocol.js";

export interface BrowserWorkerAdapterOptions {
  workers(): Promise<readonly RegisteredWorker[]> | readonly RegisteredWorker[];
  transport(worker: RegisteredWorker): WorkerTransportConfig | null;
  ledger: CommandLedger;
  now?: () => number;
  /** Test seam; production uses the hardened HTTPS transport by default. */
  send?: (command: WorkerCommand, config: WorkerTransportConfig) => Promise<WorkerTransportOutcome>;
}

/**
 * Bridges a Core-authorized browser navigation action to the bounded
 * browser.extract_text worker capability. The opaque proof is verified again
 * at this boundary; planner-shaped data alone cannot trigger dispatch.
 */
export class BrowserWorkerAdapter implements EnvironmentAdapter {
  readonly providerId = "browser-worker";
  readonly kind = "browser" as const;

  constructor(private readonly options: BrowserWorkerAdapterOptions) {}

  async status(): Promise<AdapterStatus> {
    const now = this.options.now?.() ?? Date.now();
    const workers = await this.options.workers();
    const eligible = workers.some(worker =>
      worker.environment === "browser" && worker.state === "ready" &&
      Number.isFinite(Date.parse(worker.lastSeenAt)) &&
      Date.parse(worker.lastSeenAt) <= now + 30_000 &&
      now - Date.parse(worker.lastSeenAt) <= 90_000 &&
      worker.scopes.includes("browser.read") && this.options.transport(worker) !== null
    );
    return {
      availability: eligible ? "ready" : "needs_agent",
      message: eligible ? "A healthy browser worker is paired and configured." : "No healthy, configured browser worker with browser.read scope is available.",
      checkedAt: new Date(now).toISOString(),
    };
  }

  async execute(action: ApprovedAction): Promise<{ accepted: boolean; reason: string; evidence?: { kind: "url" | "sha256" | "text"; value: string } }> {
    if (action.command !== "navigate" || Object.keys(action.parameters).sort().join(",") !== "url" ||
        typeof action.parameters.url !== "string") {
      return { accepted: false, reason: "browser_worker_action_not_supported" };
    }
    const now = this.options.now?.() ?? Date.now();
    const workers = await this.options.workers();
    const prepared = prepareWorkerDispatch({
      authorizationProof: action.authorizationProof,
      missionId: action.missionId,
      actionId: action.actionId,
      actionDigest: action.actionDigest,
      idempotencyKey: action.idempotencyKey,
      environment: "browser",
      command: "browser.extract_text",
      parameters: { url: action.parameters.url, maxTextBytes: 4096 },
    }, workers, now);
    if (!prepared.dispatchable) return { accepted: false, reason: prepared.reason };

    const config = this.options.transport(prepared.worker);
    if (!config) return { accepted: false, reason: "worker_transport_not_configured" };
    const reservation = await this.options.ledger.reserve(prepared.command);
    if (!reservation.accepted) return { accepted: false, reason: reservation.reason };

    const outcome = await (this.options.send ?? sendWorkerCommand)(prepared.command, config);
    if (!outcome.ok) {
      // Keep the reservation unresolved. A timeout/network error may mean the
      // worker executed the command; recovery must reconcile before retrying.
      return { accepted: false, reason: "worker_transport_" + outcome.reason };
    }
    if (outcome.result.status === "accepted") {
      return { accepted: false, reason: "worker_acknowledged_but_not_completed" };
    }
    const recorded = await this.options.ledger.recordResult(reservation.key, outcome.result);
    if (!recorded) return { accepted: false, reason: "worker_result_ledger_rejected" };
    if (outcome.result.status !== "completed" || !outcome.result.evidence) {
      return { accepted: false, reason: outcome.result.errorCode ?? "worker_completion_without_evidence" };
    }
    return { accepted: true, reason: "worker_completed_with_evidence", evidence: outcome.result.evidence };
  }
}
