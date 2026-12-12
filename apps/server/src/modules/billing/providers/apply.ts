import { randomUUID } from "node:crypto";
import {
  isEntitled,
  type NormalizedBillingEvent,
  type PaidPlanId,
  paidPlanIdSchema,
  resolvePlan,
} from "@repo/contracts";
import { type Database, eq, schema } from "@repo/db";
import type { Logger } from "../../../lib/logger.js";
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
  } = {},
): Promise<ApplyNormalizedEventResult> {
  const now = options.now ?? (() => new Date());
  const hooks = options.hooks ?? {};
  const at = asDate(event.occurredAt) ?? now();
  const afterCommit: Array<() => void> = [];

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
        status: event.organizationId ? "applied" : "ignored",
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

    const organizationId = event.organizationId;
    if (!organizationId) {
      return { applied: false, duplicate: false, status: "ignored" as const };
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

    const customerId =
      event.providerCustomerId ?? `${event.provider}:org:${organizationId}`;

    // Keep billing_customers mapped for Customer Portal lookups.
    await tx
      .insert(schema.billingCustomers)
      .values({
        organizationId,
        stripeCustomerId: `${event.provider}:${customerId}`,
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

    const hookContext = {
      afterCommit: (fn: () => void) => {
        afterCommit.push(fn);
      },
    };
    const compositeEventId = `${event.provider}:${event.externalEventId}`;

    const subId = event.providerSubscriptionId
      ? `${event.provider}:${event.providerSubscriptionId}`
      : null;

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
          stripeCustomerId: `${event.provider}:${customerId}`,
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
              event.cancelAtPeriodEnd ?? existing?.cancelAtPeriodEnd ?? false,
            canceledAt:
              asDate(event.canceledAt) ??
              existing?.canceledAt ??
              (nextStatus === "canceled" ? at : null),
            endedAt:
              asDate(event.endedAt) ??
              existing?.endedAt ??
              (nextStatus === "canceled" ? at : null),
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
        await tx
          .update(schema.subscriptions)
          .set({ paymentFailedAt: null, stripeEventAt: at })
          .where(eq(schema.subscriptions.id, subId));
      }
      if (hooks.invoicePaid?.length && (event.amountMinor ?? 0) > 0) {
        for (const listener of hooks.invoicePaid) {
          await listener(
            {
              eventId: compositeEventId,
              invoiceId: event.invoiceId ?? compositeEventId,
              organizationId,
              stripeCustomerId: `${event.provider}:${customerId}`,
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
        await tx
          .update(schema.subscriptions)
          .set({ paymentFailedAt: at, status: "past_due", stripeEventAt: at })
          .where(eq(schema.subscriptions.id, subId));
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
              fullyRefunded: true,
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
