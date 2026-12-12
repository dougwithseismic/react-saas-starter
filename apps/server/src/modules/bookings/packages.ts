/*
 * Session packages and buyer credits: admin management, store product sync,
 * checkout, and account/page credit queries (PRD 153, part B2).
 */
import {
  type AccountBookingCredit,
  type AdminBookingCredit,
  type AdminBookingPackage,
  type BookingPackageCheckout,
  type BookingPackageStatus,
  type BookingPageCredit,
  bookingCreditAdjustInputSchema,
  bookingLimits,
  bookingPackageInputSchema,
  bookingPackageWords,
  bookTypePath,
  type PublicBookingPackage,
  storeCheckoutBranding,
} from "@repo/contracts";
import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  ne,
  or,
  sql,
} from "@repo/db";
import { readStoreSettings } from "../store/service.js";
import {
  accountHref,
  atSqlOf,
  type BookingsRuntime,
  type CreditRow,
  credits,
  type Executor,
  fail,
  hour,
  leftOf,
  leftSql,
  orderItems,
  orders,
  type PackageRow,
  packagesTable,
  products,
  type Runner,
  sessionFor,
  spendable,
  type TypeRow,
  types,
  users,
  variants,
} from "./shared.js";

export function createBookingPackages(runtime: BookingsRuntime) {
  const {
    db,
    deps,
    origin,
    now,
    logger,
    gateway,
    checkoutOn,
    siteName,
    creditState,
  } = runtime;

  /** Each package's buyers (paid credits) and the sessions they've left. */
  async function packageStats(runner: Runner = db, packageId?: string) {
    const at = atSqlOf(now());
    const rows = await runner
      .select({
        packageId: credits.packageId,
        buyers: count(),
        left: sql<number>`coalesce(sum(case when ${credits.status} = 'active' and (${credits.expiresAt} is null or ${credits.expiresAt} > ${at}) then greatest(${leftSql}, 0) else 0 end), 0)`,
      })
      .from(credits)
      .where(
        and(
          inArray(credits.status, ["active", "refunded"]),
          packageId ? eq(credits.packageId, packageId) : undefined,
        ),
      )
      .groupBy(credits.packageId);
    return new Map(
      rows.map((row) => [
        row.packageId,
        { buyers: Number(row.buyers), left: Number(row.left) },
      ]),
    );
  }

  const adminPackage = (
    row: PackageRow,
    type: Pick<TypeRow, "title" | "minutes"> | null,
    stats?: { buyers: number; left: number },
  ): AdminBookingPackage => ({
    id: row.id,
    title: row.title,
    typeId: row.typeId,
    typeTitle: type?.title ?? "",
    minutes: type?.minutes ?? 0,
    sessions: row.sessions,
    price: row.price,
    expiryDays: row.expiryDays,
    status: row.status as BookingPackageStatus,
    position: row.position,
    buyers: stats?.buyers ?? 0,
    creditsLeft: stats?.left ?? 0,
    productId: row.productId,
  });

  async function listPackages() {
    const [rows, stats, store] = await Promise.all([
      db
        .select({
          row: packagesTable,
          title: types.title,
          minutes: types.minutes,
        })
        .from(packagesTable)
        .innerJoin(types, eq(types.id, packagesTable.typeId))
        .orderBy(asc(packagesTable.position), asc(packagesTable.createdAt)),
      packageStats(),
      readStoreSettings(db),
    ]);
    return {
      packages: rows.map(({ row, ...type }) =>
        adminPackage(row, type, stats.get(row.id)),
      ),
      currency: store.currency,
      checkout: checkoutOn(),
    };
  }

  async function onePackage(id: string, runner: Runner = db) {
    const [found] = await runner
      .select({
        row: packagesTable,
        title: types.title,
        minutes: types.minutes,
      })
      .from(packagesTable)
      .innerJoin(types, eq(types.id, packagesTable.typeId))
      .where(eq(packagesTable.id, id));
    if (!found) throw fail(404, "That package doesn't exist");
    const stats = await packageStats(runner, id);
    return adminPackage(found.row, found, stats.get(id));
  }

  /**
   * A package's store product (kind `booking`, unlisted), one variant whose
   * id is the package's at its price: on sale while the package and its
   * type are, archived otherwise, and kept for the orders that bought it.
   */
  async function syncPackageProduct(
    tx: Executor,
    row: PackageRow,
    type: TypeRow,
    actorId: string | null,
  ) {
    const at = now();
    const selling = row.status === "active" && type.status === "active";
    const description = `${bookingPackageWords(row.sessions, type.minutes)}: ${type.title}`;
    const [product] = row.productId
      ? await tx.select().from(products).where(eq(products.id, row.productId))
      : [];
    const productId = product?.id ?? crypto.randomUUID();
    if (!product) {
      await tx.insert(products).values({
        id: productId,
        slug: `booking-package-${row.id}`,
        title: row.title,
        description,
        kind: "booking",
        status: selling ? "active" : "archived",
        options: [],
        createdBy: actorId,
        updatedBy: actorId,
        createdAt: at,
        updatedAt: at,
        publishedAt: at,
      });
      await tx
        .update(packagesTable)
        .set({ productId })
        .where(eq(packagesTable.id, row.id));
    } else
      await tx
        .update(products)
        .set({
          title: row.title,
          description,
          status: selling ? "active" : "archived",
          updatedBy: actorId,
          updatedAt: at,
        })
        .where(eq(products.id, product.id));
    await tx
      .insert(variants)
      .values({
        id: row.id,
        productId,
        position: 0,
        options: [],
        price: row.price,
        createdAt: at,
        updatedAt: at,
      })
      .onConflictDoUpdate({
        target: variants.id,
        set: { productId, price: row.price, available: true, updatedAt: at },
      });
    return productId;
  }

  /**
   * A package's type: one of the host's, and paid. A free session needs no
   * package, and its sessions couldn't be told from a free booking.
   * `keepFree` lets a package whose type was free already be saved off
   * sale, so it can still be switched off.
   */
  async function packageType(tx: Executor, typeId: string, keepFree = false) {
    const [type] = await tx.select().from(types).where(eq(types.id, typeId));
    if (!type) throw fail(400, "Choose one of your booking types");
    if (type.price === 0 && !keepFree)
      throw fail(
        400,
        "That session is free, so it needs no package: choose a paid one",
      );
    return type;
  }

  async function createPackage(raw: unknown, actorId: string) {
    const input = bookingPackageInputSchema.parse(raw);
    const id = await db.transaction(async (tx) => {
      const [{ total } = { total: 0 }] = await tx
        .select({ total: count() })
        .from(packagesTable);
      if (Number(total) >= bookingLimits.packages)
        throw fail(
          409,
          `You can have ${bookingLimits.packages} packages at most`,
        );
      const type = await packageType(tx, input.typeId);
      const at = now();
      const [row] = await tx
        .insert(packagesTable)
        .values({
          id: crypto.randomUUID(),
          ...input,
          position: Number(total),
          createdAt: at,
          updatedAt: at,
        })
        .returning();
      if (!row) throw fail(409, "That package wasn't saved");
      await syncPackageProduct(tx, row, type, actorId);
      return row.id;
    });
    return onePackage(id);
  }

  /**
   * A package saved. What it changes is what's sold from now on: buyers
   * keep the sessions, and the time to use them, they bought.
   */
  async function savePackage(id: string, raw: unknown, actorId: string) {
    const input = bookingPackageInputSchema.parse(raw);
    await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(packagesTable)
        .where(eq(packagesTable.id, id))
        .for("update");
      if (!existing) throw fail(404, "That package doesn't exist");
      if (input.typeId !== existing.typeId) {
        const [{ sold } = { sold: 0 }] = await tx
          .select({ sold: count() })
          .from(credits)
          .where(and(eq(credits.packageId, id), ne(credits.status, "lapsed")));
        if (Number(sold) > 0)
          throw fail(
            409,
            "It's been bought, so its sessions stay of the same type: add a new package for another",
          );
      }
      const type = await packageType(
        tx,
        input.typeId,
        input.typeId === existing.typeId && input.status === "hidden",
      );
      const [row] = await tx
        .update(packagesTable)
        .set({ ...input, updatedAt: now() })
        .where(eq(packagesTable.id, id))
        .returning();
      if (row) await syncPackageProduct(tx, row, type, actorId);
    });
    return onePackage(id);
  }

  async function deletePackage(id: string, actorId: string) {
    await db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(packagesTable)
        .where(eq(packagesTable.id, id))
        .for("update");
      if (!row) throw fail(404, "That package doesn't exist");
      // Every purchase counts, lapsed ones too: a late payment still turns
      // a lapsed one on.
      const [{ sold } = { sold: 0 }] = await tx
        .select({ sold: count() })
        .from(credits)
        .where(eq(credits.packageId, id));
      if (Number(sold) > 0)
        throw fail(
          409,
          "Someone has bought it, or started to: switch it off instead, so nobody new can buy it",
        );
      // Its product stays for any order that opened a checkout, archived.
      if (row.productId)
        await tx
          .update(products)
          .set({ status: "archived", updatedBy: actorId, updatedAt: now() })
          .where(eq(products.id, row.productId));
      await tx.delete(packagesTable).where(eq(packagesTable.id, id));
    });
    return { ok: true as const };
  }

  const adminCredit = (
    row: CreditRow,
    number: number | null,
  ): AdminBookingCredit & { userId: string } => ({
    id: row.id,
    name: "",
    email: "",
    state: creditState(row),
    sessions: row.sessions,
    used: row.used,
    added: row.added,
    voided: row.voided,
    left: leftOf(row),
    expiresAt: row.expiresAt?.toISOString() ?? null,
    boughtAt: (row.paidAt ?? row.createdAt).toISOString(),
    orderId: row.orderId,
    orderNumber: number,
    userId: row.userId,
  });

  /** A package and who bought it (paid), newest first, 500 at most. */
  async function packageBuyers(id: string) {
    const [pkg, rows, store] = await Promise.all([
      onePackage(id),
      db
        .select({
          credit: credits,
          number: orders.number,
          name: users.name,
          email: users.email,
        })
        .from(credits)
        .innerJoin(users, eq(users.id, credits.userId))
        .leftJoin(orders, eq(orders.id, credits.orderId))
        .where(
          and(
            eq(credits.packageId, id),
            inArray(credits.status, ["active", "refunded"]),
          ),
        )
        .orderBy(desc(credits.paidAt), desc(credits.createdAt))
        .limit(bookingLimits.packageBuyers),
      readStoreSettings(db),
    ]);
    return {
      package: pkg,
      buyers: rows.map(({ credit, number, name, email }) => ({
        ...adminCredit(credit, number),
        name,
        email,
      })),
      currency: store.currency,
    };
  }

  /**
   * An admin adds a session to a buyer's package, or takes one off (one
   * left at least). Under the credit's row lock, so it never crosses a
   * booking spending the last one.
   */
  async function adjustCredit(id: string, raw: unknown) {
    const { change } = bookingCreditAdjustInputSchema.parse(raw);
    return db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(credits)
        .where(eq(credits.id, id))
        .for("update");
      if (!row || (row.status !== "active" && row.status !== "refunded"))
        throw fail(404, "That buyer's package doesn't exist");
      if (row.status !== "active")
        throw fail(
          409,
          "Its order was refunded, so its sessions were cancelled",
        );
      if (row.expiresAt && row.expiresAt <= now())
        throw fail(
          409,
          "It has run out, so its sessions can't be booked: nothing to add or take off",
        );
      if (change < 0 && leftOf(row) < 1)
        throw fail(409, "It has no sessions left to take off");
      if (change > 0 && leftOf(row) >= bookingLimits.packageSessions)
        throw fail(
          409,
          `A package has ${bookingLimits.packageSessions} sessions left at most`,
        );
      const [saved] = await tx
        .update(credits)
        .set({ added: row.added + change, updatedAt: now() })
        .where(eq(credits.id, id))
        .returning();
      const after = saved ?? row;
      return {
        credit: after,
        before: leftOf(row),
        left: leftOf(after),
        change,
      };
    });
  }

  /** The packages on sale on /book: on, of an open type, while Stripe is
   * set up. */
  async function onSale(runner: Runner = db): Promise<PublicBookingPackage[]> {
    if (!checkoutOn()) return [];
    const rows = await runner
      .select({ row: packagesTable, type: types })
      .from(packagesTable)
      .innerJoin(types, eq(types.id, packagesTable.typeId))
      .where(
        and(eq(packagesTable.status, "active"), eq(types.status, "active")),
      )
      .orderBy(asc(packagesTable.position), asc(packagesTable.createdAt));
    return rows.map(({ row, type }) => ({
      id: row.id,
      title: row.title,
      sessions: row.sessions,
      price: row.price,
      expiryDays: row.expiryDays,
      type: { slug: type.slug, title: type.title, minutes: type.minutes },
    }));
  }

  /** The signed-in booker's packages of a type a session can be booked
   * from, the soonest to run out first. */
  async function creditsFor(
    runner: Runner,
    userId: string,
    typeId: string,
  ): Promise<BookingPageCredit[]> {
    const rows = await runner
      .select()
      .from(credits)
      .where(
        and(
          eq(credits.userId, userId),
          eq(credits.typeId, typeId),
          spendable(now()),
        ),
      )
      .orderBy(sql`${credits.expiresAt} asc nulls last`, asc(credits.paidAt))
      .limit(20);
    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      left: leftOf(row),
      expiresAt: row.expiresAt?.toISOString() ?? null,
    }));
  }

  /**
   * Buys a package: a store order of its product, paid through Stripe's
   * embedded checkout, and the buyer's credit for it, waiting on the
   * webhook. Only signed in: the sessions are kept on the account.
   */
  async function buyPackage(
    id: string,
    buyer: { id: string; email: string; name: string },
  ): Promise<BookingPackageCheckout> {
    const store = await readStoreSettings(db);
    if (!checkoutOn())
      throw fail(503, "Packages can't be bought here yet. Try again later.");
    const placed = await db.transaction(async (tx) => {
      const [found] = await tx
        .select({ row: packagesTable, type: types })
        .from(packagesTable)
        .innerJoin(types, eq(types.id, packagesTable.typeId))
        .where(
          and(
            eq(packagesTable.id, id),
            eq(packagesTable.status, "active"),
            eq(types.status, "active"),
          ),
        );
      if (!found) throw fail(404, "That package isn't on sale");
      const { row, type } = found;
      const productId =
        row.productId ?? (await syncPackageProduct(tx, row, type, null));
      const at = now();
      const orderId = crypto.randomUUID();
      const orderItemId = crypto.randomUUID();
      const [order] = await tx
        .insert(orders)
        .values({
          id: orderId,
          cartId: null,
          userId: buyer.id,
          currency: store.currency,
          subtotal: row.price,
          discount: 0,
          total: row.price,
          promotionCodes: [],
          email: buyer.email,
          name: buyer.name || null,
          reservedUntil: new Date(at.getTime() + sessionFor),
        })
        .returning({ number: orders.number });
      const words = bookingPackageWords(row.sessions, type.minutes);
      await tx.insert(orderItems).values({
        id: orderItemId,
        orderId,
        position: 0,
        productId,
        variantId: row.id,
        title: row.title,
        variantTitle: `${words}: ${type.title}`,
        image: null,
        kind: "booking",
        unitPrice: row.price,
        quantity: 1,
      });
      await tx.insert(credits).values({
        id: crypto.randomUUID(),
        packageId: row.id,
        typeId: type.id,
        title: row.title,
        userId: buyer.id,
        orderId,
        orderItemId,
        sessions: row.sessions,
        expiryDays: row.expiryDays,
        createdAt: at,
        updatedAt: at,
      });
      return { orderId, number: order?.number ?? 0, row, words, type };
    });
    const stripe = gateway();
    if (!stripe || (!deps.publishableKey && !deps.hostedCheckout)) {
      await db.delete(orders).where(eq(orders.id, placed.orderId));
      throw fail(503, "Packages can't be bought here yet. Try again later.");
    }
    let session: { id: string; clientSecret: string; checkoutUrl?: string };
    try {
      session = await stripe.createSession({
        orderId: placed.orderId,
        orderNumber: placed.number,
        currency: store.currency,
        lines: [
          {
            name: placed.row.title,
            description: `${placed.words}: ${placed.type.title}`,
            image: null,
            unitAmount: placed.row.price,
            quantity: 1,
          },
        ],
        email: buyer.email,
        returnUrl: `${origin}${accountHref}`,
        expiresAt: new Date(Date.now() + sessionFor),
        shipping: null,
        automaticTax: store.taxMode === "stripe",
        pricesIncludeTax: store.pricesIncludeTax,
        coupon: null,
        phone: false,
        branding: {
          ...storeCheckoutBranding,
          displayName: await siteName(),
        },
      });
    } catch (error) {
      // Nothing to pay: the order and its credit go.
      await db.delete(orders).where(eq(orders.id, placed.orderId));
      logger?.warn(
        { errorName: error instanceof Error ? error.name : "Error" },
        "Opening a package's checkout failed",
      );
      throw fail(503, "Payment provider didn't answer. Try again in a moment.");
    }
    await db
      .update(orders)
      .set({ stripeSessionId: session.id, updatedAt: new Date() })
      .where(eq(orders.id, placed.orderId));
    return {
      clientSecret: session.clientSecret,
      publishableKey: deps.publishableKey ?? "",
      ...(session.checkoutUrl ? { checkoutUrl: session.checkoutUrl } : {}),
      total: placed.row.price,
      currency: store.currency,
      href: accountHref,
    };
  }

  /** The signed-in buyer's packages, newest first: paid ones, and one
   * being paid for: its checkout still open, or paid and waiting on
   * Stripe's webhook (a day at most), or paid by a method that takes days
   * to settle, such as a bank debit (`processing`, until it settles or
   * fails). */
  async function accountCredits(userId: string) {
    const dayAgo = new Date(now().getTime() - 24 * hour);
    const rows = await db
      .select({ credit: credits, type: types })
      .from(credits)
      .innerJoin(orders, eq(orders.id, credits.orderId))
      .leftJoin(types, eq(types.id, credits.typeId))
      .where(
        and(
          eq(credits.userId, userId),
          or(
            inArray(credits.status, ["active", "refunded"]),
            and(
              eq(credits.status, "pending"),
              isNotNull(orders.stripeSessionId),
              or(
                and(
                  eq(orders.status, "pending"),
                  gt(credits.createdAt, dayAgo),
                ),
                eq(orders.status, "processing"),
              ),
            ),
          ),
        ),
      )
      .orderBy(desc(credits.createdAt))
      .limit(100);
    return {
      credits: rows.map(({ credit, type }): AccountBookingCredit => {
        const state = creditState(credit);
        return {
          id: credit.id,
          title: credit.title,
          typeTitle: type?.title ?? credit.title,
          minutes: type?.minutes ?? 0,
          state,
          sessions: credit.sessions + credit.added,
          used: credit.used,
          left: state === "active" ? leftOf(credit) : 0,
          expiresAt: credit.expiresAt?.toISOString() ?? null,
          boughtAt: (credit.paidAt ?? credit.createdAt).toISOString(),
          bookHref:
            state === "active" && type?.status === "active"
              ? bookTypePath(type.slug)
              : null,
          orderId: credit.orderId,
        };
      }),
    };
  }

  return {
    listPackages,
    onePackage,
    createPackage,
    savePackage,
    deletePackage,
    packageBuyers,
    adjustCredit,
    onSale,
    creditsFor,
    buyPackage,
    accountCredits,
  };
}

export type BookingPackages = ReturnType<typeof createBookingPackages>;
