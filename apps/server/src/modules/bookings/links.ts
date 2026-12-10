/*
 * A booking's signed link (PRD 153): its id and an HMAC of it with the
 * server's secret, as a ticket's is, so nothing to look up is stored and
 * every email sent keeps working through a move. The link is the booking:
 * whoever holds it can see, move or cancel it.
 */
import { bookingPath } from "@repo/contracts";
import { signatureMatches, signatureOf } from "../community/signature.js";

const purpose = "booking";

export const bookingToken = (secret: string, id: string) =>
  `${id}.${signatureOf(secret, purpose, id)}`;

/** The booking a token is for, checked against its signature. */
export function bookingIdOf(secret: string, token: string) {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [id, given] = parts;
  if (!id || !given || id.length > 100) return null;
  return signatureMatches(given, signatureOf(secret, purpose, id)) ? id : null;
}

/** A booking's page, by its signed link. */
export const bookingHref = (secret: string, id: string) =>
  bookingPath(bookingToken(secret, id));
