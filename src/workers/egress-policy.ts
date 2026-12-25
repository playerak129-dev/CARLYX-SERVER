import { BlockList, isIP } from "node:net";
import { lookup as dnsLookup } from "node:dns/promises";

const blockedV4 = new BlockList();
for (const [address, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10],
  ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24],
  ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) blockedV4.addSubnet(address, prefix, "ipv4");

const blockedV6 = new BlockList();
for (const [address, prefix] of [
  ["::", 128], ["::1", 128], ["::ffff:0:0", 96],
  ["64:ff9b:1::", 48], ["100::", 64], ["2001::", 23],
  ["2001:db8::", 32], ["2002::", 16], ["fc00::", 7],
  ["fe80::", 10], ["ff00::", 8],
] as const) blockedV6.addSubnet(address, prefix, "ipv6");

function isPublicV4(address: string): boolean {
  return isIP(address) === 4 && !blockedV4.check(address, "ipv4");
}

function isPublicV6(address: string): boolean {
  if (isIP(address) !== 6) return false;
  // Only globally allocated 2000::/3 IPv6 unicast is eligible.
  const inGlobalUnicast = new BlockList();
  inGlobalUnicast.addSubnet("2000::", 3, "ipv6");
  return inGlobalUnicast.check(address, "ipv6") && !blockedV6.check(address, "ipv6");
}

/** Rejects private, local, reserved, documentation, multicast and non-global IPs. */
export function isPublicRoutableAddress(address: string): boolean {
  if (typeof address !== "string") return false;
  const normalized = address.toLowerCase().split("%")[0]!;
  const mapped = normalized.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (mapped) return isPublicV4(mapped[1]!);
  return isPublicV4(normalized) || isPublicV6(normalized);
}

export interface ResolvedPublicAddress {
  address: string;
  family: 4 | 6;
}

/**
 * Resolves every A/AAAA answer and fails closed if any answer is not globally
 * routable. Call this from the socket's lookup callback, not as a preflight
 * followed by an independent fetch resolution (which would permit DNS rebinding).
 */
export async function resolvePublicHostname(
  hostname: string,
  resolver: typeof dnsLookup = dnsLookup,
): Promise<ResolvedPublicAddress[]> {
  if (!hostname || hostname.endsWith(".") || isIP(hostname) !== 0) {
    throw new Error("unsafe_hostname");
  }
  const records = await resolver(hostname, { all: true, verbatim: true });
  if (records.length === 0 || records.some(record => !isPublicRoutableAddress(record.address))) {
    throw new Error("unsafe_dns_answer");
  }
  return records.map(record => ({ address: record.address, family: record.family as 4 | 6 }));
}
