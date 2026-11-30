/*
 * Where outbound webhooks (PRD 67) may go. The server POSTs to addresses an
 * admin typed, so an address must not reach the server's own network: https
 * on port 443 or 8443, and every address the host resolves to must be public
 * (IPv6 only from global unicast, 2000::/3). The check runs again at send
 * time, where the connection is pinned to the checked address (see send.ts),
 * so a DNS answer that changes in between can't slip through. DNS goes
 * through c-ares with a timeout, not getaddrinfo, so a slow nameserver can't
 * hold an attempt or the libuv thread pool.
 */
import { Resolver } from "node:dns/promises";
import { BlockList, isIP } from "node:net";

export type ResolvedAddress = { address: string; family: number };
export type Lookup = (hostname: string) => Promise<ResolvedAddress[]>;

export type AddressPolicy = {
  /**
   * Also allow http, any port and loopback addresses, for a local receiver
   * (WEBHOOKS_ALLOW_LOCAL in development, and the tests). Private networks
   * stay refused.
   */
  allowLocal?: boolean;
  /**
   * Also allow plain http on its standard port, for reading pages visitors
   * can open (the site audit's link check). The address is checked the same.
   */
  allowHttp?: boolean;
  /** DNS, replaceable in tests. */
  lookup?: Lookup;
  /** The most DNS may take, in milliseconds (never more than 5 seconds). */
  timeoutMs?: number;
};

/**
 * A refused address. `message` is what an admin sees; `detail` (the host and
 * why) is for the server's log only, so refusals can't be used to map
 * internal DNS names.
 */
export class WebhookAddressError extends Error {
  override name = "WebhookAddressError";
  readonly detail: string;
  constructor(message: string, detail: string = message) {
    super(message);
    this.detail = detail;
  }
}

/** One answer for "doesn't resolve" and "resolves somewhere private". */
export const refusedAddress =
  "We can't send to that address. Use a public https:// address";
const allowedPorts = new Set(["", "443", "8443"]);
const dnsTimeoutMs = 5_000;

