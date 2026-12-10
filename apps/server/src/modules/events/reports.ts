/*
 * Event reports (PRD 147, part C3): an event's Report tab and its CSV, and
 * Admin → Analytics → Events across events. Counts and money only, read
 * from the tickets and the store orders they came in: no buyer's name or
 * address is in either, so the demo viewer reads what an admin does.
 *
 * A ticket is sold while it's valid; a refunded or cancelled one is void
 * and drops out. An order's revenue is its total less what's been refunded
 * (as the store's own takings count it), shared over its valid tickets by
 * what each cost, so tiers, days and sources add up to the total. A sale's
 * source is its visit's UTM source, else its referring site, else the
 * visitor's first visit's, else "Direct"; door sales are "At the door".
 */
import {
  type AnalyticsWindow,
  decimalAmount,
  directSource,
  doorSource,
  type EventReport,
  type EventsReport,
  groupDiscountLabel,
  referrerHostOf,
} from "@repo/contracts";
import {
  and,
  asc,
  type Database,
  eq,
  gte,
  inArray,
  lte,
  or,
  schema,
  sql,
} from "@repo/db";
import { csvLines } from "../../lib/csv.js";
import { windowDays } from "../analytics/metrics.js";
import { readStoreSettings } from "../store/service.js";

const {
  communityEvents: events,
  eventTickets: tickets,
  eventTicketTiers: tiers,
  storeOrders: orders,
  firstTouches,
} = schema;

/** Paid, whatever has gone back since. */
const paidStatuses = new Set(["paid", "partially_refunded", "refunded"]);
const dayMs = 86_400_000;

type Visit = { referrer: string | null; utm: Record<string, string> };
type Sold = {
  id: string;
  eventId: string;
  tierId: string | null;
  tierName: string;
  orderId: string | null;
  price: number;
  fee: number;
  discountCode: string | null;
  checkedInAt: Date | null;
  soldAt: Date;
  visit: Visit | null;
  visitorId: string | null;
};
type Order = {
  id: string;
  status: string;
  total: number;
  amountRefunded: number;
  discount: number;
  promotionCodes: string[];
  doorPayment: string | null;
  visit: Visit | null;
};
type Touch = { referrer: string | null; utm: Record<string, string> };
type Row = { tickets: number; orders: Set<string>; revenue: number };
type Via = EventReport["sources"][number]["via"];

const soldColumns = {
  id: tickets.id,
  eventId: tickets.eventId,
  tierId: tickets.tierId,
  tierName: tickets.tierName,
  orderId: tickets.orderId,
  price: tickets.price,
  fee: tickets.fee,
  discountCode: tickets.discountCode,
  checkedInAt: tickets.checkedInAt,
  soldAt:
    sql<Date>`coalesce(${tickets.issuedAt}, ${tickets.createdAt})`.mapWith(
      (value: string | Date) => new Date(value),
    ),
  visit: tickets.visit,
  visitorId: tickets.visitorId,
};
/** When a ticket was sold: when it became valid, or made for older rows. */
const soldAt = sql`coalesce(${tickets.issuedAt}, ${tickets.createdAt})`;

const row = (): Row => ({ tickets: 0, orders: new Set(), revenue: 0 });
const shown = (each: Row) => ({
  tickets: each.tickets,
  orders: each.orders.size,
  revenue: each.revenue,
});
const byRevenue = <T extends { tickets: number; revenue: number }>(
  a: T,
  b: T,
) => b.revenue - a.revenue || b.tickets - a.tickets;
const hostOf = (referrer: string | null | undefined) =>
  referrerHostOf(referrer)?.replace(/^www\./, "") || null;

/** A day as `2026-12-10` in a time zone, UTC if it isn't one. */
function dayIn(timeZone: string) {
  let format: Intl.DateTimeFormat;
  try {
    format = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
  } catch {
    return (at: Date) => at.toISOString().slice(0, 10);
  }
  return (at: Date) => format.format(at);
}

/** Every day from the first to the last, a year at most. */
function daysBetween(first: string, last: string) {
  const end = Date.parse(`${last}T00:00:00Z`);
  const start = Math.max(Date.parse(`${first}T00:00:00Z`), end - 365 * dayMs);
  const out: string[] = [];
  for (let at = start; at <= end; at += dayMs)
    out.push(new Date(at).toISOString().slice(0, 10));
  return out;
}

