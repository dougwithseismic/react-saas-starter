/*
 * Cancellation exit survey, pause-subscription save offer, and admin retention
 * analytics (PRD 165). Never writes `subscriptions` directly: pausing calls
 * Stripe (`pause_collection`), cancelling opens Stripe's Billing Portal cancel
 * step, and Stripe's webhook remains the sole writer of subscription state.
 */
import { randomUUID } from "node:crypto";
import {
  type AdminRetentionReport,
  type CancelReason,
  cancelReasons,
  isSampleData,
  planCurrency,
  type RetentionActionInput,
  type RetentionActionResult,
  type RetentionOutcome,
} from "@repo/contracts";
import { type Database, desc, eq, schema, sql } from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { organizationSubscriptions } from "./queries.js";

const { cancellationFeedback, dunningNotices, organization } = schema;
const PAUSE_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

function monthlyMinorOf(sub: {
  priceAmount: number | null;
  priceInterval: string | null;
  priceIntervalCount: number | null;
  quantity: number | null;
}): number {
  const unit = sub.priceAmount ?? 0;
  const qty = sub.quantity ?? 1;
  const total = unit * qty;
  if (total <= 0) return 0;
  const count = Math.max(1, sub.priceIntervalCount ?? 1);
  if (sub.priceInterval === "year") return Math.round(total / (12 * count));
  if (sub.priceInterval === "week")
    return Math.round((total * 52) / (12 * count));
  if (sub.priceInterval === "day") return Math.round((total * 30) / count);
  return Math.round(total / count);
}

export type RetentionDeps = {
  now?: () => Date;
  pauseAtStripe: (input: {
    subscriptionId: string;
    resumesAt: Date;
    idempotencyKey: string;
  }) => Promise<void>;
  openCancelPortal: (
    organizationId: string,
    userId: string,
    returnPath?: string,
  ) => Promise<string>;
  assertManager: (organizationId: string, userId: string) => Promise<void>;
};

