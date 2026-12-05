import {
  entitlementsFor,
  isEntitled,
  isOpen,
  isPerSeat,
  type PlanId,
  plans,
  type SeatChangeReason,
  type SeatChangeState,
  type SeatSummary,
  seatLimitMessage,
} from "@repo/contracts";
import {
  and,
  asc,
  count,
  type Database,
  desc,
  eq,
  gt,
  inArray,
  lte,
  schema,
  sql,
} from "@repo/db";
import type { Logger } from "../../lib/logger.js";
import {
  billedInterval,
  type PlanPrices,
  priceIdsOf,
  priceRole,
} from "./config.js";
import type { BillingTransaction } from "./hooks.js";
import { organizationSubscriptions, type SubscriptionRow } from "./queries.js";
import type { BillingGateway } from "./stripe.js";

type Executor = Database | BillingTransaction;
export type SeatCheck = { ok: true } | { ok: false; message: string };
export type Seats = ReturnType<typeof createSeats>;

// A request younger than this is still waiting on the webhook, so the sweep
// leaves it alone. It is also the first wait after a failure, doubling after
// each one in a row until the sweep gives up on the organisation.
const webhookWait = 15 * 60 * 1000;
const giveUpAfter = 8;
// Organisations one sweep sends to Stripe at most; the rest wait a run.
const sweepLimit = 50;
// The session lock that keeps one sweep running across every instance.
const sweepLock = "630, 1";

async function memberCount(executor: Executor, organizationId: string) {
  const [row] = await executor
    .select({ value: count() })
    .from(schema.member)
    .where(eq(schema.member.organizationId, organizationId));
  return row?.value ?? 0;
}

async function openInvitations(executor: Executor, organizationId: string) {
  const [row] = await executor
    .select({ value: count() })
    .from(schema.invitation)
    .where(
      and(
        eq(schema.invitation.organizationId, organizationId),
        eq(schema.invitation.status, "pending"),
        gt(schema.invitation.expiresAt, new Date()),
      ),
    );
  return row?.value ?? 0;
}

const lockOrganization = (executor: Executor, organizationId: string) =>
  executor.execute(
    sql`select pg_advisory_xact_lock(63, hashtext(${organizationId}))`,
  );

/**
 * Cancels the open invitations an organisation has no seat for: the members
 * come first, then invitations oldest first, and every one past `limit` is
 * cancelled. Runs under the organisation's lock in the caller's transaction,
 * so two callers agree on which go. Returns the ids kept and cancelled. Used after an
 * invitation is created and when the webhook records a smaller plan.
 */
export async function cancelInvitationsPastLimit(
  tx: BillingTransaction,
  organizationId: string,
  limit: number,
) {
  await lockOrganization(tx, organizationId);
  const open = await tx
    .select({ id: schema.invitation.id })
    .from(schema.invitation)
    .where(
      and(
        eq(schema.invitation.organizationId, organizationId),
        eq(schema.invitation.status, "pending"),
        gt(schema.invitation.expiresAt, new Date()),
      ),
    )
    .orderBy(asc(schema.invitation.createdAt), asc(schema.invitation.id));
  const room = Math.max(0, limit - (await memberCount(tx, organizationId)));
  const kept = open.slice(0, room).map((row) => row.id);
  const cancelled = open.slice(room).map((row) => row.id);
  if (cancelled.length)
    await tx
      .update(schema.invitation)
      .set({ status: "canceled" })
      .where(inArray(schema.invitation.id, cancelled));
  return { kept, cancelled };
}

// Failed seat changes in a row, newest first, up to the point the sweep
// gives up.
function failuresInARow(changes: readonly { state: string }[]) {
  let failures = 0;
  while (changes[failures]?.state === "failed") failures += 1;
  return failures;
}

/**
 * Seats (PRD 63). Members and open invitations take a seat, and invitations
 * past the plan's limit are refused while billing is on. On the per-seat
 * price (the first price of a per-seat plan) every member change asks
 * Stripe, through the billing gateway, to bill the new member count,
 * prorated; a flat price left with more than one seat is set back to one.
 * The quantity Stripe confirms arrives through the webhook, which stays the
 * only writer of subscription state. Every change is recorded in
 * `seat_changes`, with or without Stripe keys. No other price or
 * subscription item is ever changed.
 */
