import { isIPv4, isIPv6 } from "node:net";

/**
 * Pure IPv4 & IPv6 exact + CIDR matcher for API key IP allowlists (PRD 172).
 * Fails closed whenever an allowlist is non-empty.
 */
function stripMappedIpv4(ip: string): string {
  const lower = ip.trim().toLowerCase();
  if (lower.startsWith("::ffff:")) {
    const tail = lower.slice(7);
    if (isIPv4(tail)) return tail;
  }
  return lower;
}

function parseIpv4(ip: string): bigint | null {
  if (!isIPv4(ip)) return null;
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let value = 0n;
  for (const part of parts) {
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    value = (value << 8n) | BigInt(n);
  }
  return value;
}

function parseIpv6(ip: string): bigint | null {
  if (!isIPv6(ip)) return null;
  const zoneIdx = ip.indexOf("%");
  const clean = (zoneIdx >= 0 ? ip.slice(0, zoneIdx) : ip).toLowerCase();
  const halves = clean.split("::");
  if (halves.length > 2) return null;

  const parseGroup = (segment: string): number[] | null => {
    if (!segment) return [];
    const tokens = segment.split(":");
    const out: number[] = [];
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      if (!token) return null;
      if (token.includes(".")) {
        // Embedded IPv4 tail
        if (i !== tokens.length - 1) return null;
        const v4 = parseIpv4(token);
        if (v4 === null) return null;
        out.push(Number((v4 >> 16n) & 0xffffn), Number(v4 & 0xffffn));
      } else {
        const parsed = Number.parseInt(token, 16);
        if (
          !Number.isInteger(parsed) ||
          parsed < 0 ||
          parsed > 0xffff ||
          !/^[0-9a-f]{1,4}$/.test(token)
        ) {
          return null;
        }
        out.push(parsed);
      }
    }
    return out;
  };

  const left = parseGroup(halves[0] ?? "");
  if (!left) return null;
  let groups: number[];
  if (halves.length === 1) {
    if (left.length !== 8) return null;
    groups = left;
  } else {
    const right = parseGroup(halves[1] ?? "");
    if (!right) return null;
    const missing = 8 - left.length - right.length;
    if (missing < 1) return null;
    groups = [...left, ...Array<number>(missing).fill(0), ...right];
  }

  let value = 0n;
  for (const g of groups) {
    value = (value << 16n) | BigInt(g);
  }
  return value;
}

type ParsedCidr = {
  version: 4 | 6;
  network: bigint;
  prefixLen: number;
};

function parseCidr(entry: string): ParsedCidr | null {
  const trimmed = entry.trim();
  const slashIdx = trimmed.indexOf("/");
  const rawAddr = slashIdx >= 0 ? trimmed.slice(0, slashIdx) : trimmed;
  const addr = stripMappedIpv4(rawAddr);
  const v4 = parseIpv4(addr);
  if (v4 !== null) {
    const prefixLen = slashIdx >= 0 ? Number(trimmed.slice(slashIdx + 1)) : 32;
    if (
      !Number.isInteger(prefixLen) ||
      prefixLen < 0 ||
      prefixLen > 32 ||
      (slashIdx >= 0 && !/^\d+$/.test(trimmed.slice(slashIdx + 1)))
    ) {
      return null;
    }
    return { version: 4, network: v4, prefixLen };
  }
  const v6 = parseIpv6(addr);
  if (v6 !== null) {
    const prefixLen = slashIdx >= 0 ? Number(trimmed.slice(slashIdx + 1)) : 128;
    if (
      !Number.isInteger(prefixLen) ||
      prefixLen < 0 ||
      prefixLen > 128 ||
      (slashIdx >= 0 && !/^\d+$/.test(trimmed.slice(slashIdx + 1)))
    ) {
      return null;
    }
    return { version: 6, network: v6, prefixLen };
  }
  return null;
}

export function isValidIpOrCidr(entry: string): boolean {
  return parseCidr(entry) !== null;
}

function matchesCidr(
  clientVersion: 4 | 6,
  clientValue: bigint,
  cidr: ParsedCidr,
): boolean {
  if (clientVersion !== cidr.version) return false;
  if (cidr.prefixLen === 0) return true;
  const bits = clientVersion === 4 ? 32n : 128n;
  const shift = bits - BigInt(cidr.prefixLen);
  return clientValue >> shift === cidr.network >> shift;
}

/**
 * Returns true if `allowedCidrs` is empty, or if `clientIp` matches at least
 * one entry in `allowedCidrs`. Always fails closed for missing/invalid IPs
 * when an allowlist is configured.
 */
export function isIpAllowed(
  clientIp: string | null | undefined,
  allowedCidrs: readonly string[],
): boolean {
  if (allowedCidrs.length === 0) return true;
  if (!clientIp || clientIp === "unknown") return false;
  const normalized = stripMappedIpv4(clientIp);
  const v4 = parseIpv4(normalized);
  const v6 = v4 === null ? parseIpv6(normalized) : null;
  if (v4 === null && v6 === null) return false;

  const clientVersion: 4 | 6 = v4 !== null ? 4 : 6;
  const clientValue = v4 ?? (v6 as bigint);

  for (const entry of allowedCidrs) {
    const parsed = parseCidr(entry);
    if (parsed && matchesCidr(clientVersion, clientValue, parsed)) {
      return true;
    }
  }
  return false;
}