/** Where a sale came from, and how that's known. */
function sourceOf(
  ticket: Sold,
  order: Order | undefined,
  touch: Touch | undefined,
): { source: string; via: Via; campaign: string | null } {
  if (order?.doorPayment)
    return { source: doorSource, via: "door", campaign: null };
  const visit = ticket.visit ?? order?.visit ?? null;
  const campaign =
    visit?.utm.utm_campaign?.trim() || touch?.utm.utm_campaign?.trim() || null;
  const tagged = visit?.utm.utm_source?.trim().toLowerCase();
  if (tagged) return { source: tagged, via: "utm", campaign };
  const referred = hostOf(visit?.referrer);
  if (referred) return { source: referred, via: "referrer", campaign };
  const first =
    touch?.utm.utm_source?.trim().toLowerCase() || hostOf(touch?.referrer);
  if (first) return { source: first, via: "first_visit", campaign };
  return { source: directSource, via: "direct", campaign };
}

/**
 * Each valid ticket's share of its order's revenue: the order's total less
 * refunds, split by what each ticket cost (evenly if they cost nothing),
 * the pennies left over going to the last. Free tickets take nothing.
 */
function revenueOf(sold: Sold[], orderOf: Map<string, Order>) {
  const share = new Map<string, number>();
  const byOrder = new Map<string, Sold[]>();
  for (const ticket of sold) {
    if (!ticket.orderId) continue;
    const list = byOrder.get(ticket.orderId) ?? [];
    list.push(ticket);
    byOrder.set(ticket.orderId, list);
  }
  for (const [orderId, list] of byOrder) {
    const order = orderOf.get(orderId);
    if (!order || !paidStatuses.has(order.status)) continue;
    const net = Math.max(0, order.total - order.amountRefunded);
    const weights = list.map((ticket) =>
      Math.max(0, ticket.price + ticket.fee),
    );
    const whole = weights.reduce((sum, each) => sum + each, 0);
    let given = 0;
    list.forEach((ticket, index) => {
      const amount =
        index === list.length - 1
          ? net - given
          : Math.floor(
              whole ? (net * (weights[index] ?? 0)) / whole : net / list.length,
            );
      given += amount;
      share.set(ticket.id, amount);
    });
  }
  return share;
}

/** The sections both reports share, from the valid tickets sold. */
function tally(
  sold: Sold[],
  orderOf: Map<string, Order>,
  touchOf: Map<string, Touch>,
  dayOf: (at: Date) => string,
) {
  const share = revenueOf(sold, orderOf);
  const totals = row();
  const door = row();
  let free = 0;
  const days = new Map<string, Row>();
  const sources = new Map<string, Row & { source: string; via: Via }>();
  const campaigns = new Map<string, Row>();
  const codes = new Map<string, Row & { off: number }>();
  const group = { ...row(), off: 0 };
  const seen = new Set<string>();
  for (const ticket of sold) {
    const order = ticket.orderId ? orderOf.get(ticket.orderId) : undefined;
    const paid = order && paidStatuses.has(order.status) ? order : undefined;
    const revenue = share.get(ticket.id) ?? 0;
    const add = (into: Row) => {
      into.tickets += 1;
      into.revenue += revenue;
      if (paid) into.orders.add(paid.id);
    };
    add(totals);
    if (!paid) free += 1;
    if (paid?.doorPayment) add(door);
    const day = dayOf(ticket.soldAt);
    const today = days.get(day) ?? row();
    add(today);
    days.set(day, today);
    const from = sourceOf(
      ticket,
      order,
      ticket.visitorId ? touchOf.get(ticket.visitorId) : undefined,
    );
    const key = `${from.via}:${from.source}`;
    const source = sources.get(key) ?? {
      ...row(),
      source: from.source,
      via: from.via,
    };
    add(source);
    sources.set(key, source);
    if (from.campaign) {
      const campaign = campaigns.get(from.campaign) ?? row();
      add(campaign);
      campaigns.set(from.campaign, campaign);
    }
    if (ticket.discountCode) {
      const code = codes.get(ticket.discountCode) ?? { ...row(), off: 0 };
      add(code);
      codes.set(ticket.discountCode, code);
    }
    // What a discount took off is the order's, counted once.
    if (paid && !seen.has(paid.id)) {
      seen.add(paid.id);
      const used = paid.promotionCodes[0];
      if (paid.discount > 0 && used) {
        const code = codes.get(used) ?? { ...row(), off: 0 };
        code.off += paid.discount;
        codes.set(used, code);
      } else if (paid.discount > 0 && !paid.doorPayment) {
        group.off += paid.discount;
        group.orders.add(paid.id);
      }
    }
    if (paid && !ticket.discountCode && group.orders.has(paid.id))
      group.tickets += 1;
  }
  const refunded = [...orderOf.values()]
    .filter((order) => paidStatuses.has(order.status))
    .reduce((sum, order) => sum + order.amountRefunded, 0);
  return {
    share,
    totals: { ...shown(totals), free, refunded, door: shown(door) },
    days,
    discounts: [
      ...[...codes].map(([code, each]) => ({
        code,
        group: false,
        tickets: each.tickets,
        orders: each.orders.size,
        off: each.off,
      })),
      ...(group.orders.size
        ? [
            {
              code: groupDiscountLabel,
              group: true,
              tickets: group.tickets,
              orders: group.orders.size,
              off: group.off,
            },
          ]
        : []),
    ].sort((a, b) => b.tickets - a.tickets || b.off - a.off),
    sources: [...sources.values()]
      .map((each) => ({ source: each.source, via: each.via, ...shown(each) }))
      .sort(byRevenue),
    campaigns: [...campaigns]
      .map(([campaign, each]) => ({ campaign, ...shown(each) }))
      .sort(byRevenue),
  };
}

