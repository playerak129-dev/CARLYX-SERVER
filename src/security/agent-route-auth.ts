/**
 * Device credentials are accepted only on the exact Android-agent routes
 * whose handlers also validate both identifiers as canonical UUIDs.
 * Every other /v1 route remains protected by the operator bearer token.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function usesDeviceCredentialRoute(method: string, pathname: string): boolean {
  const parts = pathname.split("/");
  if (parts[1] !== "v1" || parts[2] !== "agents" || !UUID.test(parts[3] ?? "")) {
    return false;
  }

  const isHeartbeat =
    method === "POST" &&
    parts.length === 5 &&
    parts[4] === "heartbeat";

  const isCommandPoll =
    method === "GET" &&
    parts.length === 5 &&
    parts[4] === "commands";

  const isCommandResult =
    method === "POST" &&
    parts.length === 7 &&
    parts[4] === "commands" &&
    UUID.test(parts[5] ?? "") &&
    parts[6] === "result";

  return isHeartbeat || isCommandPoll || isCommandResult;
}
