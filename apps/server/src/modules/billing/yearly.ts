/**
 * Monthly or yearly (PRD 125): what a monthly subscription's yearly price
 * costs, and the yearly offer made before one of its renewals. The switch
 * itself is service.ts's switchToYearly, through Stripe; the webhook writes
 * what Stripe confirms.
 */
import { randomUUID } from "node:crypto";
import {
  type BillingSummary,
  formatPrice,
  isPaymentFailing,
  isPerSeat,
  labelAmount,
  paidPlanIdSchema,
  paidPlanIds,
  periodCost,
  planCurrency,
  plans,
  sampleDataPrefix,
  yearlyOfferDays,
  yearlyOfferGapDays,
  yearlySaving,
} from "@repo/contracts";
import {
  and,
  type Database,
  desc,
  eq,
  gt,
  inArray,
  isNull,
  lte,
  notInArray,
  notLike,
  or,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { Logger } from "../../lib/logger.js";
import type { SendEmail } from "../auth/email.js";
import {
  billedInterval,
  checkoutPrice,
  type PlanPrices,
  priceRole,
} from "./config.js";
import { organizationOwners, type SubscriptionRow } from "./queries.js";
import { type BillingGateway, billsEvery, type PlanPrice } from "./stripe.js";

type Options = {
  enabled: boolean;
  gateway: BillingGateway | null;
  morSwitchSupported?: boolean;
  prices: PlanPrices;
  logger: Pick<Logger, "warn">;
  sendEmail: SendEmail | null;
  billingUrl: (organizationId: string) => string;
  now?: () => Date;
};
type Yearly = NonNullable<BillingSummary["yearly"]>;

const day = 24 * 60 * 60 * 1000;
// How long Switch to yearly waits after Stripe couldn't give the prices,
// so Billing doesn't wait on a slow Stripe every time it's opened.
const pricesBackoff = 60_000;
const offers = schema.billingYearlyOffers;
const date = (value: Date) =>
  new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(value);

/**
 * A subscription that can move to its plan's yearly price: monthly, active
 * or trialing, not set to end, no payment failing, on a plan sold yearly.
 * On a per-seat plan it has to pay the per-seat price: an older flat price
 * kept for its subscribers (a flat Team price, say) counts no seats, and
 * moving it to the per-seat yearly price would bill every member at once.
 * Its plan and both price ids, or null.
 */
export function switchable(prices: PlanPrices, row: SubscriptionRow | null) {
  if (!row || !["active", "trialing"].includes(row.status)) return null;
  const plan = paidPlanIdSchema.safeParse(row.plan).data;
  const yearlyPriceId = plan ? checkoutPrice(prices, plan, "year") : null;
  if (!plan || !yearlyPriceId || !row.stripePriceId) return null;
  if (isPerSeat(plan) && priceRole(prices, row.stripePriceId) !== "seat")
    return null;
  if (billedInterval(prices, row) !== "month") return null;
  if (row.cancelAtPeriodEnd || row.cancelAt || isPaymentFailing(row))
    return null;
  return { plan, monthlyPriceId: row.stripePriceId, yearlyPriceId };
}

// "£15 a month", "£48 a month for 6 seats".
const cost = (
  amount: number,
  quantity: number,
  currency: string,
  per: "month" | "year",
) => periodCost(formatPrice(amount * quantity, currency), quantity, per);

export function createYearly(db: Database, options: Options) {
  const { prices, logger } = options;
  const now = options.now ?? (() => new Date());
  let pricesFailedAt = 0;

  // Both prices from Stripe (or from plan labels when running on an MoR that
  // supports switching intervals), when they're a month and a year in one
  // currency; null otherwise, or when Stripe can't say right now.
  async function pricesOf(
    plan: keyof typeof plans,
    monthlyPriceId: string,
    yearlyPriceId: string,
  ) {
    const lookup = options.gateway?.planPrice?.bind(options.gateway);
    if (!lookup) {
      if (!options.morSwitchSupported) return null;
      const spec = plans[plan];
      const monthlyAmount = labelAmount(spec.price);
      const yearlyAmount = spec.yearlyPrice
        ? labelAmount(spec.yearlyPrice)
        : null;
      if (!monthlyAmount || !yearlyAmount) return null;
      const currency = planCurrency.toLowerCase();
      return {
        monthly: {
          unitAmount: monthlyAmount,
          currency,
          interval: "month" as const,
          count: 1,
        },
        yearly: {
          unitAmount: yearlyAmount,
          currency,
          interval: "year" as const,
          count: 1,
        },
      };
    }
    if (Date.now() - pricesFailedAt < pricesBackoff) return null;
    let monthly: PlanPrice;
    let yearly: PlanPrice;
    try {
      [monthly, yearly] = await Promise.all([
        lookup(monthlyPriceId),
        lookup(yearlyPriceId),
      ]);
    } catch (error) {
      pricesFailedAt = Date.now();
      logger.warn(
        { errorName: error instanceof Error ? error.name : "Error" },
        "Stripe didn't give the plan's prices; Switch to yearly waits for them",
      );
      return null;
    }
    if (
      !billsEvery(monthly, "month") ||
      !billsEvery(yearly, "year") ||
      monthly.currency !== yearly.currency
    )
      return null;
    return { monthly, yearly };
  }

  return {
    /**
     * What Billing shows a monthly subscriber's owners (PRD 125): both
     * prices, the seats, the saving and the standing offer; null when the
     * subscription can't switch.
     */
    async standing(current: SubscriptionRow | null): Promise<Yearly | null> {
      const can = switchable(prices, current);
      if (!can || !current) return null;
      const [found, [offer]] = await Promise.all([
        pricesOf(can.plan, can.monthlyPriceId, can.yearlyPriceId),
        db
          .select({ id: offers.id, renewsAt: offers.renewsAt })
          .from(offers)
          .where(
            and(
              eq(offers.subscriptionId, current.id),
              gt(offers.renewsAt, now()),
              isNull(offers.dismissedAt),
            ),
          )
          .orderBy(desc(offers.renewsAt))
          .limit(1),
      ]);
      if (!found) return null;
      return {
        monthlyAmount: found.monthly.unitAmount,
        yearlyAmount: found.yearly.unitAmount,
        currency: found.monthly.currency,
        quantity: current.quantity ?? 1,
        saving: yearlySaving(found.monthly.unitAmount, found.yearly.unitAmount),
        offer: offer
          ? { id: offer.id, renewsAt: offer.renewsAt.toISOString() }
          : null,
      };
    },

    /** "Not now" on the offer: Billing stops showing it. Once is kept. */
    async dismiss(organizationId: string, offerId: string, userId: string) {
      const ours = and(
        eq(offers.id, offerId),
        eq(offers.organizationId, organizationId),
      );
      const [row] = await db
        .update(offers)
        .set({ dismissedAt: now(), dismissedBy: userId })
        .where(and(ours, isNull(offers.dismissedAt)))
        .returning({ id: offers.id });
      if (row) return;
      const [found] = await db
        .select({ id: offers.id })
        .from(offers)
        .where(ours)
        .limit(1);
      if (!found)
        throw new HTTPException(404, { message: "That offer isn't there" });
    },

    /**
     * Makes the yearly offer to active monthly subscriptions renewing within
     * yearlyOfferDays, on plans sold yearly, that had none in the last
     * yearlyOfferGapDays: at most once a term. Each offer is made once
     * across instances (one row per renewal), and emailed to the
     * organisation's owners once when email is set up; a failed email
     * isn't tried again, and Billing still shows the offer.
     */
    async sweep() {
      if (!options.enabled) return 0;
      const yearlyPlans = paidPlanIds.filter((plan) =>
        checkoutPrice(prices, plan, "year"),
      );
      if (yearlyPlans.length === 0) return 0;
      const perSeat = yearlyPlans.filter(isPerSeat);
      const seatPrices = perSeat.flatMap((plan) => prices[plan].month[0] ?? []);
      const at = now();
      const subs = schema.subscriptions;
      const rows = await db
        .select()
        .from(subs)
        .where(
          and(
            eq(subs.status, "active"),
            inArray(subs.plan, yearlyPlans),
            gt(subs.currentPeriodEnd, at),
            lte(
              subs.currentPeriodEnd,
              new Date(at.getTime() + yearlyOfferDays * day),
            ),
            eq(subs.cancelAtPeriodEnd, false),
            isNull(subs.cancelAt),
            // What switchable refuses, so skipped rows don't fill the batch
            // every hour: yearly prices, failing payments, a per-seat plan's
            // older flat prices and the demo's sample subscriptions, which
            // aren't Stripe's.
            or(isNull(subs.priceInterval), eq(subs.priceInterval, "month")),
            isNull(subs.paymentFailedAt),
            // A per-seat plan's older flat prices.
            or(
              notInArray(subs.plan, perSeat),
              inArray(subs.stripePriceId, seatPrices),
            ),
            or(
              isNull(subs.stripeCustomerId),
              notLike(subs.stripeCustomerId, `${sampleDataPrefix}%`),
            ),
            sql`not exists (select 1 from ${offers} where ${offers.subscriptionId} = ${subs.id} and ${offers.madeAt} > ${new Date(at.getTime() - yearlyOfferGapDays * day)})`,
          ),
        )
        .orderBy(subs.currentPeriodEnd)
        .limit(100);
      let made = 0;
      for (const row of rows) {
        const can = switchable(prices, row);
        if (!can || !row.currentPeriodEnd) continue;
        const [offer] = await db
          .insert(offers)
          .values({
            id: randomUUID(),
            subscriptionId: row.id,
            organizationId: row.organizationId,
            renewsAt: row.currentPeriodEnd,
            madeAt: at,
          })
          .onConflictDoNothing()
          .returning();
        if (!offer) continue;
        made += 1;
        await emailOffer(offer, row, can);
      }
      return made;
    },
  };

  async function emailOffer(
    offer: typeof offers.$inferSelect,
    row: SubscriptionRow,
    can: NonNullable<ReturnType<typeof switchable>>,
  ) {
    const send = options.sendEmail;
    if (!send) return;
    const found = await pricesOf(
      can.plan,
      can.monthlyPriceId,
      can.yearlyPriceId,
    );
    if (!found) return;
    const [[organization], owners] = await Promise.all([
      db
        .select({ name: schema.organization.name })
        .from(schema.organization)
        .where(eq(schema.organization.id, row.organizationId))
        .limit(1),
      organizationOwners(db, row.organizationId),
    ]);
    const name = plans[can.plan].name;
    const quantity = row.quantity ?? 1;
    const { monthly, yearly } = found;
    const saving = yearlySaving(monthly.unitAmount, yearly.unitAmount);
    const renews = date(offer.renewsAt);
    const subject = saving
      ? `Pay yearly for ${name} and save ${saving}%`
      : `${name} can be paid yearly`;
    const body = [
      `${organization?.name ?? "Your workspace"}'s ${name} renews on ${renews} at ${cost(monthly.unitAmount, quantity, monthly.currency, "month")}.`,
      `Paid yearly, it's ${cost(yearly.unitAmount, quantity, yearly.currency, "year")}${saving ? `, ${saving}% less than twelve monthly payments` : ""}.`,
      `Switch to yearly in Billing before then: the year starts when you switch, and the unused part of this month comes off its first payment.`,
    ].join("\n\n");
    let sent = false;
    for (const owner of owners) {
      try {
        await send(
          {
            kind: "notice",
            email: owner.email,
            name: owner.name,
            subject,
            body,
            url: options.billingUrl(row.organizationId),
          },
          { idempotencyKey: `yearly-offer-${offer.id}-${owner.id}` },
        );
        sent = true;
      } catch (error) {
        logger.warn(
          {
            offerId: offer.id,
            errorName: error instanceof Error ? error.name : "Error",
          },
          "A yearly offer's email failed; Billing still shows the offer",
        );
      }
    }
    if (sent)
      await db
        .update(offers)
        .set({ emailedAt: now() })
        .where(eq(offers.id, offer.id));
  }
}
