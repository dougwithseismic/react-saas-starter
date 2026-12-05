import {
  higherPlan,
  type PaidPlanId,
  type PlanId,
  paidPlanIdSchema,
  planTermEnd,
  prepaidCovers,
} from "@repo/contracts";
import {
  and,
  asc,
  type Database,
  desc,
  eq,
  gt,
  inArray,
  isNull,
  type SQL,
  schema,
  sql,
} from "@repo/db";
import type { BillingTransaction } from "./hooks.js";

/*
 * Prepaid plan terms (PRD 93, part D2): "N months of the plan" in a store
 * bundle. The store's order writer grants one when Stripe says the order
 * is paid, inside the billing webhook's transaction, and a refund or cancel
 * revokes it. While one runs, its organisation has at least its plan, on
 * top of whatever its subscription gives.
 */

type Executor = Database | BillingTransaction;

export type PlanGrant = { plan: PaidPlanId; endsAt: Date };

/**
 * Holds a workspace's chain of terms of one plan to the end of the
 * transaction. Two paid webhooks granting at once (or a grant and a
 * revoke) take turns, so the second sees the first's term and queues
 * after it instead of overlapping it. A row lock can't do this: the
 * first grant's row isn't there yet for the second to wait on.
 */
async function lockChain(
  tx: BillingTransaction,
  organizationId: string,
  plan: string,
) {
  await tx.execute(
    sql`select pg_advisory_xact_lock(932, hashtext(${`${organizationId}:${plan}`}))`,
  );
}

/**
 * Grants a term of `months` of `plan` to the organisation for an order
 * line. It starts when the organisation's last running term of the same
 * plan ends, so terms bought back to back add up, or now. One grant per
 * order line: a redelivered event grants nothing more.
 */
export async function grantPlan(
  tx: BillingTransaction,
  input: {
    organizationId: string;
    plan: PaidPlanId;
    months: number;
    orderId: string;
    orderItemId: string;
    at: Date;
  },
) {
  await grant(tx, input, {
    orderId: input.orderId,
    orderItemId: input.orderItemId,
  });
}

/**
 * Grants a gift's term (PRD 121) to the workspace its recipient redeemed it
 * for, queued after any running term of the plan like a store's. One grant
 * per gift. Returns when the workspace's terms of the plan now end.
 */
export async function grantGift(
  tx: BillingTransaction,
  input: {
    organizationId: string;
    plan: PaidPlanId;
    months: number;
    giftId: string;
    at: Date;
  },
) {
  return grant(tx, input, { giftId: input.giftId });
}

async function grant(
  tx: BillingTransaction,
  input: {
    organizationId: string;
    plan: PaidPlanId;
    months: number;
    at: Date;
  },
  source: { orderId: string; orderItemId: string } | { giftId: string },
) {
  await lockChain(tx, input.organizationId, input.plan);
  const [last] = await tx
    .select({ endsAt: schema.planGrants.endsAt })
    .from(schema.planGrants)
    .where(
      and(
        eq(schema.planGrants.organizationId, input.organizationId),
        eq(schema.planGrants.plan, input.plan),
        isNull(schema.planGrants.revokedAt),
        gt(schema.planGrants.endsAt, input.at),
      ),
    )
    .orderBy(desc(schema.planGrants.endsAt))
    .limit(1);
  const startsAt = last ? last.endsAt : input.at;
  const endsAt = planTermEnd(startsAt, input.months);
  await tx
    .insert(schema.planGrants)
    .values({
      id: crypto.randomUUID(),
      organizationId: input.organizationId,
      plan: input.plan,
      startsAt,
      endsAt,
      ...source,
    })
    .onConflictDoNothing();
  return endsAt;
}

/**
 * Ends the terms these order lines granted, now. A term that hadn't
 * started yet (queued behind another) ends too. The terms queued after
 * one move up (see rechain), so the workspace has no gap and a term
 * bought next queues after the last of them.
 */
export async function revokePlanGrants(
  tx: BillingTransaction,
  orderItemIds: string[],
  at: Date,
) {
  if (orderItemIds.length === 0) return;
  await revoke(tx, inArray(schema.planGrants.orderItemId, orderItemIds), at);
}

/** Ends a redeemed gift's term (PRD 121), now: it was refunded. */
export async function revokeGiftGrant(
  tx: BillingTransaction,
  giftId: string,
  at: Date,
) {
  await revoke(tx, eq(schema.planGrants.giftId, giftId), at);
}

async function revoke(
  tx: BillingTransaction,
  which: SQL | undefined,
  at: Date,
) {
  const open = and(which, isNull(schema.planGrants.revokedAt));
  const chains = await tx
    .selectDistinct({
      organizationId: schema.planGrants.organizationId,
      plan: schema.planGrants.plan,
    })
    .from(schema.planGrants)
    .where(open);
  // Locked in one order, so two revokes can't wait on each other.
  chains.sort((a, b) =>
    `${a.organizationId}:${a.plan}`.localeCompare(
      `${b.organizationId}:${b.plan}`,
    ),
  );
  for (const chain of chains)
    await lockChain(tx, chain.organizationId, chain.plan);
  await tx.update(schema.planGrants).set({ revokedAt: at }).where(open);
  for (const chain of chains)
    await rechain(tx, chain.organizationId, chain.plan, at);
}

/**
 * Moves a workspace's queued terms of a plan up after one is revoked:
 * each that hasn't started begins when the one before it ends, or now,
 * and lasts its months again. Running terms keep their dates. A term
 * whose months aren't known (its order line is gone) keeps its dates too.
 * A gift's months are the gift's.
 */
