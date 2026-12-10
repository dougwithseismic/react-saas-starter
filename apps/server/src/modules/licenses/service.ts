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
 */
import { randomBytes, randomUUID } from "node:crypto";
import {
  type AdminActivation,
  type AdminLicense,
  type AdminLicenseList,
  type AdminLicenseRow,
  activationLimitMessage,
  type adminLicenseListQuerySchema,
  type BuyerLicense,
  isSampleData,
  issuesLicenseKeys,
  type LicenseActivateInput,
  type LicenseAnswer,
  type LicenseDeactivateInput,
  type LicenseInstance,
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
  type PublicLicense,
  sampleDataPrefix,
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
  lte,
  or,
  type SQL,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { z } from "zod";
import { sampleRow } from "../../lib/demo-privacy.js";
import type { BillingTransaction } from "../billing/hooks.js";

const {
  licenseKeys: keys,
  licenseActivations: activations,
  licenseProducts: settings,
  storeProducts: products,
  storeOrders: orders,
  storeOrderItems: orderItems,
  user: users,
} = schema;

type Executor = Database | BillingTransaction;
type OrderRow = typeof orders.$inferSelect;
type OrderItemRow = typeof orderItems.$inferSelect;
type KeyRow = typeof keys.$inferSelect;
type ActivationRow = typeof activations.$inferSelect;

const dayMs = 24 * 60 * 60 * 1000;
export const licensePageSize = 25;
/** The ended activations an admin sees on a key, besides the active ones. */
const endedShown = 50;
/** Orders the buyer sees: placed and paid at some point. */
const buyerStatuses = ["paid", "partially_refunded", "refunded"];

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
  ): Promise<number>;
};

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

/** Why a key that isn't active can't be activated. */
function ended(status: Exclude<LicenseStatus, "active">, row: KeyRow) {
  const words = {
    expired: row.expiresAt
      ? `This license key expired on ${day(row.expiresAt)}`
      : "This license key has expired",
    disabled: "This license key has been disabled",
    refunded: "This license key's order was refunded, so it no longer works",
  } as const;
  return new HTTPException(403, {
    message: words[status],
    cause: { code: licenseErrorCodes[status] },
  });
}

/**
 * A key whose order or line is closed, as a download closes: the order
 * cancelled or its payment plan stopped, or the line taken back. Such a key
 * reads as disabled until the order opens again.
 */
const closed = sql<boolean>`(exists (select 1 from store_orders o where o.id = ${keys.orderId} and (o.cancelled_at is not null or o.suspended_at is not null)) or exists (select 1 from store_order_items i where i.id = ${keys.orderItemId} and i.revoked_at is not null))`;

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
      return and(live, lte(keys.expiresAt, at)) as SQL;
    case "active":
      return and(
        live,
        or(isNull(keys.expiresAt), gt(keys.expiresAt, at)),
      ) as SQL;
  }
}

/** A search over keys (any case, with or without dashes), products and buyers. */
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
    eq(keys.id, q),
  );
}

const used = sql<number>`(select count(*)::int from license_activations a where a.license_id = ${keys.id} and a.deactivated_at is null)`;
const productName = sql<string>`coalesce(${products.title}, ${keys.productTitle})`;

const rowFields = {
  key: keys,
  productName,
  used,
  closed,
  orderNumber: orders.number,
  userId: orders.userId,
  name: orders.name,
  email: orders.email,
};
type Listed = {
  key: KeyRow;
  productName: string;
  used: number;
  closed: boolean;
  orderNumber: number;
  userId: string | null;
  name: string | null;
  email: string | null;
};

const iso = (at: Date | null) => (at ? at.toISOString() : null);

function instanceOf(row: ActivationRow): LicenseInstance {
  return {
    id: row.id,
    name: row.name,
    active: !row.deactivatedAt,
    activatedAt: row.createdAt.toISOString(),
  };
}

export type LicenseDeps = {
  now?: () => Date;
};

