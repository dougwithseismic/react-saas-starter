/*
 * Gift memberships (PRD 121, part A). A giver buys a prepaid term of a plan
 * (one, three, six or twelve months) in Stripe Checkout, once; Stripe's
 * webhook marks it paid, and the recipient is emailed a link on the day the
 * giver chose. Redeeming the link grants the term to a workspace the
 * recipient manages, as a store bundle's months do (plan_grants), so
 * entitlements, paywalls and the newsletter follow it. Nothing renews by
 * itself: a week before the end the recipient is invited to subscribe, and
 * a subscription bought then is first paid when the gift ends.
 *
 * The link is the gift's id signed with the server's secret, so it works
 * without email: the giver sees it on their Gifts page as soon as it's paid.
 */
import {
  type AdminGift,
  type AdminGiftList,
  type AdminListQuery,
  adminGiftSchema,
  type GiftCheckoutInput,
  type GiftOffers,
  type GiftPurchase,
  type GiftRedeemed,
  type GiftView,
  giftAmount,
  giftMonths,
  giftPlanIds,
  giftRedeemCodes,
  giftReminderDays,
  giftSendAheadDays,
  giftStatusSchema,
  giftTitle,
  isGiftPlan,
  labelAmount,
  type PaidPlanId,
  paidPlanIdSchema,
  paywallPayerCodes,
  planCurrency,
  plans,
  stripeLocale,
} from "@repo/contracts";
import {
  and,
  count,
  type Database,
  desc,
  eq,
  gt,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lte,
  ne,
  or,
  type SQL,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type Stripe from "stripe";
import type { Environment } from "../../config/env.js";
import { fullView, type Privacy, sampleRow } from "../../lib/demo-privacy.js";
import type { Logger } from "../../lib/logger.js";
import type { AnalyticsSink } from "../analytics/analytics.js";
import type { SendEmail } from "../auth/email.js";
import { signatureMatches, signatureOf } from "../community/signature.js";
import type { PlanPrices } from "./config.js";
import type { BillingTransaction } from "./hooks.js";
import { grantGift, revokeGiftGrant } from "./plan-grants.js";
import type { PaymentProviderAdapter } from "./providers/types.js";
import { managedWorkspaces, organizationSubscriptions } from "./queries.js";
import { type BillingGateway, billsEvery } from "./stripe.js";

type GiftEnv = Pick<
  Environment,
  "APP_ORIGIN" | "APP_NAME" | "BETTER_AUTH_SECRET"
> &
  Partial<Pick<Environment, "LEMONSQUEEZY_ONETIME_VARIANT_ID">>;
type GiftRow = typeof schema.gifts.$inferSelect;

const day = (value: Date) =>
  new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(value);
const iso = (value: Date | null) => value?.toISOString() ?? null;
// A search term matched anywhere in a column, with LIKE wildcards escaped.
const contains = (term: string) =>
  `%${term.replace(/[\\%_]/g, (match) => `\\${match}`)}%`;
const planOf = (plan: string) => paidPlanIdSchema.parse(plan);
const monthsOf = (months: number) =>
  giftMonths.find((each) => each === months) ?? 1;

// A gift's email tried again: a minute, doubling, to six hours; eight tries.
const sendTries = 8;
const sendWait = (attempt: number) =>
  Math.min(60_000 * 2 ** Math.max(0, attempt - 1), 6 * 60 * 60 * 1000);

/* The webhook's part: only it moves a gift's status. ------------------- */

const idOf = (value: string | { id: string } | null | undefined) =>
  value == null ? null : typeof value === "string" ? value : value.id;

/**
 * A gift's Checkout Session (named by `giftId` in its metadata), applied in
 * the webhook's transaction: paid, failed or expired. Returns the gift's id
 * when it became paid, so its email can go after the commit; null when the
 * session isn't a gift's or changed nothing; false when it isn't a gift's.
 */
export async function applyGiftSession(
  tx: BillingTransaction,
  kind:
    | "completed"
    | "async_payment_succeeded"
    | "async_payment_failed"
    | "expired",
  session: Stripe.Checkout.Session,
  at: Date,
): Promise<string | null | false> {
  const giftId = session.metadata?.giftId;
  if (session.mode !== "payment" || !giftId) return false;
  const pending = and(
    eq(schema.gifts.id, giftId),
    eq(schema.gifts.status, "pending"),
  );
  const paid =
    kind === "async_payment_succeeded" ||
    (kind === "completed" && session.payment_status !== "unpaid");
  if (paid) {
    const [row] = await tx
      .update(schema.gifts)
      .set({
        status: "paid",
        paidAt: at,
        amount: session.amount_total,
        currency: session.currency,
        buyerEmail: session.customer_details?.email ?? null,
        paymentIntentId: idOf(session.payment_intent),
        checkoutSessionId: session.id,
      })
      .where(pending)
      .returning({ id: schema.gifts.id });
    return row?.id ?? null;
  }
  if (kind === "async_payment_failed" || kind === "expired")
    await tx
      .update(schema.gifts)
      .set({ status: kind === "expired" ? "expired" : "failed" })
      .where(pending);
  return null;
}

/**
 * A refund or a lost chargeback on a gift's payment: a full refund (or a
 * lost dispute) takes the gift back, and ends its term if it was redeemed.
 * A partial refund leaves it.
 *
 * The gift is found by the `giftId` Stripe copies from the PaymentIntent's
 * metadata onto its charge, so a refund that arrives before the payment's
 * `checkout.session.completed` still finds it: it's marked refunded
 * whatever its state, and the paid event, which only moves a pending gift,
 * then changes nothing and no email goes. Without the charge's metadata
 * (a dispute naming its charge by id) it's matched by the payment, which
 * a paid gift has saved.
 */
export async function applyGiftRefund(
  tx: BillingTransaction,
  refund: { paymentIntentId: string; giftId?: string | null; taken: boolean },
  at: Date,
) {
  if (!refund.taken) return;
  const notRefunded = ne(schema.gifts.status, "refunded");
  const [gift] = await tx
    .update(schema.gifts)
    .set({
      status: "refunded",
      refundedAt: at,
      paymentIntentId: refund.paymentIntentId,
    })
    .where(
      refund.giftId
        ? and(
            eq(schema.gifts.id, refund.giftId),
            notRefunded,
            // Only the payment that paid it, or one not yet recorded.
            or(
              isNull(schema.gifts.paymentIntentId),
              eq(schema.gifts.paymentIntentId, refund.paymentIntentId),
            ),
          )
        : and(
            eq(schema.gifts.paymentIntentId, refund.paymentIntentId),
            notRefunded,
          ),
    )
    .returning({ id: schema.gifts.id, redeemedAt: schema.gifts.redeemedAt });
  if (gift?.redeemedAt) await revokeGiftGrant(tx, gift.id, at);
}

/* The service ----------------------------------------------------------- */

/** How long a gift waiting for its payment stays on the giver's list. */
const pendingShownDays = 14;

export type Gifts = ReturnType<typeof createGifts>;

export function createGifts(
  db: Database,
  options: {
    env: GiftEnv;
    enabled: boolean;
    gateway: BillingGateway | null;
    morAdapter?: PaymentProviderAdapter | null;
    prices: PlanPrices;
    logger: Pick<Logger, "warn" | "error">;
    sendEmail: SendEmail | null;
    billingUrl: (organizationId: string) => string;
    stripeCall: <T>(work: () => Promise<T>) => Promise<T>;
    analytics?: AnalyticsSink;
    now?: () => Date;
  },
) {
  const {
    env,
    gateway,
    morAdapter,
    prices,
    logger,
    sendEmail,
    stripeCall,
    analytics,
  } = options;
  const now = options.now ?? (() => new Date());

  const signature = (giftId: string) =>
    signatureOf(env.BETTER_AUTH_SECRET, "gift", giftId);
  const token = (giftId: string) => `${giftId}.${signature(giftId)}`;
  const redeemUrl = (giftId: string) =>
    `${env.APP_ORIGIN}/gift/${token(giftId)}`;
  /** The gift a link names, when its signature holds. */
  function giftIdOf(given: string) {
    const [id, sig, ...rest] = given.split(".");
    if (!id || !sig || rest.length > 0 || id.length > 64) return null;
    return signatureMatches(sig, signature(id)) ? id : null;
  }

  const switchedOff = () =>
    new HTTPException(503, {
      message:
        "Gifts aren't on sale yet: billing is switched off. Set your payment provider keys on the server to turn it on.",
    });

  const morOneTimeReady = Boolean(
    morAdapter?.isConfigured() &&
      morAdapter.createOneTimeCheckout &&
      (morAdapter.id !== "lemonsqueezy" ||
        Boolean(env.LEMONSQUEEZY_ONETIME_VARIANT_ID?.trim())),
  );

  // A plan's gift prices from its monthly Stripe price, or from the plan's
  // configured price label when running on Paddle / Lemon Squeezy / Whop (PRD 180).
  async function termsOf(plan: PaidPlanId) {
    if (morAdapter) {
      if (!morOneTimeReady) return null;
      const monthly = labelAmount(plans[plan].price);
      if (!monthly || monthly <= 0) return null;
      return giftMonths.map((months) => ({
        months,
        amount: giftAmount(monthly, months),
        currency: planCurrency.toLowerCase(),
      }));
    }
    const lookup = gateway?.planPrice?.bind(gateway);
    if (!lookup) return null;
    for (const priceId of prices[plan].month) {
      const price = await stripeCall(() => lookup(priceId));
      if (!billsEvery(price, "month")) continue;
      return giftMonths.map((months) => ({
        months,
        amount: giftAmount(price.unitAmount, months),
        currency: price.currency,
      }));
    }
    return null;
  }

  function purchaseDto(row: GiftRow): GiftPurchase {
    const status = giftStatusSchema.parse(row.status);
    return {
      id: row.id,
      plan: planOf(row.plan),
      months: monthsOf(row.months),
      status,
      amount: row.amount,
      currency: row.currency,
      recipientEmail: row.recipientEmail,
      recipientName: row.recipientName,
      fromName: row.fromName,
      message: row.message,
      sendAt: row.sendAt.toISOString(),
      sentAt: iso(row.sentAt),
      redeemedAt: iso(row.redeemedAt),
      redeemUrl: status === "paid" ? redeemUrl(row.id) : null,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async function find(id: string) {
    const [row] = await db
      .select()
      .from(schema.gifts)
      .where(eq(schema.gifts.id, id))
      .limit(1);
    return row ?? null;
  }

  // When the workspace's terms of the gift's plan end, this one's included.
  async function termEnd(giftId: string) {
    const [grant] = await db
      .select({
        organizationId: schema.planGrants.organizationId,
        plan: schema.planGrants.plan,
        endsAt: schema.planGrants.endsAt,
        revokedAt: schema.planGrants.revokedAt,
      })
      .from(schema.planGrants)
      .where(eq(schema.planGrants.giftId, giftId))
      .limit(1);
    return grant && !grant.revokedAt ? grant.endsAt : null;
  }

  /** The workspace a redemption goes to, or why there's none. */
  async function redeemableWorkspace(
    userId: string,
    choice: {
      organizationId?: string | undefined;
      activeOrganizationId?: string | null | undefined;
    },
  ) {
    const workspaces = await managedWorkspaces(
      db,
      userId,
      choice.activeOrganizationId,
    );
    const subscribed = (name: string) =>
      new HTTPException(409, {
        message: `${name} already has a subscription, so the gift would pay for what it pays for. Redeem it once that ends, or for a workspace without one.`,
        cause: { code: paywallPayerCodes["already-subscribed"] },
      });
    if (choice.organizationId) {
      const chosen = workspaces.find(
        (each) => each.id === choice.organizationId,
      );
      if (!chosen)
        throw new HTTPException(403, {
          message:
            "A gift goes to a workspace you own or administer, and you don't run that one.",
        });
      if (chosen.subscribed) throw subscribed(chosen.name);
      return { id: chosen.id, name: chosen.name };
    }
    const first = workspaces[0];
    if (!first)
      throw new HTTPException(409, {
        message:
          "A gift goes to a workspace you manage: name one, then come back to this link.",
        cause: { code: paywallPayerCodes["no-workspace"] },
      });
    const open = workspaces.filter((each) => !each.subscribed);
    const only = open[0];
    if (!only) throw subscribed(first.name);
    if (open.length > 1)
      throw new HTTPException(409, {
        message: "You run more than one workspace: choose which gets it.",
        cause: { code: giftRedeemCodes.chooseWorkspace },
      });
    return { id: only.id, name: only.name };
  }

  function giftEmailBody(row: GiftRow) {
    const plan = planOf(row.plan);
    const title = giftTitle(plan, row.months);
    return [
      `${row.fromName} gave you ${title} on ${env.APP_NAME}.`,
      ...(row.message ? [`“${row.message}”`] : []),
      `Open your gift to start it whenever you like: it runs for ${title.split(" of ")[0]} from then, and nothing renews by itself.`,
    ].join("\n\n");
  }

  return {
    redeemUrl,
    giftIdOf,

    /** What can be given and for how much; off while billing is. */
    async offers(): Promise<GiftOffers> {
      const emails = sendEmail !== null;
      const canSell = morAdapter
        ? morOneTimeReady
        : Boolean(gateway?.createGiftCheckout);
      if (!options.enabled || !canSell)
        return { enabled: false, plans: [], emails };
      const offered: GiftOffers["plans"] = [];
      for (const plan of giftPlanIds) {
        try {
          const terms = await termsOf(plan);
          if (terms)
            offered.push({
              plan,
              name: plans[plan].name,
              description: plans[plan].description,
              terms,
            });
        } catch {
          // stripeCall logged it; the plan isn't offered until Stripe answers.
        }
      }
      return { enabled: offered.length > 0, plans: offered, emails };
    },

    /**
     * Opens Stripe Checkout for one gift: a payment of the plan's monthly
     * price times the months. The gift waits as `pending` until Stripe's
     * webhook says it's paid.
     */
    async checkout(
      user: { id: string; email: string },
      input: GiftCheckoutInput,
    ) {
      const create = gateway?.createGiftCheckout?.bind(gateway);
      const morCreate =
        morOneTimeReady && morAdapter?.createOneTimeCheckout
          ? morAdapter.createOneTimeCheckout.bind(morAdapter)
          : null;
      if (!options.enabled || (morAdapter ? !morCreate : !create))
        throw switchedOff();
      if (!isGiftPlan(input.plan))
        throw new HTTPException(400, {
          message: "That plan can't be given as a gift.",
        });
      const terms = await termsOf(input.plan);
      const term = terms?.find((each) => each.months === input.months);
      if (!term)
        throw new HTTPException(409, {
          message: `${plans[input.plan].name} can't be given right now: its price isn't set up.`,
        });
      const at = now();
      const sendAt = input.sendAt ? new Date(input.sendAt) : at;
      if (sendAt.getTime() - at.getTime() > giftSendAheadDays * 864e5)
        throw new HTTPException(400, {
          message: "Choose a day within the next year to send it.",
        });
      const id = crypto.randomUUID();
      await db.insert(schema.gifts).values({
        id,
        plan: input.plan,
        months: input.months,
        buyerUserId: user.id,
        fromName: input.fromName,
        recipientEmail: input.recipientEmail.toLowerCase(),
        recipientName: input.recipientName || null,
        message: input.message || null,
        sendAt: sendAt < at ? at : sendAt,
      });
      const title = `Gift: ${giftTitle(input.plan, input.months)}`;
      const successUrl = `${env.APP_ORIGIN}/gifts?gift=${id}`;
      const cancelUrl = `${env.APP_ORIGIN}/gift?plan=${input.plan}&months=${input.months}`;
      const session = morCreate
        ? await morCreate({
            title,
            description: `${input.months}-month ${plans[input.plan].name} gift membership`,
            amountMinor: term.amount,
            currency: term.currency,
            customerEmail: user.email,
            successUrl,
            cancelUrl,
            locale: input.language,
            metadata: {
              kind: "gift",
              giftId: id,
              userId: user.id,
              email: user.email,
            },
          }).then((res) => ({
            id: res.providerSessionId
              ? `${morAdapter?.id}:${res.providerSessionId}`
              : `${morAdapter?.id}:gift_${id}`,
            url: res.url,
          }))
        : create
          ? await stripeCall(() =>
              create({
                giftId: id,
                name: title,
                amount: term.amount,
                currency: term.currency,
                email: user.email,
                successUrl,
                cancelUrl,
                locale: stripeLocale(input.language),
              }),
            )
          : (() => {
              throw switchedOff();
            })();
      await db
        .update(schema.gifts)
        .set({ checkoutSessionId: session.id })
        .where(eq(schema.gifts.id, id));
      return session.url;
    },

    /**
     * The giver's gifts, newest first: paid, refunded and failed ones, and
     * any still waiting for a payment from the last fortnight. A bank
     * debit stays processing for days; an abandoned checkout expires in a
     * day and leaves the list then.
     */
    async mine(userId: string) {
      const rows = await db
        .select()
        .from(schema.gifts)
        .where(
          and(
            eq(schema.gifts.buyerUserId, userId),
            or(
              inArray(schema.gifts.status, ["paid", "refunded", "failed"]),
              and(
                eq(schema.gifts.status, "pending"),
                gt(
                  schema.gifts.createdAt,
                  new Date(now().getTime() - pendingShownDays * 864e5),
                ),
              ),
            ),
          ),
        )
        .orderBy(desc(schema.gifts.createdAt))
        .limit(100);
      return { gifts: rows.map(purchaseDto), emails: sendEmail !== null };
    },

    /**
     * A gift as its link shows it, with the signed-in viewer's workspaces
     * it could go to; 404 for a link that doesn't hold or isn't paid.
     */
    async view(
      given: string,
      viewer: { id: string; activeOrganizationId?: string | null } | null,
    ): Promise<GiftView> {
      const viewerId = viewer?.id ?? null;
      const id = giftIdOf(given);
      const row = id ? await find(id) : null;
      if (!row || (row.status !== "paid" && row.status !== "refunded"))
        throw new HTTPException(404, {
          message: "This gift link doesn't work. Check it's the whole link.",
        });
      const state =
        row.status === "refunded"
          ? "refunded"
          : row.redeemedAt
            ? "redeemed"
            : "ready";
      const ends =
        state === "redeemed" && viewerId && row.redeemedBy === viewerId
          ? await termEnd(row.id)
          : null;
      return {
        plan: planOf(row.plan),
        months: monthsOf(row.months),
        fromName: row.fromName,
        recipientName: row.recipientName,
        message: row.message,
        state,
        endsAt: iso(ends),
        workspaces:
          state === "ready" && viewer
            ? await managedWorkspaces(
                db,
                viewer.id,
                viewer.activeOrganizationId,
              )
            : [],
      };
    },

    /**
     * Redeems a gift for the workspace the person chose, checked again
     * here: one they own or administer with no open subscription. Without
     * a choice, the only such workspace they have. The term starts now, or
     * after a running term of the plan.
     */
    async redeem(
      given: string,
      user: { id: string },
      choice: {
        organizationId?: string | undefined;
        activeOrganizationId?: string | null | undefined;
      } = {},
    ): Promise<GiftRedeemed> {
      const id = giftIdOf(given);
      const row = id ? await find(id) : null;
      if (!row || (row.status !== "paid" && row.status !== "refunded"))
        throw new HTTPException(404, {
          message: "This gift link doesn't work. Check it's the whole link.",
        });
      const plan = planOf(row.plan);
      const refused = (gift: GiftRow) => {
        if (gift.status === "refunded")
          return new HTTPException(409, {
            message: "This gift was refunded, so it can't be redeemed.",
            cause: { code: giftRedeemCodes.refunded },
          });
        if (gift.redeemedAt && gift.redeemedBy !== user.id)
          return new HTTPException(409, {
            message: "This gift has already been redeemed.",
            cause: { code: giftRedeemCodes.redeemed },
          });
        return null;
      };
      const early = refused(row);
      if (early) throw early;
      // Redeemed already by this person: say where it went.
      if (row.redeemedAt && row.organizationId) {
        const [workspace] = await db
          .select({
            id: schema.organization.id,
            name: schema.organization.name,
          })
          .from(schema.organization)
          .where(eq(schema.organization.id, row.organizationId))
          .limit(1);
        const ends = await termEnd(row.id);
        if (workspace && ends)
          return { workspace, plan, endsAt: ends.toISOString() };
      }
      const workspace = await redeemableWorkspace(user.id, choice);
      const at = now();
      const endsAt = await db.transaction(async (tx) => {
        const [locked] = await tx
          .select()
          .from(schema.gifts)
          .where(eq(schema.gifts.id, row.id))
          .for("update");
        if (!locked)
          throw new HTTPException(404, { message: "Gift not found" });
        const late = refused(locked);
        if (late) throw late;
        if (locked.redeemedAt)
          throw new HTTPException(409, {
            message: "This gift has already been redeemed.",
            cause: { code: giftRedeemCodes.redeemed },
          });
        const ends = await grantGift(tx, {
          organizationId: workspace.id,
          plan,
          months: locked.months,
          giftId: locked.id,
          at,
        });
        await tx
          .update(schema.gifts)
          .set({
            redeemedAt: at,
            redeemedBy: user.id,
            organizationId: workspace.id,
          })
          .where(eq(schema.gifts.id, locked.id));
        return ends;
      });
      analytics?.capture("gift.redeemed", user.id, { plan });
      return { workspace, plan, endsAt: endsAt.toISOString() };
    },

    /**
     * Emails paid gifts whose day has come to their recipients, each once
     * (the provider's idempotency key is the gift's), retried with backoff.
     * Gifts already redeemed from the giver's link aren't sent. Without
     * email nothing is sent: the giver sends the link.
     */
    async sendDue() {
      if (!sendEmail) return 0;
      const at = now();
      const claimed = await db.transaction(async (tx) => {
        const due = await tx
          .select({ id: schema.gifts.id })
          .from(schema.gifts)
          .where(
            and(
              eq(schema.gifts.status, "paid"),
              isNull(schema.gifts.sentAt),
              isNull(schema.gifts.redeemedAt),
              lte(schema.gifts.sendAt, at),
              or(
                isNull(schema.gifts.nextSendAt),
                lte(schema.gifts.nextSendAt, at),
              ),
              sql`${schema.gifts.sendAttempts} < ${sendTries}`,
            ),
          )
          .orderBy(schema.gifts.sendAt)
          .limit(50)
          .for("update", { skipLocked: true });
        if (due.length === 0) return [];
        // Held ten minutes, so another instance leaves them alone.
        return tx
          .update(schema.gifts)
          .set({
            sendAttempts: sql`${schema.gifts.sendAttempts} + 1`,
            nextSendAt: new Date(at.getTime() + 10 * 60_000),
          })
          .where(
            inArray(
              schema.gifts.id,
              due.map((row) => row.id),
            ),
          )
          .returning();
      });
      let sent = 0;
      for (const row of claimed) {
        try {
          await sendEmail(
            {
              kind: "gift",
              email: row.recipientEmail,
              name: row.recipientName ?? "",
              subject: `${row.fromName} gave you ${giftTitle(planOf(row.plan), row.months)}`,
              body: giftEmailBody(row),
              url: redeemUrl(row.id),
            },
            { idempotencyKey: `gift-email-${row.id}` },
          );
          await db
            .update(schema.gifts)
            .set({ sentAt: now(), nextSendAt: null })
            .where(eq(schema.gifts.id, row.id));
          sent += 1;
        } catch (error) {
          await db
            .update(schema.gifts)
            .set({
              nextSendAt: new Date(
                now().getTime() + sendWait(row.sendAttempts),
              ),
            })
            .where(eq(schema.gifts.id, row.id));
          logger.warn(
            {
              giftId: row.id,
              attempt: row.sendAttempts,
              errorName: error instanceof Error ? error.name : "Error",
            },
            "A gift's email failed; it's tried again",
          );
        }
      }
      return sent;
    },

    /**
     * A week before a redeemed gift's term ends (the last of its plan's
     * terms for the workspace, with no subscription since), invites the
     * person who redeemed it to subscribe: a subscription bought now is
     * first paid when the gift ends. Once per gift.
     */
    async remindEnding() {
      if (!sendEmail) return 0;
      const at = now();
      const soon = new Date(at.getTime() + giftReminderDays * 864e5);
      const later = schema.planGrants;
      const claimed = await db.transaction(async (tx) => {
        const due = await tx
          .select({ id: schema.gifts.id })
          .from(schema.gifts)
          .innerJoin(
            schema.planGrants,
            eq(schema.planGrants.giftId, schema.gifts.id),
          )
          .where(
            and(
              eq(schema.gifts.status, "paid"),
              isNotNull(schema.gifts.redeemedAt),
              isNull(schema.gifts.remindedAt),
              isNull(schema.planGrants.revokedAt),
              gt(schema.planGrants.endsAt, at),
              lte(schema.planGrants.endsAt, soon),
              // The last of the workspace's terms of the plan.
              sql`not exists (select 1 from ${later} as next where next.organization_id = ${schema.planGrants.organizationId} and next.plan = ${schema.planGrants.plan} and next.revoked_at is null and next.starts_at >= ${schema.planGrants.endsAt})`,
            ),
          )
          .limit(50)
          .for("update", { of: schema.gifts, skipLocked: true });
        if (due.length === 0) return [];
        return tx
          .update(schema.gifts)
          .set({ remindedAt: at })
          .where(
            inArray(
              schema.gifts.id,
              due.map((row) => row.id),
            ),
          )
          .returning();
      });
      let sent = 0;
      for (const row of claimed) {
        if (!row.organizationId || !row.redeemedBy) continue;
        const [person] = await db
          .select({ email: schema.user.email, name: schema.user.name })
          .from(schema.user)
          .where(eq(schema.user.id, row.redeemedBy))
          .limit(1);
        const ends = await termEnd(row.id);
        const { open } = await organizationSubscriptions(
          db,
          row.organizationId,
        );
        // Subscribed already, or the term went: nothing to invite.
        if (!person || !ends || open) continue;
        const plan = planOf(row.plan);
        const name = plans[plan].name;
        try {
          await sendEmail(
            {
              kind: "notice",
              email: person.email,
              name: person.name,
              subject: `Your gift of ${name} ends on ${day(ends)}`,
              body: [
                `${row.fromName}'s gift of ${giftTitle(plan, row.months)} ends on ${day(ends)}. Nothing renews by itself.`,
                `To keep ${name}, subscribe now from Billing: your first payment is taken when the gift ends, so nothing is paid twice.`,
              ].join("\n\n"),
              url: options.billingUrl(row.organizationId),
            },
            { idempotencyKey: `gift-reminder-${row.id}` },
          );
          sent += 1;
        } catch (error) {
          // Asked again on the next run, while the week lasts.
          await db
            .update(schema.gifts)
            .set({ remindedAt: null })
            .where(eq(schema.gifts.id, row.id));
          logger.warn(
            {
              giftId: row.id,
              errorName: error instanceof Error ? error.name : "Error",
            },
            "A gift's invitation to subscribe failed; it's tried again",
          );
        }
      }
      return sent;
    },

    /**
     * Admin → Gifts: paid gifts, newest first, with the counts. The
     * read-only demo sees people masked, and searches sample rows only.
     */
    async adminList(
      input: AdminListQuery,
      privacy: Privacy = fullView,
    ): Promise<AdminGiftList> {
      const size = input.pageSize;
      const sold = isNotNull(schema.gifts.paidAt);
      const search: SQL | undefined = input.q
        ? and(
            or(
              ilike(schema.gifts.recipientEmail, contains(input.q)),
              ilike(schema.gifts.buyerEmail, contains(input.q)),
              ilike(schema.gifts.plan, contains(input.q)),
            ),
            privacy.limitsSearch(input.q)
              ? sampleRow(schema.gifts.id)
              : undefined,
          )
        : undefined;
      const where = and(sold, search);
      const [[counts], [total], rows] = await Promise.all([
        db
          .select({
            sold: count(),
            redeemed: sql<number>`count(*) filter (where ${schema.gifts.status} = 'paid' and ${schema.gifts.redeemedAt} is not null)::int`,
            unredeemed: sql<number>`count(*) filter (where ${schema.gifts.status} = 'paid' and ${schema.gifts.redeemedAt} is null)::int`,
            refunded: sql<number>`count(*) filter (where ${schema.gifts.status} = 'refunded')::int`,
          })
          .from(schema.gifts)
          .where(sold),
        db.select({ total: count() }).from(schema.gifts).where(where),
        db
          .select({
            gift: schema.gifts,
            workspace: schema.organization.name,
            endsAt: schema.planGrants.endsAt,
            revokedAt: schema.planGrants.revokedAt,
          })
          .from(schema.gifts)
          .leftJoin(
            schema.organization,
            eq(schema.organization.id, schema.gifts.organizationId),
          )
          .leftJoin(
            schema.planGrants,
            eq(schema.planGrants.giftId, schema.gifts.id),
          )
          .where(where)
          .orderBy(desc(schema.gifts.paidAt))
          .limit(size)
          .offset((input.page - 1) * size),
      ]);
      const gifts: AdminGift[] = rows.map(
        ({ gift, workspace, endsAt, revokedAt }) =>
          adminGiftSchema.parse({
            id: gift.id,
            plan: gift.plan,
            months: gift.months,
            status: gift.status,
            amount: gift.amount,
            currency: gift.currency,
            buyerEmail: privacy.email(gift.buyerEmail, gift.buyerUserId),
            recipientEmail: privacy.email(gift.recipientEmail, gift.redeemedBy),
            paidAt: iso(gift.paidAt),
            sendAt: gift.sendAt.toISOString(),
            sentAt: iso(gift.sentAt),
            redeemedAt: iso(gift.redeemedAt),
            workspace:
              gift.organizationId && workspace
                ? {
                    id: gift.organizationId,
                    name: privacy.name(workspace, gift.organizationId),
                  }
                : null,
            endsAt: endsAt && !revokedAt ? endsAt.toISOString() : null,
            createdAt: gift.createdAt.toISOString(),
          }),
      );
      return {
        counts: {
          sold: counts?.sold ?? 0,
          redeemed: counts?.redeemed ?? 0,
          unredeemed: counts?.unredeemed ?? 0,
          refunded: counts?.refunded ?? 0,
        },
        gifts,
        total: total?.total ?? 0,
        page: input.page,
        pageSize: size,
      };
    },
  };
}