const blocked = new BlockList();
// IPv4: this network, private, carrier-grade NAT, loopback, link-local
// (cloud metadata lives at 169.254.169.254), protocol assignments,
// documentation, 6to4 relay, benchmarking, multicast and reserved.
for (const [network, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const)
  blocked.addSubnet(network, prefix, "ipv4");
// IPv6 must be global unicast (2000::/3), less Teredo and other protocol
// assignments, documentation and 6to4. Everything outside 2000::/3 is
// refused: unspecified, loopback, IPv4-compatible and -translated, NAT64,
// discard, unique local, link-local, site-local and multicast. IPv4-mapped
// addresses are checked as the IPv4 they carry.
const globalUnicast = new BlockList();
globalUnicast.addSubnet("2000::", 3, "ipv6");
for (const [network, prefix] of [
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
] as const)
  blocked.addSubnet(network, prefix, "ipv6");

/** The IPv4 address inside an IPv4-mapped IPv6 one (::ffff:a.b.c.d). */
function mappedIpv4(address: string): string | null {
  // URL writes IPv6 in its shortest form, with the IPv4 part as hex.
  const canonical = URL.parse(`http://[${address}]`)?.hostname.slice(1, -1);
  const match = canonical?.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (!match) return null;
  const high = Number.parseInt(match[1] ?? "0", 16);
  const low = Number.parseInt(match[2] ?? "0", 16);
  return [high >> 8, high & 255, low >> 8, low & 255].join(".");
}

function normalise(address: string): { address: string; v4: boolean } | null {
  const bare = address.replace(/^\[|\]$/g, "").replace(/%.*$/, "");
  const family = isIP(bare);
  if (family === 4) return { address: bare, v4: true };
  if (family !== 6) return null;
  const v4 = mappedIpv4(bare);
  return v4 ? { address: v4, v4: true } : { address: bare, v4: false };
}

/** An address webhooks must never reach. Anything unparseable counts. */
export function addressBlocked(address: string): boolean {
  const ip = normalise(address);
  if (!ip) return true;
  if (ip.v4) return blocked.check(ip.address, "ipv4");
  return (
    !globalUnicast.check(ip.address, "ipv6") ||
    blocked.check(ip.address, "ipv6")
  );
}

export function loopbackAddress(address: string): boolean {
  const ip = normalise(address);
  if (!ip) return false;
  return ip.v4 ? ip.address.startsWith("127.") : ip.address === "::1";
}

const resolver = new Resolver({ timeout: 2_000, tries: 2 });
const systemLookup: Lookup = async (hostname) => {
  const [v4, v6] = await Promise.allSettled([
    resolver.resolve4(hostname),
    resolver.resolve6(hostname),
  ]);
  return [
    ...(v4.status === "fulfilled"
      ? v4.value.map((address) => ({ address, family: 4 }))
      : []),
    ...(v6.status === "fulfilled"
      ? v6.value.map((address) => ({ address, family: 6 }))
      : []),
  ];
};

function withDeadline<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  return Promise.race([
    work,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("DNS timed out")), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

const isLocalhost = (hostname: string) =>
  hostname === "localhost" || hostname.endsWith(".localhost");

/**
 * Parses and checks an address, resolving its host. Resolves with the
 * addresses that may be connected to; throws WebhookAddressError otherwise.
 */
export async function resolveTarget(
  raw: string,
  policy: AddressPolicy = {},
): Promise<{ url: URL; addresses: ResolvedAddress[] }> {
  const url = URL.parse(raw);
  if (!url || (url.protocol !== "https:" && url.protocol !== "http:"))
    throw new WebhookAddressError("Use an https:// address");
  if (url.username || url.password)
    throw new WebhookAddressError(
      "Leave the user name and password out of the address",
    );
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  const literal = isIP(hostname) !== 0;
  // A local receiver: loopback by name or number, with the flag on.
  const local = Boolean(
    policy.allowLocal &&
      (isLocalhost(hostname) || (literal && loopbackAddress(hostname))),
  );
  const plainHttp = Boolean(
    policy.allowHttp && url.protocol === "http:" && url.port === "",
  );
  if (url.protocol === "http:" && !local && !plainHttp)
    throw new WebhookAddressError("Use an https:// address");
  if (!local && !allowedPorts.has(url.port))
    throw new WebhookAddressError("Use the standard https port (443), or 8443");
  let addresses: ResolvedAddress[];
  if (literal) addresses = [{ address: hostname, family: isIP(hostname) }];
  else if (isLocalhost(hostname)) {
    if (!local)
      throw new WebhookAddressError(refusedAddress, `${hostname} is local`);
    addresses = [{ address: "127.0.0.1", family: 4 }];
  } else {
    try {
      addresses = await withDeadline(
        (policy.lookup ?? systemLookup)(hostname),
        Math.min(policy.timeoutMs ?? dnsTimeoutMs, dnsTimeoutMs),
      );
    } catch {
      addresses = [];
    }
    if (!addresses.length)
      throw new WebhookAddressError(
        refusedAddress,
        `${hostname} didn't resolve`,
      );
  }
  for (const { address } of addresses) {
    if (local && loopbackAddress(address)) continue;
    if (addressBlocked(address))
      throw new WebhookAddressError(
        refusedAddress,
        `${hostname} resolves to ${address}, in a blocked range`,
      );
  }
  return { url, addresses };
}

/**
 * Whether WEBHOOKS_ALLOW_LOCAL may take effect: never in production, and
 * only when the app itself runs on localhost.
 */
export function localWebhooksAllowed(env: {
  WEBHOOKS_ALLOW_LOCAL: string;
  NODE_ENV: string;
  BETTER_AUTH_URL: string;
  APP_ORIGIN: string;
}) {
  if (env.WEBHOOKS_ALLOW_LOCAL !== "on" || env.NODE_ENV === "production")
    return false;
  return [env.BETTER_AUTH_URL, env.APP_ORIGIN].every((origin) => {
    const host = URL.parse(origin)?.hostname.replace(/^\[|\]$/g, "");
    return (
      host !== undefined &&
      (isLocalhost(host) || (isIP(host) !== 0 && loopbackAddress(host)))
    );
  });
}
