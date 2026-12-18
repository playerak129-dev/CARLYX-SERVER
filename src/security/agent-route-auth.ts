/**
 * Returns true only for the exact Android-agent routes that authenticate with
 * a per-device bearer token. All other /v1 routes must use the operator token.
 */
export function usesDeviceCredentialRoute(method: string, pathname: string): boolean {
  const parts = pathname.split("/");
  const isAgentPath = parts[1] === "v1" && parts[2] === "agents" && Boolean(parts[3]);

  if (!isAgentPath) return false;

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
    Boolean(parts[5]) &&
    parts[6] === "result";

  return isHeartbeat || isCommandPoll || isCommandResult;
}
