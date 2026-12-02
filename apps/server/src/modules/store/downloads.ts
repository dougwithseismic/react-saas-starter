/*
 * Download links for digital products (PRD 93, part C). A link names one
 * line of one order and when it stops working, signed with the server's
 * secret; it's checked with a timing-safe compare, and the order is read
 * again on every download, so a cancelled or fully refunded order's links
 * stop at once. Links go out in the confirmation email and are made afresh
 * in Account → Orders.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { orderLimits, storeDownloadPath } from "@repo/contracts";

export type DownloadClaim = {
  orderId: string;
  itemId: string;
  expires: number;
};

const signature = (secret: string, body: string) =>
  createHmac("sha256", secret)
    .update(`store-download:${body}`)
    .digest("base64url");

/** A link's token: the order, its line and the expiry, then the signature. */
export function downloadToken(
  secret: string,
  claim: { orderId: string; itemId: string },
  now = new Date(),
  days: number = orderLimits.downloadDays,
) {
  const expires = Math.floor(now.getTime() / 1000) + days * 86_400;
  const body = `${claim.orderId}.${claim.itemId}.${expires}`;
  return {
    token: `${Buffer.from(body).toString("base64url")}.${signature(secret, body)}`,
    expiresAt: new Date(expires * 1000),
  };
}

/**
 * What a token claims, once its signature checks out, and whether it has
 * expired (an expired link still says whose order it was, so the answer
 * can say where fresh links come from): "invalid" for anything forged,
 * altered or malformed.
 */
export function readDownloadToken(
  secret: string,
  token: string,
  now = new Date(),
): (DownloadClaim & { expired: boolean }) | "invalid" {
  const [encoded, sig, extra] = token.split(".");
  if (!encoded || !sig || extra !== undefined) return "invalid";
  const body = Buffer.from(encoded, "base64url").toString("utf8");
  const want = Buffer.from(signature(secret, body));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got))
    return "invalid";
  const [orderId, itemId, exp, more] = body.split(".");
  const expires = Number(exp);
  if (
    !orderId ||
    !itemId ||
    more !== undefined ||
    !Number.isSafeInteger(expires)
  )
    return "invalid";
  return { orderId, itemId, expires, expired: expires < now.getTime() / 1000 };
}

/** A line's download address, on the site. */
export function downloadUrl(
  origin: string,
  secret: string,
  claim: { orderId: string; itemId: string },
  now = new Date(),
) {
  const { token, expiresAt } = downloadToken(secret, claim, now);
  return {
    url: `${origin.replace(/\/$/, "")}${storeDownloadPath(token)}`,
    expiresAt,
  };
}
