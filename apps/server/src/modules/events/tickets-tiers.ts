/**
 * Ticket tiers & views (PRD 147, parts B1, B2a, B2b):
 * visitor-facing event ticket listing (`forEvent`, `heldCount`) and
 * Admin → Events → Tickets (`adminView`, `save`).
 */
import {
  type AdminEventTickets,
  type AdminTicketTier,
  accessCode,
  type EventTickets,
  eventTicketsInputSchema,
  type PublicTicketTier,
  readTicketMembers,
} from "@repo/contracts";
import {
  and,
  asc,
  eq,
  inArray,
  isNotNull,
  ne,
  or,
  schema,
  sql,
} from "@repo/db";
import { statusOf } from "../community/events.js";
import { viewerOf } from "../courses/service.js";
import { readStoreSettings } from "../store/service.js";
import {
  discountFor,
  isMember,
  membersWords,
  offerOpen,
  ticketCodeUses,
  waiterOf,
} from "./tickets-access.js";
import {
  at0,
  chargeLate,
  countsOf,
  type EventRow,
  type Executor,
  eventLeftOf,
  fail,
  type OrderRow,
  productOf,
  publicAudiences,
  refundableOrders,
  remainingOf,
  settingsOf,
  stateOf,
  type TicketRow,
  type TicketsRuntime,
  tiersOf,
  type WaiterRow,
} from "./tickets-shared.js";

const {
  communityEvents: events,
  eventRegistrations: registrations,
  eventTicketTiers: tiers,
  eventTicketSettings: ticketSettings,
  eventTickets: tickets,
  eventTicketWaitlist: waitlist,
  communitySpaces: spaces,
  courses,
  storeDiscounts: discounts,
  storeProducts: products,
  storeVariants: variants,
  storeOrders: orders,
} = schema;

