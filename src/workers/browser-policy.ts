const MAX_URL_LENGTH = 2_048;
const MAX_TEXT_BYTES = 8_192;

export type BrowserReadCommand = {
  command: "navigate" | "extract_text";
  url: string;
  maxTextBytes?: number;
};

export type BrowserPolicy = {
  allowedHosts: readonly string[];
};

/**
 * Core-side URL gate. This is not a substitute for worker-side network egress
 * controls: the worker must re-check every redirect and resolved destination.
 */
export function validateBrowserUrl(input: unknown, policy: BrowserPolicy): URL {
  if (typeof input !== "string" || input.length === 0 || input.length > MAX_URL_LENGTH) {
    throw new Error("browser_url_invalid");
  }

  let url: URL;
  try { url = new URL(input); } catch { throw new Error("browser_url_invalid"); }

  if (url.protocol !== "https:" || url.username || url.password ||
      (url.port !== "" && url.port !== "443")) {
    throw new Error("browser_url_unsafe");
  }

  const hostname = url.hostname.toLowerCase().replace(/\\.$/, "");
  if (!hostname || hostname === "localhost" || hostname.endsWith(".localhost") ||
      hostname.endsWith(".local") || hostname.endsWith(".internal") ||
      hostname.endsWith(".test") || hostname.endsWith(".invalid") ||
      hostname.endsWith(".example") || /^\\d+(?:\\.\\d+){3}$/.test(hostname) ||
      hostname.includes(":")) {
    throw new Error("browser_host_not_allowed");
  }

  const allowed = policy.allowedHosts.some(entry => {
    const host = entry.toLowerCase().replace(/\\.$/, "");
    return host.length > 0 && (hostname === host || hostname.endsWith("." + host));
  });
  if (!allowed) throw new Error("browser_host_not_allowed");

  url.hash = "";
  return url;
}

/** Only passive, read-only browser tasks are accepted by the prototype. */
export function validateBrowserReadCommand(input: unknown, policy: BrowserPolicy): BrowserReadCommand {
  if (input === null || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("browser_command_invalid");
  }
  const value = input as Record<string, unknown>;
  const keys = Object.keys(value);
  if (keys.some(key => !["command", "url", "maxTextBytes"].includes(key))) {
    throw new Error("browser_command_unknown_fields");
  }
  if (value.command !== "navigate" && value.command !== "extract_text") {
    throw new Error("browser_command_not_permitted");
  }
  const url = validateBrowserUrl(value.url, policy).toString();
  if (value.maxTextBytes !== undefined &&
      (!Number.isSafeInteger(value.maxTextBytes) || (value.maxTextBytes as number) < 1 ||
       (value.maxTextBytes as number) > MAX_TEXT_BYTES)) {
    throw new Error("browser_command_invalid_limit");
  }
  return {
    command: value.command,
    url,
    ...(value.maxTextBytes === undefined ? {} : { maxTextBytes: value.maxTextBytes as number }),
  };
}
