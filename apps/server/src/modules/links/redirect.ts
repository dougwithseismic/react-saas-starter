/*
 * Where a short link sends a visitor, and what's kept about the visit. Pure:
 * the routes and the service share it, and the tests call it directly.
 */
import { createHash } from "node:crypto";
import {
  isOnSite,
  type LinkDevice,
  type LinkPin,
  type LinkPreview,
  type LinkTargetPins,
  type LinkTargets,
  type LinkUtm,
  linkDevices,
  linkPinSchema,
  linkTokenParam,
  linkUtmKeys,
  linkVisitTags,
  type RotationArmKey,
  type RotationInput,
  rotationArms,
  withUtm,
} from "@repo/contracts";

export type ResolvedLink = {
  id: string;
  key: string;
  /** Where it goes: the followed thing's address now, if it follows one. */
  destination: string;
  utm: LinkUtm;
  expiresAt: Date | null;
  maxClicks: number | null;
  fallback: string | null;
  total: number;
  /** Part B: a destination per device, rotation, and the share card. */
  targets?: LinkTargets;
  rotation?: Pick<RotationInput, "on" | "weight" | "arms"> | null;
  /** A bandit's shares of new visitors by arm; null while weights decide. */
  shares?: Record<string, number> | null;
  preview?: LinkPreview;
  /** The stored destination, when the thing it follows has moved from it. */
  movedFrom?: string | null;
  /** PRD 149: the variant the destination opens, and each device's. */
  pin?: LinkPin | null;
  targetPins?: LinkTargetPins;
};

