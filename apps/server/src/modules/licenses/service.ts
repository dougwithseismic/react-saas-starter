/*
 * License keys (PRD 150, part A). A digital or bundle product with the
 * setting ticked issues one key per unit sold: the store's order writer
 * calls `orderSide.issue` inside Stripe's webhook transaction when it marks
 * an order paid (free orders too: Stripe completes those with nothing to
 * pay), and `orderSide.revoke` when a refund takes the whole order back.
 * No checkout route issues one.
 *
 * The seller's app checks a key with three public calls (validate,
 * activate, deactivate): no sign-in, the key is the secret, and the answer
 * never names who bought it. Admins see every key in Admin → Store →
 * Licenses, disable and re-enable one, and remove an activation; buyers
 * see theirs on the order page and in Account → Orders.
 *
 * Part B: a paid plan with the setting ticked gives each workspace on it
 * one key. Billing's `planChanged` listener (`hooks`, inside Stripe's
 * webhook transaction) makes it when the workspace's subscription gives it
 * the plan, and ticking a plan gives one to each workspace already on it.
 * Nothing here writes the subscription: whether a plan's key works, how
 * many activations it allows and when it ends are read from it each time
 * (the `ended`, `keyPlan`, `limitNow` and `endsAt` fragments), so it
 * follows past due, a cancellation at the period's end and the end itself
 * exactly as billing's entitlements do. Changes raise `license.activated`,
 * `license.deactivated`, `license.revoked` and `license.reinstated` in
 * their own transaction.
 */
