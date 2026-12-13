/*
 * Admin → Analytics → Revenue (PRD 127): monthly recurring revenue from
 * the subscriptions Stripe's webhook wrote, its movements by month and by
 * plan, what else was paid (plan invoices, the store, courses, gifts and
 * what the newsletter is credited with) less refunds, and why subscribers
 * cancelled. Read-only: nothing here writes payment state. Money is in the
 * smallest unit of the report's currency.
 */
import { z } from "zod";

/** How many months the view covers, the current one included. */
export const revenueWindows = [6, 12, 24] as const;
export type RevenueWindow = (typeof revenueWindows)[number];
export const revenueWindowSchema = z.coerce
  .number()
  .refine((months) => (revenueWindows as readonly number[]).includes(months))
  .transform((months) => months as RevenueWindow)
  .catch(12);

/**
 * The subscription statuses that count towards MRR, as Stripe counts its
 * own: active, and past_due while Stripe retries the payment. A trial counts
 * nothing until its first payment is due; paused, unpaid, incomplete and
 * canceled count nothing.
 */
export const mrrStatuses: readonly string[] = ["active", "past_due"];
export function countsAsMrr(status: string) {
  return mrrStatuses.includes(status);
}

/** How many of a price's periods fit in a month. */
const perMonth: Record<string, number> = {
  day: 365 / 12,
  week: 52 / 12,
  month: 1,
  year: 1 / 12,
};

/**
 * What a recurring price is worth a month, in minor units: its unit amount
 * times the quantity, over its period in months. A yearly price counts a
 * twelfth a month. 0 when the price isn't on record.
 */
export function monthlyAmount(price: {
  amount: number | null | undefined;
  interval: string | null | undefined;
  intervalCount?: number | null;
  quantity?: number | null;
}) {
  if (!price.amount || !price.interval) return 0;
  const factor = perMonth[price.interval];
  if (!factor) return 0;
  return Math.round(
    (price.amount * Math.max(1, price.quantity ?? 1) * factor) /
      Math.max(1, price.intervalCount ?? 1),
  );
}

/**
 * How a customer's MRR moved on a day: `new` is their first paid
 * subscription, `reactivation` one after they had churned, `expansion` and
 * `contraction` a rise or fall while they stay paying, `churn` a fall to
 * nothing.
 */
export const mrrMovements = [
  "new",
  "reactivation",
  "expansion",
  "contraction",
  "churn",
] as const;
export type MrrMovement = (typeof mrrMovements)[number];
export const mrrMovementLabels: Record<MrrMovement, string> = {
  new: "New",
  reactivation: "Reactivated",
  expansion: "Expansion",
  contraction: "Contraction",
  churn: "Churned",
};

/**
 * The reasons Stripe's Customer Portal offers a subscriber who cancels
 * (`cancellation_details.feedback`), as Stripe words them.
 */
export const cancellationFeedback = {
  too_expensive: "It's too expensive",
  missing_features: "Some features are missing",
  switched_service: "Switching to a different service",
  unused: "Don't use it enough",
  customer_service: "Customer service was less than expected",
  too_complex: "Ease of use was less than expected",
  low_quality: "Quality was less than expected",
  other: "Other reason",
} as const;
export type CancellationFeedback = keyof typeof cancellationFeedback;

/**
 * A cancellation's reason in the report: the subscriber's own from the
 * portal, or else what Stripe says ended it.
 */
export const cancellationReasons = {
  ...cancellationFeedback,
  payment_failed: "Payment failed",
  payment_disputed: "Payment disputed",
  none: "No reason given",
} as const;
export type CancellationReason = keyof typeof cancellationReasons;

/** The report's reason for a subscription's stored feedback and Stripe's reason. */
export function cancellationReasonOf(
  feedback: string | null | undefined,
  reason: string | null | undefined,
): CancellationReason {
  if (feedback && feedback in cancellationFeedback)
    return feedback as CancellationFeedback;
  if (reason === "payment_failed" || reason === "payment_disputed")
    return reason;
  return "none";
}

const amount = z.number().int();
const movementAmounts = {
  new: amount,
  reactivation: amount,
  expansion: amount,
  contraction: amount,
  churn: amount,
};

/** What was paid less refunds and lost chargebacks, by where it came from. */
export const revenueSourcesSchema = z.object({
  /** Plan invoices, by the day each was paid. */
  plans: amount,
  /** Store orders, without the courses in them. */
  store: amount,
  /** Courses sold in the store, alone or by payment plan. */
  courses: amount,
  gifts: amount,
  /**
   * Of all the above: what the newsletter is credited with (a visit from
   * an email in the 30 days before the buyer first paid, or the order).
   */
  newsletter: amount,
});
export type RevenueSources = z.infer<typeof revenueSourcesSchema>;