export function createSeats(
  db: Database,
  options: {
    // false without Stripe keys: no plan can be bought, so nothing is
    // limited, and nothing is sent.
    enabled: boolean;
    gateway: BillingGateway | null;
    prices: PlanPrices;
    logger?: Pick<Logger, "warn">;
  },
) {
  const { enabled, gateway, prices } = options;
  const logger = options.logger ?? { warn() {} };
  const sending = () => enabled && Boolean(gateway?.updateSeats);

  async function planOf(organizationId: string): Promise<PlanId> {
    return (await organizationSubscriptions(db, organizationId)).plan;
  }

  // The quantity an organisation's subscriptions should have: the members on
  // the per-seat price, one seat on a flat price that has more.
  function wanted(rows: SubscriptionRow[], members: number) {
    const open = rows.filter((row) => isOpen(row.status));
    const perSeat = open.find(
      (row) => priceRole(prices, row.stripePriceId) === "seat",
    );
    if (perSeat && members > 0) return { row: perSeat, quantity: members };
    const flat = open.find(
      (row) =>
        priceRole(prices, row.stripePriceId) === "flat" &&
        (row.quantity ?? 1) > 1,
    );
    return flat ? { row: flat, quantity: 1 } : null;
  }

  // One organisation's changes run one at a time in this process, so two
  // people joining at once send their counts in order. Across instances a
  // change that a newer one replaced isn't sent, and the sweep corrects what
  // still slips through.
  const queues = new Map<string, Promise<unknown>>();
  function inTurn<T>(organizationId: string, task: () => Promise<T>) {
    const next = (queues.get(organizationId) ?? Promise.resolve())
      .catch(() => {})
      .then(task);
    queues.set(organizationId, next);
    void next
      .catch(() => {})
      .finally(() => {
        if (queues.get(organizationId) === next) queues.delete(organizationId);
      });
    return next;
  }

  // Records the seat count after a member change and, where it should
  // change, asks Stripe to bill it. Never throws: a failure is logged (and
  // recorded, for Stripe), the member change stands, and the next change or
  // the sweep sends the count again.
  async function memberChanged(
    organizationId: string,
    reason: SeatChangeReason,
  ) {
    try {
      return await inTurn(organizationId, () =>
        recordChange(organizationId, reason),
      );
    } catch (error) {
      logger.warn(
        {
          organizationId,
          errorName: error instanceof Error ? error.name : "Error",
        },
        "Recording a seat change failed; the member change went ahead",
      );
      return null;
    }
  }

  async function recordChange(
    organizationId: string,
    reason: SeatChangeReason,
  ): Promise<{ seats: number; state: SeatChangeState } | null> {
    // The row is written under the organisation's lock and committed before
    // Stripe is called, so no connection or lock waits on Stripe.
    const change = await db.transaction(async (tx) => {
      await lockOrganization(tx, organizationId);
      const [organization] = await tx
        .select({ id: schema.organization.id })
        .from(schema.organization)
        .where(eq(schema.organization.id, organizationId))
        .limit(1);
      if (!organization) return null; // Deleted with its members.
      const members = await memberCount(tx, organizationId);
      const rows = await tx
        .select()
        .from(schema.subscriptions)
        .where(eq(schema.subscriptions.organizationId, organizationId))
        .orderBy(desc(schema.subscriptions.createdAt));
      const target = wanted(rows, members);
      const send = sending() && target !== null;
      const values = {
        id: crypto.randomUUID(),
        organizationId,
        seats: target?.quantity ?? members,
        reason,
        state: (send ? "requested" : "recorded") as SeatChangeState,
        subscriptionId: target?.row.id ?? null,
      };
      await tx.insert(schema.seatChanges).values(values);
      return { ...values, target, send };
    });
    if (!change) return null;
    const { id, seats, target } = change;
    if (!change.send || !target || !gateway?.updateSeats)
      return { seats, state: change.state };
    const mark = (state: SeatChangeState) =>
      db
        .update(schema.seatChanges)
        .set({ state })
        .where(eq(schema.seatChanges.id, id));
    const [latest] = await db
      .select({ id: schema.seatChanges.id })
      .from(schema.seatChanges)
      .where(eq(schema.seatChanges.organizationId, organizationId))
      .orderBy(desc(schema.seatChanges.createdAt), desc(schema.seatChanges.id))
      .limit(1);
    if (latest && latest.id !== id) {
      // Another instance recorded a newer count, and sends that one.
      await mark("recorded");
      return { seats, state: "recorded" };
    }
    try {
      await gateway.updateSeats({
        subscriptionId: target.row.id,
        itemId: target.row.stripeItemId,
        priceId: target.row.stripePriceId ?? "",
        quantity: seats,
        // A seat added to a yearly price is billed now (PRD 125), not at a
        // renewal up to a year away, or never if they cancel first.
        invoiceNow:
          seats > (target.row.quantity ?? 1) &&
          billedInterval(prices, target.row) === "year",
        idempotencyKey: `seats-${id}`,
      });
      return { seats, state: "requested" };
    } catch (error) {
      await mark("failed");
      logger.warn(
        {
          organizationId,
          errorName: error instanceof Error ? error.name : "Error",
        },
        "Stripe did not take the new seat count; the next change or the sweep sends it again",
      );
      return { seats, state: "failed" };
    }
  }

  // The organisation's plan and its seat limit.
  async function limitOf(organizationId: string) {
    const plan = await planOf(organizationId);
    const limit = entitlementsFor(plan).seats;
    return { plan, limit };
  }

  // The sweep's work: finds subscriptions whose quantity is off, in a few
  // queries, and sends each organisation's count again.
  async function sweep() {
    const now = Date.now();
    const planPriceIds = Object.values(prices).flatMap(priceIdsOf);
    if (planPriceIds.length === 0) return 0;
    const members =
      sql<number>`(select count(*) from ${schema.member} where ${schema.member.organizationId} = ${schema.subscriptions.organizationId})`.mapWith(
        Number,
      );
    const rows = await db
      .select({
        organizationId: schema.subscriptions.organizationId,
        status: schema.subscriptions.status,
        priceId: schema.subscriptions.stripePriceId,
        quantity: schema.subscriptions.quantity,
        members,
      })
      .from(schema.subscriptions)
      .where(inArray(schema.subscriptions.stripePriceId, planPriceIds));
    const due = new Map<string, number>();
    for (const row of rows) {
      if (!isOpen(row.status) || due.has(row.organizationId)) continue;
      const role = priceRole(prices, row.priceId);
      if (role === "seat" && row.members > 0 && row.members !== row.quantity)
        due.set(row.organizationId, row.members);
      else if (role === "flat" && (row.quantity ?? 1) > 1)
        due.set(row.organizationId, 1);
    }
    if (due.size === 0) return 0;
    // Each due organisation's latest changes, newest first.
    const ranked = db
      .select({
        organizationId: schema.seatChanges.organizationId,
        seats: schema.seatChanges.seats,
        state: schema.seatChanges.state,
        createdAt: schema.seatChanges.createdAt,
        rank: sql<number>`row_number() over (partition by ${schema.seatChanges.organizationId} order by ${schema.seatChanges.createdAt} desc, ${schema.seatChanges.id} desc)`
          .mapWith(Number)
          .as("rank"),
      })
      .from(schema.seatChanges)
      .where(inArray(schema.seatChanges.organizationId, [...due.keys()]))
      .as("ranked");
    const history = new Map<
      string,
      { seats: number; state: string; createdAt: Date }[]
    >();
    for (const row of await db
      .select()
      .from(ranked)
      .where(lte(ranked.rank, giveUpAfter))
      .orderBy(asc(ranked.organizationId), asc(ranked.rank))) {
      const list = history.get(row.organizationId) ?? [];
      list.push(row);
      history.set(row.organizationId, list);
    }
    let sent = 0;
    let tried = 0;
    for (const [organizationId, quantity] of due) {
      if (tried >= sweepLimit) break;
      const changes = history.get(organizationId) ?? [];
      const last = changes[0];
      const age = last
        ? now - last.createdAt.getTime()
        : Number.POSITIVE_INFINITY;
      // The webhook for this very count is still on its way.
      if (
        last?.state === "requested" &&
        last.seats === quantity &&
        age < webhookWait
      )
        continue;
      const failures = failuresInARow(changes);
      // Given up after too many failures in a row, until a member change
      // gets through.
      if (failures >= giveUpAfter) continue;
      if (failures > 0 && age < webhookWait * 2 ** (failures - 1)) continue;
      tried += 1;
      const result = await memberChanged(organizationId, "reconcile");
      if (result?.state === "requested") sent += 1;
      else if (result?.state === "failed" && failures + 1 >= giveUpAfter)
        logger.warn(
          { organizationId, failures: failures + 1 },
          "Stripe refused this organisation's seat count too many times; the sweep stops trying until a member change gets through",
        );
    }
    return sent;
  }

  let sweeping = false;

  return {
    memberChanged,
    // Before an invitation is created: a seat must be free for it.
    async checkInvite(organizationId: string): Promise<SeatCheck> {
      if (!enabled) return { ok: true };
      const { plan, limit } = await limitOf(organizationId);
      if (limit === null) return { ok: true };
      const used =
        (await memberCount(db, organizationId)) +
        (await openInvitations(db, organizationId));
      return used < limit
        ? { ok: true }
        : { ok: false, message: seatLimitMessage(plan) };
    },
    // After an invitation is created. Two invitations sent at once can both
    // pass checkInvite, so every open invitation past the limit is
    // cancelled, oldest kept; this one is refused if it was among them.
    async confirmInvite(
      organizationId: string,
      invitationId: string,
    ): Promise<SeatCheck> {
      if (!enabled) return { ok: true };
      const { plan, limit } = await limitOf(organizationId);
      if (limit === null) return { ok: true };
      const { kept } = await db.transaction((tx) =>
        cancelInvitationsPastLimit(tx, organizationId, limit),
      );
      // Not kept: cancelled now, or already by a confirm that ran first.
      return kept.includes(invitationId)
        ? { ok: true }
        : { ok: false, message: seatLimitMessage(plan) };
    },
    // Seats used, invited and paid, for the billing summary. Pricing and
    // paid seats follow the subscription's price: a subscriber still on an
    // older flat price of a per-seat plan is shown as flat.
    async summary(
      organizationId: string,
      plan: PlanId,
      current: SubscriptionRow | null,
    ): Promise<SeatSummary> {
      const [used, invited, changes] = await Promise.all([
        memberCount(db, organizationId),
        openInvitations(db, organizationId),
        db
          .select()
          .from(schema.seatChanges)
          .where(eq(schema.seatChanges.organizationId, organizationId))
          .orderBy(
            desc(schema.seatChanges.createdAt),
            desc(schema.seatChanges.id),
          )
          .limit(giveUpAfter),
      ]);
      const last = changes[0];
      const onSeatPrice =
        current !== null &&
        isEntitled(current.status) &&
        priceRole(prices, current.stripePriceId) === "seat";
      return {
        pricing: isPerSeat(plan) && !onSeatPrice ? "flat" : plans[plan].pricing,
        used,
        invited,
        limit: entitlementsFor(plan).seats,
        enforced: enabled,
        paid: onSeatPrice ? current.quantity : null,
        gaveUp: failuresInARow(changes) >= giveUpAfter,
        lastChange: last
          ? {
              seats: last.seats,
              state: last.state as SeatChangeState,
              at: last.createdAt.toISOString(),
            }
          : null,
      };
    },
    // The member count for a new per-seat checkout.
    async checkoutQuantity(organizationId: string) {
      return Math.max(1, await memberCount(db, organizationId));
    },
    // Sends the seat count again wherever a subscription's confirmed
    // quantity is off: changes recorded while Stripe was unreachable or keys
    // were unset, members removed with their account, a plan switched to per
    // seat in the Customer Portal, and a switch from per seat to a flat plan
    // that kept the quantity. Skips a request still waiting on the webhook,
    // backs off after failures and gives up after eight in a row. Runs once
    // at a time across every instance; does nothing without a gateway.
    async reconcile() {
      if (!sending() || sweeping) return 0;
      sweeping = true;
      try {
        const client = await db.$client.connect();
        let broken: Error | undefined;
        try {
          const { rows } = await client.query<{ locked: boolean }>(
            `select pg_try_advisory_lock(${sweepLock}) as locked`,
          );
          if (!rows[0]?.locked) return 0;
          try {
            return await sweep();
          } finally {
            await client
              .query(`select pg_advisory_unlock(${sweepLock})`)
              .catch((error: Error) => {
                broken = error;
              });
          }
        } finally {
          client.release(broken);
        }
      } finally {
        // Reset even when no connection could be had, so the next run tries.
        sweeping = false;
      }
    },
  };
}
