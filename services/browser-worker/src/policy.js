import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import ipaddr from "ipaddr.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DIGEST = /^sha256:[a-f0-9]{64}$/;
const MAX_TEXT_BYTES = 4096;

export function hostAllowed(hostname, allowedHosts) {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  return allowedHosts.some(item => {
    const allowed = item.toLowerCase().replace(/\.$/, "");
    return allowed && (host === allowed || host.endsWith("." + allowed));
  });
}

export function isPublicAddress(address) {
  try {
    const parsed = ipaddr.parse(address);
    return parsed.range() === "unicast";
  } catch {
    return false;
  }
}

export async function assertSafeBrowserUrl(raw, allowedHosts) {
  if (typeof raw !== "string" || raw.length < 1 || raw.length > 2048) {
    throw new Error("browser_url_invalid");
  }
  let url;
  try { url = new URL(raw); } catch { throw new Error("browser_url_invalid"); }
  if (url.protocol !== "https:" || url.username || url.password ||
      (url.port && url.port !== "443") || !hostAllowed(url.hostname, allowedHosts)) {
    throw new Error("browser_url_not_allowed");
  }
  if (isIP(url.hostname)) throw new Error("browser_ip_literal_blocked");
  const records = await lookup(url.hostname, { all: true, verbatim: true });
  if (!records.length || records.some(record => !isPublicAddress(record.address))) {
    throw new Error("browser_dns_destination_blocked");
  }
  url.hash = "";
  return url;
}

export function validateBrowserCommand(command, workerId, now = Date.now()) {
  if (!command || typeof command !== "object" || Array.isArray(command)) throw new Error("worker_command_invalid");
  const allowed = new Set([
    "protocolVersion", "commandId", "workerId", "missionId", "actionId",
    "actionDigest", "idempotencyKey", "command", "parameters", "issuedAt",
    "expiresAt", "requiredScopes",
  ]);
  if (Object.keys(command).some(key => !allowed.has(key))) throw new Error("worker_command_unknown_fields");
  if (command.protocolVersion !== 1 || command.workerId !== workerId ||
      !UUID.test(command.commandId ?? "") || !UUID.test(command.missionId ?? "") ||
      !UUID.test(command.actionId ?? "") || !DIGEST.test(command.actionDigest ?? "")) {
    throw new Error("worker_command_identity_invalid");
  }
  if (typeof command.idempotencyKey !== "string" || command.idempotencyKey.length < 1 ||
      command.idempotencyKey.length > 128 || typeof command.command !== "string" ||
      command.command !== "browser.extract_text" ||
      !Array.isArray(command.requiredScopes) || command.requiredScopes.length !== 1 ||
      command.requiredScopes[0] !== "browser.read" ||
      !command.parameters || typeof command.parameters !== "object" || Array.isArray(command.parameters)) {
    throw new Error("worker_command_not_permitted");
  }
  const issued = Date.parse(command.issuedAt);
  const expires = Date.parse(command.expiresAt);
  if (!Number.isFinite(issued) || !Number.isFinite(expires) ||
      new Date(issued).toISOString() !== command.issuedAt ||
      new Date(expires).toISOString() !== command.expiresAt ||
      issued > now + 30_000 || expires <= now || expires <= issued || expires - issued > 120_000) {
    throw new Error("worker_command_expired");
  }
  const keys = Object.keys(command.parameters);
  if (keys.some(key => !["url", "maxTextBytes"].includes(key)) ||
      typeof command.parameters.url !== "string") throw new Error("worker_parameters_unknown_fields");
  const limit = command.parameters.maxTextBytes ?? MAX_TEXT_BYTES;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_TEXT_BYTES) throw new Error("worker_text_limit_invalid");
  return { url: command.parameters.url, maxTextBytes: limit };
}