export function createTicketTiers(runtime: TicketsRuntime) {
  const { db, deps, now, secret, checkoutOn } = runtime;

  /** A waitlist link's place in line, on the event's page. */
  function offerView(
    row: WaiterRow,
    offered: WaiterRow | null,
  ): NonNullable<EventTickets["offer"]> {
    const base = {
      tierId: row.tierId,
      name: row.name,
      email: row.email,
      until: null,
    };
    if (offered?.offerUntil)
      return {
        ...base,
        state: "offered",
        until: offered.offerUntil.toISOString(),
        words: "A place is kept for you: buy it before the time's up.",
      };
    if (row.status === "waiting")
      return {
        ...base,
        state: "waiting",
        words:
          "You're on the waitlist. If a place frees up, we'll email you and keep it for you for 24 hours.",
      };
    return {
      ...base,
      state: "over",
      words:
        row.status === "bought"
          ? "You bought this place: your ticket's in your email."
          : row.status === "left"
            ? "You've left the waitlist: any place kept for you goes to the next in line."
            : row.status === "closed"
              ? "The waitlist closed."
              : "The time to buy this place ran out, so it went to the next in line.",
    };
  }

  /**
   * An event's tickets on its page: the tiers on show (a hidden one only
   * with its code) and how many are left. Null for an event without tiers.
   */
  async function forEvent(
    event: EventRow,
    {
      code,
      offer: offerToken,
      viewer = null,
    }: { code?: string; offer?: string; viewer?: { id: string } | null } = {},
  ): Promise<EventTickets | null> {
    if (!publicAudiences.includes(event.audience)) return null;
    const product = await productOf(db, event.id);
    if (product?.status !== "active") return null;
    const rows = await tiersOf(db, event.id);
    if (!rows.length) return null;
    const at = now();
    // A waitlist link's place: an open offer's own place is theirs.
    const waiter = await waiterOf(db, secret, offerToken);
    const own = waiter?.eventId === event.id ? waiter : null;
    const offered = own && offerOpen(own, at) ? own : null;
    const counts = await countsOf(db, event.id, {
      exceptOffer: offered?.id,
    });
    const eventLeft = await eventLeftOf(db, event, counts.held);
    const typed = code ? accessCode(code) : "";
    const [settings, options] = await Promise.all([
      readStoreSettings(db),
      settingsOf(db, event.id),
    ]);
    const shown: PublicTicketTier[] = [];
    // Members' tiers: their words and the viewer's access, all at once.
    const ruled: Promise<void>[] = [];
    let access: ReturnType<typeof viewerOf> | undefined;
    const who = () => (access ??= viewerOf(db, viewer?.id ?? ""));
    let hiddenTiers = false;
    let revealed = false;
    for (const { tier, price } of rows) {
      if (tier.accessCode) {
        hiddenTiers = true;
        if (tier.accessCode !== typed && offered?.tierId !== tier.id) continue;
        if (tier.accessCode === typed) revealed = true;
      }
      const remaining = remainingOf(
        tier,
        counts.byTier.get(tier.id),
        eventLeft,
      );
      const rule = readTicketMembers(tier.members);
      const one: PublicTicketTier = {
        id: tier.id,
        name: tier.name,
        description: tier.description,
        price: price ?? 0,
        payWhatYouWant: tier.payWhatYouWant,
        minPerOrder: tier.minPerOrder,
        maxPerOrder: tier.maxPerOrder,
        remaining,
        state: stateOf(tier, remaining, event, at),
        opensAt: tier.salesStart?.toISOString() ?? null,
        closesAt: tier.salesEnd?.toISOString() ?? null,
        hidden: !!tier.accessCode,
        members: null,
        approval: tier.approval,
      };
      shown.push(one);
      if (rule)
        ruled.push(
          Promise.all([
            membersWords(db, rule),
            !!viewer && isMember(runtime, viewer.id, rule, who),
          ]).then(([label, you]) => {
            one.members = { label, you };
          }),
        );
    }
    await Promise.all(ruled);
    const prices = shown.map((tier) => tier.price);
    const status = statusOf(event, at);
    const soldOut =
      eventLeft === 0 ||
      (shown.length > 0 && shown.every((tier) => tier.state === "sold_out"));
    // The code typed: an access code, a discount on these tickets, or both.
    const found = typed
      ? await discountFor(db, event, typed, settings, now())
      : null;
    const [anyCode] = hiddenTiers
      ? [true]
      : await db
          .select({ id: discounts.id })
          .from(discounts)
          .where(
            and(eq(discounts.eventId, event.id), eq(discounts.active, true)),
          )
          .limit(1);
    return {
      currency: settings.currency,
      tiers: shown,
      checkout: checkoutOn() ? "on" : "off",
      hiddenTiers,
      takesCodes: !!anyCode,
      soldOut,
      waitlist:
        soldOut &&
        !offered &&
        status !== "ended" &&
        status !== "cancelled" &&
        !!deps.sendEmail &&
        !!deps.emailReady,
      offer: own ? offerView(own, offered) : null,
      from: prices.length ? Math.min(...prices) : null,
      to: prices.length ? Math.max(...prices) : null,
      fee: options.bookingFee,
      groupDiscount: options.groupDiscount,
      questions: options.questions,
      discount: found?.discount ?? null,
      codeIssue:
        typed && !revealed && !found?.discount
          ? (found?.issue ?? "That code isn't valid")
          : null,
      transfers: options.transfers,
      cancellation: options.cancellation,
    };
  }

  /** Places held in open checkouts, for the event's places left. */
  async function heldCount(eventId: string) {
    return (await countsOf(db, eventId)).held;
  }

  /**
   * Pending tickets as the requests they came in, oldest first. One the
   * host approved is being charged until Stripe's webhook pays its order;
   * late once that's taken more than half an hour.
   */
  function requestsOf(
    list: { ticket: TicketRow; order: OrderRow | null }[],
  ): AdminEventTickets["requests"] {
    const at = now().getTime();
    const byRequest = new Map<string, AdminEventTickets["requests"][number]>();
    for (const { ticket, order } of list) {
      const id = ticket.requestId ?? ticket.id;
      const approved = ticket.approvalUntil ? null : ticket.approvedAt;
      const request = byRequest.get(id) ?? {
        id,
        name: order?.name || ticket.name,
        email: order?.email || ticket.buyerEmail,
        tickets: [],
        total: order?.total ?? 0,
        until: (ticket.approvalUntil ?? at0).toISOString(),
        at: ticket.createdAt.toISOString(),
        charging: approved
          ? {
              since: approved.toISOString(),
              late: at - approved.getTime() > chargeLate,
            }
          : null,
      };
      request.tickets.push({ name: ticket.name, tier: ticket.tierName });
      byRequest.set(id, request);
    }
    return [...byRequest.values()];
  }

  async function adminView(
    runner: Executor,
    eventId: string,
  ): Promise<AdminEventTickets> {
    const [event] = await runner
      .select()
      .from(events)
      .where(eq(events.id, eventId));
    if (!event) throw fail(404, "That event isn't here any more");
    const [
      product,
      rows,
      counts,
      settings,
      registered,
      options,
      codeRows,
      spaceRows,
      courseRows,
      waitingRows,
      pendingRows,
      refundable,
    ] = await Promise.all([
      productOf(runner, eventId),
      tiersOf(runner, eventId),
      countsOf(runner, eventId),
      readStoreSettings(db),
      runner
        .select({ n: sql<number>`count(*)::int` })
        .from(registrations)
        .where(
          and(
            eq(registrations.eventId, eventId),
            eq(registrations.status, "going"),
          ),
        )
        .then(([row]) => Number(row?.n ?? 0)),
      settingsOf(runner, eventId),
      runner
        .select()
        .from(discounts)
        .where(eq(discounts.eventId, eventId))
        .orderBy(asc(discounts.createdAt)),
      runner
        .select({ id: spaces.id, name: spaces.name })
        .from(spaces)
        .orderBy(asc(spaces.position), asc(spaces.name)),
      runner
        .select({ id: courses.id, name: courses.title })
        .from(courses)
        .orderBy(asc(courses.title)),
      runner
        .select()
        .from(waitlist)
        .where(
          and(
            eq(waitlist.eventId, eventId),
            inArray(waitlist.status, ["waiting", "offered"]),
          ),
        )
        .orderBy(asc(waitlist.createdAt), asc(waitlist.id)),
      runner
        .select({ ticket: tickets, order: orders })
        .from(tickets)
        .leftJoin(orders, eq(orders.id, tickets.orderId))
        .where(
          and(
            eq(tickets.eventId, eventId),
            eq(tickets.status, "pending"),
            // Waiting for the host, or approved and being charged.
            or(isNotNull(tickets.approvalUntil), isNotNull(tickets.approvedAt)),
          ),
        )
        .orderBy(asc(tickets.createdAt), asc(tickets.code)),
      // Only a cancelled event offers Refund everyone.
      event.cancelledAt
        ? refundableOrders(runner, eventId).then((list) => list.length)
        : 0,
    ]);
    const at = now();
    const eventLeft = await eventLeftOf(runner, event, counts.held);
    const tierName = new Map(rows.map(({ tier }) => [tier.id, tier.name]));
    const codes = await Promise.all(
      codeRows.map(async (row) => ({
        id: row.id,
        code: row.code,
        kind: (row.percentOff !== null ? "percent" : "amount") as
          | "percent"
          | "amount",
        value: row.percentOff ?? row.amountOff ?? 0,
        tiers: row.tierIds.flatMap((id) => {
          const name = tierName.get(id);
          return name ? [name] : [];
        }),
        used: await ticketCodeUses(runner, row.code),
        maxRedemptions: row.maxRedemptions,
        expiresAt: row.expiresAt?.toISOString() ?? null,
        active: row.active,
      })),
    );
    const active = product?.status === "active";
    const list: AdminTicketTier[] = (active ? rows : []).map(
      ({ tier, price }) => {
        const taken = counts.byTier.get(tier.id);
        const remaining = remainingOf(tier, taken, eventLeft);
        return {
          id: tier.id,
          name: tier.name,
          description: tier.description,
          price: price ?? 0,
          capacity: tier.capacity,
          salesStart: tier.salesStart?.toISOString() ?? null,
          salesEnd: tier.salesEnd?.toISOString() ?? null,
          minPerOrder: tier.minPerOrder,
          maxPerOrder: tier.maxPerOrder,
          accessCode: tier.accessCode,
          payWhatYouWant: tier.payWhatYouWant,
          members: readTicketMembers(tier.members),
          approval: tier.approval,
          sold: taken?.sold ?? 0,
          held: taken?.checkout ?? 0,
          waiting: taken?.waiting ?? 0,
          offered: taken?.offered ?? 0,
          state: stateOf(tier, remaining, event, at),
        };
      },
    );
    let sold = 0;
    for (const value of counts.byTier.values()) sold += value.sold;
    return {
      eventId,
      currency: settings.currency,
      capacity: event.capacity,
      registered,
      sold,
      held: counts.kinds.checkout,
      waiting: counts.kinds.waiting,
      offered: counts.kinds.offered,
      tiers: list,
      checkout: checkoutOn() ? "on" : "off",
      productId: product?.id ?? null,
      settings: options,
      codes,
      memberChoices: { spaces: spaceRows, courses: courseRows },
      requests: requestsOf(pendingRows),
      waitlist: waitingRows.map((row) => ({
        id: row.id,
        name: row.name,
        email: row.email,
        status: row.status as "waiting" | "offered",
        offerUntil: row.offerUntil?.toISOString() ?? null,
        at: row.createdAt.toISOString(),
      })),
      refundable: event.cancelledAt ? refundable : 0,
      updatedAt: product?.updatedAt.toISOString() ?? null,
    };
  }

  /**
   * Saves an event's tiers: makes its product the first time, a variant
   * per new tier, and takes off one without tickets. One with tickets
   * stays (close its sales instead). An empty list stops selling.
   */
  async function save(actorId: string, eventId: string, raw: unknown) {
    const input = eventTicketsInputSchema.parse(raw);
    const at = now();
    await db.transaction(async (tx) => {
      const [event] = await tx
        .select()
        .from(events)
        .where(eq(events.id, eventId))
        .for("update");
      if (!event) throw fail(404, "That event isn't here any more");
      if (input.tiers.length && !publicAudiences.includes(event.audience))
        throw fail(
          400,
          "Tickets are sold for events for anyone or unlisted ones. Change who it's for first.",
        );
      const product = await productOf(tx, eventId);
      const base = input.baseUpdatedAt ? Date.parse(input.baseUpdatedAt) : null;
      if ((product?.updatedAt.getTime() ?? null) !== base)
        throw fail(
          409,
          "Someone else changed this event's tickets. Reload to see their changes.",
        );
      const names = input.tiers.map((tier) => tier.name.toLowerCase());
      if (new Set(names).size !== names.length)
        throw fail(400, "Give each ticket its own name");
      // A members' tier for a space or course that's here (part B2b).
      for (const tier of input.tiers) {
        const rule = tier.members;
        if (!rule || "plans" in rule) continue;
        const [found] =
          "space" in rule
            ? await tx
                .select({ id: spaces.id })
                .from(spaces)
                .where(eq(spaces.id, rule.space))
            : await tx
                .select({ id: courses.id })
                .from(courses)
                .where(eq(courses.id, rule.course));
        if (!found)
          throw fail(
            400,
            `${tier.name} is for the members of a ${"space" in rule ? "space" : "course"} that isn't here any more. Choose another.`,
          );
      }
      const current = await tiersOf(tx, eventId);
      const known = new Set(current.map((row) => row.tier.id));
      const kept = new Set(
        input.tiers.flatMap((tier) =>
          tier.id && known.has(tier.id) ? [tier.id] : [],
        ),
      );
      const gone = current.filter((row) => !kept.has(row.tier.id));
      if (gone.length) {
        const sold = await tx
          .select({ tierId: tickets.tierId })
          .from(tickets)
          .where(
            and(
              inArray(
                tickets.tierId,
                gone.map((row) => row.tier.id),
              ),
              ne(tickets.status, "void"),
            ),
          )
          .limit(1);
        const named = gone.find((row) => row.tier.id === sold[0]?.tierId);
        if (named)
          throw fail(
            409,
            `${named.tier.name} has tickets, so it stays: end its sales instead of removing it`,
          );
        await tx.delete(variants).where(
          inArray(
            variants.id,
            gone.map((row) => row.tier.id),
          ),
        );
      }
      let productId = product?.id ?? null;
      const options = [
        { name: "Ticket", values: input.tiers.map((tier) => tier.name) },
      ];
      if (!productId && input.tiers.length) {
        productId = crypto.randomUUID();
        await tx.insert(products).values({
          id: productId,
          slug: `event-tickets-${eventId}`,
          title: event.title,
          description: event.summary,
          kind: "ticket",
          eventId,
          status: "active",
          options,
          createdBy: actorId,
          updatedBy: actorId,
          createdAt: at,
          updatedAt: at,
          publishedAt: at,
        });
      } else if (productId)
        await tx
          .update(products)
          .set({
            title: event.title,
            options: input.tiers.length ? options : [],
            status: input.tiers.length ? "active" : "archived",
            updatedBy: actorId,
            updatedAt: at,
            ...(input.tiers.length && !product?.publishedAt
              ? { publishedAt: at }
              : {}),
          })
          .where(eq(products.id, productId));
      if (input.settings) {
        const next = input.settings;
        const values = {
          groupMin: next.groupDiscount?.minTickets ?? null,
          groupPercent: next.groupDiscount?.percentOff ?? null,
          feeFixed: next.bookingFee?.fixed ?? 0,
          feeBps: next.bookingFee
            ? Math.round(next.bookingFee.percent * 100)
            : 0,
          transfers: next.transfers,
          cancelHours: next.cancellation?.hoursBefore ?? null,
          questions: next.questions,
          updatedAt: at,
        };
        await tx
          .insert(ticketSettings)
          .values({ eventId, ...values })
          .onConflictDoUpdate({ target: ticketSettings.eventId, set: values });
      }
      if (!productId) return;
      for (const [position, tier] of input.tiers.entries()) {
        const fields = {
          name: tier.name,
          description: tier.description,
          capacity: tier.capacity,
          salesStart: tier.salesStart ? new Date(tier.salesStart) : null,
          salesEnd: tier.salesEnd ? new Date(tier.salesEnd) : null,
          minPerOrder: tier.minPerOrder,
          maxPerOrder: tier.maxPerOrder,
          accessCode: tier.accessCode,
          payWhatYouWant: tier.payWhatYouWant,
          members: tier.members,
          approval: tier.approval,
          position,
          updatedAt: at,
        };
        if (tier.id && kept.has(tier.id)) {
          await tx
            .update(variants)
            .set({
              options: [tier.name],
              price: tier.price,
              position,
              available: true,
              updatedAt: at,
            })
            .where(eq(variants.id, tier.id));
          await tx.update(tiers).set(fields).where(eq(tiers.id, tier.id));
        } else {
          const id = crypto.randomUUID();
          await tx.insert(variants).values({
            id,
            productId,
            position,
            options: [tier.name],
            price: tier.price,
            createdAt: at,
            updatedAt: at,
          });
          await tx
            .insert(tiers)
            .values({ id, eventId, ...fields, createdAt: at });
        }
      }
    });
    return adminView(db, eventId);
  }

  return {
    forEvent,
    heldCount,
    adminView: (eventId: string) => adminView(db, eventId),
    save,
  };
}

export type TicketTiers = ReturnType<typeof createTicketTiers>;
