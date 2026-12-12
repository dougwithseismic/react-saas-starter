import { randomUUID } from "node:crypto";
import {
  isEntitled,
  type NormalizedBillingEvent,
  type PaidPlanId,
  paidPlanIdSchema,
  resolvePlan,
} from "@repo/contracts";
import { and, type Database, eq, schema } from "@repo/db";
import type Stripe from "stripe";
import type { Logger } from "../../../lib/logger.js";
import { applyGiftRefund, applyGiftSession } from "../gifts.js";
import type { BillingHooks } from "../hooks.js";

export type ApplyNormalizedEventResult = {
  applied: boolean;
  duplicate: boolean;
  status: "applied" | "ignored";
  afterCommit: Array<() => void>;
};

function asDate(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Single transactional writer for all normalized Merchant of Record webhook
 * events (Paddle, Lemon Squeezy, Whop — PRD 176–178).
 *
 * Guarantees:
 * - Idempotent deduplication via `payment_provider_events(provider, external_event_id)`
 * - Atomic update of `subscriptions`, `subscription_changes` (for MRR), and
 *   `billing_customers`
 * - Fires the same `BillingHooks` (`onInvoicePaid`, `onInvoiceRefunded`,
 *   `onSubscriptionChanged`) so dunning, affiliates, credit allowances,
 *   notifications, and org webhooks work identically across every provider.
 */
export async function applyNormalizedBillingEvent(
  db: Database,
  event: NormalizedBillingEvent,
  options: {
    hooks?: BillingHooks;
    logger?: Pick<Logger, "warn">;
    now?: () => Date;
    giftPaid?: () => void;
  } = {},
): Promise<ApplyNormalizedEventResult> {
  const now = options.now ?? (() => new Date());
  const hooks = options.hooks ?? {};
  const at = asDate(event.occurredAt) ?? now();
  const afterCommit: Array<() => void> = [];
  const meta = event.metadata ?? {};
  const hasOneTimeTarget = Boolean(
    meta.storeOrderId ||
      meta.giftId ||
      meta.kind === "credit_topup" ||
      event.creditPackId,
  );

  const result = await db.transaction(async (tx) => {
    const eventRowId = `ppe_${randomUUID().replace(/-/g, "").slice(0, 20)}`;
    const inserted = await tx
      .insert(schema.paymentProviderEvents)
      .values({
        id: eventRowId,
        provider: event.provider,
        externalEventId: event.externalEventId,
        eventType: event.type,
        organizationId: event.organizationId,
        status:
          event.organizationId ||
          hasOneTimeTarget ||
          event.type === "payment.refunded"
            ? "applied"
            : "ignored",
        summary: event.summary || `${event.provider}:${event.type}`,
        receivedAt: now(),
      })
      .onConflictDoNothing({
        target: [
          schema.paymentProviderEvents.provider,
          schema.paymentProviderEvents.externalEventId,
        ],
      })
      .returning({ id: schema.paymentProviderEvents.id });

    if (inserted.length === 0) {
      return { applied: false, duplicate: true, status: "ignored" as const };
    }

    const hookContext = {
      afterCommit: (fn: () => void) => {
        afterCommit.push(fn);
      },
    };
    const compositeEventId = `${event.provider}:${event.externalEventId}`;
    const paymentKey = event.invoiceId
      ? `${event.provider}:${event.invoiceId}`
      : compositeEventId;

    // One-time checkout fulfillment (Store orders, Paid Bookings/Packages,
    // Gift Memberships, and Prepaid Credit Top-Up Packs — PRD 180/181).
    if (
      (event.type === "payment.succeeded" ||
        event.type === "checkout.completed") &&
      hasOneTimeTarget
    ) {
      const currency = (event.currency ?? "gbp").toLowerCase();
      const amountTotal = event.amountMinor ?? 0;
      const discountAmount = Math.max(
        0,
        Number.parseInt(meta.storeDiscountAmount ?? "0", 10) || 0,
      );
      const shippingAmount = Math.max(
        0,
        Number.parseInt(meta.storeShippingAmount ?? "0", 10) || 0,
      );
      const amountSubtotal = Math.max(
        0,
        amountTotal - shippingAmount + discountAmount,
      );
      const syntheticSession = {
        id: meta.storeSessionId || compositeEventId,
        mode: "payment",
        payment_status: "paid",
        amount_total: amountTotal,
        amount_subtotal: amountSubtotal,
        ...(shippingAmount > 0
          ? {
              shipping_cost: {
                amount_total: shippingAmount,
                amount_subtotal: shippingAmount,
              },
            }
          : {}),
        total_details: {
          amount_tax: 0,
          amount_discount: discountAmount,
          amount_shipping: shippingAmount,
        },
        currency,
        payment_intent: paymentKey,
        customer_email: meta.email ?? null,
        customer_details: {
          email: meta.email ?? null,
          name: meta.name ?? null,
          phone: null,
          address: null,
          tax_ids: [],
        },
        metadata: {
          ...meta,
          ...(event.organizationId
            ? { organizationId: event.organizationId }
            : {}),
          ...(event.userId ? { userId: event.userId } : {}),
          ...(event.creditPackId ? { packId: event.creditPackId } : {}),
        },
      } as unknown as Stripe.Checkout.Session;

      if (meta.storeOrderId && hooks.storeSession?.length) {
        for (const listener of hooks.storeSession) {
          await listener(
            {
              eventId: compositeEventId,
              kind: "completed",
              session: syntheticSession,
              at,
              paymentIntentId: paymentKey,
            },
            tx,
            hookContext,
          );
        }
      }

      if (meta.giftId) {
        const paidGiftId = await applyGiftSession(
          tx,
          "completed",
          syntheticSession,
          at,
        );
        if (paidGiftId && options.giftPaid) {
          const sendGift = options.giftPaid;
          hookContext.afterCommit(() => sendGift());
        }
      }

      if (
        (meta.kind === "credit_topup" || event.creditPackId) &&
        hooks.creditTopUpSession?.length
      ) {
        for (const listener of hooks.creditTopUpSession) {
          await listener(
            {
              eventId: compositeEventId,
              session: syntheticSession,
              at,
            },
            tx,
            hookContext,
          );
        }
      }

      // One-time purchases must NEVER fall through into recurring subscription
      // `hooks.invoicePaid` (which would double-grant credits or commissions).
      return { applied: true, duplicate: false, status: "applied" as const };
    }

    const fullyRefunded = event.fullyRefunded ?? true;

    if (event.type === "payment.refunded") {
      await applyGiftRefund(
        tx,
        {
          paymentIntentId: paymentKey,
          giftId: meta.giftId ?? null,
          taken: fullyRefunded,
        },
        at,
      );
      if (hooks.storeRefunded?.length) {
        for (const listener of hooks.storeRefunded) {
          await listener(
            {
              eventId: compositeEventId,
              paymentIntentId: paymentKey,
              invoiceId: event.invoiceId ?? null,
              reason: "refund",
              amount: event.amountMinor ?? 0,
              amountRefunded: event.amountMinor ?? 0,
              currency: (event.currency ?? "gbp").toLowerCase(),
              fullyRefunded,
              refundedAt: at,
            },
            tx,
            hookContext,
          );
        }
      }
      // Pure one-time refunds (no subscription) finish here.
      if (hasOneTimeTarget && !event.providerSubscriptionId) {
        return { applied: true, duplicate: false, status: "applied" as const };
      }
    }

    const subId = event.providerSubscriptionId
      ? `${event.provider}:${event.providerSubscriptionId}`
      : null;

    // Resolve organizationId when provider omits custom_data/metadata on
    // dashboard-initiated cancellations, renewal failures, or Paddle adjustments.
    let organizationId = event.organizationId;
    if (!organizationId && subId) {
      const [subRow] = await tx
        .select({ organizationId: schema.subscriptions.organizationId })
        .from(schema.subscriptions)
        .where(eq(schema.subscriptions.id, subId))
        .limit(1);
      organizationId = subRow?.organizationId ?? null;
    }
    if (!organizationId && event.providerCustomerId) {
      const [custRow] = await tx
        .select({ organizationId: schema.billingCustomers.organizationId })
        .from(schema.billingCustomers)
        .where(
          and(
            eq(schema.billingCustomers.provider, event.provider),
            eq(
              schema.billingCustomers.providerCustomerId,
              event.providerCustomerId,
            ),
          ),
        )
        .limit(1);
      organizationId = custRow?.organizationId ?? null;
    }
    if (!organizationId) {
      if (event.type === "payment.refunded") {
        return { applied: true, duplicate: false, status: "applied" as const };
      }
      return { applied: false, duplicate: false, status: "ignored" as const };
    }

    if (!event.organizationId) {
      await tx
        .update(schema.paymentProviderEvents)
        .set({ organizationId, status: "applied" })
        .where(eq(schema.paymentProviderEvents.id, eventRowId));
    }

    // Ensure the organisation still exists (protect against deleted orgs).
    const [org] = await tx
      .select({
        id: schema.organization.id,
        name: schema.organization.name,
      })
      .from(schema.organization)
      .where(eq(schema.organization.id, organizationId))
      .limit(1);
    if (!org) {
      await tx
        .update(schema.paymentProviderEvents)
        .set({ status: "ignored", summary: "Organisation not found" })
        .where(eq(schema.paymentProviderEvents.id, eventRowId));
      return { applied: false, duplicate: false, status: "ignored" as const };
    }

    const customerId = event.providerCustomerId ?? `org:${organizationId}`;
    const prefixedCustomerId = `${event.provider}:${customerId}`;

    // Keep billing_customers mapped for Customer Portal lookups.
    await tx
      .insert(schema.billingCustomers)
      .values({
        organizationId,
        stripeCustomerId: prefixedCustomerId,
        provider: event.provider,
        providerCustomerId: customerId,
      })
      .onConflictDoUpdate({
        target: schema.billingCustomers.organizationId,
        set: {
          provider: event.provider,
          providerCustomerId: customerId,
        },
      });

    if (
      (event.type === "subscription.upserted" ||
        event.type === "subscription.canceled") &&
      subId
    ) {
      const [existing] = await tx
        .select()
        .from(schema.subscriptions)
        .where(eq(schema.subscriptions.id, subId))
        .limit(1);

      // Out-of-order guard: never overwrite newer subscription state.
      if (existing && existing.stripeEventAt.getTime() > at.getTime()) {
        return { applied: true, duplicate: false, status: "applied" as const };
      }

      const nextStatus =
        event.type === "subscription.canceled"
          ? "canceled"
          : (event.status ?? existing?.status ?? "active");
      const nextPlan: PaidPlanId | null =
        event.plan ??
        (existing?.plan
          ? (paidPlanIdSchema.safeParse(existing.plan).data ?? null)
          : null);
      const nextInterval = event.interval ?? existing?.priceInterval ?? "month";
      const nextAmount = event.amountMinor ?? existing?.priceAmount ?? null;
      const nextCurrency =
        event.currency?.toLowerCase() ?? existing?.priceCurrency ?? "gbp";
      const nextQty = event.quantity ?? existing?.quantity ?? 1;

      await tx
        .insert(schema.subscriptions)
        .values({
          id: subId,
          organizationId,
          provider: event.provider,
          stripeCustomerId: prefixedCustomerId,
          stripePriceId: event.providerPriceId ?? null,
          plan: nextPlan,
          status: nextStatus,
          quantity: nextQty,
          priceInterval: nextInterval,
          priceIntervalCount: 1,
          priceAmount: nextAmount,
          priceCurrency: nextCurrency,
          cancelAtPeriodEnd:
            event.cancelAtPeriodEnd ?? nextStatus === "canceled",
          canceledAt:
            asDate(event.canceledAt) ?? (nextStatus === "canceled" ? at : null),
          endedAt:
            asDate(event.endedAt) ?? (nextStatus === "canceled" ? at : null),
          trialStart: asDate(event.trialStart),
          trialEnd: asDate(event.trialEnd),
          currentPeriodStart: asDate(event.currentPeriodStart),
          currentPeriodEnd: asDate(event.currentPeriodEnd),
          paymentFailedAt:
            nextStatus === "past_due" || nextStatus === "unpaid"
              ? (existing?.paymentFailedAt ?? at)
              : isEntitled(nextStatus)
                ? null
                : (existing?.paymentFailedAt ?? null),
          stripeEventAt: at,
        })
        .onConflictDoUpdate({
          target: schema.subscriptions.id,
          set: {
            provider: event.provider,
            stripePriceId:
              event.providerPriceId ?? existing?.stripePriceId ?? null,
            plan: nextPlan,
            status: nextStatus,
            quantity: nextQty,
            priceInterval: nextInterval,
            priceAmount: nextAmount,
            priceCurrency: nextCurrency,
            cancelAtPeriodEnd:
              event.cancelAtPeriodEnd ??
              (nextStatus === "canceled"
                ? true
                : (existing?.cancelAtPeriodEnd ?? false)),
            canceledAt:
              (nextStatus === "active" || nextStatus === "trialing") &&
              !(event.cancelAtPeriodEnd ?? false)
                ? null
                : (asDate(event.canceledAt) ??
                  existing?.canceledAt ??
                  (nextStatus === "canceled" ? at : null)),
            endedAt:
              nextStatus === "active" || nextStatus === "trialing"
                ? null
                : (asDate(event.endedAt) ??
                  existing?.endedAt ??
                  (nextStatus === "canceled" ? at : null)),
            trialStart:
              asDate(event.trialStart) ?? existing?.trialStart ?? null,
            trialEnd: asDate(event.trialEnd) ?? existing?.trialEnd ?? null,
            currentPeriodStart:
              asDate(event.currentPeriodStart) ??
              existing?.currentPeriodStart ??
              null,
            currentPeriodEnd:
              asDate(event.currentPeriodEnd) ??
              existing?.currentPeriodEnd ??
              null,
            paymentFailedAt:
              nextStatus === "past_due" || nextStatus === "unpaid"
                ? (existing?.paymentFailedAt ?? at)
                : nextStatus === "active" || nextStatus === "trialing"
                  ? null
                  : (existing?.paymentFailedAt ?? null),
            stripeEventAt: at,
          },
        });

      const changed =
        !existing ||
        existing.status !== nextStatus ||
        existing.plan !== nextPlan ||
        existing.priceAmount !== nextAmount ||
        existing.quantity !== nextQty;

      if (changed) {
        await tx
          .insert(schema.subscriptionChanges)
          .values({
            eventId: compositeEventId,
            subscriptionId: subId,
            organizationId,
            at,
            startedAt: existing?.createdAt ?? at,
            previousStatus: existing?.status ?? null,
            previousPlan: existing?.plan ?? null,
            previousInterval: existing?.priceInterval ?? null,
            previousIntervalCount: existing?.priceIntervalCount ?? null,
            previousAmount: existing?.priceAmount ?? null,
            previousCurrency: existing?.priceCurrency ?? null,
            previousQuantity: existing?.quantity ?? null,
            status: nextStatus,
            plan: nextPlan,
            interval: nextInterval,
            intervalCount: 1,
            amount: nextAmount,
            currency: nextCurrency,
            quantity: nextQty,
          })
          .onConflictDoNothing();

        const beforePlan = existing
          ? resolvePlan({ plan: existing.plan, status: existing.status })
          : "free";
        const afterPlan = resolvePlan({ plan: nextPlan, status: nextStatus });

        if (beforePlan !== afterPlan && hooks.planChanged?.length) {
          for (const listener of hooks.planChanged) {
            await listener(
              {
                eventId: compositeEventId,
                organizationId,
                from: { plan: beforePlan, seats: existing?.quantity ?? null },
                to: { plan: afterPlan, seats: nextQty },
              },
              tx,
              hookContext,
            );
          }
        }
      }
    } else if (event.type === "payment.succeeded") {
      if (subId) {
        const [existingSub] = await tx
          .select({
            status: schema.subscriptions.status,
            stripeEventAt: schema.subscriptions.stripeEventAt,
            priceAmount: schema.subscriptions.priceAmount,
            priceCurrency: schema.subscriptions.priceCurrency,
          })
          .from(schema.subscriptions)
          .where(eq(schema.subscriptions.id, subId))
          .limit(1);
        if (
          existingSub &&
          existingSub.stripeEventAt.getTime() <= at.getTime()
        ) {
          await tx
            .update(schema.subscriptions)
            .set({
              paymentFailedAt: null,
              ...(existingSub.status === "past_due" ||
              existingSub.status === "unpaid"
                ? { status: "active" }
                : {}),
              ...(existingSub.priceAmount === null &&
              event.amountMinor != null &&
              event.amountMinor > 0
                ? { priceAmount: event.amountMinor }
                : {}),
              ...(event.currency
                ? { priceCurrency: event.currency.toLowerCase() }
                : {}),
              stripeEventAt: at,
            })
            .where(eq(schema.subscriptions.id, subId));
        }
      }
      if (hooks.invoicePaid?.length && (event.amountMinor ?? 0) > 0) {
        for (const listener of hooks.invoicePaid) {
          await listener(
            {
              eventId: compositeEventId,
              invoiceId: event.invoiceId ?? compositeEventId,
              organizationId,
              stripeCustomerId: prefixedCustomerId,
              subscriptionId: subId,
              plan: event.plan ?? null,
              amountPaid: event.amountMinor ?? 0,
              tax: 0,
              currency: (event.currency ?? "gbp").toLowerCase(),
              billingReason: "subscription_cycle",
              paidAt: at,
              promotionCodes: [],
            },
            tx,
            hookContext,
          );
        }
      }
    } else if (event.type === "payment.failed") {
      if (subId) {
        const [existingSub] = await tx
          .select({
            status: schema.subscriptions.status,
            stripeEventAt: schema.subscriptions.stripeEventAt,
          })
          .from(schema.subscriptions)
          .where(eq(schema.subscriptions.id, subId))
          .limit(1);
        if (
          existingSub &&
          existingSub.stripeEventAt.getTime() <= at.getTime() &&
          existingSub.status !== "canceled"
        ) {
          await tx
            .update(schema.subscriptions)
            .set({ paymentFailedAt: at, status: "past_due", stripeEventAt: at })
            .where(eq(schema.subscriptions.id, subId));
        }
      }
      if (hooks.invoicePaymentFailed?.length) {
        for (const listener of hooks.invoicePaymentFailed) {
          await listener(
            {
              eventId: compositeEventId,
              invoiceId: event.invoiceId ?? compositeEventId,
              organizationId,
              organizationName: org.name,
              amountDue: event.amountMinor ?? 0,
              currency: (event.currency ?? "gbp").toLowerCase(),
            },
            tx,
            hookContext,
          );
        }
      }
    } else if (event.type === "payment.refunded") {
      if (hooks.invoiceRefunded?.length && event.invoiceId) {
        for (const listener of hooks.invoiceRefunded) {
          await listener(
            {
              eventId: compositeEventId,
              invoiceId: event.invoiceId,
              organizationId,
              reason: "refund",
              chargeId: compositeEventId,
              amount: event.amountMinor ?? 0,
              amountRefunded: event.amountMinor ?? 0,
              currency: (event.currency ?? "gbp").toLowerCase(),
              fullyRefunded,
              refundedAt: at,
            },
            tx,
            hookContext,
          );
        }
      }
    }

    return { applied: true, duplicate: false, status: "applied" as const };
  });

  if (result.applied) {
    for (const fn of afterCommit) {
      try {
        fn();
      } catch (error) {
        options.logger?.warn(
          {
            provider: event.provider,
            externalEventId: event.externalEventId,
            errorName: error instanceof Error ? error.name : "Error",
          },
          "Post-commit billing hook failed",
        );
      }
    }
  }

  return { ...result, afterCommit };
}
