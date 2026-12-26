import { request as httpsRequest, type RequestOptions } from "node:https";
import { isIP, type LookupFunction } from "node:net";
import { lookup as dnsLookup } from "node:dns/promises";
import { resolvePublicHostname } from "./egress-policy.js";
import { validateWorkerResult, type WorkerCommand, type WorkerResult } from "./protocol.js";

export interface WorkerTransportConfig {
  endpoint: string;
  bearerToken: string;
  /** Exact hostnames provisioned by Core; never accept an arbitrary planner-supplied endpoint. */
  allowedHosts: readonly string[];
  timeoutMs?: number;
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

interface BoundedResponse {
  statusCode: number;
  headers: Record<string, string | string[] | undefined>;
  body: Uint8Array;
}

type RequestRunner = (
  url: URL,
  options: RequestOptions,
  body: string,
) => Promise<BoundedResponse>;

async function runHttpsRequest(url: URL, options: RequestOptions, body: string): Promise<BoundedResponse> {
  return new Promise((resolve, reject) => {
    const request = httpsRequest(url, options, response => {
      const chunks: Buffer[] = [];
      let total = 0;
      const declared = response.headers["content-length"];
      if (typeof declared === "string" && (!/^\d+$/.test(declared) || Number(declared) > MAX_RESPONSE_BYTES)) {
        response.destroy(new RangeError("response_too_large"));
        return;
      }
      response.on("data", (chunk: Buffer | string) => {
        const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        total += bytes.byteLength;
        if (total > MAX_RESPONSE_BYTES) {
          response.destroy(new RangeError("response_too_large"));
          return;
        }
        chunks.push(bytes);
      });
      response.on("end", () => resolve({
        statusCode: response.statusCode ?? 0,
        headers: response.headers,
        body: Buffer.concat(chunks, total),
      }));
      response.on("error", reject);
    });
    const overallTimer = setTimeout(() => {
      const error = new Error("request_timeout");
      error.name = "TimeoutError";
      request.destroy(error);
    }, options.timeout ?? 15_000);
    request.on("close", () => clearTimeout(overallTimer));
    request.on("error", reject);
    request.end(body);
  });
}

function headerValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

async function send(
  command: WorkerCommand,
  config: WorkerTransportConfig,
  dependencies: { request: RequestRunner; resolver: typeof dnsLookup },
): Promise<WorkerTransportOutcome> {
  const endpoint = typeof config.endpoint === "string" ? validateEndpoint(config.endpoint, config.allowedHosts) : null;
  if (!endpoint || typeof config.bearerToken !== "string" || Buffer.byteLength(config.bearerToken) < 32) {
    return { ok: false, reason: "invalid_configuration" };
  }
  const timeoutMs = config.timeoutMs ?? 15_000;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 500 || timeoutMs > 30_000) {
    return { ok: false, reason: "invalid_configuration" };
  }

  // Resolve and validate every A/AAAA answer inside the socket lookup callback.
  // The socket receives a validated numeric address, so it cannot re-resolve
  // the hostname after validation (the DNS-rebinding TOCTOU window is closed).
  const lookup: LookupFunction = (hostname, _options, callback) => {
    void resolvePublicHostname(hostname, dependencies.resolver).then(records => {
      const selected = records[0];
      if (!selected) return callback(new Error("unsafe_dns_answer"), "", 0);
      if (typeof _options === "object" && "all" in _options && _options.all) {
        callback(null, records.map(record => ({ address: record.address, family: record.family })));
      } else {
        callback(null, selected.address, selected.family);
      }
    }).catch(error => callback(error instanceof Error ? error : new Error("dns_resolution_failed"), "", 0));
  };

  let response: BoundedResponse;
  try {
    response = await dependencies.request(endpoint, {
      method: "POST",
      headers: {
        authorization: `Bearer ${config.bearerToken}`,
        "content-type": "application/json",
        accept: "application/json",
        "content-length": Buffer.byteLength(JSON.stringify(command)),
      },
      lookup,
      servername: endpoint.hostname,
      timeout: timeoutMs,
      rejectUnauthorized: true,
    }, JSON.stringify(command));
  } catch (error) {
    if (error instanceof RangeError) return { ok: false, reason: "response_too_large" };
    if (error instanceof Error && error.name === "TimeoutError") return { ok: false, reason: "timeout" };
    if (error instanceof Error && error.message === "unsafe_dns_answer") return { ok: false, reason: "invalid_configuration" };
    return { ok: false, reason: "network_error" };
  }

  if (response.statusCode >= 300 && response.statusCode < 400) return { ok: false, reason: "redirect_blocked" };
  if (response.statusCode < 200 || response.statusCode >= 300) return { ok: false, reason: "http_error" };
  const declared = headerValue(response.headers["content-length"]);
  if (declared !== undefined && (!/^\d+$/.test(declared) || Number(declared) > MAX_RESPONSE_BYTES)) {
    return { ok: false, reason: Number(declared) > MAX_RESPONSE_BYTES ? "response_too_large" : "invalid_response" };
  }
  try {
    const parsed: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(response.body));
    return { ok: true, result: validateWorkerResult(parsed, command) };
  } catch {
    return { ok: false, reason: "invalid_response" };
  }
}

/** Sends one already-authorized command. No retries: uncertain outcomes require ledger reconciliation. */
export function sendWorkerCommand(
  command: WorkerCommand,
  config: WorkerTransportConfig,
): Promise<WorkerTransportOutcome> {
  return send(command, config, { request: runHttpsRequest, resolver: dnsLookup });
}

/** Narrow dependency seam for deterministic transport and DNS policy tests. */
export function sendWorkerCommandWithDependencies(
  command: WorkerCommand,
  config: WorkerTransportConfig,
  dependencies: { request: RequestRunner; resolver: typeof dnsLookup },
): Promise<WorkerTransportOutcome> {
  return send(command, config, dependencies);
}