function checkIn(valid: number, checkedIn: number, ended: boolean) {
  return {
    valid,
    checkedIn,
    rate: valid ? checkedIn / valid : null,
    noShows: ended ? Math.max(0, valid - checkedIn) : null,
  };
}

export function createEventReports(db: Database) {
  /** The orders behind these tickets, and the first visits of their buyers. */
  async function context(sold: Sold[], orderIds: string[]) {
    const ids = [
      ...new Set([
        ...orderIds,
        ...sold.flatMap((ticket) => (ticket.orderId ? [ticket.orderId] : [])),
      ]),
    ];
    const orderRows = ids.length
      ? await db
          .select({
            id: orders.id,
            status: orders.status,
            total: orders.total,
            amountRefunded: orders.amountRefunded,
            discount: orders.discount,
            promotionCodes: orders.promotionCodes,
            doorPayment: orders.doorPayment,
            attribution: orders.attribution,
          })
          .from(orders)
          .where(inArray(orders.id, ids))
      : [];
    const orderOf = new Map<string, Order>(
      orderRows.map((each) => [
        each.id,
        {
          id: each.id,
          status: each.status,
          total: each.total,
          amountRefunded: each.amountRefunded,
          discount: each.discount,
          promotionCodes: (each.promotionCodes as string[] | null) ?? [],
          doorPayment: each.doorPayment,
          visit: each.attribution?.visit ?? null,
        },
      ]),
    );
    // A first visit is asked for only when the sale's own visit says nothing.
    const visitors = [
      ...new Set(
        sold.flatMap((ticket) => {
          const visit =
            ticket.visit ??
            (ticket.orderId ? orderOf.get(ticket.orderId)?.visit : null);
          return ticket.visitorId && !visit?.utm.utm_source && !visit?.referrer
            ? [ticket.visitorId]
            : [];
        }),
      ),
    ];
    const touchRows = visitors.length
      ? await db
          .select({
            visitorId: firstTouches.visitorId,
            referrer: firstTouches.referrer,
            utm: firstTouches.utm,
          })
          .from(firstTouches)
          .where(inArray(firstTouches.visitorId, visitors))
      : [];
    const touchOf = new Map<string, Touch>(
      touchRows.map((each) => [
        each.visitorId,
        { referrer: each.referrer, utm: each.utm },
      ]),
    );
    return { orderOf, touchOf };
  }

  async function currency() {
    return (await readStoreSettings(db)).currency;
  }

  /** One event's report, or null when there's no such event. */
  async function report(
    eventId: string,
    now = new Date(),
  ): Promise<EventReport | null> {
    const [event] = await db
      .select({
        id: events.id,
        title: events.title,
        startsAt: events.startsAt,
        endsAt: events.endsAt,
        timeZone: events.timeZone,
      })
      .from(events)
      .where(eq(events.id, eventId));
    if (!event) return null;
    const [sold, tierRows, paidOrders, money] = await Promise.all([
      db
        .select(soldColumns)
        .from(tickets)
        .where(and(eq(tickets.eventId, eventId), eq(tickets.status, "valid")))
        .orderBy(asc(soldAt)),
      db
        .select({ id: tiers.id, name: tiers.name })
        .from(tiers)
        .where(eq(tiers.eventId, eventId))
        .orderBy(asc(tiers.position), asc(tiers.createdAt)),
      // Refunded orders hold only void tickets, but their refunds count.
      db
        .selectDistinct({ id: tickets.orderId })
        .from(tickets)
        .where(
          and(
            eq(tickets.eventId, eventId),
            sql`${tickets.orderId} is not null`,
          ),
        ),
      currency(),
    ]);
    const { orderOf, touchOf } = await context(
      sold,
      paidOrders.flatMap((each) => (each.id ? [each.id] : [])),
    );
    const dayOf = dayIn(event.timeZone);
    const sections = tally(sold, orderOf, touchOf, dayOf);
    const { share } = sections;
    // Tiers in their order, then any since deleted (kept by name).
    const tierOf = new Map<string, Row & { name: string; checkedIn: number }>(
      tierRows.map((tier) => [
        tier.id,
        { ...row(), name: tier.name, checkedIn: 0 },
      ]),
    );
    for (const ticket of sold) {
      const key =
        ticket.tierId && tierOf.has(ticket.tierId)
          ? ticket.tierId
          : `name:${ticket.tierName}`;
      const tier = tierOf.get(key) ?? {
        ...row(),
        name: ticket.tierName,
        checkedIn: 0,
      };
      tier.tickets += 1;
      tier.revenue += share.get(ticket.id) ?? 0;
      const order = ticket.orderId ? orderOf.get(ticket.orderId) : undefined;
      if (order && paidStatuses.has(order.status)) tier.orders.add(order.id);
      if (ticket.checkedInAt) tier.checkedIn += 1;
      tierOf.set(key, tier);
    }
    const dayKeys = [...sections.days.keys()].sort();
    const first = dayKeys[0];
    const last = dayKeys.at(-1);
    const ended = event.endsAt.getTime() <= now.getTime();
    return {
      event: {
        id: event.id,
        title: event.title,
        startsAt: event.startsAt.toISOString(),
        endsAt: event.endsAt.toISOString(),
        timeZone: event.timeZone,
        ended,
      },
      currency: money,
      totals: sections.totals,
      tiers: [...tierOf].map(([id, tier]) => ({
        id: id.startsWith("name:") ? tier.name : id,
        name: tier.name,
        checkedIn: tier.checkedIn,
        ...shown(tier),
      })),
      days:
        first && last
          ? daysBetween(first, last).map((day) => {
              const each = sections.days.get(day);
              return {
                day,
                tickets: each?.tickets ?? 0,
                revenue: each?.revenue ?? 0,
              };
            })
          : [],
      discounts: sections.discounts,
      sources: sections.sources,
      campaigns: sections.campaigns,
      checkIn: checkIn(
        sold.length,
        sold.filter((ticket) => ticket.checkedInAt).length,
        ended,
      ),
    };
  }

  /**
   * Across events over the last `days` UTC days: what sold in the window,
   * the check-in of the events that ended in it, and a row for each event
   * that sold in it or took place in it.
   */
  async function across(
    days: AnalyticsWindow,
    now = new Date(),
  ): Promise<EventsReport> {
    const keys = windowDays(days, now);
    const since = new Date(`${keys[0]}T00:00:00Z`);
    const [sold, refundedOrders, money] = await Promise.all([
      db
        .select(soldColumns)
        .from(tickets)
        .where(and(eq(tickets.status, "valid"), gte(soldAt, since)))
        .orderBy(asc(soldAt)),
      // Ticket orders paid in the window, for what's gone back from them.
      db
        .selectDistinct({ id: orders.id })
        .from(orders)
        .innerJoin(tickets, eq(tickets.orderId, orders.id))
        .where(gte(orders.paidAt, since)),
      currency(),
    ]);
    const { orderOf, touchOf } = await context(
      sold,
      refundedOrders.map((each) => each.id),
    );
    const sections = tally(sold, orderOf, touchOf, (at) =>
      at.toISOString().slice(0, 10),
    );
    // The events: those that sold in the window or took place in it.
    const soldIn = new Map<string, Row>();
    const { share } = sections;
    for (const ticket of sold) {
      const each = soldIn.get(ticket.eventId) ?? row();
      each.tickets += 1;
      each.revenue += share.get(ticket.id) ?? 0;
      const order = ticket.orderId ? orderOf.get(ticket.orderId) : undefined;
      if (order && paidStatuses.has(order.status)) each.orders.add(order.id);
      soldIn.set(ticket.eventId, each);
    }
    const eventRows = await db
      .select({
        id: events.id,
        title: events.title,
        startsAt: events.startsAt,
        endsAt: events.endsAt,
      })
      .from(events)
      .where(
        or(
          soldIn.size ? inArray(events.id, [...soldIn.keys()]) : sql`false`,
          and(lte(events.startsAt, now), gte(events.endsAt, since)),
        ),
      )
      .orderBy(asc(events.startsAt));
    const counts = eventRows.length
      ? await db
          .select({
            eventId: tickets.eventId,
            valid: sql<number>`count(*)::int`,
            checkedIn: sql<number>`count(${tickets.checkedInAt})::int`,
          })
          .from(tickets)
          .where(
            and(
              eq(tickets.status, "valid"),
              inArray(
                tickets.eventId,
                eventRows.map((each) => each.id),
              ),
            ),
          )
          .groupBy(tickets.eventId)
      : [];
    const countOf = new Map(counts.map((each) => [each.eventId, each]));
    // An event without tickets (a free one people just answered) isn't here.
    const listed = eventRows.filter((each) => countOf.has(each.id));
    const endedIn = listed.filter(
      (each) =>
        each.endsAt.getTime() <= now.getTime() &&
        each.endsAt.getTime() >= since.getTime(),
    );
    return {
      window: days,
      currency: money,
      totals: sections.totals,
      days: keys.map((day) => {
        const each = sections.days.get(day);
        return {
          day,
          tickets: each?.tickets ?? 0,
          revenue: each?.revenue ?? 0,
        };
      }),
      discounts: sections.discounts,
      sources: sections.sources,
      campaigns: sections.campaigns,
      checkIn: checkIn(
        endedIn.reduce(
          (sum, each) => sum + (countOf.get(each.id)?.valid ?? 0),
          0,
        ),
        endedIn.reduce(
          (sum, each) => sum + (countOf.get(each.id)?.checkedIn ?? 0),
          0,
        ),
        true,
      ),
      events: listed
        .map((each) => {
          const sales = soldIn.get(each.id) ?? row();
          const count = countOf.get(each.id);
          const ended = each.endsAt.getTime() <= now.getTime();
          return {
            id: each.id,
            title: each.title,
            startsAt: each.startsAt.toISOString(),
            ended,
            ...shown(sales),
            checkIn: checkIn(count?.valid ?? 0, count?.checkedIn ?? 0, ended),
          };
        })
        .reverse(),
    };
  }

  return { report, across };
}

