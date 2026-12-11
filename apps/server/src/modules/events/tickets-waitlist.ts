/**
 * Ticket waitlist lifecycle (PRD 147, part B2b):
 * joining a sold-out event's waitlist, leaving by link, offering freed
 * places first-come first-served, and lapsing/closing expired lines.
 */
import {
  type TicketWaitlist,
  ticketWaitlistInputSchema,
} from "@repo/contracts";
import {
  and,
  asc,
  eq,
  inArray,
  isNotNull,
  lte,
  or,
  schema,
  sql,
} from "@repo/db";
import { goneMessage, statusOf } from "../community/events.js";
import { waitlistIdOf } from "./ticket-links.js";
import type { TicketEmails } from "./tickets-emails.js";
import {
  countsOf,
  eventLeftOf,
  fail,
  looksAutomated,
  noneTaken,
  offerCheckout,
  offerFor,
  productOf,
  publicAudiences,
  remainingOf,
  stateOf,
  type TicketsRuntime,
  tiersOf,
  type WaiterRow,
} from "./tickets-shared.js";

const { communityEvents: events, eventTicketWaitlist: waitlist } = schema;

export function createTicketWaitlist(
  runtime: TicketsRuntime,
  emails: Pick<TicketEmails, "mailWaitlisted" | "mailOffers">,
) {
  const { db, deps, now, secret } = runtime;

  /**
   * Joins a sold-out event's waitlist: one place in line per address. The
   * event's row is held, as checkout holds it.
   */
  async function joinWaitlist(
    slug: string,
    raw: unknown,
  ): Promise<TicketWaitlist> {
    const input = ticketWaitlistInputSchema.parse(raw);
    // A form bots fill in: answered like any, and nothing kept.
    if (looksAutomated(input)) return { result: "already" };
    if (!deps.sendEmail || !deps.emailReady)
      throw fail(
        503,
        "The waitlist needs this site to send email, and it can't yet",
      );
    const at = now();
    const done = await db.transaction(async (tx) => {
      const [event] = await tx
        .select()
        .from(events)
        .where(
          and(eq(events.slug, slug), inArray(events.audience, publicAudiences)),
        )
        .for("update");
      if (!event?.publishedAt) throw fail(404, goneMessage);
      const status = statusOf(event, at);
      if (status === "cancelled") throw fail(409, "This event is cancelled");
      if (status === "ended") throw fail(409, "This event is over");
      const product = await productOf(tx, event.id);
      if (product?.status !== "active")
        throw fail(409, "This event doesn't sell tickets");
      const rows = (await tiersOf(tx, event.id)).filter(
        ({ tier }) => !tier.accessCode,
      );
      const counts = await countsOf(tx, event.id);
      const eventLeft = await eventLeftOf(tx, event, counts.held);
      const soldOut =
        eventLeft === 0 ||
        (rows.length > 0 &&
          rows.every(
            ({ tier }) =>
              stateOf(
                tier,
                remainingOf(tier, counts.byTier.get(tier.id), eventLeft),
                event,
                at,
              ) === "sold_out",
          ));
      if (!soldOut)
        throw fail(409, "There are tickets left: choose one on the page");
      const [row] = await tx
        .insert(waitlist)
        .values({
          id: crypto.randomUUID(),
          eventId: event.id,
          name: input.name,
          email: input.email,
          status: "waiting",
          createdAt: at,
          updatedAt: at,
        })
        .onConflictDoNothing()
        .returning();
      return { event, row: row ?? null };
    });
    if (!done.row) return { result: "already" };
    await emails.mailWaitlisted(done.event, done.row).catch(() => undefined);
    return { result: "joined" };
  }

  /** Leaves the line by its link; an offer it had goes to the next. */
  async function leaveWaitlist(token: string) {
    const id = waitlistIdOf(secret, token);
    if (!id) return null;
    const [row] = await db
      .update(waitlist)
      .set({ status: "left", updatedAt: now() })
      .where(
        and(
          eq(waitlist.id, id),
          inArray(waitlist.status, ["waiting", "offered"]),
        ),
      )
      .returning();
    if (row) await offerPlaces(row.eventId).catch(() => undefined);
    return { left: !!row };
  }

  /**
   * Offers an event's free places to its waitlist, first come first
   * served: each gets the first tier anyone can buy one ticket of (no
   * access code, not for members, no minimum above one) with a place
   * left, one place, kept 24 hours. Its row is
   * held, so a checkout can't take the place meanwhile.
   */
  async function offerPlaces(eventId: string) {
    const made = await db.transaction(async (tx) => {
      const [event] = await tx
        .select()
        .from(events)
        .where(eq(events.id, eventId))
        .for("update");
      const at = now();
      if (!event?.publishedAt) return [];
      const status = statusOf(event, at);
      if (status === "ended" || status === "cancelled") return [];
      const line = await tx
        .select()
        .from(waitlist)
        .where(
          and(eq(waitlist.eventId, eventId), eq(waitlist.status, "waiting")),
        )
        .orderBy(asc(waitlist.createdAt), asc(waitlist.id));
      if (!line.length) return [];
      if ((await productOf(tx, eventId))?.status !== "active") return [];
      const open = (await tiersOf(tx, eventId)).filter(
        ({ tier }) =>
          !tier.accessCode && !tier.members && tier.minPerOrder <= 1,
      );
      const counts = await countsOf(tx, eventId);
      let eventLeft = await eventLeftOf(tx, event, counts.held);
      const offered: WaiterRow[] = [];
      for (const person of line) {
        const pick = open.find(
          ({ tier }) =>
            stateOf(
              tier,
              remainingOf(tier, counts.byTier.get(tier.id), eventLeft),
              event,
              at,
            ) === "on_sale",
        );
        if (!pick) break;
        const [row] = await tx
          .update(waitlist)
          .set({
            status: "offered",
            tierId: pick.tier.id,
            offeredAt: at,
            offerUntil: new Date(at.getTime() + offerFor),
            orderId: null,
            emailedAt: null,
            updatedAt: at,
          })
          .where(
            and(eq(waitlist.id, person.id), eq(waitlist.status, "waiting")),
          )
          .returning();
        if (!row) continue;
        offered.push(row);
        const taken = counts.byTier.get(pick.tier.id) ?? noneTaken;
        counts.byTier.set(pick.tier.id, {
          ...taken,
          held: taken.held + 1,
          offered: taken.offered + 1,
        });
        if (eventLeft !== null) eventLeft -= 1;
      }
      return offered;
    });
    if (made.length)
      await emails
        .mailOffers({ ids: made.map((row) => row.id) })
        .catch(() => undefined);
    return made.length;
  }

  /**
   * The tick's waitlist work: offers whose 24 hours ran out (and no
   * checkout of theirs is still open) lapse, the lines of events that are
   * over or cancelled close, and free places go to whoever's waiting.
   */
  async function tendWaitlists() {
    const at = now();
    await db
      .update(waitlist)
      .set({ status: "lapsed", updatedAt: at })
      .where(
        and(
          eq(waitlist.status, "offered"),
          lte(waitlist.offerUntil, at),
          sql`not ${offerCheckout}`,
        ),
      );
    await db
      .update(waitlist)
      .set({ status: "closed", updatedAt: at })
      .where(
        and(
          inArray(waitlist.status, ["waiting", "offered"]),
          inArray(
            waitlist.eventId,
            db
              .select({ id: events.id })
              .from(events)
              .where(or(isNotNull(events.cancelledAt), lte(events.endsAt, at))),
          ),
        ),
      );
    const waiting = await db
      .selectDistinct({ eventId: waitlist.eventId })
      .from(waitlist)
      .where(eq(waitlist.status, "waiting"))
      .limit(50);
    for (const { eventId } of waiting) await offerPlaces(eventId);
  }

  return {
    joinWaitlist,
    leaveWaitlist,
    offerPlaces,
    tendWaitlists,
  };
}

export type TicketWaitlistService = ReturnType<typeof createTicketWaitlist>;
