/*
 * Pure, zero-dependency IPv4 & IPv6 exact + CIDR allowlist matcher and
 * per-key sliding-window rate limiter for Customer API v1 (PRD 173).
 */

type ParsedIp = { family: 4; value: bigint } | { family: 6; value: bigint };

type ParsedCidr = {
  family: 4 | 6;
  network: bigint;
  prefix: number;
};

const IPV4_MAPPED_PREFIX = 0xffffn << 32n;
const IPV4_MASK = 0xffff_ffffn;

function parseIpv4ToBigInt(input: string): bigint | null {
  const parts = input.split(".");
  if (parts.length !== 4) return null;
  let result = 0n;
  for (const part of parts) {
    if (!/^(?:0|[1-9]\d{0,2})$/.test(part)) return null;
    const octet = Number(part);
    if (octet < 0 || octet > 255) return null;
    result = (result << 8n) | BigInt(octet);
  }
  return result;
}

function parseIpv6ToBigInt(input: string): bigint | null {
  if (!input || input.includes(":::")) return null;
  const lower = input.toLowerCase();
  const doubleColonParts = lower.split("::");
  if (doubleColonParts.length > 2) return null;

  const parseSegment = (
    segment: string,
    allowEmbeddedIpv4: boolean,
  ): number[] | null => {
    if (segment === "") return [];
    const tokens = segment.split(":");
    const groups: number[] = [];
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      if (!token) return null;
      if (allowEmbeddedIpv4 && i === tokens.length - 1 && token.includes(".")) {
        const ipv4 = parseIpv4ToBigInt(token);
        if (ipv4 === null) return null;
        groups.push(Number((ipv4 >> 16n) & 0xffffn));
        groups.push(Number(ipv4 & 0xffffn));
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(token)) return null;
        groups.push(Number.parseInt(token, 16));
      }
    }
    return groups;
  };

  let groups: number[];
  if (doubleColonParts.length === 1) {
    const parsed = parseSegment(doubleColonParts[0] ?? "", true);
    if (parsed?.length !== 8) return null;
    groups = parsed;
  } else {
    const left = parseSegment(doubleColonParts[0] ?? "", false);
    const right = parseSegment(doubleColonParts[1] ?? "", true);
    if (!left || !right) return null;
    const missing = 8 - left.length - right.length;
    if (missing <= 0) return null;
    groups = [...left, ...Array<number>(missing).fill(0), ...right];
  }

  let value = 0n;
  for (const group of groups) {
    value = (value << 16n) | BigInt(group);
  }
  return value;
}

/**
 * Strips the IPv4-mapped IPv6 prefix (`::ffff:a.b.c.d` or `::ffff:xxxx:xxxx`)
 * so IPv4 clients arriving over dual-stack sockets match IPv4 allowlist entries.
 */
function parseNormalizedIp(raw: string): ParsedIp | null {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || /\s/.test(trimmed)) return null;

  if (trimmed.startsWith("::ffff:")) {
    const tail = trimmed.slice(7);
    const mappedV4 = parseIpv4ToBigInt(tail);
    if (mappedV4 !== null) {
      return { family: 4, value: mappedV4 };
    }
  }

  const v4 = parseIpv4ToBigInt(trimmed);
  if (v4 !== null) return { family: 4, value: v4 };

  const v6 = parseIpv6ToBigInt(trimmed);
  if (v6 !== null) {
    if (v6 >> 32n === 0xffffn) {
      return { family: 4, value: v6 & IPV4_MASK };
    }
    return { family: 6, value: v6 };
  }

  return null;
}

function parseCidrEntry(raw: string): ParsedCidr | null {
  const trimmed = raw.trim();
  if (!trimmed || /\s/.test(trimmed)) return null;

  const slashIdx = trimmed.indexOf("/");
  if (slashIdx === -1) {
    const ip = parseNormalizedIp(trimmed);
    if (!ip) return null;
    return {
      family: ip.family,
      network: ip.value,
      prefix: ip.family === 4 ? 32 : 128,
    };
  }

  if (trimmed.indexOf("/", slashIdx + 1) !== -1) return null;
  const addrPart = trimmed.slice(0, slashIdx);
  const prefixPart = trimmed.slice(slashIdx + 1);
  if (!/^(?:0|[1-9]\d{0,2})$/.test(prefixPart)) return null;
  const prefix = Number(prefixPart);

  const v4 = parseIpv4ToBigInt(addrPart);
  if (v4 !== null) {
    if (prefix < 0 || prefix > 32) return null;
    return { family: 4, network: v4, prefix };
  }

  const v6 = parseIpv6ToBigInt(addrPart);
  if (v6 !== null) {
    if (prefix < 0 || prefix > 128) return null;
    return { family: 6, network: v6, prefix };
  }

  return null;
}

