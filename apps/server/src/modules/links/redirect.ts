/*
 * Where a short link sends a visitor, and what's kept about the visit. Pure:
 * the routes and the service share it, and the tests call it directly.
 */
import { createHash } from "node:crypto";
import { isOnSite, type LinkUtm, linkUtmKeys, withUtm } from "@repo/contracts";

export type ResolvedLink = {
  id: string;
  key: string;
  destination: string;
  utm: LinkUtm;
  expiresAt: Date | null;
  maxClicks: number | null;
  fallback: string | null;
  total: number;
};

export type ClickKind = "click" | "scan";

/** Whether the link sends people to its fallback now. */
export function isExpired(
  link: Pick<ResolvedLink, "expiresAt" | "maxClicks" | "total">,
  now: Date,
) {
  return (
    (link.expiresAt !== null && link.expiresAt.getTime() <= now.getTime()) ||
    (link.maxClicks !== null && link.total >= link.maxClicks)
  );
}

/**
 * The tags a visit carries. A page of the site gets the admin's tags and,
 * for the ones left empty, `utm_source` "qr" or "link", `utm_medium` "qr" or
 * "short-link" and `utm_campaign` the key, so Analytics shows the link as
 * where the visit came from. An address elsewhere gets only the admin's.
 */
export function visitTags(
  link: Pick<ResolvedLink, "key" | "utm">,
  destination: string,
  kind: ClickKind,
): LinkUtm {
  if (!isOnSite(destination)) return link.utm;
  return {
    source: kind === "scan" ? "qr" : "link",
    medium: kind === "scan" ? "qr" : "short-link",
    campaign: link.key,
    ...link.utm,
  };
}

/** The address to send the visitor to: the destination, or the fallback once expired. */
export function locationFor(
  link: ResolvedLink,
  kind: ClickKind,
  origin: string,
  now: Date,
) {
  const destination = isExpired(link, now)
    ? (link.fallback ?? "/")
    : link.destination;
  const url = withUtm(destination, visitTags(link, destination, kind), origin);
  // A page of the site is sent as a path, so the visit stays on whichever
  // of the site's addresses the visitor used.
  if (!isOnSite(destination)) return url;
  const parsed = new URL(url);
  return `${parsed.pathname}${parsed.search}${parsed.hash}`;
}

/** The final address with tags, as the editor shows it (a click's). */
export function finalUrlOf(
  link: Pick<ResolvedLink, "key" | "utm" | "destination">,
  origin: string,
) {
  return withUtm(
    link.destination,
    visitTags(link, link.destination, "click"),
    origin,
  );
}

/** The referring site's host, never the full address; null for none or this site. */
export function referrerHost(
  referrer: string | null | undefined,
  ownHost: string,
) {
  if (!referrer) return null;
  try {
    const host = new URL(referrer).hostname.replace(/^www\./, "").slice(0, 200);
    return host && host !== ownHost ? host : null;
  } catch {
    return null;
  }
}

/**
 * Who counts as one visitor: the visitor cookie when they allow tracking,
 * else a hash of their address and browser salted with the day, so nothing
 * that identifies them is stored and the same person counts again tomorrow.
 */
export function visitorKey(input: {
  visitorId: string | null;
  ip: string | null | undefined;
  userAgent: string | null | undefined;
  secret: string;
  now: Date;
}) {
  if (input.visitorId) return `v:${input.visitorId}`;
  const day = input.now.toISOString().slice(0, 10);
  const hash = createHash("sha256")
    .update(`${input.secret}|${day}|${input.ip ?? ""}|${input.userAgent ?? ""}`)
    .digest("hex")
    .slice(0, 32);
  return `h:${hash}`;
}

/** Whether a request's query carries the QR marker (`?qr`). */
export function isScan(query: Record<string, string | undefined>) {
  return Object.hasOwn(query, "qr");
}

/** The UTM tags as stored: only known keys with values. */
export function storedUtm(value: unknown): LinkUtm {
  const utm: LinkUtm = {};
  if (!value || typeof value !== "object") return utm;
  const record = value as Record<string, unknown>;
  for (const key of linkUtmKeys) {
    const tag = record[key];
    if (typeof tag === "string" && tag) utm[key] = tag;
  }
  return utm;
}
