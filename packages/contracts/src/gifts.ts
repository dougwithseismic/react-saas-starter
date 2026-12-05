/*
 * Gift memberships (PRD 121, part A): a prepaid term of a plan (PRD 93 D2),
 * one, three, six or twelve months, paid once through Stripe Checkout by
 * the giver and redeemed by the recipient from a link. Nothing renews by
 * itself: near the end the recipient is invited to subscribe.
 *
 * A paid newsletter is a plan (handbook: "Add a paid newsletter plan"), so
 * a gift of it is a gift of that plan. A per-seat plan isn't sold as a gift:
 * its price is a seat's, and a gift goes to a whole workspace.
 */
import { z } from "zod";
import {
  isPerSeat,
  type PaidPlanId,
  paidPlanIdSchema,
  paidPlanIds,
  plans,
} from "./billing.js";

/** The terms a gift can be, in months. */
export const giftMonths = [1, 3, 6, 12] as const;
export type GiftMonths = (typeof giftMonths)[number];
export const giftMonthsSchema = z.union([
  z.literal(1),
  z.literal(3),
  z.literal(6),
  z.literal(12),
]);

/** The plans a gift can be: every paid flat plan. */
export const giftPlanIds = paidPlanIds.filter(
  (plan) => !isPerSeat(plan),
) as PaidPlanId[];
export const isGiftPlan = (plan: string): plan is PaidPlanId =>
  (giftPlanIds as string[]).includes(plan);

/** "3 months", "1 month". */
export const giftTerm = (months: number) =>
  `${months} ${months === 1 ? "month" : "months"}`;

/** "3 months of Pro". */
export const giftTitle = (plan: PaidPlanId, months: number) =>
  `${giftTerm(months)} of ${plans[plan].name}`;

/**
 * A gift's price: the plan's monthly price times the months, with no
 * discount for a longer term. A yearly price is never divided down: a
 * month of it would cost less than a month bought monthly.
 */
export const giftAmount = (monthly: number, months: number) => monthly * months;

/** How far ahead a gift's email can be put off. */
export const giftSendAheadDays = 366;
/** How long before a gift's end its recipient is invited to subscribe. */
export const giftReminderDays = 7;
export const giftMessageMax = 500;

/** What the gift page offers: each plan's terms at their price. */
export const giftOffersSchema = z.object({
  /** False while billing is off or no plan can be given yet. */
  enabled: z.boolean(),
  plans: z.array(
    z.object({
      plan: paidPlanIdSchema,
      name: z.string(),
      description: z.string(),
      terms: z.array(
        z.object({
          months: giftMonthsSchema,
          amount: z.number().int(),
          currency: z.string(),
        }),
      ),
    }),
  ),
  /** Whether the site can email the recipient; otherwise the giver sends the link. */
  emails: z.boolean(),
});
export type GiftOffers = z.infer<typeof giftOffersSchema>;

const name = z.string().trim().max(80);

export const giftCheckoutInputSchema = z.object({
  plan: paidPlanIdSchema,
  months: giftMonthsSchema,
  recipientEmail: z.email("Use their email address").max(254),
  recipientName: name.optional(),
  /** How the gift is signed: "From Sam". */
  fromName: name.min(1),
  message: z.string().trim().max(giftMessageMax).optional(),
  /**
   * When to email the recipient; none or a past time sends it once it's
   * paid. Within giftSendAheadDays.
   */
  sendAt: z.iso.datetime({ offset: true }).nullable().optional(),
  /** The visitor's site language, for Checkout's own (PRD 54). */
  language: z.string().max(20).optional(),
});
export type GiftCheckoutInput = z.infer<typeof giftCheckoutInputSchema>;

export const giftCheckoutSchema = z.object({ url: z.string() });

/**
 * Where a gift is. `pending` until Stripe says it's paid; then `paid`, or
 * `failed` or `expired` if the payment never came, and `refunded` after a
 * full refund or a lost chargeback. Only Stripe's webhook moves it.
 */
export const giftStatuses = [
  "pending",
  "paid",
  "failed",
  "expired",
  "refunded",
] as const;
export const giftStatusSchema = z.enum(giftStatuses);
export type GiftStatus = z.infer<typeof giftStatusSchema>;

