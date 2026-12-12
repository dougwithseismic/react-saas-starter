/**
 * Ticket checkout flow (PRD 147, parts B1, B2a, B2b, C3):
 * validates tiers, member gates, waitlist offers, discounts, booking fees,
 * and attendee questions; creates free tickets/requests immediately or opens
 * a held store order + Stripe embedded checkout session for paid tickets.
 */
import {
  accessCode,
  eventWhenWords,
  formatPrice,
  priceTickets,
  readTicketMembers,
  storeCheckoutBranding,
  type TicketCheckout,
  ticketAnswers,
  ticketCharges,
  ticketCheckoutInputSchema,
  ticketLimits,
} from "@repo/contracts";
import { and, eq, inArray, schema } from "@repo/db";
import { coverOf, goneMessage, statusOf } from "../community/events.js";
import { applyHostedDiscount } from "../store/checkout.js";
import { readStoreSettings } from "../store/service.js";
import { ticketHref } from "./ticket-links.js";
import {
  discountFor,
  isMember,
  membersWords,
  offerOpen,
  waiterOf,
} from "./tickets-access.js";
import type { TicketEmails } from "./tickets-emails.js";
import {
  approvalFor,
  countsOf,
  type Executor,
  eventLeftOf,
  fail,
  holdFor,
  holding,
  looksAutomated,
  newCode,
  productOf,
  publicAudiences,
  remainingOf,
  sessionFor,
  settingsOf,
  stateOf,
  type TicketRow,
  type TicketsRuntime,
  type TicketVisitor,
  type TierRow,
  tiersOf,
  type WaiterRow,
} from "./tickets-shared.js";

const {
  communityEvents: events,
  eventTicketTiers: tiers,
  eventTickets: tickets,
  eventTicketWaitlist: waitlist,
  storeOrders: orders,
  storeOrderItems: orderItems,
} = schema;

