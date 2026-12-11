/**
 * Ticket access rules, discount code redemption counting, and waitlist
 * token helpers (PRD 147, parts B2a, B2b).
 *
 * Purely depends on `tickets-shared.ts` so tiers, checkout, orders, and
 * emails can share membership checks, discount validation, and offer tokens
 * without circular imports.
 */
import {
  accessCode,
  eventPath,
  opensCourse,
  passes,
  readCourseAccess,
  rulePlanWords,
  type StoreSettings,
  type TicketCodeDiscount,
  type TicketMembers,
} from "@repo/contracts";
import { and, eq, inArray, isNull, schema, sql } from "@repo/db";
import { viewerOf } from "../courses/service.js";
import { discountIssue, timesUsed } from "../store/cart.js";
import { waitlistIdOf, waitlistToken } from "./ticket-links.js";
import {
  type EventRow,
  type Executor,
  holding,
  type Runner,
  type TicketsRuntime,
  type WaiterRow,
} from "./tickets-shared.js";

const {
  eventTickets: tickets,
  eventTicketWaitlist: waitlist,
  communitySpaces: spaces,
  courses,
  storeDiscounts: discounts,
  storeOrders: orders,
} = schema;

/**
 * The orders that used a code: paid store orders, and free ticket
 * checkouts it made free (their tickets share a buyer and a moment). With
 * `holds`, a ticket checkout still being paid for (or settling) counts
 * too, until its hold lapses: each paid order has a coupon of its own, so Stripe can't
 * hold a code to its limit, and two buyers in the same few minutes would
 * otherwise both get it.
 */
export async function ticketCodeUses(
  runner: Executor,
  code: string,
  { holds = false }: { holds?: boolean } = {},
) {
  const [paid, free, held] = await Promise.all([
    timesUsed(runner, code),
    runner
      .select({
        n: sql<number>`count(distinct (${tickets.buyerEmail}, ${tickets.createdAt}))::int`,
      })
      .from(tickets)
      .where(
        and(
          eq(tickets.discountCode, code),
          isNull(tickets.orderId),
          inArray(tickets.status, ["valid", "pending"]),
        ),
      )
      .then(([row]) => Number(row?.n ?? 0)),
    holds
      ? runner
          .select({ n: sql<number>`count(*)::int` })
          .from(orders)
          .where(
            and(
              sql`${orders.promotionCodes} @> jsonb_build_array(${code}::text)`,
              // Being paid for, or settling (a bank debit, or a card
              // waiting for the host's yes): Stripe counts it once paid.
              holding,
            ),
          )
          .then(([row]) => Number(row?.n ?? 0))
      : 0,
  ]);
  return paid + free + held;
}

/** Who a members' tier is for, in words. */
export async function membersWords(runner: Runner, rule: TicketMembers) {
  if ("plans" in rule)
    return `For ${rulePlanWords({ plans: rule.plans })} members`;
  if ("space" in rule) {
    const [row] = rule.space
      ? await runner
          .select({ name: spaces.name })
          .from(spaces)
          .where(eq(spaces.id, rule.space))
      : [];
    return row ? `For members of ${row.name}` : "For members";
  }
  const [row] = await runner
    .select({ title: courses.title })
    .from(courses)
    .where(eq(courses.id, rule.course));
  return row ? `For people on ${row.title}` : "For members";
}

/**
 * Whether someone is one of a members' tier's members now, by the rules
 * that open the rest: a space's readers as the community decides, plans
 * as a paywall does, a course as its space does (enrolled, and it still
 * opens for them). `who`: what they may open, worked out once a request.
 */
export async function isMember(
  runtime: TicketsRuntime,
  userId: string,
  rule: TicketMembers,
  who: () => ReturnType<typeof viewerOf> = () => viewerOf(runtime.db, userId),
) {
  if ("space" in rule)
    return (
      !!rule.space && !!(await runtime.deps.opensSpace?.(userId, rule.space))
    );
  const found = await who();
  if (!found) return false;
  const { viewer } = found;
  if ("plans" in rule) return passes({ plans: rule.plans }, viewer);
  const [course] = await runtime.db
    .select({ id: courses.id, access: courses.access })
    .from(courses)
    .where(eq(courses.id, rule.course));
  return (
    !!course &&
    opensCourse(
      { id: course.id, access: readCourseAccess(course.access) },
      viewer,
    ) &&
    (viewer.staff === true || !!viewer.courseClocks?.[course.id])
  );
}

export const offerHref = (secret: string, event: EventRow, id: string) =>
  `${eventPath(event.slug ?? "")}?offer=${encodeURIComponent(waitlistToken(secret, id))}`;

/** A waitlist place by its link, or null for a link that isn't one. */
export async function waiterOf(
  runner: Runner,
  secret: string,
  token: string | undefined,
) {
  const id = token ? waitlistIdOf(secret, token) : null;
  if (!id) return null;
  const [row] = await runner.select().from(waitlist).where(eq(waitlist.id, id));
  return row ?? null;
}

/** An offer that keeps its place now: open, and not lapsed. */
export const offerOpen = (row: WaiterRow, at: Date) =>
  row.status === "offered" &&
  !!row.offerUntil &&
  row.offerUntil.getTime() > at.getTime();

/**
 * A code typed on an event's page or at its checkout, as a discount on
 * its tickets: its terms, or why it doesn't work. `ours`: a discount
 * limited to this event (not a shop code, nor none at all).
 */
export async function discountFor(
  runner: Executor,
  event: EventRow,
  typed: string,
  settings: StoreSettings,
  at: Date,
): Promise<{
  discount: TicketCodeDiscount | null;
  issue: string | null;
  ours: boolean;
}> {
  const code = accessCode(typed);
  if (!code) return { discount: null, issue: null, ours: false };
  const [row] = await runner
    .select()
    .from(discounts)
    .where(eq(discounts.code, code));
  if (!row) return { discount: null, issue: null, ours: false };
  if (row.eventId !== event.id)
    return {
      discount: null,
      issue: "That code isn't for these tickets",
      ours: false,
    };
  // Checkouts paying for it count: the event's row is held while one is
  // placed, so two for its codes take turns and the second sees the first.
  const used =
    row.maxRedemptions === null
      ? 0
      : await ticketCodeUses(runner, row.code, { holds: true });
  // The minimum is the tickets' it's for: priceTickets checks it.
  const issue = discountIssue(row, used, Number.MAX_SAFE_INTEGER, settings, at);
  if (issue) return { discount: null, issue, ours: true };
  return {
    discount: {
      code: row.code,
      kind: row.percentOff !== null ? "percent" : "amount",
      value: row.percentOff ?? row.amountOff ?? 0,
      tierIds: row.tierIds,
      minimum: row.minimum,
    },
    issue: null,
    ours: true,
  };
}
