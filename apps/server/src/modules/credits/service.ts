import { randomUUID } from "node:crypto";
import {
  type AdminCreditAdjustResponse,
  type AdminCreditLedgerEntry,
  type AdminCreditsOverview,
  type CreditLedgerEntry,
  type CreditLedgerKind,
  type CreditLedgerPage,
  type CreditSummary,
  type CreditTopUpPack,
  type CreditTopUpPackId,
  creditLedgerKindSchema,
  creditPackById,
  creditPlanAllowances,
  creditTopUpPackIdSchema,
  creditTopUpPackList,
  defaultLowBalanceThreshold,
  formatCredits,
  insufficientCreditsCode,
  monthlyAllowanceFor,
  type PaidPlanId,
  type PlanId,
  paidPlanIdSchema,
  plans,
  resolvePlan,
} from "@repo/contracts";
import {
  and,
  asc,
  count,
  type Database,
  desc,
  eq,
  gte,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type Stripe from "stripe";
import type { Logger } from "../../lib/logger.js";
import type { BillingHooks, BillingTransaction } from "../billing/hooks.js";
import { organizationSubscriptions } from "../billing/queries.js";
import type { Notifications } from "../notifications/service.js";

const { creditBalances, creditLedger, member, organization, subscriptions } =
  schema;

type Runner = Database | BillingTransaction;
type LedgerRow = typeof creditLedger.$inferSelect;

export type CreditMutationInput = {
  organizationId: string;
  amount: number;
  reason: string;
  idempotencyKey?: string;
  actorUserId?: string | null;
  metadata?: Record<string, unknown>;
};

export type GrantCreditsInput = CreditMutationInput & {
  kind?: Extract<CreditLedgerKind, "grant" | "topup">;
};

export type CreditMutationResult = {
  balance: number;
  entry: CreditLedgerEntry;
  deduplicated: boolean;
};

/** Compact credit wallet client exposed on `ctx.credits` in `defineApp`. */
export type CreditsClient = {
  balance(organizationId: string): Promise<number>;
  spend(input: CreditMutationInput): Promise<CreditMutationResult>;
  grant(input: GrantCreditsInput): Promise<CreditMutationResult>;
  refund(input: CreditMutationInput): Promise<CreditMutationResult>;
};

export type CreditsOptions = {
  now?: () => Date;
  logger?: Pick<Logger, "warn" | "error">;
  notify?: Notifications["notify"];
  topUpConfigured?: () => boolean;
  startTopUpCheckout?: (input: {
    organizationId: string;
    user: { id: string; email: string };
    pack: CreditTopUpPack;
    returnPath?: string;
  }) => Promise<{ id: string; url: string }>;
};

const prefixed = (prefix: string) =>
  `${prefix}_${randomUUID().replaceAll("-", "")}`;

function utcYearMonth(date: Date): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

function toEntry(row: LedgerRow): CreditLedgerEntry {
  const parsedKind = creditLedgerKindSchema.safeParse(row.kind);
  return {
    id: row.id,
    organizationId: row.organizationId,
    kind: parsedKind.success ? parsedKind.data : "adjustment",
    delta: row.delta,
    balanceAfter: row.balanceAfter,
    reason: row.reason,
    idempotencyKey: row.idempotencyKey ?? null,
    actorUserId: row.actorUserId ?? null,
    metadata: (row.metadata as Record<string, unknown> | null) ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

function isForeignKeyViolation(error: unknown): boolean {
  const direct = (error as { code?: unknown } | null)?.code;
  const nested = (error as { cause?: { code?: unknown } } | null)?.cause?.code;
  return direct === "23503" || nested === "23503";
}

function assertPositiveInt(amount: number, label: string) {
  if (!Number.isInteger(amount) || amount <= 0) {
    throw new HTTPException(400, {
      message: `${label} must be a positive whole number`,
    });
  }
}

export function createCredits(db: Database, options: CreditsOptions = {}) {
  const now = options.now ?? (() => new Date());
  const logger = options.logger;
  const notify = options.notify;
  const topUpConfigured = options.topUpConfigured ?? (() => false);
  const startTopUpCheckout = options.startTopUpCheckout;

  async function inTransaction<T>(
    tx: BillingTransaction | undefined,
    work: (runner: Runner) => Promise<T>,
  ): Promise<T> {
    if (tx) return work(tx);
    return db.transaction((inner) => work(inner));
  }

  /**
   * Ensures a `credit_balances` row exists for the organisation and locks it
   * (`SELECT ... FOR UPDATE`) for the remainder of the current transaction.
   */
  async function lockBalanceRow(runner: Runner, organizationId: string) {
    try {
      await runner
        .insert(creditBalances)
        .values({ organizationId })
        .onConflictDoNothing();
    } catch (error) {
      if (isForeignKeyViolation(error)) {
        throw new HTTPException(404, { message: "Organisation not found" });
      }
      throw error;
    }
    const [row] = await runner
      .select()
      .from(creditBalances)
      .where(eq(creditBalances.organizationId, organizationId))
      .for("update");
    if (!row) {
      throw new HTTPException(404, { message: "Organisation not found" });
    }
    return row;
  }

  async function findIdempotentEntry(
    runner: Runner,
    organizationId: string,
    idempotencyKey: string | undefined,
  ): Promise<LedgerRow | null> {
    if (!idempotencyKey) return null;
    const [existing] = await runner
      .select()
      .from(creditLedger)
      .where(
        and(
          eq(creditLedger.organizationId, organizationId),
          eq(creditLedger.idempotencyKey, idempotencyKey),
        ),
      )
      .limit(1);
    return existing ?? null;
  }

  async function membership(organizationId: string, userId: string) {
    const [row] = await db
      .select({ role: member.role, name: organization.name })
      .from(member)
      .innerJoin(organization, eq(organization.id, member.organizationId))
      .where(
        and(
          eq(member.organizationId, organizationId),
          eq(member.userId, userId),
        ),
      )
      .limit(1);
    if (!row) {
      throw new HTTPException(403, {
        message: "You are not a member of this organisation",
      });
    }
    const roles = row.role.split(",");
    return {
      name: row.name,
      canManage: roles.includes("owner") || roles.includes("admin"),
    };
  }

  async function notifyOwnersLowBalance(
    organizationId: string,
    balance: number,
    threshold: number,
  ) {
    if (!notify) return;
    try {
      const rows = await db
        .select({
          userId: member.userId,
          role: member.role,
          orgName: organization.name,
        })
        .from(member)
        .innerJoin(organization, eq(organization.id, member.organizationId))
        .where(eq(member.organizationId, organizationId));
      const owners = rows.filter((row) =>
        row.role.split(",").includes("owner"),
      );
      const href = `/organisation/billing?organisationId=${encodeURIComponent(organizationId)}`;
      await Promise.all(
        owners.map((owner) =>
          notify({
            userId: owner.userId,
            organizationId,
            category: "billing",
            title: `Low credit balance for ${owner.orgName}`,
            body: `Your workspace has ${formatCredits(balance)} remaining (below the ${threshold} credit threshold). Top up in Billing to avoid interruptions.`,
            href,
            sendEmail: false,
          }).catch((error) => {
            logger?.warn(
              {
                organizationId,
                userId: owner.userId,
                errorName: error instanceof Error ? error.name : "Error",
              },
              "Credits: failed to send low-balance notification",
            );
          }),
        ),
      );
    } catch (error) {
      logger?.warn(
        {
          organizationId,
          errorName: error instanceof Error ? error.name : "Error",
        },
        "Credits: failed to look up owners for low-balance alert",
      );
    }
  }

  async function getBalance(organizationId: string): Promise<number> {
    const [row] = await db
      .select({ balance: creditBalances.balance })
      .from(creditBalances)
      .where(eq(creditBalances.organizationId, organizationId))
      .limit(1);
    return row?.balance ?? 0;
  }

  async function grantCredits(
    input: GrantCreditsInput,
    tx?: BillingTransaction,
  ): Promise<CreditMutationResult> {
    assertPositiveInt(input.amount, "Credit amount");
    const kind = input.kind ?? "grant";
    const reason = input.reason.trim();
    if (!reason) {
      throw new HTTPException(400, { message: "Credit reason is required" });
    }
    const at = now();
    return inTransaction(tx, async (runner) => {
      const row = await lockBalanceRow(runner, input.organizationId);
      const existing = await findIdempotentEntry(
        runner,
        input.organizationId,
        input.idempotencyKey,
      );
      if (existing) {
        return {
          balance: existing.balanceAfter,
          entry: toEntry(existing),
          deduplicated: true,
        };
      }
      const balanceAfter = row.balance + input.amount;
      const lifetimeGranted = row.lifetimeGranted + input.amount;
      const lowBalanceAlertedAt =
        balanceAfter > row.lowBalanceThreshold ? null : row.lowBalanceAlertedAt;
      await runner
        .update(creditBalances)
        .set({
          balance: balanceAfter,
          lifetimeGranted,
          lowBalanceAlertedAt,
          updatedAt: at,
        })
        .where(eq(creditBalances.organizationId, input.organizationId));
      const [inserted] = await runner
        .insert(creditLedger)
        .values({
          id: prefixed("crd"),
          organizationId: input.organizationId,
          kind,
          delta: input.amount,
          balanceAfter,
          reason,
          idempotencyKey: input.idempotencyKey ?? null,
          actorUserId: input.actorUserId ?? null,
          metadata: input.metadata ?? null,
          createdAt: at,
        })
        .returning();
      if (!inserted) {
        throw new Error("Failed to insert credit ledger entry");
      }
      return {
        balance: balanceAfter,
        entry: toEntry(inserted),
        deduplicated: false,
      };
    });
  }

  async function spendCredits(
    input: CreditMutationInput,
    tx?: BillingTransaction,
  ): Promise<CreditMutationResult> {
    assertPositiveInt(input.amount, "Credit amount");
    const reason = input.reason.trim();
    if (!reason) {
      throw new HTTPException(400, { message: "Credit reason is required" });
    }
    const at = now();
    let alertPayload: { balance: number; threshold: number } | null = null;
    const result = await inTransaction(tx, async (runner) => {
      const row = await lockBalanceRow(runner, input.organizationId);
      const existing = await findIdempotentEntry(
        runner,
        input.organizationId,
        input.idempotencyKey,
      );
      if (existing) {
        return {
          balance: existing.balanceAfter,
          entry: toEntry(existing),
          deduplicated: true,
        };
      }
      if (row.balance < input.amount) {
        throw new HTTPException(402, {
          message: `Insufficient credits: ${row.balance} available, ${input.amount} required`,
          cause: {
            code: insufficientCreditsCode,
            balance: row.balance,
            required: input.amount,
          },
        });
      }
      const balanceAfter = row.balance - input.amount;
      const lifetimeSpent = row.lifetimeSpent + input.amount;
      const shouldAlert =
        balanceAfter <= row.lowBalanceThreshold &&
        row.lowBalanceAlertedAt === null;
      await runner
        .update(creditBalances)
        .set({
          balance: balanceAfter,
          lifetimeSpent,
          lowBalanceAlertedAt: shouldAlert ? at : row.lowBalanceAlertedAt,
          updatedAt: at,
        })
        .where(eq(creditBalances.organizationId, input.organizationId));
      const [inserted] = await runner
        .insert(creditLedger)
        .values({
          id: prefixed("crd"),
          organizationId: input.organizationId,
          kind: "debit",
          delta: -input.amount,
          balanceAfter,
          reason,
          idempotencyKey: input.idempotencyKey ?? null,
          actorUserId: input.actorUserId ?? null,
          metadata: input.metadata ?? null,
          createdAt: at,
        })
        .returning();
      if (!inserted) {
        throw new Error("Failed to insert credit ledger entry");
      }
      if (shouldAlert) {
        alertPayload = {
          balance: balanceAfter,
          threshold: row.lowBalanceThreshold,
        };
      }
      return {
        balance: balanceAfter,
        entry: toEntry(inserted),
        deduplicated: false,
      };
    });
    if (alertPayload) {
      const { balance, threshold } = alertPayload as {
        balance: number;
        threshold: number;
      };
      void notifyOwnersLowBalance(input.organizationId, balance, threshold);
    }
    return result;
  }

  async function refundCredits(
    input: CreditMutationInput,
    tx?: BillingTransaction,
  ): Promise<CreditMutationResult> {
    assertPositiveInt(input.amount, "Refund amount");
    const reason = input.reason.trim();
    if (!reason) {
      throw new HTTPException(400, { message: "Refund reason is required" });
    }
    const at = now();
    return inTransaction(tx, async (runner) => {
      const row = await lockBalanceRow(runner, input.organizationId);
      const existing = await findIdempotentEntry(
        runner,
        input.organizationId,
        input.idempotencyKey,
      );
      if (existing) {
        return {
          balance: existing.balanceAfter,
          entry: toEntry(existing),
          deduplicated: true,
        };
      }
      const balanceAfter = row.balance + input.amount;
      const spentReduction = Math.min(row.lifetimeSpent, input.amount);
      const grantAddition = input.amount - spentReduction;
      const lowBalanceAlertedAt =
        balanceAfter > row.lowBalanceThreshold ? null : row.lowBalanceAlertedAt;
      await runner
        .update(creditBalances)
        .set({
          balance: balanceAfter,
          lifetimeSpent: row.lifetimeSpent - spentReduction,
          lifetimeGranted: row.lifetimeGranted + grantAddition,
          lowBalanceAlertedAt,
          updatedAt: at,
        })
        .where(eq(creditBalances.organizationId, input.organizationId));
      const [inserted] = await runner
        .insert(creditLedger)
        .values({
          id: prefixed("crd"),
          organizationId: input.organizationId,
          kind: "refund",
          delta: input.amount,
          balanceAfter,
          reason,
          idempotencyKey: input.idempotencyKey ?? null,
          actorUserId: input.actorUserId ?? null,
          metadata: input.metadata ?? null,
          createdAt: at,
        })
        .returning();
      if (!inserted) {
        throw new Error("Failed to insert credit ledger entry");
      }
      return {
        balance: balanceAfter,
        entry: toEntry(inserted),
        deduplicated: false,
      };
    });
  }

  async function adjustCredits(input: {
    organizationId: string;
    delta: number;
    reason: string;
    actorUserId: string;
  }): Promise<AdminCreditAdjustResponse> {
    if (!Number.isInteger(input.delta) || input.delta === 0) {
      throw new HTTPException(400, {
        message: "Adjustment delta must be a non-zero integer",
      });
    }
    const reason = input.reason.trim();
    if (!reason) {
      throw new HTTPException(400, {
        message: "Enter a reason for this adjustment",
      });
    }
    const at = now();
    return db.transaction(async (runner) => {
      const row = await lockBalanceRow(runner, input.organizationId);
      const balanceAfter = row.balance + input.delta;
      if (balanceAfter < 0) {
        throw new HTTPException(400, {
          message: `Adjustment would reduce balance below zero (current balance: ${row.balance})`,
        });
      }
      const lifetimeGranted =
        input.delta > 0
          ? row.lifetimeGranted + input.delta
          : row.lifetimeGranted;
      const lifetimeSpent =
        input.delta < 0
          ? row.lifetimeSpent + Math.abs(input.delta)
          : row.lifetimeSpent;
      const lowBalanceAlertedAt =
        balanceAfter > row.lowBalanceThreshold ? null : row.lowBalanceAlertedAt;
      await runner
        .update(creditBalances)
        .set({
          balance: balanceAfter,
          lifetimeGranted,
          lifetimeSpent,
          lowBalanceAlertedAt,
          updatedAt: at,
        })
        .where(eq(creditBalances.organizationId, input.organizationId));
      const [inserted] = await runner
        .insert(creditLedger)
        .values({
          id: prefixed("crd"),
          organizationId: input.organizationId,
          kind: "adjustment",
          delta: input.delta,
          balanceAfter,
          reason,
          idempotencyKey: null,
          actorUserId: input.actorUserId,
          metadata: { source: "admin" },
          createdAt: at,
        })
        .returning();
      if (!inserted) {
        throw new Error("Failed to insert credit adjustment entry");
      }
      return {
        organizationId: input.organizationId,
        balance: balanceAfter,
        entry: toEntry(inserted),
      };
    });
  }

  async function grantMonthlyAllowance(
    organizationId: string,
    planId: PlanId,
    idempotencyKey: string,
    tx?: BillingTransaction,
  ): Promise<CreditMutationResult | null> {
    const allowance = creditPlanAllowances[planId];
    if (allowance.monthly <= 0) return null;
    return grantCredits(
      {
        organizationId,
        amount: allowance.monthly,
        kind: "grant",
        reason: `Monthly ${plans[planId].name} plan allowance`,
        idempotencyKey,
        metadata: { plan: planId, rollover: allowance.rollover },
      },
      tx,
    );
  }

  async function fulfillTopUp(
    session: Stripe.Checkout.Session,
    tx?: BillingTransaction,
  ): Promise<CreditMutationResult | null> {
    if (session.metadata?.kind !== "credit_topup") return null;
    if (session.payment_status !== "paid") return null;
    const organizationId =
      session.metadata.organizationId ?? session.client_reference_id ?? null;
    if (!organizationId) {
      logger?.warn(
        { sessionId: session.id },
        "Credits: top-up session missing organizationId in metadata",
      );
      return null;
    }
    const parsedPack = creditTopUpPackIdSchema.safeParse(
      session.metadata.packId,
    );
    const pack = parsedPack.success ? creditPackById(parsedPack.data) : null;
    const metadataCredits = Number.parseInt(session.metadata.credits ?? "", 10);
    const amount = pack?.credits ?? metadataCredits;
    if (!Number.isInteger(amount) || amount <= 0) {
      logger?.warn(
        { sessionId: session.id, packId: session.metadata.packId },
        "Credits: top-up session has invalid pack/credits metadata",
      );
      return null;
    }
    return grantCredits(
      {
        organizationId,
        amount,
        kind: "topup",
        reason: pack
          ? `Prepaid top-up (${pack.name})`
          : "Prepaid credit top-up",
        idempotencyKey: `stripe-topup:${session.id}`,
        actorUserId: session.metadata.userId ?? null,
        metadata: {
          packId: pack?.id ?? session.metadata.packId ?? null,
          stripeSessionId: session.id,
          amountTotal: session.amount_total ?? pack?.pricePence ?? null,
          currency: session.currency ?? pack?.currency.toLowerCase() ?? "gbp",
        },
      },
      tx,
    );
  }

  async function listLedger(
    organizationId: string,
    { limit = 25, offset = 0 }: { limit?: number; offset?: number } = {},
  ): Promise<CreditLedgerPage> {
    const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), 100);
    const safeOffset = Math.max(Math.trunc(offset), 0);
    const [rows, countRows] = await Promise.all([
      db
        .select()
        .from(creditLedger)
        .where(eq(creditLedger.organizationId, organizationId))
        .orderBy(desc(creditLedger.createdAt), desc(creditLedger.id))
        .limit(safeLimit)
        .offset(safeOffset),
      db
        .select({ total: count() })
        .from(creditLedger)
        .where(eq(creditLedger.organizationId, organizationId)),
    ]);
    return {
      items: rows.map(toEntry),
      total: Number(countRows[0]?.total ?? 0),
      limit: safeLimit,
      offset: safeOffset,
    };
  }

  async function getSummary(
    organizationId: string,
    userId?: string,
  ): Promise<CreditSummary> {
    let canTopUp = true;
    if (userId) {
      const memberInfo = await membership(organizationId, userId);
      canTopUp = memberInfo.canManage;
    }
    const { plan } = await organizationSubscriptions(db, organizationId);
    if (plan === "free") {
      const periodKey = `monthly:free:${utcYearMonth(now())}`;
      await grantMonthlyAllowance(organizationId, "free", periodKey);
    }
    const [[balanceRow], recentRows] = await Promise.all([
      db
        .select()
        .from(creditBalances)
        .where(eq(creditBalances.organizationId, organizationId))
        .limit(1),
      db
        .select()
        .from(creditLedger)
        .where(eq(creditLedger.organizationId, organizationId))
        .orderBy(desc(creditLedger.createdAt), desc(creditLedger.id))
        .limit(20),
    ]);
    const balance = balanceRow?.balance ?? 0;
    const lowBalanceThreshold =
      balanceRow?.lowBalanceThreshold ?? defaultLowBalanceThreshold;
    const allowance = monthlyAllowanceFor(plan);
    return {
      organizationId,
      plan,
      balance,
      lifetimeGranted: balanceRow?.lifetimeGranted ?? 0,
      lifetimeSpent: balanceRow?.lifetimeSpent ?? 0,
      lowBalanceThreshold,
      lowBalance: balance <= lowBalanceThreshold,
      monthlyAllowance: allowance.monthly,
      rollover: allowance.rollover,
      canTopUp,
      topUpConfigured: topUpConfigured(),
      packs: [...creditTopUpPackList],
      recentLedger: recentRows.map(toEntry),
      updatedAt: balanceRow?.updatedAt.toISOString() ?? null,
    };
  }

  async function createTopUpCheckout(input: {
    organizationId: string;
    packId: CreditTopUpPackId;
    userId: string;
    email: string;
    returnPath?: string;
  }): Promise<{ url: string }> {
    const memberInfo = await membership(input.organizationId, input.userId);
    if (!memberInfo.canManage) {
      throw new HTTPException(403, {
        message: "Only owners and admins can purchase credit top-ups",
      });
    }
    if (!startTopUpCheckout || !topUpConfigured()) {
      throw new HTTPException(503, {
        message:
          "Credit top-up checkout is switched off. Configure your payment provider keys on the server to enable top-ups.",
      });
    }
    const pack = creditPackById(input.packId);
    const session = await startTopUpCheckout({
      organizationId: input.organizationId,
      user: { id: input.userId, email: input.email },
      pack,
      returnPath: input.returnPath,
    });
    return { url: session.url };
  }

  async function adminOverview(): Promise<AdminCreditsOverview> {
    const thirtyDaysAgo = new Date(now().getTime() - 30 * 24 * 60 * 60 * 1000);
    const [orgs, balances, subs, stats30d, recentRows] = await Promise.all([
      db
        .select({ id: organization.id, name: organization.name })
        .from(organization)
        .orderBy(asc(organization.name)),
      db.select().from(creditBalances),
      db
        .select({
          organizationId: subscriptions.organizationId,
          plan: subscriptions.plan,
          status: subscriptions.status,
          updatedAt: subscriptions.updatedAt,
        })
        .from(subscriptions)
        .orderBy(desc(subscriptions.updatedAt)),
      db
        .select({
          granted30d: sql<number>`coalesce(sum(case when ${creditLedger.delta} > 0 then ${creditLedger.delta} else 0 end), 0)::int`,
          spent30d: sql<number>`coalesce(sum(case when ${creditLedger.delta} < 0 then abs(${creditLedger.delta}) else 0 end), 0)::int`,
        })
        .from(creditLedger)
        .where(gte(creditLedger.createdAt, thirtyDaysAgo)),
      db
        .select({
          entry: creditLedger,
          organizationName: organization.name,
        })
        .from(creditLedger)
        .innerJoin(
          organization,
          eq(organization.id, creditLedger.organizationId),
        )
        .orderBy(desc(creditLedger.createdAt), desc(creditLedger.id))
        .limit(100),
    ]);

    const balanceByOrg = new Map(
      balances.map((row) => [row.organizationId, row]),
    );
    const planByOrg = new Map<string, PlanId>();
    for (const sub of subs) {
      if (planByOrg.has(sub.organizationId)) continue;
      const resolved = resolvePlan(sub);
      if (resolved !== "free") {
        planByOrg.set(sub.organizationId, resolved);
      }
    }

    const workspaces = orgs.map((org) => {
      const bal = balanceByOrg.get(org.id);
      const balance = bal?.balance ?? 0;
      const lowBalanceThreshold =
        bal?.lowBalanceThreshold ?? defaultLowBalanceThreshold;
      return {
        organizationId: org.id,
        organizationName: org.name,
        plan: planByOrg.get(org.id) ?? ("free" as PlanId),
        balance,
        lifetimeGranted: bal?.lifetimeGranted ?? 0,
        lifetimeSpent: bal?.lifetimeSpent ?? 0,
        lowBalanceThreshold,
        lowBalance: balance <= lowBalanceThreshold,
        updatedAt: bal?.updatedAt.toISOString() ?? null,
      };
    });

    const circulatingCredits = workspaces.reduce(
      (sum, row) => sum + row.balance,
      0,
    );
    const lowBalanceWorkspaces = workspaces.filter(
      (row) => row.lowBalance,
    ).length;

    const recentLedger: AdminCreditLedgerEntry[] = recentRows.map(
      ({ entry, organizationName }) => ({
        ...toEntry(entry),
        organizationName,
      }),
    );

    return {
      kpis: {
        circulatingCredits,
        granted30d: Number(stats30d[0]?.granted30d ?? 0),
        spent30d: Number(stats30d[0]?.spent30d ?? 0),
        lowBalanceWorkspaces,
      },
      workspaces,
      recentLedger,
    };
  }

  /** Stripe billing webhook hooks for automatic monthly allowances & top-ups. */
  const hooks: BillingHooks = {
    invoicePaid: [
      async (paid, tx) => {
        const parsedPlan = paidPlanIdSchema.safeParse(paid.plan);
        if (!parsedPlan.success) return;
        const planId: PaidPlanId = parsedPlan.data;
        const isCycleOrCreate =
          paid.billingReason === "subscription_create" ||
          paid.billingReason === "subscription_cycle" ||
          paid.billingReason === null;
        if (!isCycleOrCreate && paid.amountPaid <= 0) return;
        await grantMonthlyAllowance(
          paid.organizationId,
          planId,
          `invoice:${paid.invoiceId}`,
          tx,
        );
      },
    ],
    creditTopUpSession: [
      async (event, tx) => {
        await fulfillTopUp(event.session, tx);
      },
    ],
  };

  const client: CreditsClient = {
    balance: getBalance,
    spend: (input) => spendCredits(input),
    grant: (input) => grantCredits(input),
    refund: (input) => refundCredits(input),
  };

  return {
    getBalance,
    getSummary,
    listLedger,
    grantCredits,
    spendCredits,
    refundCredits,
    adjustCredits,
    grantMonthlyAllowance,
    fulfillTopUp,
    createTopUpCheckout,
    adminOverview,
    assertMember: membership,
    hooks,
    client,
  };
}

export type Credits = ReturnType<typeof createCredits>;