export const revenueMonthSchema = z.object({
  /** `2026-12`, a UTC month. */
  month: z.string(),
  /** The month still under way: its numbers are so far. */
  partial: z.boolean(),
  /** MRR as the month ended (or now). */
  mrr: amount,
  ...movementAmounts,
  /** MRR's change over the month: the movements added up. */
  net: amount,
  /** Customers paying as the month ended. */
  customers: z.number().int(),
  /** MRR as the month ended, by plan. */
  plans: z.array(z.object({ plan: z.string(), mrr: amount })),
  revenue: revenueSourcesSchema,
});
export type RevenueMonth = z.infer<typeof revenueMonthSchema>;

export const revenuePlanSchema = z.object({
  /** A plan id, or `other` for a price that isn't in the plan config. */
  plan: z.string(),
  name: z.string(),
  /** Paying now. */
  subscriptions: z.number().int(),
  mrr: amount,
  /**
   * The plan's own movements over the window: a customer who changes plan
   * counts as churned on the one they left and new on the one they joined.
   */
  ...movementAmounts,
});
export type RevenuePlan = z.infer<typeof revenuePlanSchema>;

export const revenueChangeSchema = z.object({
  /** The UTC day. */
  day: z.string(),
  kind: z.enum(mrrMovements),
  /** How much MRR moved, always positive. */
  amount,
  /** The customer's MRR after it. */
  mrr: amount,
  /** The plan it was on: the one joined, or the one left. */
  plan: z.string().nullable(),
  /** The customer's workspace. Null for a workspace deleted since. */
  organization: z.object({ id: z.string(), name: z.string() }).nullable(),
});
export type RevenueChange = z.infer<typeof revenueChangeSchema>;

export const revenueReportSchema = z.object({
  months: z.literal(revenueWindows),
  sample: z.boolean().optional(),
  /** The currency every amount is in, upper case. */
  currency: z.string(),
  /** Every currency with a subscription, invoice, order or gift. */
  currencies: z.array(z.string()),
  /** The plan the MRR numbers are narrowed to, or null for all. */
  plan: z.string().nullable(),
  /** Whether Stripe's keys are set, so plans can be sold. */
  billing: z.boolean(),
  /** Whether any subscription has ever counted towards MRR, in any currency. */
  everPaid: z.boolean(),
  /**
   * When the webhook started keeping each change to a subscription. Plan,
   * seat and price changes before then aren't on record: a subscription
   * counts at the price it had when it was first recorded, all the way
   * back to its start. Null while none is recorded.
   */
  recordedSince: z.string().nullable(),
  /**
   * When the last subscription that counted with no price on record
   * stopped counting: months before it leave such subscriptions out, as
   * nothing says what they paid. Null when there's none.
   */
  incompleteBefore: z.string().nullable(),
  now: z.object({
    mrr: amount,
    arr: amount,
    customers: z.number().int(),
    subscriptions: z.number().int(),
    /** In trial: what they'd add once they pay. */
    trials: z.object({ count: z.number().int(), mrr: amount }),
    /** Counted in MRR while Stripe retries a failed payment. */
    pastDue: z.object({ count: z.number().int(), mrr: amount }),
    /** Live subscriptions with no price on record, counted as nothing. */
    unpriced: z.number().int(),
  }),
  /** The last whole month's churned MRR over the MRR it started with. */
  churn: z
    .object({
      month: z.string(),
      churned: amount,
      startMrr: amount,
      /**
       * A subscription with no price on record was paying as the month
       * began, so its opening MRR is short and there's no honest rate.
       */
      incomplete: z.boolean(),
      /** Null when the month began with nothing, or `incomplete`. */
      rate: z.number().nullable(),
    })
    .nullable(),
  /** Each month of the window, oldest first. */
  series: z.array(revenueMonthSchema),
  /** The window's movements and revenue added up. */
  totals: z.object({ ...movementAmounts, revenue: revenueSourcesSchema }),
  /** Every plan with MRR now or a movement in the window, most MRR first. */
  plans: z.array(revenuePlanSchema),
  /** Cancellations asked for in the window, by reason, most first. */
  cancellations: z.object({
    total: z.number().int(),
    reasons: z.array(
      z.object({
        reason: z.enum(
          Object.keys(cancellationReasons) as [
            CancellationReason,
            ...CancellationReason[],
          ],
        ),
        count: z.number().int(),
      }),
    ),
  }),
  /**
   * The latest movements in the window, newest first. A read-only account
   * is listed only the demo seed's own organisations'.
   */
  changes: z.array(revenueChangeSchema),
});
export type RevenueReport = z.infer<typeof revenueReportSchema>;

export const revenueQuerySchema = z.object({
  months: z.string().optional(),
  // Narrows MRR and its movements to one plan.
  plan: z.string().max(60).optional(),
  // One of the report's `currencies`; another reads as the default.
  currency: z.string().max(10).optional(),
});
