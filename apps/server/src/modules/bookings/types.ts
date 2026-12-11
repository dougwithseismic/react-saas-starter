/*
 * Booking types, store product sync for paid types, and the designed type
 * page & preview queries (PRD 153, part A; PRD 156, part D).
 */
import {
  type AdminBookingType,
  type BookingHost,
  type BookingTypeStatus,
  bookingLimits,
  bookingMeetingWords,
  bookingSlug,
  bookingTypeInputSchema,
  type SiteBooking,
} from "@repo/contracts";
import { and, asc, count, eq, gt, ne, type SQL, sql } from "@repo/db";
import { readStoreSettings } from "../store/service.js";
import {
  type BookingsRuntime,
  bookings,
  type Executor,
  fail,
  live,
  packagesTable,
  products,
  publicType,
  type Runner,
  settingsId,
  settingsTable,
  type TypeRow,
  types,
  users,
  variants,
} from "./shared.js";

export function createBookingTypes(runtime: BookingsRuntime) {
  const { db, deps, now, checkoutOn } = runtime;

  async function activeType(runner: Runner, slug: string) {
    const [row] = await runner
      .select()
      .from(types)
      .where(and(eq(types.slug, slug), eq(types.status, "active")));
    return row ?? null;
  }

  async function upcomingByType(runner: Runner = db) {
    const rows = await runner
      .select({ typeId: bookings.typeId, upcoming: count() })
      .from(bookings)
      .where(and(live, gt(bookings.endsAt, now())))
      .groupBy(bookings.typeId);
    return new Map(rows.map((row) => [row.typeId, Number(row.upcoming)]));
  }

  const adminType = (row: TypeRow, upcoming: number): AdminBookingType => ({
    id: row.id,
    slug: row.slug,
    title: row.title,
    description: row.description,
    minutes: row.minutes,
    price: row.price,
    meetingUrl: row.meetingUrl,
    bufferMinutes: row.bufferMinutes,
    noticeMinutes: row.noticeMinutes,
    horizonDays: row.horizonDays,
    cutoffHours: row.cutoffHours,
    status: row.status as BookingTypeStatus,
    position: row.position,
    reminders: row.reminders,
    remindHost: row.remindHost,
    upcoming,
    productId: row.productId,
  });

  async function listTypes() {
    const [rows, upcoming, store] = await Promise.all([
      db
        .select()
        .from(types)
        .orderBy(asc(types.position), asc(types.createdAt)),
      upcomingByType(),
      readStoreSettings(db),
    ]);
    return {
      types: rows.map((row) => adminType(row, upcoming.get(row.id) ?? 0)),
      currency: store.currency,
      checkout: checkoutOn(),
    };
  }

  /** A free address from a title, or the one asked for if it's free. */
  async function slugFor(
    tx: Executor,
    asked: string,
    title: string,
    except?: string,
  ) {
    const taken = async (slug: string) => {
      const [row] = await tx
        .select({ id: types.id })
        .from(types)
        .where(
          and(eq(types.slug, slug), except ? ne(types.id, except) : undefined),
        );
      return !!row;
    };
    if (asked) {
      if (await taken(asked))
        throw fail(409, "Another booking type already uses that address");
      return asked;
    }
    const base = bookingSlug(title);
    for (let n = 1; n < 100; n++) {
      const slug = n === 1 ? base : `${base}-${n}`;
      if (!(await taken(slug))) return slug;
    }
    return `${base}-${crypto.randomUUID().slice(0, 8)}`;
  }

  /**
   * A paid type's store product (kind `booking`, unlisted), one variant
   * whose id is the type's at its price: made the first time it's paid,
   * kept in step with the type, archived once it's free or hidden.
   */
  async function syncProduct(
    tx: Executor,
    row: TypeRow,
    actorId: string | null,
  ) {
    const at = now();
    const selling = row.price > 0 && row.status === "active";
    const [product] = row.productId
      ? await tx.select().from(products).where(eq(products.id, row.productId))
      : [];
    if (!product) {
      if (row.price <= 0) return;
      const id = crypto.randomUUID();
      await tx.insert(products).values({
        id,
        slug: `booking-${row.id}`,
        title: row.title,
        description: row.description,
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
        .insert(variants)
        .values({
          id: row.id,
          productId: id,
          position: 0,
          options: [],
          price: row.price,
          createdAt: at,
          updatedAt: at,
        })
        .onConflictDoUpdate({
          target: variants.id,
          set: { productId: id, price: row.price, updatedAt: at },
        });
      await tx.update(types).set({ productId: id }).where(eq(types.id, row.id));
      return;
    }
    await tx
      .update(products)
      .set({
        title: row.title,
        description: row.description,
        status: selling ? "active" : "archived",
        updatedBy: actorId,
        updatedAt: at,
      })
      .where(eq(products.id, product.id));
    if (row.price > 0)
      await tx
        .insert(variants)
        .values({
          id: row.id,
          productId: product.id,
          position: 0,
          options: [],
          price: row.price,
          createdAt: at,
          updatedAt: at,
        })
        .onConflictDoUpdate({
          target: variants.id,
          set: { price: row.price, available: true, updatedAt: at },
        });
  }

  async function oneType(id: string) {
    const [row] = await db.select().from(types).where(eq(types.id, id));
    if (!row) throw fail(404, "That booking type doesn't exist");
    const upcoming = await upcomingByType();
    return adminType(row, upcoming.get(row.id) ?? 0);
  }

  async function createType(raw: unknown, actorId: string) {
    const input = bookingTypeInputSchema.parse(raw);
    const id = await db.transaction(async (tx) => {
      const [{ total } = { total: 0 }] = await tx
        .select({ total: count() })
        .from(types);
      if (Number(total) >= bookingLimits.types)
        throw fail(
          409,
          `You can have ${bookingLimits.types} booking types at most`,
        );
      const at = now();
      const [row] = await tx
        .insert(types)
        .values({
          id: crypto.randomUUID(),
          ...input,
          slug: await slugFor(tx, input.slug, input.title),
          position: Number(total),
          createdAt: at,
          updatedAt: at,
        })
        .returning();
      if (!row) throw fail(409, "That booking type wasn't saved");
      await syncProduct(tx, row, actorId);
      return row.id;
    });
    return oneType(id);
  }

  async function saveType(id: string, raw: unknown, actorId: string) {
    const input = bookingTypeInputSchema.parse(raw);
    await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(types)
        .where(eq(types.id, id))
        .for("update");
      if (!existing) throw fail(404, "That booking type doesn't exist");
      if (input.price === 0 && existing.price > 0) {
        const [sold] = await tx
          .select({ id: packagesTable.id })
          .from(packagesTable)
          .where(eq(packagesTable.typeId, id))
          .limit(1);
        if (sold)
          throw fail(
            409,
            "A package sells this session, so it keeps a price: remove the package first",
          );
      }
      const [row] = await tx
        .update(types)
        .set({
          ...input,
          slug: await slugFor(
            tx,
            input.slug || existing.slug,
            input.title,
            existing.id,
          ),
          updatedAt: now(),
        })
        .where(eq(types.id, id))
        .returning();
      if (row) await syncProduct(tx, row, actorId);
    });
    return oneType(id);
  }

  async function deleteType(id: string, actorId: string) {
    await db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(types)
        .where(eq(types.id, id))
        .for("update");
      if (!row) throw fail(404, "That booking type doesn't exist");
      const [{ upcoming } = { upcoming: 0 }] = await tx
        .select({ upcoming: count() })
        .from(bookings)
        .where(and(eq(bookings.typeId, id), live, gt(bookings.endsAt, now())));
      if (Number(upcoming) > 0)
        throw fail(
          409,
          "It has bookings still to come: hide it instead, so nobody new can book it",
        );
      const [{ sold } = { sold: 0 }] = await tx
        .select({ sold: count() })
        .from(packagesTable)
        .where(eq(packagesTable.typeId, id));
      if (Number(sold) > 0)
        throw fail(
          409,
          "A package is of its sessions: remove the package first, or hide it instead",
        );
      // Its product stays for the orders that bought it, archived.
      if (row.productId)
        await tx
          .update(products)
          .set({ status: "archived", updatedBy: actorId, updatedAt: now() })
          .where(eq(products.id, row.productId));
      await tx.delete(types).where(eq(types.id, id));
    });
    return { ok: true as const };
  }

  /* A type's page, designed in the editor (PRD 156, part D) ---------------- */

  /**
   * The host as visitors see them: the account with Hours' notify address,
   * else the one that last saved Hours, named as its member profile shows
   * it to anyone (photo and link only where that's public); null with
   * neither.
   */
  async function host(): Promise<BookingHost | null> {
    const [settings] = await db
      .select({
        notifyEmail: settingsTable.notifyEmail,
        updatedBy: settingsTable.updatedBy,
      })
      .from(settingsTable)
      .where(eq(settingsTable.id, settingsId));
    // Each by its own index: lower(email), then the id.
    const account = async (where: SQL) =>
      (
        await db
          .select({ id: users.id, name: users.name })
          .from(users)
          .where(where)
          .limit(1)
      )[0];
    const row =
      (settings?.notifyEmail
        ? await account(
            sql`lower(${users.email}) = lower(${settings.notifyEmail})`,
          )
        : undefined) ??
      (settings?.updatedBy
        ? await account(eq(users.id, settings.updatedBy))
        : undefined);
    if (!row) return null;
    const card = (await deps.profiles?.cards([row.id], null))?.get(row.id);
    return {
      name: card?.name || row.name,
      photo: card?.avatar ?? null,
      href: card?.path ?? null,
    };
  }

  /** A type as its page shows it, with how it meets and its host. */
  async function siteOf(row: TypeRow): Promise<SiteBooking> {
    const [store, hosting] = await Promise.all([readStoreSettings(db), host()]);
    return {
      type: publicType(row),
      currency: store.currency,
      meeting: bookingMeetingWords(row.meetingUrl),
      host: hosting,
      ...(row.status === "active" ? {} : { preview: true }),
    };
  }

  /**
   * What /book/<slug> fills its page's fields with: an active type, and a
   * hidden one only when `seesHidden` (an admin: a preview, kept by no
   * one), asked only for a hidden one; null for any other. Its open times
   * are `page`'s, asked for apart as ever.
   */
  async function siteType(
    slug: string,
    { seesHidden }: { seesHidden?: () => Promise<boolean> } = {},
  ) {
    const [row] = await db.select().from(types).where(eq(types.slug, slug));
    if (!row) return null;
    if (row.status !== "active" && !(await seesHidden?.())) return null;
    return siteOf(row);
  }

  /**
   * The page editor's Previewing list: the open types, and the hidden
   * ones too with `hidden` (an admin's), and the one asked for among them
   * as its page shows it (none asked: the first open one, else the first).
   */
  async function pagePreview(slug?: string, { hidden = false } = {}) {
    const rows = await db
      .select()
      .from(types)
      .where(hidden ? undefined : eq(types.status, "active"))
      .orderBy(asc(types.position), asc(types.createdAt));
    const shown = slug
      ? rows.find((row) => row.slug === slug)
      : (rows.find((row) => row.status === "active") ?? rows[0]);
    return {
      items: rows.map((row) => ({
        id: row.id,
        slug: row.slug,
        title: row.title,
        status: row.status as BookingTypeStatus,
      })),
      shown: shown ? await siteOf(shown) : null,
    };
  }

  /** Whether an active type has this address, for the server renderer. */
  async function isOpen(slug: string) {
    return !!(await activeType(db, slug));
  }

  return {
    activeType,
    syncProduct,
    listTypes,
    createType,
    saveType,
    deleteType,
    siteType,
    pagePreview,
    isOpen,
  };
}

export type BookingTypes = ReturnType<typeof createBookingTypes>;