export function createRetention(db: Database, deps: RetentionDeps) {
  const now = deps.now ?? (() => new Date());

  async function recordAndAct(
    organizationId: string,
    userId: string,
    input: RetentionActionInput,
  ): Promise<RetentionActionResult> {
    await deps.assertManager(organizationId, userId);
    const { open } = await organizationSubscriptions(db, organizationId);
    if (!open) {
      throw new HTTPException(409, {
        message: "There's no active subscription to change.",
      });
    }
    if (isSampleData(open.stripeCustomerId)) {
      throw new HTTPException(400, {
        message:
          "Sample subscriptions in the demo can't be paused or cancelled.",
      });
    }

    const monthlyValue = monthlyMinorOf(open);
    const currency = (open.priceCurrency ?? planCurrency).toLowerCase();
    const at = now();
    let outcome: RetentionOutcome;
    let resumesAt: string | null = null;
    let portalUrl: string | null = null;

    if (input.action === "pause") {
      const resumeDate = new Date(at.getTime() + PAUSE_DAYS * DAY_MS);
      await deps.pauseAtStripe({
        subscriptionId: open.id,
        resumesAt: resumeDate,
        idempotencyKey: `pause-${open.id}-${at.toISOString().slice(0, 10)}`,
      });
      outcome = "paused";
      resumesAt = resumeDate.toISOString();
    } else if (input.action === "cancel") {
      portalUrl = await deps.openCancelPortal(
        organizationId,
        userId,
        input.returnPath,
      );
      outcome = "proceeded_to_cancel";
    } else {
      outcome = "kept";
    }

    await db.insert(cancellationFeedback).values({
      id: `cfb_${randomUUID().replaceAll("-", "").slice(0, 20)}`,
      organizationId,
      userId,
      subscriptionId: open.id,
      plan: open.plan ?? "unknown",
      monthlyValue,
      currency,
      reason: input.reason,
      comment: input.comment?.trim() || null,
      offerShown: "pause_1_month",
      outcome,
      createdAt: at,
    });

    return { outcome, resumesAt, portalUrl };
  }

  async function adminReport(): Promise<AdminRetentionReport> {
    const [feedbackRows, dunningRows, [activeCount]] = await Promise.all([
      db
        .select({
          id: cancellationFeedback.id,
          organizationId: cancellationFeedback.organizationId,
          organizationName: organization.name,
          plan: cancellationFeedback.plan,
          monthlyValue: cancellationFeedback.monthlyValue,
          currency: cancellationFeedback.currency,
          reason: cancellationFeedback.reason,
          comment: cancellationFeedback.comment,
          outcome: cancellationFeedback.outcome,
          createdAt: cancellationFeedback.createdAt,
        })
        .from(cancellationFeedback)
        .innerJoin(
          organization,
          eq(organization.id, cancellationFeedback.organizationId),
        )
        .orderBy(desc(cancellationFeedback.createdAt))
        .limit(100),
      db
        .select({
          id: dunningNotices.id,
          organizationId: dunningNotices.organizationId,
          organizationName: organization.name,
          invoiceId: dunningNotices.invoiceId,
          step: dunningNotices.step,
          amountDue: dunningNotices.amountDue,
          currency: dunningNotices.currency,
          status: dunningNotices.status,
          dueAt: dunningNotices.dueAt,
          sentAt: dunningNotices.sentAt,
          cancelledAt: dunningNotices.cancelledAt,
        })
        .from(dunningNotices)
        .innerJoin(
          organization,
          eq(organization.id, dunningNotices.organizationId),
        )
        .orderBy(desc(dunningNotices.createdAt))
        .limit(100),
      db
        .select({
          count: sql<number>`count(distinct ${dunningNotices.invoiceId})::int`,
        })
        .from(dunningNotices)
        .where(eq(dunningNotices.status, "pending")),
    ]);

    const reasonMap = new Map<CancelReason, { count: number; saved: number }>(
      cancelReasons.map((reason) => [reason, { count: 0, saved: 0 }]),
    );
    let paused = 0;
    let kept = 0;
    let cancelled = 0;
    let savedMonthlyMinor = 0;

    for (const row of feedbackRows) {
      const isSaved = row.outcome === "paused" || row.outcome === "kept";
      if (row.outcome === "paused") paused += 1;
      else if (row.outcome === "kept") kept += 1;
      else cancelled += 1;
      if (isSaved) savedMonthlyMinor += row.monthlyValue;
      const bucket = reasonMap.get(row.reason as CancelReason);
      if (bucket) {
        bucket.count += 1;
        if (isSaved) bucket.saved += 1;
      }
    }

    const surveys = feedbackRows.length;
    const saved = paused + kept;
    const saveRate =
      surveys > 0 ? Math.round((saved / surveys) * 1000) / 10 : 0;

    return {
      surveys,
      saved,
      paused,
      kept,
      cancelled,
      saveRate,
      savedMonthlyMinor,
      currency: feedbackRows[0]?.currency ?? planCurrency.toLowerCase(),
      activeDunning: activeCount?.count ?? 0,
      byReason: cancelReasons.map((reason) => ({
        reason,
        ...(reasonMap.get(reason) ?? { count: 0, saved: 0 }),
      })),
      recentFeedback: feedbackRows.map((row) => ({
        ...row,
        reason: row.reason as CancelReason,
        outcome: row.outcome as RetentionOutcome,
        createdAt: row.createdAt.toISOString(),
      })),
      recentDunning: dunningRows.map((row) => ({
        ...row,
        status:
          row.status as AdminRetentionReport["recentDunning"][number]["status"],
        dueAt: row.dueAt.toISOString(),
        sentAt: row.sentAt?.toISOString() ?? null,
        cancelledAt: row.cancelledAt?.toISOString() ?? null,
      })),
    };
  }

  return { recordAndAct, adminReport };
}

export type Retention = ReturnType<typeof createRetention>;