export function createLicenses(db: Database, deps: LicenseDeps = {}) {
  const now = deps.now ?? (() => new Date());

  function adminRow(listed: Listed, at: Date): AdminLicenseRow {
    const row = listed.key;
    return {
      id: row.id,
      key: row.key,
      status: licenseStatusOf({ ...row, closed: listed.closed }, at),
      product: { id: row.productId, title: listed.productName },
      order: { id: row.orderId, number: listed.orderNumber },
      buyer: { userId: listed.userId, name: listed.name, email: listed.email },
      activations: { used: Number(listed.used), limit: row.activationLimit },
      expiresAt: iso(row.expiresAt),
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
      .innerJoin(orders, eq(orders.id, keys.orderId))
      .leftJoin(products, eq(products.id, keys.productId));

  async function rowById(id: string) {
    const [found] = await listed(db).where(eq(keys.id, id));
    if (!found)
      throw new HTTPException(404, { message: "That license doesn't exist" });
    return found;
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
      .select({ row: keys, productName, closed })
      .from(keys)
      .leftJoin(products, eq(products.id, keys.productId))
      .where(eq(keys.key, key));
    const [found] = lock
      ? await query.for("update", { of: keys })
      : await query;
    if (!found) throw notFound();
    return found;
  }

  function publicLicense(
    found: { row: KeyRow; productName: string; closed: boolean },
    activeNow: number,
  ): PublicLicense {
    return {
      status: licenseStatusOf({ ...found.row, closed: found.closed }, now()),
      product: { id: found.row.productId, name: found.productName },
      expiresAt: iso(found.row.expiresAt),
      activations: { used: activeNow, limit: found.row.activationLimit },
    };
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

    async revoke(tx, order, at) {
      const done = await tx
        .update(keys)
        .set({ revokedAt: at, updatedAt: new Date() })
        .where(and(eq(keys.orderId, order.id), isNull(keys.revokedAt)))
        .returning({ id: keys.id });
      return done.length;
    },
  };

  /** A buyer's keys for one order, as they see them. */
  async function buyerKeys(orderId: string): Promise<BuyerLicense[]> {
    const at = now();
    const rows = await db
      .select({ row: keys, productName, used, closed })
      .from(keys)
      .leftJoin(products, eq(products.id, keys.productId))
      .leftJoin(orderItems, eq(orderItems.id, keys.orderItemId))
      .where(eq(keys.orderId, orderId))
      .orderBy(asc(orderItems.position), asc(keys.createdAt), asc(keys.id));
    return rows.map(
      ({ row, productName: name, used: inUse, closed: shut }) => ({
        key: row.key,
        product: name,
        status: licenseStatusOf({ ...row, closed: shut }, at),
        expiresAt: iso(row.expiresAt),
        activations: { used: Number(inUse), limit: row.activationLimit },
      }),
    );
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

  return {
    orderSide,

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
        const status = licenseStatusOf(
          { ...found.row, closed: found.closed },
          now(),
        );
        if (status !== "active") throw ended(status, found.row);
        const activeNow = await activeCount(tx, found.row.id);
        const limit = found.row.activationLimit;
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
          .innerJoin(orders, eq(orders.id, keys.orderId))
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

    async disable(id: string, actorId: string) {
      const found = await rowById(id);
      if (found.key.revokedAt)
        throw new HTTPException(409, {
          message: "This key's order was refunded, so it's already off.",
        });
      if (!found.key.disabledAt)
        await db
          .update(keys)
          .set({ disabledAt: now(), disabledBy: actorId, updatedAt: now() })
          .where(and(eq(keys.id, id), isNull(keys.disabledAt)));
      return {
        license: await get(id),
        message: `Disabled ${licenseKeyEnding(found.key.key)}. Your app's next check says it's disabled.`,
      };
    },

    async enable(id: string) {
      const found = await rowById(id);
      if (found.key.revokedAt)
        throw new HTTPException(409, {
          message:
            "This key's order was refunded, so it can't be turned back on.",
        });
      await db
        .update(keys)
        .set({ disabledAt: null, disabledBy: null, updatedAt: now() })
        .where(eq(keys.id, id));
      return {
        license: await get(id),
        message: `Turned ${licenseKeyEnding(found.key.key)} back on.`,
      };
    },

    async removeActivation(id: string, activationId: string, actorId: string) {
      const found = await rowById(id);
      const [done] = await db
        .update(activations)
        .set({ deactivatedAt: now(), removedBy: actorId })
        .where(
          and(
            eq(activations.id, activationId),
            eq(activations.licenseId, id),
            isNull(activations.deactivatedAt),
          ),
        )
        .returning({ name: activations.name });
      if (!done)
        throw new HTTPException(404, {
          message: "That activation isn't active on this key",
        });
      return {
        license: await get(id),
        message: `Removed “${done.name}” from ${licenseKeyEnding(found.key.key)}. It frees one activation.`,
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
