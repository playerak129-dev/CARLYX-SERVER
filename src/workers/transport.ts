import { isIP } from "node:net";
import { validateWorkerResult, type WorkerCommand, type WorkerResult } from "./protocol.js";

export interface WorkerTransportConfig {
  endpoint: string;
  bearerToken: string;
  /** Exact hostnames provisioned by Core; never accept an arbitrary planner-supplied endpoint. */
  allowedHosts: readonly string[];
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export type WorkerTransportOutcome =
  | { ok: true; result: WorkerResult }
  | { ok: false; reason: "invalid_configuration" | "timeout" | "network_error" | "http_error" | "redirect_blocked" | "response_too_large" | "invalid_response" };

const MAX_RESPONSE_BYTES = 8_192;

function isSafePublicHostname(host: string): boolean {
  const normalized = host.toLowerCase().replace(/\.$/, "");
  const ipCandidate = normalized.replace(/^\[|\]$/g, "");
  if (!normalized || isIP(ipCandidate) !== 0 || normalized === "localhost" ||
      normalized.endsWith(".localhost") || normalized.endsWith(".local") ||
      normalized.endsWith(".internal") || normalized.endsWith(".home") ||
      normalized.endsWith(".lan")) return false;
  const labels = normalized.split(".");
  return labels.length >= 2 && labels.every(label =>
    label.length >= 1 && label.length <= 63 &&
    /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(label)
  );
}

function validateEndpoint(raw: string, allowedHosts: readonly string[]): URL | null {
  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase().replace(/\.$/, "");
    const hostsValid = Array.isArray(allowedHosts) && allowedHosts.length > 0 &&
      allowedHosts.every(item => typeof item === "string" && isSafePublicHostname(item));
    if (!isSafePublicHostname(host) || !hostsValid ||
        !allowedHosts.some(item => item.toLowerCase().replace(/\.$/, "") === host) ||
        url.protocol !== "https:" || url.username || url.password || url.search || url.hash ||
        url.pathname !== "/internal/execute" || (url.port !== "" && url.port !== "443")) return null;
    return url;
  } catch {
    return null;
  }
}

/** Read at most MAX_RESPONSE_BYTES from the stream; never buffer an unbounded body. */
async function readBoundedBody(response: Response, maxBytes: number): Promise<string> {
  const declared = response.headers.get("content-length");
  if (declared !== null) {
    if (!/^\d+$/.test(declared)) throw new Error("invalid_response_length");
    if (Number(declared) > maxBytes) throw new RangeError("response_too_large");
  }
  if (!response.body) throw new Error("response_body_missing");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new RangeError("response_too_large");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

/**
 * Sends one already-authorized command. No retries are performed: a timeout is
 * an uncertain outcome and must be reconciled against the durable command ledger.
 */
export async function sendWorkerCommand(
  command: WorkerCommand,
  config: WorkerTransportConfig,
): Promise<WorkerTransportOutcome> {
  const endpoint = typeof config.endpoint === "string" ? validateEndpoint(config.endpoint, config.allowedHosts) : null;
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
  try {
    const body = await readBoundedBody(response, MAX_RESPONSE_BYTES);
    const parsed: unknown = JSON.parse(body);
    return { ok: true, result: validateWorkerResult(parsed, command) };
  } catch (error) {
    if (error instanceof RangeError) return { ok: false, reason: "response_too_large" };
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      return { ok: false, reason: "timeout" };
    }
    return { ok: false, reason: "invalid_response" };
  }
}
