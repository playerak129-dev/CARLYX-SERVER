import { validateWorkerResult, type WorkerCommand, type WorkerResult } from "./protocol.js";

export interface WorkerTransportConfig {
  endpoint: string;
  bearerToken: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export type WorkerTransportOutcome =
  | { ok: true; result: WorkerResult }
  | { ok: false; reason: "invalid_configuration" | "timeout" | "network_error" | "http_error" | "redirect_blocked" | "response_too_large" | "invalid_response" };

const MAX_RESPONSE_BYTES = 8_192;

function validateEndpoint(raw: string): URL | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash ||
        url.pathname !== "/internal/execute" || url.port && url.port !== "443") return null;
    return url;
  } catch {
    return null;
  }
}

/**
 * Sends one already-authorized command. No retries are performed: a timeout is
 * an uncertain outcome and must be reconciled against the durable command ledger.
 */
export async function sendWorkerCommand(
  command: WorkerCommand,
  config: WorkerTransportConfig,
): Promise<WorkerTransportOutcome> {
  const endpoint = typeof config.endpoint === "string" ? validateEndpoint(config.endpoint) : null;
  if (!endpoint || typeof config.bearerToken !== "string" || Buffer.byteLength(config.bearerToken) < 32) {
    return { ok: false, reason: "invalid_configuration" };
  }
  const timeoutMs = config.timeoutMs ?? 15_000;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 500 || timeoutMs > 30_000) {
    return { ok: false, reason: "invalid_configuration" };
  }
  const fetcher = config.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await fetcher(endpoint, {
      method: "POST",
      redirect: "manual",
      headers: {
        authorization: `Bearer ${config.bearerToken}`,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify(command),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    return { ok: false, reason: error instanceof Error && error.name === "TimeoutError" ? "timeout" : "network_error" };
  }
  if (response.status >= 300 && response.status < 400) return { ok: false, reason: "redirect_blocked" };
  if (!response.ok) return { ok: false, reason: "http_error" };
  const length = Number(response.headers.get("content-length") ?? "0");
  if (Number.isFinite(length) && length > MAX_RESPONSE_BYTES) return { ok: false, reason: "response_too_large" };
  try {
    const body = await response.text();
    if (Buffer.byteLength(body, "utf8") > MAX_RESPONSE_BYTES) return { ok: false, reason: "response_too_large" };
    const parsed: unknown = JSON.parse(body);
    return { ok: true, result: validateWorkerResult(parsed, command) };
  } catch {
    return { ok: false, reason: "invalid_response" };
  }
}
