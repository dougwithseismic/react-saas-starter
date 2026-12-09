/*
 * The link token (PRD 149): /go/<key> adds it as `lt` when it sends someone
 * to a page of the site, and the site hands it to experiments' assign. It
 * names the link and, when the destination pins a variant, the test and
 * the variant. It's an address parameter, not a cookie, so it keeps working
 * once links move to a short domain of their own. Signed with the server's
 * secret and good for a day; anything that doesn't verify is ignored.
 */
import { type LinkPin, linkPinSchema } from "@repo/contracts";
import { z } from "zod";
import { signatureMatches, signatureOf } from "../community/signature.js";

/** How long a token is good for. */
export const linkTokenTtlMs = 24 * 60 * 60 * 1000;

export type LinkToken = { linkId: string; pin: LinkPin | null };

const payloadSchema = z.object({
  l: z.string().min(1).max(100),
  e: z.string().min(1).max(100).optional(),
  v: z.string().optional(),
  x: z.number().int(),
});

// Its purpose signed with it, so no other signed link stands in for it;
// 22 characters (132 bits) keep the address short.
const signature = (payload: string, secret: string) =>
  signatureOf(secret, "link-token", payload).slice(0, 22);

/** A token for this link and pin, good for a day from `now`. */
export function signLinkToken(
  token: LinkToken,
  secret: string,
  now = new Date(),
) {
  const payload = Buffer.from(
    JSON.stringify({
      l: token.linkId,
      ...(token.pin
        ? { e: token.pin.experimentId, v: token.pin.variantKey }
        : {}),
      x: Math.floor((now.getTime() + linkTokenTtlMs) / 1000),
    }),
  ).toString("base64url");
  return `${payload}.${signature(payload, secret)}`;
}

/** The link and pin a token names, or null when it's bad, tampered or expired. */
export function readLinkToken(
  value: string | null | undefined,
  secret: string,
  now = new Date(),
): LinkToken | null {
  if (!value || value.length > 500) return null;
  const [payload, sent, extra] = value.split(".");
  if (!payload || !sent || extra !== undefined) return null;
  if (!signatureMatches(sent, signature(payload, secret))) return null;
  let parsed: z.infer<typeof payloadSchema>;
  try {
    parsed = payloadSchema.parse(
      JSON.parse(Buffer.from(payload, "base64url").toString("utf8")),
    );
  } catch {
    return null;
  }
  if (parsed.x * 1000 <= now.getTime()) return null;
  const pin = linkPinSchema.safeParse({
    experimentId: parsed.e,
    variantKey: parsed.v,
  });
  return { linkId: parsed.l, pin: pin.success ? pin.data : null };
}
