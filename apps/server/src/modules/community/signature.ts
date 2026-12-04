/*
 * The community's signed links: an email's one-click "turn these off" and
 * a member's calendar feed. Each signs its own purpose and parts with the
 * server's secret, so one kind can't stand in for the other.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

/** A link's signature: HMAC-SHA256 of its purpose and parts, base64url. */
export const signatureOf = (secret: string, ...parts: string[]) =>
  createHmac("sha256", secret).update(parts.join(":")).digest("base64url");

/** Whether a link carries the signature expected, compared in constant time. */
export function signatureMatches(given: string, expected: string) {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