import { randomBytes, randomUUID } from "node:crypto";
import {
  type AdminActivation,
  type AdminLicense,
  type AdminLicenseList,
  type AdminLicenseRow,
  type AppEventPayload,
  activationLimitMessage,
  type adminLicenseListQuerySchema,
  type BuyerLicense,
  entitledStatuses,
  isLicensePlan,
  isSampleData,
  issuesLicenseKeys,
  type LicenseActivateInput,
  type LicenseAnswer,
  type LicenseDeactivatedBy,
  type LicenseDeactivateInput,
  type LicenseInstance,
  type LicensePlan,
  type LicensePlanInput,
  type LicenseReinstatedReason,
  type LicenseRevokedReason,
  type LicenseSetting,
  type LicenseSettingInput,
  type LicenseStatus,
  type LicenseValidateInput,
  licenseErrorCodes,
  licenseKeyAlphabet,
  licenseKeyEnding,
  licenseKeyGroupLength,
  licenseKeyLength,
  licenseLimits,
  licenseStatusOf,
  normaliseLicenseKey,
  type PaidPlanId,
  type PlanId,
  type PublicLicense,
  paidPlanIds,
  plans,
  sampleDataPrefix,
  type WorkspaceLicense,
  type WorkspaceLicenseAnswer,
  workspaceInstancesShown,
} from "@repo/contracts";
import {
  and,
  asc,
  count,
  type Database,
  desc,
  eq,
  gt,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  or,
  type SQL,
  type SQLWrapper,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { z } from "zod";
import { sampleRow } from "../../lib/demo-privacy.js";
import type {
  BillingHookContext,
  BillingHooks,
  BillingTransaction,
} from "../billing/hooks.js";

const {
  licenseKeys: keys,
  licenseActivations: activations,
  licenseProducts: settings,
  licensePlans: planSettings,
  storeProducts: products,
  storeOrders: orders,
  storeOrderItems: orderItems,
  organization: organizations,
  member: members,
  user: users,
} = schema;

type Executor = Database | BillingTransaction;
type OrderRow = typeof orders.$inferSelect;
type OrderItemRow = typeof orderItems.$inferSelect;
type KeyRow = typeof keys.$inferSelect;
type ActivationRow = typeof activations.$inferSelect;
type PlanSettingRow = typeof planSettings.$inferSelect;

const dayMs = 24 * 60 * 60 * 1000;
export const licensePageSize = 25;
/** The ended activations an admin sees on a key, besides the active ones. */
const endedShown = 50;
/** Orders the buyer sees: placed and paid at some point. */
const buyerStatuses = ["paid", "partially_refunded", "refunded"];
/** Plan keys made in one insert when a plan is ticked. */
const insertChunk = 500;

/**
 * A new key: 25 characters from the 32 without look-alikes, in five groups
 * of five. 256 is a multiple of 32, so each random byte's low five bits pick
 * a character evenly.
 */
export function generateLicenseKey(
  random: (size: number) => Uint8Array = randomBytes,
): string {
  const bytes = random(licenseKeyLength);
  let key = "";
  for (let at = 0; at < licenseKeyLength; at++) {
    if (at && at % licenseKeyGroupLength === 0) key += "-";
    key += licenseKeyAlphabet[(bytes[at] ?? 0) & 31];
  }
  return key;
}

/** A key the confirmation email lists. */
export type IssuedLicense = {
  key: string;
  product: string;
  expiresAt: Date | null;
  activationLimit: number | null;
};

/** What the store's order writer calls, inside Stripe's webhook. */
export type LicenseOrders = {
  /**
   * The keys a paid order's lines are owed, made once (a line that has its
   * keys gets none again). Returns every key the order holds, for the
   * confirmation email.
   */
  issue(
    tx: BillingTransaction,
    order: Pick<OrderRow, "id">,
    items: OrderItemRow[],
    at: Date,
  ): Promise<IssuedLicense[]>;
  /** A full refund: every key the order holds stops working. */
  revoke(
    tx: BillingTransaction,
    order: Pick<OrderRow, "id">,
    at: Date,
    context?: BillingHookContext,
  ): Promise<number>;
};

/** The license events (part B), raised by the app's events (PRD 105). */
export type LicenseEventName =
  | "license.activated"
  | "license.deactivated"
  | "license.revoked"
  | "license.reinstated";

/**
 * Where license events go: `appEvents.license`, which saves each in the
 * caller's transaction (a savepoint, so it never fails the change).
 */
export type LicenseEvents = {
  license<N extends LicenseEventName>(
    tx: BillingTransaction,
    name: N,
    payload: AppEventPayload<N>,
    options?: { key?: string; context?: BillingHookContext },
  ): Promise<void>;
  /**
   * Many events of one name at once (a plan's keys stopping or working
   * again), saved in a few statements rather than one at a time.
   */
  licenses<N extends LicenseEventName>(
    tx: BillingTransaction,
    name: N,
    items: { payload: AppEventPayload<N>; key?: string }[],
    options?: { context?: BillingHookContext },
  ): Promise<void>;
};

type EventLicense = AppEventPayload<"license.activated">["license"];

const notFound = () =>
  new HTTPException(404, {
    message: "There's no license with that key",
    cause: { code: licenseErrorCodes.notFound },
  });
const instanceNotFound = () =>
  new HTTPException(404, {
    message: "That instance isn't active on this key",
    cause: { code: licenseErrorCodes.instanceNotFound },
  });

const day = (at: Date) =>
  at.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

/**
 * A key whose order or line is closed, as a download closes: the order
 * cancelled or its payment plan stopped, or the line taken back. Such a key
 * reads as disabled until the order opens again.
 */
const closed = sql<boolean>`(exists (select 1 from store_orders o where o.id = ${keys.orderId} and (o.cancelled_at is not null or o.suspended_at is not null)) or exists (select 1 from store_order_items i where i.id = ${keys.orderItemId} and i.revoked_at is not null))`;

// --- A plan's key, read from the subscription (part B) ---------------------

const entitled = sql.join(
  entitledStatuses.map((status) => sql`${status}`),
  sql`, `,
);

/**
 * The plan a workspace's subscription gives it now, as billing reads it
 * (`organizationSubscriptions`): the newest subscription that's entitled
 * (active, trialing or past due). Null when none is.
 */
const subscribedPlanOf = (organizationId: SQLWrapper) =>
  sql<
    string | null
  >`(select s.plan from subscriptions s where s.organization_id = ${organizationId} and s.status in (${entitled}) order by s.created_at desc limit 1)`;
const subscribedPlan = subscribedPlanOf(keys.organizationId);

/** The plan giving a plan's key now (its setting on), or null. */
const keyPlan = sql<
  string | null
>`(select p.plan_id from license_plans p where p.enabled and p.plan_id = ${subscribedPlan})`;

/** A plan's key whose workspace's plan doesn't give one now. */
const ended = sql<boolean>`(${keys.organizationId} is not null and ${keyPlan} is null)`;

/**
 * How many activations it allows now: what was sold for an order's key;
 * for a plan's key, its plan's setting while it gives one, else what the
 * last plan allowed.
 */
const limitNow = sql<
  number | null
>`(case when ${keys.organizationId} is not null and ${keyPlan} is not null then (select p.activation_limit from license_plans p where p.plan_id = ${keyPlan}) else ${keys.activationLimit} end)`;

/**
 * When it ends, as the calls answer: an order's key, its date. A plan's
 * key while it works: the day its subscription ends once it's set to
 * cancel (Stripe's `cancel_at`, or the period's end), else none; once it's
 * stopped, the day the workspace's last subscription ended, if it did.
 */
const endsAt =
  sql<Date | null>`(case when ${keys.organizationId} is null then ${keys.expiresAt} when ${keyPlan} is not null then (select coalesce(s.cancel_at, case when s.cancel_at_period_end then s.current_period_end end) from subscriptions s where s.organization_id = ${keys.organizationId} and s.status in (${entitled}) order by s.created_at desc limit 1) else (select coalesce(s.ended_at, s.canceled_at) from subscriptions s where s.organization_id = ${keys.organizationId} order by s.created_at desc limit 1) end)`.mapWith(
    keys.expiresAt,
  );

/** The keys with a status, as SQL, at a moment. */
function statusCondition(status: LicenseStatus, at: Date): SQL {
  const live = and(
    isNull(keys.revokedAt),
    isNull(keys.disabledAt),
    sql`not ${closed}`,
  );
  switch (status) {
    case "refunded":
      return isNotNull(keys.revokedAt);
    case "disabled":
      return and(
        isNull(keys.revokedAt),
        or(isNotNull(keys.disabledAt), closed),
      ) as SQL;
    case "expired":
      return and(live, or(ended, lte(keys.expiresAt, at))) as SQL;
    case "active":
      return and(
        live,
        sql`not ${ended}`,
        or(isNull(keys.expiresAt), gt(keys.expiresAt, at)),
      ) as SQL;
  }
}

/**
 * A search over keys (any case, with or without dashes), products, buyers
 * and workspaces.
 */
function searchCondition(q: string | undefined): SQL | undefined {
  if (!q) return undefined;
  const term = `%${q.replace(/[%_\\]/g, "\\$&")}%`;
  const bare = q.toUpperCase().replace(/[^0-9A-Z]/g, "");
  const number = /^#?(\d{1,9})$/.exec(q)?.[1];
  return or(
    ...(bare.length >= 4
      ? [sql`replace(${keys.key}, '-', '') like ${`%${bare}%`}`]
      : []),
    ...(number ? [eq(orders.number, Number(number))] : []),
    ilike(keys.productTitle, term),
    ilike(products.title, term),
    ilike(orders.email, term),
    ilike(orders.name, term),
    ilike(organizations.name, term),
    eq(keys.id, q),
  );
}

const used = sql<number>`(select count(*)::int from license_activations a where a.license_id = ${keys.id} and a.deactivated_at is null)`;
const productName = sql<string>`coalesce(${products.title}, ${keys.productTitle})`;

/** What every read of a key needs to say what it is now. */
const keyFields = {
  row: keys,
  productName,
  closed,
  ended,
  plan: keyPlan,
  limit: limitNow,
  ends: endsAt,
};
type KeyRead = {
  row: KeyRow;
  productName: string;
  closed: boolean;
  ended: boolean;
  plan: string | null;
  limit: number | null;
  ends: Date | null;
};

const rowFields = {
  ...keyFields,
  used,
  orderNumber: orders.number,
  userId: orders.userId,
  name: orders.name,
  email: orders.email,
  organizationName: organizations.name,
};
type Listed = KeyRead & {
  used: number;
  orderNumber: number | null;
  userId: string | null;
  name: string | null;
  email: string | null;
  organizationName: string | null;
};

const iso = (at: Date | null) => (at ? at.toISOString() : null);
const planOf = (plan: string | null) =>
  plan && plan in plans ? (plan as PlanId) : null;

const statusOf = (read: KeyRead, at: Date) =>
  licenseStatusOf({ ...read.row, closed: read.closed, ended: read.ended }, at);

function instanceOf(row: ActivationRow): LicenseInstance {
  return {
    id: row.id,
    name: row.name,
    active: !row.deactivatedAt,
    activatedAt: row.createdAt.toISOString(),
  };
}

/** Whether a member's role manages the workspace (owners and admins). */
const managesWorkspace = (role: string) =>
  role.split(",").some((each) => each === "owner" || each === "admin");

export type LicenseDeps = {
  now?: () => Date;
  /** Where license events go (part B); none in tests that don't read them. */
  events?: LicenseEvents;
};

export function createLicenses(db: Database, deps: LicenseDeps = {}) {
  const now = deps.now ?? (() => new Date());
  const events = deps.events;

  function adminRow(listed: Listed, at: Date): AdminLicenseRow {
    const row = listed.row;
    return {
      id: row.id,
      key: row.key,
      status: statusOf(listed, at),
      product: { id: row.productId, title: listed.productName },
      source: row.organizationId ? "plan" : "order",
      order:
        row.orderId && listed.orderNumber !== null
          ? { id: row.orderId, number: listed.orderNumber }
          : null,
      organization: row.organizationId
        ? { id: row.organizationId, name: listed.organizationName ?? "" }
        : null,
      plan: planOf(listed.plan),
      buyer: { userId: listed.userId, name: listed.name, email: listed.email },
      activations: { used: Number(listed.used), limit: listed.limit },
      expiresAt: iso(listed.ends),
      disabledAt: iso(row.disabledAt),
      revokedAt: iso(row.revokedAt),
      checkedAt: iso(row.checkedAt),
      createdAt: row.createdAt.toISOString(),
    };
  }

  const listed = (runner: Executor) =>
    runner
      .select(rowFields)
      .from(keys)
      .leftJoin(orders, eq(orders.id, keys.orderId))
      .leftJoin(organizations, eq(organizations.id, keys.organizationId))
      .leftJoin(products, eq(products.id, keys.productId));

  async function rowById(id: string, runner: Executor = db) {
    const [found] = await listed(runner).where(eq(keys.id, id));
    if (!found)
      throw new HTTPException(404, { message: "That license doesn't exist" });
    return found;
  }

  function toEventLicense(row: AdminLicenseRow): EventLicense {
    return {
      id: row.id,
      key: row.key,
      status: row.status,
      product: { id: row.product.id, name: row.product.title },
      plan: row.plan,
      order: row.order,
      organization: row.organization,
      expiresAt: row.expiresAt,
      activations: row.activations,
    };
  }

  /** A key as its events carry it, read in the change's transaction. */
  async function eventLicense(
    runner: Executor,
    id: string,
  ): Promise<EventLicense | null> {
    const [found] = await listed(runner).where(eq(keys.id, id));
    return found ? toEventLicense(adminRow(found, now())) : null;
  }

  /** Every key a condition matches, as events carry them: one query. */
  async function eventLicenses(
    runner: Executor,
    where: SQL,
  ): Promise<EventLicense[]> {
    const at = now();
    const rows = await listed(runner)
      .where(where)
      .orderBy(asc(keys.createdAt), asc(keys.id));
    return rows.map((found) => toEventLicense(adminRow(found, at)));
  }

  /** Raises `license.revoked` for a key that just stopped. */
  async function revoked(
    tx: BillingTransaction,
    id: string,
    reason: LicenseRevokedReason,
    at: Date,
    options: { key?: string; context?: BillingHookContext } = {},
  ) {
    if (!events) return;
    const license = await eventLicense(tx, id);
    if (!license) return;
    await events.license(
      tx,
      "license.revoked",
      { license, reason, revokedAt: at.toISOString() },
      options,
    );
  }

  /**
   * Raises `license.reinstated` for a key that just started working again,
   * once it reads active (a key turned back on that has expired since
   * doesn't work, so it says nothing).
   */
  async function reinstated(
    tx: BillingTransaction,
    id: string,
    reason: LicenseReinstatedReason,
    at: Date,
    options: { key?: string; context?: BillingHookContext } = {},
  ) {
    if (!events) return;
    const license = await eventLicense(tx, id);
    if (license?.status !== "active") return;
    await events.license(
      tx,
      "license.reinstated",
      { license, reason, reinstatedAt: at.toISOString() },
      options,
    );
  }

  /** Raises `license.deactivated` for an instance that just came off. */
  async function deactivated(
    tx: BillingTransaction,
    row: ActivationRow,
    by: LicenseDeactivatedBy,
  ) {
    if (!events || !row.deactivatedAt) return;
    const license = await eventLicense(tx, row.licenseId);
    if (!license) return;
    await events.license(
      tx,
      "license.deactivated",
      {
        license,
        instance: {
          id: row.id,
          name: row.name,
          activatedAt: row.createdAt.toISOString(),
          deactivatedAt: row.deactivatedAt.toISOString(),
        },
        by,
      },
      { key: `license.deactivated:${row.id}` },
    );
  }

  async function activeCount(runner: Executor, licenseId: string) {
    const [row] = await runner
      .select({ n: count() })
      .from(activations)
      .where(
        and(
          eq(activations.licenseId, licenseId),
          isNull(activations.deactivatedAt),
        ),
      );
    return Number(row?.n ?? 0);
  }

  /** The key someone sent, locked for a change when asked. */
  async function findKey(runner: Executor, input: string, lock = false) {
    const key = normaliseLicenseKey(input);
    if (!key) throw notFound();
    const query = runner
      .select(keyFields)
      .from(keys)
      .leftJoin(products, eq(products.id, keys.productId))
      .where(eq(keys.key, key));
    const [found] = lock
      ? await query.for("update", { of: keys })
      : await query;
    if (!found) throw notFound();
    return found;
  }

  function publicLicense(found: KeyRead, activeNow: number): PublicLicense {
    return {
      status: statusOf(found, now()),
      product: { id: found.row.productId, name: found.productName },
      plan: planOf(found.plan),
      expiresAt: iso(found.ends),
      activations: { used: activeNow, limit: found.limit },
    };
  }

  /** Why a key that isn't active can't be activated. */
  function stopped(status: Exclude<LicenseStatus, "active">, found: KeyRead) {
    const words = {
      expired: found.row.organizationId
        ? "This license key's plan has ended, so it no longer works"
        : found.ends
          ? `This license key expired on ${day(found.ends)}`
          : "This license key has expired",
      disabled: "This license key has been disabled",
      refunded: "This license key's order was refunded, so it no longer works",
    } as const;
    return new HTTPException(403, {
      message: words[status],
      cause: { code: licenseErrorCodes[status] },
    });
  }

  const touch = (runner: Executor, id: string) =>
    runner.update(keys).set({ checkedAt: now() }).where(eq(keys.id, id));

  const orderSide: LicenseOrders = {
    async issue(tx, order, items, at) {
      const eligible = items.filter(
        (item) =>
          item.productId && issuesLicenseKeys(item.kind) && !item.revokedAt,
      );
      if (!eligible.length) return [];
      const rules = await tx
        .select()
        .from(settings)
        .where(
          and(
            inArray(settings.productId, [
              ...new Set(eligible.map((item) => item.productId as string)),
            ]),
            eq(settings.enabled, true),
          ),
        );
      if (!rules.length) return [];
      const ruleOf = new Map(rules.map((rule) => [rule.productId, rule]));
      const had = await tx
        .select({ itemId: keys.orderItemId, n: count() })
        .from(keys)
        .where(eq(keys.orderId, order.id))
        .groupBy(keys.orderItemId);
      const made = new Map(had.map((row) => [row.itemId, Number(row.n)]));
      // A sample order's keys are sample data too, so the demo shows them.
      const idPrefix = isSampleData(order.id)
        ? `${sampleDataPrefix}license_`
        : "";
      const rows: (typeof keys.$inferInsert)[] = [];
      for (const item of eligible) {
        const rule = ruleOf.get(item.productId as string);
        if (!rule) continue;
        const owed =
          Math.min(item.quantity, licenseLimits.perLine) -
          (made.get(item.id) ?? 0);
        for (let n = 0; n < owed; n++)
          rows.push({
            id: `${idPrefix}${randomUUID()}`,
            key: generateLicenseKey(),
            productId: item.productId,
            productTitle: item.title,
            orderId: order.id,
            orderItemId: item.id,
            activationLimit: rule.activationLimit,
            expiresAt: rule.days
              ? new Date(at.getTime() + rule.days * dayMs)
              : null,
            createdAt: at,
            updatedAt: at,
          });
      }
      if (rows.length) await tx.insert(keys).values(rows);
      const all = await tx
        .select({ row: keys })
        .from(keys)
        .leftJoin(orderItems, eq(orderItems.id, keys.orderItemId))
        .where(eq(keys.orderId, order.id))
        .orderBy(asc(orderItems.position), asc(keys.createdAt), asc(keys.id));
      return all.map(({ row }) => ({
        key: row.key,
        product: row.productTitle,
        expiresAt: row.expiresAt,
        activationLimit: row.activationLimit,
      }));
    },

    async revoke(tx, order, at, context) {
      const done = await tx
        .update(keys)
        .set({ revokedAt: at, updatedAt: new Date() })
        .where(and(eq(keys.orderId, order.id), isNull(keys.revokedAt)))
        .returning({ id: keys.id });
      // Once per key: a refund is revoked once.
      for (const { id } of done)
        await revoked(tx, id, "refunded", at, {
          key: `license.revoked:${id}:refunded`,
          context,
        });
      return done.length;
    },
  };

  // --- Plans' keys (part B) ------------------------------------------------

  /**
   * A paid plan's setting, share-locked for the rest of the transaction,
   * or null when it doesn't give a key. An admin's tick or untick
   * (`savePlan`) locks the row for update, so a webhook's change and the
   * admin's never interleave: the second waits for the first and reads
   * what it saved. The row is made (off) the first time a plan is seen,
   * so there's always one to lock, even before an admin's first tick.
   */
  async function lockedPlanSetting(
    tx: BillingTransaction,
    plan: string,
  ): Promise<PlanSettingRow | null> {
    if (!isLicensePlan(plan)) return null;
    const read = () =>
      tx
        .select()
        .from(planSettings)
        .where(eq(planSettings.planId, plan))
        .for("share");
    let [row] = await read();
    if (!row) {
      await tx
        .insert(planSettings)
        .values({ planId: plan, enabled: false })
        .onConflictDoNothing({ target: planSettings.planId });
      [row] = await read();
    }
    return row?.enabled ? row : null;
  }

  /**
   * Gives each workspace its key for a plan with the setting on: made the
   * first time, renamed for the plan after (a move from Pro to Team keeps
   * the key and its activations). Returns how many were made.
   */
  async function givePlanKeys(
    runner: Executor,
    organizationIds: string[],
    plan: PaidPlanId,
    setting: { activationLimit: number | null },
    at: Date,
  ) {
    let made = 0;
    for (let start = 0; start < organizationIds.length; start += insertChunk) {
      const chunk = organizationIds.slice(start, start + insertChunk);
      const rows = await runner
        .insert(keys)
        .values(
          chunk.map((organizationId) => ({
            // The demo's workspace's key is sample data too.
            id: `${isSampleData(organizationId) ? `${sampleDataPrefix}license_` : ""}${randomUUID()}`,
            key: generateLicenseKey(),
            productTitle: plans[plan].name,
            organizationId,
            activationLimit: setting.activationLimit,
            createdAt: at,
            updatedAt: at,
          })),
        )
        .onConflictDoUpdate({
          target: keys.organizationId,
          set: {
            productTitle: plans[plan].name,
            activationLimit: setting.activationLimit,
            updatedAt: at,
          },
        })
        .returning({ createdAt: keys.createdAt });
      made += rows.filter(
        (row) => row.createdAt.getTime() === at.getTime(),
      ).length;
    }
    return made;
  }

  /**
   * Billing's listener, inside Stripe's webhook transaction: a workspace
   * moved onto a plan that gives a key gets it, and a key that had stopped
   * (it was on no plan that gives one) raises `license.reinstated`; one
   * whose plan stopped giving it (the subscription ended, or moved to a
   * plan without keys) raises `license.revoked`. A key an admin disabled
   * says neither. Both are keyed on the Stripe event, so a retry adds
   * nothing.
   */
  const hooks: BillingHooks = {
    planChanged: [
      async (changed, tx, context) => {
        const at = now();
        // Both plans' settings, share-locked in one order (see above).
        const settingOf = new Map<string, PlanSettingRow | null>();
        for (const plan of [
          ...new Set([changed.from.plan, changed.to.plan]),
        ].sort())
          settingOf.set(plan, await lockedPlanSetting(tx, plan));
        const from = settingOf.get(changed.from.plan) ?? null;
        const to = settingOf.get(changed.to.plan) ?? null;
        // The workspace's key, locked against an admin's disable or enable.
        const [key] = await tx
          .select({
            id: keys.id,
            disabledAt: keys.disabledAt,
            revokedAt: keys.revokedAt,
          })
          .from(keys)
          .where(eq(keys.organizationId, changed.organizationId))
          .for("update");
        const live = key && !key.disabledAt && !key.revokedAt;
        if (to && isLicensePlan(changed.to.plan)) {
          await givePlanKeys(
            tx,
            [changed.organizationId],
            changed.to.plan,
            to,
            at,
          );
          // It worked only while the plan before gave a key.
          if (live && !from)
            await reinstated(tx, key.id, "resubscribed", at, {
              key: `license.reinstated:${key.id}:${changed.eventId}`,
              context,
            });
          return;
        }
        if (changed.from.plan === changed.to.plan || !from) return;
        if (live)
          await revoked(tx, key.id, "plan_ended", at, {
            key: `license.revoked:${key.id}:${changed.eventId}`,
            context,
          });
      },
    ],
  };

  /** Workspaces whose subscription gives them a plan now. */
  const workspacesOn = (runner: Executor, plan: PaidPlanId) =>
    runner
      .select({ id: organizations.id })
      .from(organizations)
      .where(sql`${subscribedPlanOf(organizations.id)} = ${plan}`);

  async function planSetting(plan: PaidPlanId): Promise<LicensePlan> {
    const [[row], [issued], [subscribed]] = await Promise.all([
      db.select().from(planSettings).where(eq(planSettings.planId, plan)),
      db.select({ n: count() }).from(keys).where(sql`${keyPlan} = ${plan}`),
      db
        .select({ n: count() })
        .from(organizations)
        .where(sql`${subscribedPlanOf(organizations.id)} = ${plan}`),
    ]);
    return {
      planId: plan,
      name: plans[plan].name,
      enabled: row?.enabled ?? false,
      activationLimit: row?.activationLimit ?? null,
      issued: Number(issued?.n ?? 0),
      subscribed: Number(subscribed?.n ?? 0),
    };
  }

  /** The workspace's key, as Account → Billing shows it. */
  async function workspaceKey(
    organizationId: string,
    runner: Executor = db,
  ): Promise<WorkspaceLicense | null> {
    const [found] = await runner
      .select({ ...keyFields, used })
      .from(keys)
      .leftJoin(products, eq(products.id, keys.productId))
      .where(eq(keys.organizationId, organizationId));
    if (!found) return null;
    const live = await runner
      .select()
      .from(activations)
      .where(
        and(
          eq(activations.licenseId, found.row.id),
          isNull(activations.deactivatedAt),
        ),
      )
      .orderBy(desc(activations.createdAt), asc(activations.id))
      .limit(workspaceInstancesShown);
    return {
      id: found.row.id,
      key: found.row.key,
      status: statusOf(found, now()),
      plan: planOf(found.plan),
      product: found.productName,
      expiresAt: iso(found.ends),
      activations: { used: Number(found.used), limit: found.limit },
      instances: live.map(instanceOf),
      createdAt: found.row.createdAt.toISOString(),
    };
  }

  /** The caller's place in the workspace, or a 403 like billing's. */
  async function membership(organizationId: string, userId: string) {
    const [row] = await db
      .select({ role: members.role })
      .from(members)
      .where(
        and(
          eq(members.organizationId, organizationId),
          eq(members.userId, userId),
        ),
      )
      .limit(1);
    if (!row)
      throw new HTTPException(403, {
        message: "You are not a member of this organisation",
      });
    return { canManage: managesWorkspace(row.role) };
  }

  /** A buyer's keys for one order, as they see them. */
  async function buyerKeys(orderId: string): Promise<BuyerLicense[]> {
    const at = now();
    const rows = await db
      .select({ ...keyFields, used })
      .from(keys)
      .leftJoin(products, eq(products.id, keys.productId))
      .leftJoin(orderItems, eq(orderItems.id, keys.orderItemId))
      .where(eq(keys.orderId, orderId))
      .orderBy(asc(orderItems.position), asc(keys.createdAt), asc(keys.id));
    return rows.map((found) => ({
      key: found.row.key,
      product: found.productName,
      status: statusOf(found, at),
      expiresAt: iso(found.ends),
      activations: { used: Number(found.used), limit: found.limit },
    }));
  }

  async function productOf(productId: string) {
    const [product] = await db
      .select({ id: products.id, kind: products.kind })
      .from(products)
      .where(eq(products.id, productId));
    if (!product)
      throw new HTTPException(404, { message: "That product doesn't exist" });
    return product;
  }

  async function settingOf(productId: string): Promise<LicenseSetting> {
    await productOf(productId);
    const [[row], [issued]] = await Promise.all([
      db.select().from(settings).where(eq(settings.productId, productId)),
      db.select({ n: count() }).from(keys).where(eq(keys.productId, productId)),
    ]);
    return {
      productId,
      enabled: row?.enabled ?? false,
      activationLimit: row?.activationLimit ?? null,
      days: row?.days ?? null,
      issued: Number(issued?.n ?? 0),
    };
  }

  async function get(id: string): Promise<AdminLicense> {
    const found = await rowById(id);
    const rows = await db
      .select({ activation: activations, removerName: users.name })
      .from(activations)
      .leftJoin(users, eq(users.id, activations.removedBy))
      .where(eq(activations.licenseId, id))
      .orderBy(
        sql`${activations.deactivatedAt} is not null`,
        desc(
          sql`coalesce(${activations.deactivatedAt}, ${activations.createdAt})`,
        ),
        asc(activations.id),
      )
      // The live ones come first, then as many ended ones as the page shows.
      .limit(Number(found.used) + endedShown + 1);
    let ended = 0;
    const instances: AdminActivation[] = [];
    for (const { activation, removerName } of rows) {
      if (activation.deactivatedAt && ++ended > endedShown) break;
      instances.push({
        id: activation.id,
        name: activation.name,
        activatedAt: activation.createdAt.toISOString(),
        deactivatedAt: iso(activation.deactivatedAt),
        removedBy: activation.removedBy
          ? { id: activation.removedBy, name: removerName ?? "An admin" }
          : null,
      });
    }
    return { ...adminRow(found, now()), instances };
  }

  /** Takes an instance off a key, raising `license.deactivated`. */
  async function takeOff(
    tx: BillingTransaction,
    licenseId: string,
    activationId: string,
    actorId: string,
    by: LicenseDeactivatedBy,
  ) {
    const [done] = await tx
      .update(activations)
      .set({ deactivatedAt: now(), removedBy: actorId })
      .where(
        and(
          eq(activations.id, activationId),
          eq(activations.licenseId, licenseId),
          isNull(activations.deactivatedAt),
        ),
      )
      .returning();
    if (!done)
      throw new HTTPException(404, {
        message: "That activation isn't active on this key",
      });
    await deactivated(tx, done, by);
    return done;
  }

  /** A key's id from the key itself, for agents that have only the key. */
  async function idOfKey(input: string) {
    const key = normaliseLicenseKey(input);
    if (!key) throw notFound();
    const [row] = await db
      .select({ id: keys.id })
      .from(keys)
      .where(eq(keys.key, key));
    if (!row) throw notFound();
    return row.id;
  }

  return {
    orderSide,
    hooks,

    // --- The public calls ------------------------------------------------

    async validate(input: LicenseValidateInput): Promise<LicenseAnswer> {
      const found = await findKey(db, input.key);
      const [activeNow, [instanceRow]] = await Promise.all([
        activeCount(db, found.row.id),
        input.instance
          ? db
              .select()
              .from(activations)
              .where(
                and(
                  eq(activations.id, input.instance),
                  eq(activations.licenseId, found.row.id),
                ),
              )
          : Promise.resolve([] as ActivationRow[]),
      ]);
      await touch(db, found.row.id);
      const license = publicLicense(found, activeNow);
      const instance = instanceRow ? instanceOf(instanceRow) : null;
      return {
        valid:
          license.status === "active" &&
          (!input.instance || Boolean(instance?.active)),
        license,
        instance,
      };
    },

    async activate(input: LicenseActivateInput): Promise<LicenseAnswer> {
      return db.transaction(async (tx) => {
        const found = await findKey(tx, input.key, true);
        const status = statusOf(found, now());
        if (status !== "active") throw stopped(status, found);
        const activeNow = await activeCount(tx, found.row.id);
        const limit = found.limit;
        if (limit !== null && activeNow >= limit)
          throw new HTTPException(409, {
            message: activationLimitMessage(limit),
            cause: { code: licenseErrorCodes.limitReached },
          });
        const [row] = await tx
          .insert(activations)
          .values({
            id: randomUUID(),
            licenseId: found.row.id,
            name: input.name,
            createdAt: now(),
          })
          .returning();
        await touch(tx, found.row.id);
        if (row && events) {
          const license = await eventLicense(tx, found.row.id);
          if (license)
            await events.license(
              tx,
              "license.activated",
              {
                license,
                instance: {
                  id: row.id,
                  name: row.name,
                  activatedAt: row.createdAt.toISOString(),
                },
              },
              { key: `license.activated:${row.id}` },
            );
        }
        return {
          valid: true,
          license: publicLicense(found, activeNow + 1),
          instance: row ? instanceOf(row) : null,
        };
      });
    },

    async deactivate(input: LicenseDeactivateInput): Promise<LicenseAnswer> {
      return db.transaction(async (tx) => {
        const found = await findKey(tx, input.key, true);
        const [row] = await tx
          .select()
          .from(activations)
          .where(
            and(
              eq(activations.id, input.instance),
              eq(activations.licenseId, found.row.id),
            ),
          )
          .for("update");
        if (!row) throw instanceNotFound();
        const [done] = row.deactivatedAt
          ? [row]
          : await tx
              .update(activations)
              .set({ deactivatedAt: now() })
              .where(eq(activations.id, row.id))
              .returning();
        await touch(tx, found.row.id);
        // Only the call that took it off says so.
        if (done && !row.deactivatedAt) await deactivated(tx, done, "app");
        const license = publicLicense(
          found,
          await activeCount(tx, found.row.id),
        );
        return {
          valid: license.status === "active",
          license,
          instance: instanceOf(done ?? row),
        };
      });
    },

    // --- Admin → Store → Licenses -------------------------------------

    async list(
      // `sampleOnly`: a read-only account's search matches the demo's keys.
      query: z.output<typeof adminLicenseListQuerySchema> & {
        sampleOnly?: boolean;
      },
    ): Promise<AdminLicenseList> {
      const at = now();
      const matching = and(
        searchCondition(query.q),
        query.product ? eq(keys.productId, query.product) : undefined,
        query.source === "plan"
          ? isNotNull(keys.organizationId)
          : query.source === "order"
            ? isNotNull(keys.orderId)
            : undefined,
        query.sampleOnly ? sampleRow(keys.id) : undefined,
      );
      const where = and(
        matching,
        query.status ? statusCondition(query.status, at) : undefined,
      );
      const [rows, [totals]] = await Promise.all([
        listed(db)
          .where(where)
          .orderBy(desc(keys.createdAt), asc(keys.id))
          .limit(licensePageSize)
          .offset((query.page - 1) * licensePageSize),
        db
          .select({
            all: count(),
            active: sql<number>`count(*) filter (where ${statusCondition("active", at)})`,
            expired: sql<number>`count(*) filter (where ${statusCondition("expired", at)})`,
            disabled: sql<number>`count(*) filter (where ${statusCondition("disabled", at)})`,
            refunded: sql<number>`count(*) filter (where ${statusCondition("refunded", at)})`,
          })
          .from(keys)
          .leftJoin(orders, eq(orders.id, keys.orderId))
          .leftJoin(organizations, eq(organizations.id, keys.organizationId))
          .leftJoin(products, eq(products.id, keys.productId))
          .where(matching),
      ]);
      const counts = {
        all: Number(totals?.all ?? 0),
        active: Number(totals?.active ?? 0),
        expired: Number(totals?.expired ?? 0),
        disabled: Number(totals?.disabled ?? 0),
        refunded: Number(totals?.refunded ?? 0),
      };
      return {
        items: rows.map((row) => adminRow(row, at)),
        total: query.status ? counts[query.status] : counts.all,
        pageSize: licensePageSize,
        counts,
      };
    },

    get,
    idOfKey,

    async disable(id: string, actorId: string) {
      const found = await rowById(id);
      if (found.row.revokedAt)
        throw new HTTPException(409, {
          message: "This key's order was refunded, so it's already off.",
        });
      if (!found.row.disabledAt)
        await db.transaction(async (tx) => {
          const at = now();
          const [done] = await tx
            .update(keys)
            .set({ disabledAt: at, disabledBy: actorId, updatedAt: at })
            .where(and(eq(keys.id, id), isNull(keys.disabledAt)))
            .returning({ id: keys.id });
          if (done) await revoked(tx, id, "disabled", at);
        });
      return {
        license: await get(id),
        message: `Disabled ${licenseKeyEnding(found.row.key)}. Your app's next check says it's disabled.`,
      };
    },

    async enable(id: string) {
      const found = await rowById(id);
      if (found.row.revokedAt)
        throw new HTTPException(409, {
          message:
            "This key's order was refunded, so it can't be turned back on.",
        });
      await db.transaction(async (tx) => {
        const at = now();
        const [done] = await tx
          .update(keys)
          .set({ disabledAt: null, disabledBy: null, updatedAt: at })
          .where(and(eq(keys.id, id), isNotNull(keys.disabledAt)))
          .returning({ id: keys.id });
        // Only the call that turned it on, and only if it works now.
        if (done) await reinstated(tx, id, "enabled", at);
      });
      return {
        license: await get(id),
        message: `Turned ${licenseKeyEnding(found.row.key)} back on.`,
      };
    },

    async removeActivation(id: string, activationId: string, actorId: string) {
      const found = await rowById(id);
      const done = await db.transaction((tx) =>
        takeOff(tx, id, activationId, actorId, "admin"),
      );
      return {
        license: await get(id),
        message: `Removed “${done.name}” from ${licenseKeyEnding(found.row.key)}. It frees one activation.`,
      };
    },

    /** An order's keys, on its page in Admin → Store → Orders. */
    async forOrder(orderId: string): Promise<AdminLicenseRow[]> {
      const [order] = await db
        .select({ id: orders.id })
        .from(orders)
        .where(eq(orders.id, orderId));
      if (!order)
        throw new HTTPException(404, { message: "That order doesn't exist" });
      const at = now();
      const rows = await listed(db)
        .leftJoin(orderItems, eq(orderItems.id, keys.orderItemId))
        .where(eq(keys.orderId, orderId))
        .orderBy(asc(orderItems.position), asc(keys.createdAt), asc(keys.id));
      return rows.map((row) => adminRow(row, at));
    },

    settingOf,

    async saveSetting(
      productId: string,
      input: LicenseSettingInput,
    ): Promise<LicenseSetting> {
      const product = await productOf(productId);
      if (input.enabled && !issuesLicenseKeys(product.kind))
        throw new HTTPException(400, {
          message: "Only downloads and bundles can issue license keys",
        });
      const values = {
        enabled: input.enabled,
        activationLimit: input.activationLimit,
        days: input.days,
        updatedAt: now(),
      };
      await db
        .insert(settings)
        .values({ productId, ...values })
        .onConflictDoUpdate({ target: settings.productId, set: values });
      return settingOf(productId);
    },

    // --- Plans' keys, in Admin → Store → Licenses (part B) ----------------

    async planSettings(): Promise<LicensePlan[]> {
      return Promise.all(paidPlanIds.map((plan) => planSetting(plan)));
    },

    planSetting,

    /**
     * Saves a plan's setting. Ticking it gives a key to each workspace on
     * the plan that hasn't one, and the keys it had given before work
     * again, each raising `license.reinstated`; unticking it stops theirs,
     * each raising `license.revoked`. The number of activations applies to
     * every key the plan gives at once. The keys are read in one query and
     * their events saved in batches, so a busy plan is a few statements.
     */
    async savePlan(plan: PaidPlanId, input: LicensePlanInput) {
      const result = await db.transaction(async (tx) => {
        const at = now();
        // Locked for update: a webhook's change waits (`lockedPlanSetting`).
        const [before] = await tx
          .select()
          .from(planSettings)
          .where(eq(planSettings.planId, plan))
          .for("update");
        const wasOn = Boolean(before?.enabled);
        // The plan's workspaces' keys that an admin hasn't stopped: those it
        // gives while it's ticked.
        const theirs = and(
          isNotNull(keys.organizationId),
          sql`${subscribedPlan} = ${plan}`,
          isNull(keys.disabledAt),
          isNull(keys.revokedAt),
        ) as SQL;
        const values = {
          enabled: input.enabled,
          activationLimit: input.activationLimit,
          updatedAt: at,
        };
        await tx
          .insert(planSettings)
          .values({ planId: plan, ...values })
          .onConflictDoUpdate({ target: planSettings.planId, set: values });
        let made = 0;
        let stopped = 0;
        if (input.enabled) {
          const on = await workspacesOn(tx, plan);
          made = await givePlanKeys(
            tx,
            on.map((row) => row.id),
            plan,
            input,
            at,
          );
          // Ticked again: the keys made before now (not this save's) had
          // stopped, and work again.
          if (!wasOn && events) {
            const back = await eventLicenses(
              tx,
              and(theirs, lt(keys.createdAt, at)) as SQL,
            );
            await events.licenses(
              tx,
              "license.reinstated",
              back
                .filter((license) => license.status === "active")
                .map((license) => ({
                  payload: {
                    license,
                    reason: "plan_enabled" as const,
                    reinstatedAt: at.toISOString(),
                  },
                })),
            );
          }
        } else if (wasOn) {
          // Unticked: the keys it gave until this save, read as they are now.
          const ending = await eventLicenses(tx, theirs);
          stopped = ending.length;
          if (events)
            await events.licenses(
              tx,
              "license.revoked",
              ending.map((license) => ({
                payload: {
                  license,
                  reason: "plan_ended" as const,
                  revokedAt: at.toISOString(),
                },
              })),
            );
        }
        return { made, stopped };
      });
      const saved = await planSetting(plan);
      const name = plans[plan].name;
      const made =
        result.made === 1
          ? "1 workspace on it got its key."
          : `${result.made.toLocaleString("en-GB")} workspaces on it got theirs.`;
      const stopped =
        result.stopped === 1
          ? "1 workspace's key stopped working."
          : `${result.stopped.toLocaleString("en-GB")} workspaces' keys stopped working.`;
      const message = input.enabled
        ? result.made
          ? `${name} gives a license key. ${made}`
          : `${name} gives a license key.`
        : result.stopped
          ? `${name} no longer gives a license key. ${stopped}`
          : `${name} no longer gives a license key.`;
      return {
        plan: saved,
        message,
        made: result.made,
        stopped: result.stopped,
      };
    },

    // --- A workspace's plan key, in Account → Billing (part B) -------------

    async forWorkspace(
      organizationId: string,
      userId: string,
    ): Promise<WorkspaceLicenseAnswer> {
      const { canManage } = await membership(organizationId, userId);
      const [license, offered] = await Promise.all([
        workspaceKey(organizationId),
        db
          .select({ planId: planSettings.planId })
          .from(planSettings)
          .where(eq(planSettings.enabled, true)),
      ]);
      return {
        license,
        plans: paidPlanIds.filter((plan) =>
          offered.some((row) => row.planId === plan),
        ),
        canManage,
      };
    },

    async removeWorkspaceActivation(
      organizationId: string,
      activationId: string,
      userId: string,
    ) {
      const { canManage } = await membership(organizationId, userId);
      if (!canManage)
        throw new HTTPException(403, {
          message: "Only owners and admins can deactivate the license key",
        });
      const [key] = await db
        .select({ id: keys.id, key: keys.key })
        .from(keys)
        .where(eq(keys.organizationId, organizationId));
      if (!key)
        throw new HTTPException(404, {
          message: "This workspace has no license key",
        });
      const done = await db.transaction((tx) =>
        takeOff(tx, key.id, activationId, userId, "workspace"),
      );
      const license = await workspaceKey(organizationId);
      if (!license)
        throw new HTTPException(404, {
          message: "This workspace has no license key",
        });
      return {
        license,
        message: `Deactivated “${done.name}”. It frees one activation.`,
      };
    },

    // --- The buyer ---------------------------------------------------------

    /** The signed-in buyer's keys for one of their own orders. */
    async mine(userId: string, orderId: string): Promise<BuyerLicense[]> {
      const [order] = await db
        .select({ id: orders.id })
        .from(orders)
        .where(
          and(
            eq(orders.id, orderId),
            eq(orders.userId, userId),
            inArray(orders.status, buyerStatuses),
          ),
        );
      // Someone else's order is as missing as one that doesn't exist.
      if (!order)
        throw new HTTPException(404, { message: "Not one of your orders" });
      return buyerKeys(order.id);
    },

    /**
     * The keys of the order a Stripe checkout session paid for, for the
     * completion page: none until Stripe's webhook says it's paid. The
     * session id, from Stripe's redirect, is what lets you see them.
     */
    async bySession(sessionId: string): Promise<BuyerLicense[]> {
      const [order] = await db
        .select({ id: orders.id })
        .from(orders)
        .where(eq(orders.stripeSessionId, sessionId));
      if (!order)
        throw new HTTPException(404, {
          message: "There's no order for that checkout",
        });
      return buyerKeys(order.id);
    },
  };
}

export type Licenses = ReturnType<typeof createLicenses>;
