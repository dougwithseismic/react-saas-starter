/*
 * Automated failed-payment dunning (PRD 165): three escalating emails per
 * failed invoice (Day 0, Day 3, Day 7). Rows are inserted idempotently inside
 * Stripe's webhook transaction on `invoice.payment_failed`, and every pending
 * notice for that organisation is cancelled automatically when `invoice.paid`
 * arrives or when the organisation drops back to Free.
 */
import { randomUUID } from "node:crypto";
import {
  type DunningStep,
  dunningDelaysDays,
  dunningSteps,
} from "@repo/contracts";
import { and, asc, type Database, eq, inArray, lte, schema } from "@repo/db";
import type { Environment } from "../../config/env.js";
import type { Logger } from "../../lib/logger.js";
import { createTemplateEmail, emailConfigured } from "../auth/email.js";
import type { BillingHooks } from "./hooks.js";

const { dunningNotices, member, organization, user } = schema;
const DAY_MS = 24 * 60 * 60 * 1000;

export type DunningEmailSender = (
  to: string,
  data: {
    name?: string;
    subject: string;
    body: string;
    ctaLabel?: string;
    url?: string;
  },
) => Promise<void>;

export type DunningDeps = {
  sendNotice?: DunningEmailSender | null;
  emailReady?: boolean;
  logger?: Pick<Logger, "warn">;
  now?: () => Date;
};

function formatAmount(minor: number, currency: string) {
  try {
    return new Intl.NumberFormat("en-GB", {
      style: "currency",
      currency: currency.toUpperCase(),
    }).format(minor / 100);
  } catch {
    return `${(minor / 100).toFixed(2)} ${currency.toUpperCase()}`;
  }
}

export function dunningCopy(
  step: DunningStep,
  orgName: string,
  amountDue: number,
  currency: string,
): { subject: string; body: string; ctaLabel: string } {
  const formatted = formatAmount(amountDue, currency);
  if (step === 1) {
    return {
      subject: `Action needed: payment failed for ${orgName}`,
      body: `We couldn't collect your ${formatted} payment for ${orgName}. Your access stays active while Stripe retries, so update your payment method now to avoid any interruption.`,
      ctaLabel: "Update payment method",
    };
  }
  if (step === 2) {
    return {
      subject: `Reminder: ${orgName}'s payment is still overdue`,
      body: `Your ${formatted} invoice for ${orgName} is still unpaid. Please update your card on the Billing page so your workspace stays on its current plan.`,
      ctaLabel: "Update payment method",
    };
  }
  return {
    subject: `Final notice: update your card to keep ${orgName}'s plan`,
    body: `This is a final reminder that your ${formatted} payment for ${orgName} hasn't gone through yet. Update your payment method now before Stripe cancels the subscription.`,
    ctaLabel: "Update payment method",
  };
}