export type EventReports = ReturnType<typeof createEventReports>;

/** An event's report as CSV: a section per block, amounts as decimals. */
export function eventReportCsv(report: EventReport) {
  const amount = (value: number) => decimalAmount(value, report.currency);
  const rate = report.checkIn.rate;
  return csvLines([
    [
      "Section",
      "Item",
      "Tickets",
      "Orders",
      `Revenue (${report.currency.toUpperCase()})`,
      "Money off",
      "Checked in",
    ],
    [
      "Total",
      "Tickets sold",
      report.totals.tickets,
      report.totals.orders,
      amount(report.totals.revenue),
      null,
      report.checkIn.checkedIn,
    ],
    ["Total", "Free tickets", report.totals.free, null, null, null, null],
    [
      "Total",
      "Refunded",
      null,
      null,
      amount(report.totals.refunded),
      null,
      null,
    ],
    [
      "Total",
      "At the door",
      report.totals.door.tickets,
      report.totals.door.orders,
      amount(report.totals.door.revenue),
      null,
      null,
    ],
    ...report.tiers.map((tier) => [
      "Tier",
      tier.name,
      tier.tickets,
      tier.orders,
      amount(tier.revenue),
      null,
      tier.checkedIn,
    ]),
    ...report.days.map((day) => [
      "Day",
      day.day,
      day.tickets,
      null,
      amount(day.revenue),
      null,
      null,
    ]),
    ...report.discounts.map((discount) => [
      "Discount",
      discount.code,
      discount.tickets,
      discount.orders,
      null,
      amount(discount.off),
      null,
    ]),
    ...report.sources.map((source) => [
      "Source",
      source.source,
      source.tickets,
      source.orders,
      amount(source.revenue),
      null,
      null,
    ]),
    ...report.campaigns.map((campaign) => [
      "Campaign",
      campaign.campaign,
      campaign.tickets,
      campaign.orders,
      amount(campaign.revenue),
      null,
      null,
    ]),
    ["Check-in", "Valid tickets", report.checkIn.valid, null, null, null, null],
    [
      "Check-in",
      "Checked in",
      null,
      null,
      null,
      null,
      report.checkIn.checkedIn,
    ],
    [
      "Check-in",
      "Rate",
      null,
      null,
      null,
      null,
      rate === null ? null : `${Math.round(rate * 1000) / 10}%`,
    ],
    ["Check-in", "No-shows", report.checkIn.noShows, null, null, null, null],
  ]);
}