async function rechain(
  tx: BillingTransaction,
  organizationId: string,
  plan: string,
  at: Date,
) {
  const rows = await tx
    .select({
      id: schema.planGrants.id,
      startsAt: schema.planGrants.startsAt,
      endsAt: schema.planGrants.endsAt,
      months: sql<
        number | null
      >`coalesce(${schema.storeOrderItems.months}, ${schema.gifts.months})`,
    })
    .from(schema.planGrants)
    .leftJoin(
      schema.storeOrderItems,
      eq(schema.storeOrderItems.id, schema.planGrants.orderItemId),
    )
    .leftJoin(schema.gifts, eq(schema.gifts.id, schema.planGrants.giftId))
    .where(
      and(
        eq(schema.planGrants.organizationId, organizationId),
        eq(schema.planGrants.plan, plan),
        isNull(schema.planGrants.revokedAt),
        gt(schema.planGrants.endsAt, at),
      ),
    )
    .orderBy(asc(schema.planGrants.startsAt), asc(schema.planGrants.createdAt));
  let previous: Date | null = null;
  for (const row of rows) {
    if (row.startsAt <= at || !row.months) {
      if (!previous || row.endsAt > previous) previous = row.endsAt;
      continue;
    }
    const startsAt = previous && previous > at ? previous : at;
    const endsAt = planTermEnd(startsAt, row.months);
    if (
      startsAt.getTime() !== row.startsAt.getTime() ||
      endsAt.getTime() !== row.endsAt.getTime()
    )
      await tx
        .update(schema.planGrants)
        .set({ startsAt, endsAt })
        .where(eq(schema.planGrants.id, row.id));
    previous = endsAt;
  }
}

/**
 * Each organisation's running prepaid terms, one per plan, reaching
 * furthest (back-to-back terms of one plan count as one, to the last's
 * end).
 */
async function runningTerms(
  db: Pick<Executor, "select">,
  organizationIds: string[],
  at: Date,
) {
  const terms: (PlanGrant & { organizationId: string })[] = [];
  if (organizationIds.length === 0) return terms;
  const rows = await db
    .select({
      organizationId: schema.planGrants.organizationId,
      plan: schema.planGrants.plan,
      startsAt: schema.planGrants.startsAt,
      endsAt: schema.planGrants.endsAt,
    })
    .from(schema.planGrants)
    .where(
      and(
        inArray(schema.planGrants.organizationId, [
          ...new Set(organizationIds),
        ]),
        isNull(schema.planGrants.revokedAt),
        gt(schema.planGrants.endsAt, at),
      ),
    )
    .orderBy(schema.planGrants.startsAt);
  // Running now: started, or queued straight after one that has.
  const reach = new Map<string, Date>();
  for (const row of rows) {
    const plan = paidPlanIdSchema.safeParse(row.plan);
    if (!plan.success) continue;
    const key = `${row.organizationId}:${plan.data}`;
    const until = reach.get(key);
    const running = row.startsAt <= at || (until && row.startsAt <= until);
    if (!running) continue;
    if (!until || row.endsAt > until) reach.set(key, row.endsAt);
  }
  for (const [key, endsAt] of reach) {
    const [organizationId, plan] = key.split(":") as [string, PaidPlanId];
    terms.push({ organizationId, plan, endsAt });
  }
  return terms;
}

/**
 * Each organisation's running prepaid term: the best plan's, reaching
 * furthest (back-to-back terms of one plan count as one, to the last's
 * end). Organisations with none are left out.
 */
export async function runningGrants(
  db: Pick<Executor, "select">,
  organizationIds: string[],
  at = new Date(),
) {
  const grants = new Map<string, PlanGrant>();
  for (const { organizationId, plan, endsAt } of await runningTerms(
    db,
    organizationIds,
    at,
  )) {
    const best = grants.get(organizationId);
    if (!best || higherPlan(best.plan, plan) !== best.plan)
      grants.set(organizationId, { plan, endsAt });
  }
  return grants;
}

/**
 * The running prepaid term that covers `plan` for longest: of the terms
 * whose plan is it or a higher one, the one ending last. A subscription to
 * `plan` is first paid when it ends (PRD 121), whichever plan's it is.
 */
export async function coveringGrant(
  db: Pick<Executor, "select">,
  organizationId: string,
  plan: PaidPlanId,
  at = new Date(),
) {
  let latest: PlanGrant | null = null;
  for (const term of await runningTerms(db, [organizationId], at))
    if (
      prepaidCovers(term.plan, plan) &&
      (!latest || term.endsAt > latest.endsAt)
    )
      latest = { plan: term.plan, endsAt: term.endsAt };
  return latest;
}

/** The plan a subscription gives, raised by a running prepaid term. */
export function withGrant(plan: PlanId, grant?: PlanGrant | null) {
  return grant ? higherPlan(plan, grant.plan) : plan;
}

/** When the terms these order lines granted end, by line; a revoked one is null. */
export async function lineGrants(
  db: Pick<Executor, "select">,
  orderItemIds: string[],
) {
  const ends = new Map<string, Date | null>();
  if (orderItemIds.length === 0) return ends;
  const rows = await db
    .select({
      orderItemId: schema.planGrants.orderItemId,
      endsAt: schema.planGrants.endsAt,
      revokedAt: schema.planGrants.revokedAt,
    })
    .from(schema.planGrants)
    .where(inArray(schema.planGrants.orderItemId, orderItemIds));
  for (const row of rows)
    if (row.orderItemId)
      ends.set(row.orderItemId, row.revokedAt ? null : row.endsAt);
  return ends;
}