export function createDunning(
  db: Database,
  env: Environment,
  deps: DunningDeps = {},
) {
  const logger = deps.logger ?? { warn() {} };
  const now = deps.now ?? (() => new Date());
  const ready = deps.emailReady ?? emailConfigured(env);
  const templateEmail =
    deps.sendNotice === undefined ? createTemplateEmail(env) : null;
  const sendNotice: DunningEmailSender | null =
    deps.sendNotice !== undefined
      ? deps.sendNotice
      : templateEmail
        ? (to, data) => templateEmail("notice", to, data)
        : null;

  async function tick(): Promise<{ sent: number; failed: number }> {
    if (!ready || !sendNotice) return { sent: 0, failed: 0 };
    const at = now();
    const due = await db
      .select({
        id: dunningNotices.id,
        organizationId: dunningNotices.organizationId,
        invoiceId: dunningNotices.invoiceId,
        step: dunningNotices.step,
        amountDue: dunningNotices.amountDue,
        currency: dunningNotices.currency,
        orgName: organization.name,
      })
      .from(dunningNotices)
      .innerJoin(
        organization,
        eq(organization.id, dunningNotices.organizationId),
      )
      .where(
        and(
          eq(dunningNotices.status, "pending"),
          lte(dunningNotices.dueAt, at),
        ),
      )
      .orderBy(asc(dunningNotices.dueAt))
      .limit(25);

    let sent = 0;
    let failed = 0;

    for (const notice of due) {
      // Optimistic claim so two replicas never double-send the same notice.
      const claimed = await db
        .update(dunningNotices)
        .set({ status: "sent", sentAt: at })
        .where(
          and(
            eq(dunningNotices.id, notice.id),
            eq(dunningNotices.status, "pending"),
          ),
        )
        .returning({ id: dunningNotices.id });
      if (!claimed.length) continue;

      try {
        const owners = await db
          .select({ email: user.email, name: user.name })
          .from(member)
          .innerJoin(user, eq(user.id, member.userId))
          .where(
            and(
              eq(member.organizationId, notice.organizationId),
              inArray(member.role, ["owner", "admin"]),
            ),
          );
        const step = (
          notice.step === 1 || notice.step === 2 || notice.step === 3
            ? notice.step
            : 1
        ) as DunningStep;
        const copy = dunningCopy(
          step,
          notice.orgName,
          notice.amountDue,
          notice.currency,
        );
        const url = `${env.APP_ORIGIN}/organisation/billing`;
        for (const recipient of owners) {
          await sendNotice(recipient.email, {
            name: recipient.name ?? undefined,
            subject: copy.subject,
            body: copy.body,
            ctaLabel: copy.ctaLabel,
            url,
          });
        }
        sent += 1;
      } catch (error) {
        failed += 1;
        const message =
          error instanceof Error ? error.message.slice(0, 300) : "Send failed";
        await db
          .update(dunningNotices)
          .set({ status: "failed", sentAt: null, lastError: message })
          .where(eq(dunningNotices.id, notice.id));
        logger.warn(
          {
            noticeId: notice.id,
            organizationId: notice.organizationId,
            errorName: error instanceof Error ? error.name : "Error",
          },
          "Sending failed-payment dunning email failed",
        );
      }
    }

    return { sent, failed };
  }

  const hooks: BillingHooks = {
    invoicePaymentFailed: [
      async (event, tx, { afterCommit }) => {
        const at = now();
        await tx
          .insert(dunningNotices)
          .values(
            dunningSteps.map((step) => ({
              id: `dun_${randomUUID().replaceAll("-", "").slice(0, 20)}`,
              organizationId: event.organizationId,
              invoiceId: event.invoiceId,
              step,
              amountDue: event.amountDue,
              currency: event.currency,
              status: "pending",
              dueAt: new Date(at.getTime() + dunningDelaysDays[step] * DAY_MS),
              createdAt: at,
            })),
          )
          .onConflictDoNothing();
        afterCommit(() => {
          void tick().catch((error) =>
            logger.warn(
              { errorName: error instanceof Error ? error.name : "Error" },
              "Immediate dunning tick failed; the scheduled sweep retries",
            ),
          );
        });
      },
    ],
    invoicePaid: [
      async (event, tx) => {
        await tx
          .update(dunningNotices)
          .set({ status: "cancelled", cancelledAt: now() })
          .where(
            and(
              eq(dunningNotices.organizationId, event.organizationId),
              eq(dunningNotices.status, "pending"),
            ),
          );
      },
    ],
    planChanged: [
      async (event, tx) => {
        if (event.to.plan !== "free") return;
        await tx
          .update(dunningNotices)
          .set({ status: "cancelled", cancelledAt: now() })
          .where(
            and(
              eq(dunningNotices.organizationId, event.organizationId),
              eq(dunningNotices.status, "pending"),
            ),
          );
      },
    ],
  };

  return { hooks, tick };
}

export type Dunning = ReturnType<typeof createDunning>;
