/*
 * A ticket's signed link (PRD 147, part B): its id and an HMAC of it with
 * the server's secret, like a registration's, so nothing to look up is
 * stored and every email sent keeps working. Here on its own so the
 * store's order pages (the completion page, Account → Orders) can link a
 * ticket line's tickets without the events service.
 */
import {
  type OrderTicket,
  type TicketStatus,
  ticketPath,
} from "@repo/contracts";
import { asc, type Database, inArray, schema } from "@repo/db";
import { signatureMatches, signatureOf } from "../community/signature.js";

const { eventTickets: tickets } = schema;

// Version 0 is signed over the id alone, as part B1's links were; passing
// a ticket on (part B2a) moves its version on, so the old link stops
// working and the new holder's carries the version: `id.version.sig`.
const signed = (id: string, version: number) =>
  version ? `${id}:${version}` : id;

export const ticketToken = (secret: string, id: string, version = 0) =>
  version
    ? `${id}.${version}.${signatureOf(secret, "event-ticket", signed(id, version))}`
    : `${id}.${signatureOf(secret, "event-ticket", id)}`;

/** The ticket a token is for and its version, checked against its signature. */
export function ticketLinkOf(secret: string, token: string) {
  const parts = token.split(".");
  if (parts.length < 2 || parts.length > 3) return null;
  const id = parts[0];
  const given = parts[parts.length - 1];
  const version = parts.length === 3 ? Number(parts[1]) : 0;
  if (!id || !given || !Number.isSafeInteger(version) || version < 0)
    return null;
  if (parts.length === 3 && (version === 0 || String(version) !== parts[1]))
    return null;
  return signatureMatches(
    given,
    signatureOf(secret, "event-ticket", signed(id, version)),
  )
    ? { id, version }
    : null;
}

/** The ticket a token is for, checked against its signature. */
export function ticketIdOf(secret: string, token: string) {
  return ticketLinkOf(secret, token)?.id ?? null;
}

/**
 * A place on an event's waitlist (part B2b), signed like a ticket: its
 * offer's link, and leaving the line.
 */
export const waitlistToken = (secret: string, id: string) =>
  `${id}.${signatureOf(secret, "event-waitlist", id)}`;

/** The waitlist place a token is for, checked against its signature. */
export function waitlistIdOf(secret: string, token: string) {
  const [id, given, extra] = token.split(".");
  if (!id || !given || extra !== undefined) return null;
  return signatureMatches(given, signatureOf(secret, "event-waitlist", id))
    ? id
    : null;
}

/** A ticket's page, relative to the site. */
export const ticketHref = (secret: string, id: string, version = 0) =>
  ticketPath(ticketToken(secret, id, version));

/**
 * The tickets on an order's ticket lines, by line id, each with its page
 * while it stands and is still the buyer's: a void one has none, and one
 * passed on (part B2a) is someone else's now, so it shows as passed on
 * with neither its page nor its new holder's name. The order's pages open
 * from a checkout session id in the buyer's history, which mustn't open,
 * cancel or pass on a ticket that's no longer theirs.
 */
export async function orderTickets(
  runner: Pick<Database, "select">,
  secret: string | undefined,
  items: { id: string; kind: string }[],
) {
  const out = new Map<string, OrderTicket[]>();
  const ids = items
    .filter((item) => item.kind === "ticket")
    .map((item) => item.id);
  if (!ids.length || !secret) return out;
  const rows = await runner
    .select({
      id: tickets.id,
      orderItemId: tickets.orderItemId,
      name: tickets.name,
      tier: tickets.tierName,
      status: tickets.status,
      version: tickets.version,
    })
    .from(tickets)
    .where(inArray(tickets.orderItemId, ids))
    .orderBy(asc(tickets.createdAt), asc(tickets.code));
  for (const row of rows) {
    if (!row.orderItemId) continue;
    const list = out.get(row.orderItemId) ?? [];
    const passedOn = row.version > 0;
    list.push({
      name: passedOn ? "" : row.name,
      tier: row.tier,
      status: row.status as TicketStatus,
      passedOn,
      href:
        row.status === "void" || passedOn ? null : ticketHref(secret, row.id),
    });
    out.set(row.orderItemId, list);
  }
  return out;
}