function matchesPrefix(
  ipValue: bigint,
  networkValue: bigint,
  bits: number,
  prefix: number,
): boolean {
  if (prefix === 0) return true;
  const shift = BigInt(bits - prefix);
  return ipValue >> shift === networkValue >> shift;
}

/** Returns true if `entry` is a valid IPv4/IPv6 exact address or CIDR range. */
export function isValidIpOrCidr(entry: string): boolean {
  return parseCidrEntry(entry) !== null;
}

/**
 * Checks whether `clientIp` is allowed by `allowedCidrs`.
 * - Empty `allowedCidrs` allows every request.
 * - Non-empty `allowedCidrs` fails closed when `clientIp` is missing, `"unknown"`,
 *   invalid, or matches none of the configured entries.
 * - Strips `::ffff:` IPv4-mapped IPv6 prefixes cleanly.
 */
export function isIpAllowed(
  clientIp: string | null | undefined,
  allowedCidrs: readonly string[],
): boolean {
  if (allowedCidrs.length === 0) return true;
  if (!clientIp) return false;
  const trimmed = clientIp.trim();
  if (!trimmed || trimmed.toLowerCase() === "unknown") return false;

  const client = parseNormalizedIp(trimmed);
  if (!client) return false;

  for (const rawEntry of allowedCidrs) {
    const entry = parseCidrEntry(rawEntry);
    if (!entry) continue;

    if (client.family === 4 && entry.family === 4) {
      if (matchesPrefix(client.value, entry.network, 32, entry.prefix)) {
        return true;
      }
    } else if (client.family === 6 && entry.family === 6) {
      if (matchesPrefix(client.value, entry.network, 128, entry.prefix)) {
        return true;
      }
    } else if (client.family === 4 && entry.family === 6) {
      // Allow matching an IPv4 client against an explicit IPv4-mapped IPv6 CIDR (e.g. ::ffff:192.0.2.0/120).
      const mapped = IPV4_MAPPED_PREFIX | client.value;
      if (matchesPrefix(mapped, entry.network, 128, entry.prefix)) {
        return true;
      }
    }
  }

  return false;
}

export type KeyRateLimitResult = {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetEpochSeconds: number;
  retryAfterSeconds: number;
};

/**
 * Per-key sliding-window rate limiter kept in memory (PRD 173).
 * Tracks request timestamps over `windowMs` (default 60s) per API key id.
 */
export function createKeyRateLimiter(options?: {
  windowMs?: number;
  now?: () => number;
}) {
  const windowMs = options?.windowMs ?? 60_000;
  const now = options?.now ?? Date.now;
  const buckets = new Map<string, number[]>();

  function pruneAll(cutoff: number) {
    for (const [id, times] of buckets) {
      let firstValid = 0;
      while (firstValid < times.length && (times[firstValid] ?? 0) <= cutoff) {
        firstValid += 1;
      }
      if (firstValid === times.length) {
        buckets.delete(id);
      } else if (firstValid > 0) {
        times.splice(0, firstValid);
      }
    }
  }

  function check(keyId: string, limit: number): KeyRateLimitResult {
    const safeLimit = Math.max(1, Math.trunc(limit));
    const at = now();
    const cutoff = at - windowMs;

    if (buckets.size > 10_000) {
      pruneAll(cutoff);
    }

    let times = buckets.get(keyId);
    if (!times) {
      times = [];
      buckets.set(keyId, times);
    }

    let firstValid = 0;
    while (firstValid < times.length && (times[firstValid] ?? 0) <= cutoff) {
      firstValid += 1;
    }
    if (firstValid > 0) {
      times.splice(0, firstValid);
    }

    if (times.length >= safeLimit) {
      const oldest = times[0] ?? at;
      const resetAtMs = oldest + windowMs;
      const retryAfterSeconds = Math.max(1, Math.ceil((resetAtMs - at) / 1000));
      return {
        allowed: false,
        limit: safeLimit,
        remaining: 0,
        resetEpochSeconds: Math.ceil(resetAtMs / 1000),
        retryAfterSeconds,
      };
    }

    times.push(at);
    const oldest = times[0] ?? at;
    return {
      allowed: true,
      limit: safeLimit,
      remaining: Math.max(0, safeLimit - times.length),
      resetEpochSeconds: Math.ceil((oldest + windowMs) / 1000),
      retryAfterSeconds: 0,
    };
  }

  function reset(keyId?: string) {
    if (keyId) buckets.delete(keyId);
    else buckets.clear();
  }

  return { check, reset };
}

export type KeyRateLimiter = ReturnType<typeof createKeyRateLimiter>;