/** Where one visit goes, which rotating arm took it, and the variant it pins. */
export type Route = {
  destination: string;
  arm: RotationArmKey | null;
  pin: LinkPin | null;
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
 * A number in [0, 1) from a seed: the same visitor gets the same arm of a
 * rotation on every visit while the shares stay.
 */
export function unitOf(seed: string) {
  return (
    Number.parseInt(
      createHash("sha256").update(seed).digest("hex").slice(0, 8),
      16,
    ) / 0x1_0000_0000
  );
}

/** The arm a point in [0, 1) lands on, by weight; arms at 0 get nobody. */
export function pickArm<T extends { weight: number }>(
  arms: T[],
  point: number,
): T | undefined {
  const total = arms.reduce((sum, arm) => sum + Math.max(0, arm.weight), 0);
  if (total <= 0) return undefined;
  let left = point * total;
  for (const arm of arms) {
    if (arm.weight <= 0) continue;
    left -= arm.weight;
    if (left < 0) return arm;
  }
  return arms.filter((arm) => arm.weight > 0).at(-1);
}

/**
 * Where a visit goes. An expired link goes to its fallback; then a
 * device's own destination; then a rotating link's arm, picked from the
 * visitor's seed by weight (or a bandit's shares); else the destination.
 */
export function routeFor(
  link: ResolvedLink,
  visit: { device: LinkDevice | null; seed: string },
  now: Date,
): Route {
  if (isExpired(link, now))
    return { destination: link.fallback ?? "/", arm: null, pin: null };
  const target = visit.device ? link.targets?.[visit.device] : undefined;
  if (target && visit.device)
    return {
      destination: target,
      arm: null,
      pin: link.targetPins?.[visit.device] ?? null,
    };
  const rotation = link.rotation;
  if (rotation?.on && rotation.arms.length > 0) {
    const shares = link.shares;
    const arms = rotationArms(rotation, link.destination, link.pin).map(
      (arm) => ({
        ...arm,
        weight: shares ? (shares[arm.key] ?? 0) : arm.weight,
      }),
    );
    const arm = pickArm(arms, unitOf(`${link.id}|${visit.seed}`));
    if (arm)
      return { destination: arm.destination, arm: arm.key, pin: arm.pin };
  }
  return { destination: link.destination, arm: null, pin: link.pin ?? null };
}

/**
 * The address to send the visitor to, tags and all, for a destination. A
 * page of the site also gets the link token (`lt`, PRD 149) when there is
 * one.
 */
export function locationOf(
  link: Pick<ResolvedLink, "key" | "utm">,
  destination: string,
  kind: ClickKind,
  origin: string,
  token?: string,
) {
  const url = withUtm(
    destination,
    linkVisitTags(link, destination, kind),
    origin,
  );
  // A page of the site is sent as a path, so the visit stays on whichever
  // of the site's addresses the visitor used.
  if (!isOnSite(destination)) return url;
  const parsed = new URL(url);
  if (token) parsed.searchParams.set(linkTokenParam, token);
  return `${parsed.pathname}${parsed.search}${parsed.hash}`;
}

/** The address to send the visitor to: the destination, or the fallback once expired. */
export function locationFor(
  link: ResolvedLink,
  kind: ClickKind,
  origin: string,
  now: Date,
  visit: { device: LinkDevice | null; seed: string } = {
    device: null,
    seed: "",
  },
) {
  return locationOf(link, routeFor(link, visit, now).destination, kind, origin);
}

/** A stored pin, or null for a missing or broken one. */
export const storedPin = (
  experimentId: string | null | undefined,
  variantKey: string | null | undefined,
): LinkPin | null =>
  linkPinSchema.safeParse({ experimentId, variantKey }).data ?? null;

/** Stored device pins: only known devices with a pin that parses. */
export function storedTargetPins(value: unknown): LinkTargetPins {
  const pins: LinkTargetPins = {};
  if (!value || typeof value !== "object") return pins;
  const record = value as Record<string, unknown>;
  for (const device of linkDevices) {
    const pin = linkPinSchema.safeParse(record[device]);
    if (pin.success) pins[device] = pin.data;
  }
  return pins;
}

/** Stored device destinations: only known devices with values. */
export function storedTargets(value: unknown): LinkTargets {
  const targets: LinkTargets = {};
  if (!value || typeof value !== "object") return targets;
  const record = value as Record<string, unknown>;
  for (const device of linkDevices) {
    const target = record[device];
    if (typeof target === "string" && target) targets[device] = target;
  }
  return targets;
}

/*
 * Share cards (part B). Social apps and chats fetch a link to draw a card;
 * a link with a card of its own answers them with a page of Open Graph
 * tags (and a refresh on to the destination) instead of the redirect.
 * Search engines aren't sent it: they keep getting the redirect.
 */
const previewBots =
  /facebookexternalhit|facebot|twitterbot|linkedinbot|slackbot|slack-imgproxy|discordbot|whatsapp|telegrambot|skypeuripreview|pinterest|redditbot|embedly|vkshare|iframely|mastodon|bluesky|cardyb|snapchat|kakaotalk-scrap|viber|tumblr|bitlybot|mattermost|microsoftpreview/i;
export function isPreviewBot(userAgent: string | undefined) {
  return Boolean(userAgent && previewBots.test(userAgent));
}

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

/** The page a social app reads for a link's card. */
export function previewPage(card: {
  title: string;
  description: string;
  /** An absolute address, or empty for none. */
  image: string;
  /** The short link, as the card's address. */
  url: string;
  /** Where people go: the destination, absolute. */
  location: string;
  siteName: string;
}) {
  const meta = (property: string, content: string, name = false) =>
    content
      ? `<meta ${name ? "name" : "property"}="${property}" content="${escapeHtml(content)}">`
      : "";
  return [
    `<!doctype html><html lang="en"><head><meta charset="utf-8">`,
    `<meta name="viewport" content="width=device-width,initial-scale=1">`,
    `<meta name="robots" content="noindex">`,
    `<title>${escapeHtml(card.title)}</title>`,
    meta("description", card.description, true),
    meta("og:type", "website"),
    meta("og:site_name", card.siteName),
    meta("og:title", card.title),
    meta("og:description", card.description),
    meta("og:url", card.url),
    meta("og:image", card.image),
    meta("twitter:card", card.image ? "summary_large_image" : "summary", true),
    meta("twitter:title", card.title, true),
    meta("twitter:description", card.description, true),
    meta("twitter:image", card.image, true),
    `<meta http-equiv="refresh" content="0;url=${escapeHtml(card.location)}">`,
    `</head><body><p><a href="${escapeHtml(card.location)}">${escapeHtml(card.title)}</a></p></body></html>`,
  ].join("");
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