/** One of the giver's gifts, on their Gifts page. */
export const giftPurchaseSchema = z.object({
  id: z.string(),
  plan: paidPlanIdSchema,
  months: giftMonthsSchema,
  status: giftStatusSchema,
  amount: z.number().int().nullable(),
  currency: z.string().nullable(),
  recipientEmail: z.string(),
  recipientName: z.string().nullable(),
  fromName: z.string(),
  message: z.string().nullable(),
  sendAt: z.string(),
  /** When the recipient was emailed; null while it waits or email is off. */
  sentAt: z.string().nullable(),
  redeemedAt: z.string().nullable(),
  /** The link that redeems it, once it's paid and until it's refunded. */
  redeemUrl: z.string().nullable(),
  createdAt: z.string(),
});
export type GiftPurchase = z.infer<typeof giftPurchaseSchema>;

export const giftPurchaseListSchema = z.object({
  gifts: z.array(giftPurchaseSchema),
  /** Whether the site can email recipients; otherwise the giver sends the link. */
  emails: z.boolean(),
});

/** A gift as its link shows it to the recipient. No address is in it. */
export const giftViewSchema = z.object({
  plan: paidPlanIdSchema,
  months: giftMonthsSchema,
  fromName: z.string(),
  recipientName: z.string().nullable(),
  message: z.string().nullable(),
  /**
   * `ready` to redeem; `redeemed` once it has been (by anyone), with the
   * workspace's term end when it was the viewer; `refunded` when it was
   * taken back.
   */
  state: z.enum(["ready", "redeemed", "refunded"]),
  endsAt: z.string().nullable(),
  /**
   * Where the viewer could put it, when they're signed in and it's ready:
   * each workspace they own or administer, their active one first, and
   * whether it already has a subscription (a gift can't go to one that
   * does). Empty when signed out or they run none.
   */
  workspaces: z.array(
    z.object({ id: z.string(), name: z.string(), subscribed: z.boolean() }),
  ),
});
export type GiftView = z.infer<typeof giftViewSchema>;

export const giftRedeemInputSchema = z.object({
  token: z.string().min(1).max(200),
  /**
   * The workspace to put it on: one the person owns or administers with no
   * subscription. Left out, the only such workspace; when they have more
   * than one it's refused (CHOOSE_WORKSPACE).
   */
  organizationId: z.string().min(1).max(200).optional(),
});
export const giftRedeemedSchema = z.object({
  workspace: z.object({ id: z.string(), name: z.string() }),
  plan: paidPlanIdSchema,
  /** When the workspace's term of the plan ends, this gift's included. */
  endsAt: z.string(),
});
export type GiftRedeemed = z.infer<typeof giftRedeemedSchema>;

/** Codes a redemption is refused with, beside the paywall's payer codes. */
export const giftRedeemCodes = {
  redeemed: "GIFT_REDEEMED",
  refunded: "GIFT_REFUNDED",
  chooseWorkspace: "CHOOSE_WORKSPACE",
} as const;

/* Admin ------------------------------------------------------------------ */

export const adminGiftSchema = z.object({
  id: z.string(),
  plan: paidPlanIdSchema,
  months: giftMonthsSchema,
  status: giftStatusSchema,
  amount: z.number().int().nullable(),
  currency: z.string().nullable(),
  buyerEmail: z.string().nullable(),
  recipientEmail: z.string(),
  paidAt: z.string().nullable(),
  sendAt: z.string(),
  sentAt: z.string().nullable(),
  redeemedAt: z.string().nullable(),
  workspace: z.object({ id: z.string(), name: z.string() }).nullable(),
  /** When its term ends, once redeemed; null if revoked. */
  endsAt: z.string().nullable(),
  createdAt: z.string(),
});
export type AdminGift = z.infer<typeof adminGiftSchema>;

export const adminGiftListSchema = z.object({
  /** Paid gifts, counted: sold (paid, refunded or not), redeemed, waiting, refunded. */
  counts: z.object({
    sold: z.number().int(),
    redeemed: z.number().int(),
    unredeemed: z.number().int(),
    refunded: z.number().int(),
  }),
  gifts: z.array(adminGiftSchema),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
});
export type AdminGiftList = z.infer<typeof adminGiftListSchema>;
