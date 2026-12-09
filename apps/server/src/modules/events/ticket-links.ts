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

export const ticketToken = (secret: string, id: string) =>
  `${id}.${signatureOf(secret, "event-ticket", id)}`;

/** The ticket a token is for, checked against its signature. */
export function ticketIdOf(secret: string, token: string) {
  const [id, given, extra] = token.split(".");
  if (!id || !given || extra !== undefined) return null;
  return signatureMatches(given, signatureOf(secret, "event-ticket", id))
    ? id
    : null;
}

/** A ticket's page, relative to the site. */
export const ticketHref = (secret: string, id: string) =>
  ticketPath(ticketToken(secret, id));

/**
 * The tickets on an order's ticket lines, by line id, each with its page
 * while it stands (a void one has none).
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
    })
    .from(tickets)
    .where(inArray(tickets.orderItemId, ids))
    .orderBy(asc(tickets.createdAt), asc(tickets.code));
  for (const row of rows) {
    if (!row.orderItemId) continue;
    const list = out.get(row.orderItemId) ?? [];
    list.push({
      name: row.name,
      tier: row.tier,
      status: row.status as TicketStatus,
      href: row.status === "void" ? null : ticketHref(secret, row.id),
    });
    out.set(row.orderItemId, list);
  }
  return out;
}