export function createTicketCheckout(
  runtime: TicketsRuntime,
  emails: Pick<TicketEmails, "mailRequested" | "mailTickets">,
) {
  const { db, deps, origin, now, secret, logger, gateway, checkoutOn } =
    runtime;

  /**
   * A waitlist offer's checkout: open, not already being paid for, and for
   * its one ticket. Its event's row is held.
   */
  async function checkOffer(
    tx: Executor,
    waiter: WaiterRow,
    lines: { tierId: string; quantity: number }[],
    at: Date,
  ) {
    if (!offerOpen(waiter, at))
      throw fail(
        409,
        waiter.status === "waiting"
          ? "No place has freed up for you yet: we'll email you when one does"
          : "This place isn't kept for you any more",
      );
    if (waiter.orderId) {
      const [paying] = await tx
        .select({ id: orders.id })
        .from(orders)
        .where(and(eq(orders.id, waiter.orderId), holding));
      if (paying)
        throw fail(
          409,
          "You're already paying for this place: finish that checkout, or try again once it closes",
        );
    }
    const [line] = lines;
    if (
      lines.length !== 1 ||
      line?.tierId !== waiter.tierId ||
      line.quantity !== 1
    )
      throw fail(
        400,
        "The place kept for you is one ticket: buy just that one",
      );
  }

  /**
   * Buys tickets from an event's page. Free: made valid now and emailed.
   * Paid: a store order holding them for 15 minutes, and Stripe's
   * embedded checkout to pay it.
   */
  async function checkout(
    slug: string,
    raw: unknown,
    viewer: { id: string } | null = null,
    /**
     * The browser that opened it (part C3), as the store's checkout keeps
     * it: on a paid order for its Purchase and referral, and the visit on
     * each ticket for where sales came from.
     */
    visitor: TicketVisitor | null = null,
  ): Promise<TicketCheckout> {
    const input = ticketCheckoutInputSchema.parse(raw);
    // A form bots fill in: refused, and nothing kept.
    if (looksAutomated(input))
      throw fail(400, "That didn't go through. Try again.");
    // A members' tier is for its members (part B2b): checked before the
    // event's row is held, as working out who someone is takes a while.
    const ruled = await db
      .select({ name: tiers.name, members: tiers.members })
      .from(tiers)
      .where(
        inArray(
          tiers.id,
          input.lines.map((line) => line.tierId),
        ),
      );
    for (const tier of ruled) {
      const rule = readTicketMembers(tier.members);
      if (!rule) continue;
      if (!viewer)
        throw fail(403, `${tier.name} is for members: sign in to buy it`);
      if (!(await isMember(runtime, viewer.id, rule)))
        throw fail(
          403,
          `${tier.name} is ${(await membersWords(db, rule)).replace(/^For /, "for ")} only`,
        );
    }
    const at = now();
    const settings = await readStoreSettings(db);
    const placed = await db.transaction(async (tx) => {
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
      // A waitlist offer (part B2b): its one place, kept for them.
      const waiter = input.offer
        ? await waiterOf(tx, secret, input.offer)
        : null;
      if (input.offer && waiter?.eventId !== event.id)
        throw fail(404, "That waitlist link isn't for this event");
      if (waiter) await checkOffer(tx, waiter, input.lines, at);
      const rows = await tiersOf(tx, event.id);
      const counts = await countsOf(tx, event.id, { exceptOffer: waiter?.id });
      const eventLeft = await eventLeftOf(tx, event, counts.held);
      const typed = input.code ? accessCode(input.code) : "";
      const seen = new Set<string>();
      const lines: {
        tier: TierRow;
        quantity: number;
        amount: number;
      }[] = [];
      for (const line of input.lines) {
        if (seen.has(line.tierId)) throw fail(400, "Choose each ticket once");
        seen.add(line.tierId);
        const found = rows.find((row) => row.tier.id === line.tierId);
        const kept = waiter?.tierId === line.tierId;
        if (
          !found ||
          (found.tier.accessCode && found.tier.accessCode !== typed && !kept)
        )
          throw fail(
            409,
            "That ticket isn't on sale any more. Reload and choose again.",
          );
        const { tier } = found;
        const remaining = remainingOf(
          tier,
          counts.byTier.get(tier.id),
          eventLeft,
        );
        const state = stateOf(tier, remaining, event, at);
        // A kept place is theirs whatever the tier's sales dates say.
        if (state === "not_yet" && !kept)
          throw fail(409, `${tier.name} isn't on sale yet`);
        if (state === "ended" && !kept)
          throw fail(409, `${tier.name} is no longer on sale`);
        if (state === "sold_out") throw fail(409, `${tier.name} is sold out`);
        if (line.quantity < tier.minPerOrder)
          throw fail(400, `Choose ${tier.minPerOrder} ${tier.name} at least`);
        if (line.quantity > tier.maxPerOrder)
          throw fail(
            400,
            `You can buy ${tier.maxPerOrder} ${tier.name} at most`,
          );
        if (remaining !== null && line.quantity > remaining)
          throw fail(
            409,
            `Only ${remaining} ${tier.name} ${remaining === 1 ? "is" : "are"} left`,
          );
        const price = found.price ?? 0;
        const amount = tier.payWhatYouWant ? (line.amount ?? price) : price;
        if (amount < price)
          throw fail(
            400,
            `Pay ${formatPrice(price, settings.currency)} at least for ${tier.name}`,
          );
        lines.push({ tier, quantity: line.quantity, amount });
      }
      // Tickets that need the host's yes go on their own (part B2b): a yes
      // or a no is for the whole checkout.
      const asking = lines.filter((line) => line.tier.approval).length;
      if (asking && asking !== lines.length)
        throw fail(
          400,
          "Tickets that need the host's yes are bought on their own. Buy the others separately.",
        );
      const approval = asking > 0;
      const count = lines.reduce((sum, line) => sum + line.quantity, 0);
      if (count > ticketLimits.perOrder)
        throw fail(
          400,
          `One order buys ${ticketLimits.perOrder} tickets at most`,
        );
      if (eventLeft !== null && count > eventLeft)
        throw fail(
          409,
          eventLeft === 0
            ? "This event is sold out"
            : `Only ${eventLeft} ${eventLeft === 1 ? "place is" : "places are"} left`,
        );
      const options = await settingsOf(tx, event.id);
      // The code typed, as a discount. One for this event that stopped
      // working since the page was read is refused, so nobody pays more
      // than they were shown; an access code (or a shop code) is no
      // discount here.
      const found = typed
        ? await discountFor(tx, event, typed, settings, now())
        : null;
      if (found?.ours && found.issue)
        throw fail(409, `${found.issue}. Take it out to buy without it.`);
      const pricing = priceTickets({
        lines: lines.map((line) => ({
          tierId: line.tier.id,
          amount: line.amount,
          quantity: line.quantity,
        })),
        fee: options.bookingFee,
        group: options.groupDiscount,
        code: found?.discount ?? null,
      });
      const usedCode =
        pricing.applied === "code" ? (found?.discount?.code ?? null) : null;
      const total = pricing.total;
      // What Stripe charges: each line with its fee, less one discount.
      const charges = ticketCharges(lines, pricing, options.bookingFee);
      if (total > 0 && !checkoutOn())
        throw fail(
          503,
          "Paid tickets can't be bought here yet. Try again later.",
        );
      const orderAnswers = ticketAnswers(
        options.questions,
        input.answers,
        "order",
      );
      if (orderAnswers.issue) throw fail(400, orderAnswers.issue);
      // Who each ticket is for, in the lines' order: the buyer by default.
      // One left unnamed past the first is named later from its email, so
      // its own questions wait for its holder.
      const who = Array.from({ length: count }, (_, index) => {
        const given = input.attendees[index];
        const own = ticketAnswers(
          options.questions,
          given?.answers ?? {},
          "ticket",
          { requireAnswers: index === 0 || !!given?.name },
        );
        if (own.issue)
          throw fail(
            400,
            count > 1 ? `Ticket ${index + 1}: ${own.issue}` : own.issue,
          );
        return {
          name: given?.name || input.buyer.name,
          email: given?.email || input.buyer.email,
          answers: { ...orderAnswers.answers, ...own.answers },
        };
      });
      const made: TicketRow[] = [];
      const valid = total === 0;
      const orderId = valid ? null : crypto.randomUUID();
      // Its checkout's tickets share the request the host says yes to.
      const requestId = approval ? (orderId ?? crypto.randomUUID()) : null;
      const approvalUntil =
        approval && valid ? new Date(at.getTime() + approvalFor) : null;
      let number = 0;
      const reservedUntil = new Date(Date.now() + holdFor);
      const items: { id: string; line: (typeof lines)[number] }[] = [];
      if (orderId) {
        const [order] = await tx
          .insert(orders)
          .values({
            id: orderId,
            cartId: null,
            userId: viewer?.id ?? null,
            currency: settings.currency,
            // Stripe's subtotal: each line's price and its booking fee.
            subtotal: charges.subtotal,
            discount: charges.discount,
            total,
            // Kept by the webhook: Stripe knows only the order's coupon.
            promotionCodes: usedCode ? [usedCode] : [],
            email: input.buyer.email,
            name: input.buyer.name,
            reservedUntil,
            visitorId: visitor?.visitorId ?? null,
            attribution: visitor?.attribution ?? null,
            referral: visitor?.referral ?? null,
          })
          .returning({ number: orders.number });
        number = order?.number ?? 0;
        for (const [position, line] of lines.entries()) {
          const id = crypto.randomUUID();
          items.push({ id, line });
          await tx.insert(orderItems).values({
            id,
            orderId,
            position,
            productId: product.id,
            variantId: line.tier.id,
            title: event.title,
            variantTitle: line.tier.name,
            image: coverOf(event)?.src || null,
            kind: "ticket",
            unitPrice: charges.lines[position]?.unitAmount ?? line.amount,
            quantity: line.quantity,
          });
        }
      }
      let unit = 0;
      for (const [index, line] of lines.entries()) {
        for (let n = 0; n < line.quantity; n++) {
          const person = who[unit];
          const priced = pricing.units[unit];
          unit += 1;
          if (!person || !priced) continue;
          const [row] = await tx
            .insert(tickets)
            .values({
              id: crypto.randomUUID(),
              eventId: event.id,
              tierId: line.tier.id,
              tierName: line.tier.name,
              orderId,
              orderItemId: items[index]?.id ?? null,
              buyerEmail: input.buyer.email,
              buyerUserId: viewer?.id ?? null,
              name: person.name,
              email: person.email.toLowerCase(),
              price: priced.amount - priced.off,
              fee: priced.fee,
              answers: person.answers,
              // Only the tickets the code took something off.
              discountCode: priced.off > 0 ? usedCode : null,
              status: valid ? (approval ? "pending" : "valid") : "held",
              // When it became valid, for automations (part C2).
              issuedAt: valid && !approval ? at : null,
              requestId,
              approvalUntil,
              visit: visitor?.attribution.visit ?? null,
              visitorId: visitor?.visitorId ?? null,
              code: newCode(),
              createdAt: at,
              updatedAt: at,
            })
            .returning();
          if (row) made.push(row);
        }
      }
      // The offer's place is bought (free), or being paid for.
      if (waiter)
        await tx
          .update(waitlist)
          .set(
            orderId
              ? { orderId, updatedAt: at }
              : { status: "bought", updatedAt: at },
          )
          .where(eq(waitlist.id, waiter.id));
      return {
        event,
        made,
        orderId,
        number,
        total,
        lines,
        reservedUntil,
        pricing,
        charges,
        usedCode,
        approval,
        approvalUntil,
      };
    });
    if (!placed.orderId && placed.approvalUntil) {
      await emails
        .mailRequested(placed.event, placed.made, {
          name: input.buyer.name,
          total: 0,
        })
        .catch(() => undefined);
      return {
        kind: "requested",
        count: placed.made.length,
        until: placed.approvalUntil.toISOString(),
      };
    }
    if (!placed.orderId) {
      await emails
        .mailTickets({ ids: placed.made.map((row) => row.id) })
        .catch(() => undefined);
      return {
        kind: "free",
        tickets: placed.made.map((row) => ({
          name: row.name,
          tier: row.tierName,
          href: ticketHref(secret, row.id, row.version),
        })),
      };
    }
    const stripe = gateway();
    if (!stripe || (!deps.publishableKey && !deps.hostedCheckout)) {
      await db.delete(orders).where(eq(orders.id, placed.orderId));
      throw fail(
        503,
        "Paid tickets can't be bought here yet. Try again later.",
      );
    }
    if (placed.approval && deps.hostedCheckout) {
      await db.delete(orders).where(eq(orders.id, placed.orderId));
      throw fail(
        409,
        "Approval-gated paid tickets require Stripe card authorization holds and aren't supported on hosted Merchant of Record checkouts.",
      );
    }
    let session: { id: string; clientSecret: string; checkoutUrl?: string };
    try {
      // The discount, a coupon made for this order alone: a code for some
      // tiers, or the group discount, comes off exactly what was shown.
      const coupon =
        !deps.hostedCheckout && placed.charges.discount > 0
          ? (
              await stripe.createDiscount({
                discountId: `ticket-order-${placed.orderId}`,
                code: placed.usedCode ?? "Group discount",
                percentOff: null,
                amountOff: placed.charges.discount,
                currency: settings.currency,
                maxRedemptions: 1,
              })
            ).couponId
          : null;
      const rawLines = placed.lines.map((line, index) => {
        const fee = placed.charges.lines[index]?.fee ?? 0;
        const when = eventWhenWords(placed.event);
        return {
          name: `${line.tier.name}: ${placed.event.title}`,
          description: fee
            ? `${when}. Includes a ${formatPrice(fee, settings.currency)} booking fee each.`
            : when,
          image: null,
          unitAmount: line.amount + fee,
          quantity: line.quantity,
        };
      });
      const checkoutLines =
        deps.hostedCheckout && placed.charges.discount > 0
          ? applyHostedDiscount(rawLines, {
              percentOff: null,
              amountOff: placed.charges.discount,
            })
          : rawLines;
      session = await stripe.createSession({
        orderId: placed.orderId,
        orderNumber: placed.number,
        currency: settings.currency,
        lines: checkoutLines,
        email: placed.made[0]?.buyerEmail ?? null,
        returnUrl: `${origin}/checkout/complete?session={CHECKOUT_SESSION_ID}`,
        expiresAt: new Date(Date.now() + sessionFor),
        shipping: null,
        automaticTax: settings.taxMode === "stripe",
        pricesIncludeTax: settings.pricesIncludeTax,
        coupon,
        ...(deps.hostedCheckout && placed.charges.discount > 0
          ? {
              discountCode: placed.usedCode ?? null,
              discountAmount: placed.charges.discount,
            }
          : {}),
        phone: false,
        taxIds: settings.collectTaxIds,
        // Needs the host's yes: the card is only authorised for now.
        captureLater: placed.approval,
        branding: {
          ...storeCheckoutBranding,
          displayName: (await deps.siteName?.()) || "Checkout",
        },
      });
    } catch (error) {
      // Nothing to pay: the places go back.
      await db.delete(orders).where(eq(orders.id, placed.orderId));
      logger?.warn(
        { errorName: error instanceof Error ? error.name : "Error" },
        "Opening a ticket checkout failed",
      );
      throw fail(
        503,
        "The payment provider didn't answer. Try again in a moment.",
      );
    }
    await db
      .update(orders)
      .set({ stripeSessionId: session.id, updatedAt: new Date() })
      .where(eq(orders.id, placed.orderId));
    return {
      kind: "pay",
      orderId: placed.orderId,
      clientSecret: session.clientSecret,
      publishableKey: deps.publishableKey ?? "",
      ...(session.checkoutUrl ? { checkoutUrl: session.checkoutUrl } : {}),
      reservedUntil: placed.reservedUntil.toISOString(),
      total: placed.total,
      currency: settings.currency,
      approval: placed.approval,
    };
  }

  return { checkout };
}

export type TicketCheckoutService = ReturnType<typeof createTicketCheckout>;
