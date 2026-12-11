/*
 * Paid one-to-one sessions (PRD 153, part A) as the server runs them.
 *
 * One host's schedule: weekly hours and time off in their own time zone,
 * and booking types (title, length, price, meeting link, buffer, notice).
 * A type's page offers the open slots; booking one takes the settings
 * row's lock, so two people can never take one slot (and a unique index
 * on a live booking's start backs it up). Free bookings are confirmed at
 * once. Paid ones go through the store's Stripe checkout as an order of
 * the type's own product (kind `booking`): the slot is held for 15
 * minutes while it's paid for, as a ticket's seat is, and Stripe's
 * webhook (the store's order writer) confirms it, or refunds the payment
 * when the slot went in the meantime. The booking's signed link moves or
 * cancels it until its cut-off, under the same lock; a paid booking
 * cancelled is refunded what's left of its order, tax Stripe added
 * included, and a refund Stripe refuses is asked for again by the ticker
 * with the same key.
 *
 * Part B: the host's private calendar address (calendar.ts), read every
 * 15 minutes, its busy times kept and taken off the open times; and
 * reminders before each session at the times its type sets, sent once
 * per time (a move gets its own).
 *
 * Part B2: packages of sessions of one type, each its own unlisted store
 * product (kind `booking`) bought once through the same checkout. Stripe's
 * webhook turns the order's pending credits on; each booking made with
 * one spends it in a conditional update under the settings row's lock, so
 * two bookings never spend the last one, and skips the checkout. A
 * cancellation gives it back; a move keeps it; a refund of the package's
 * order cancels what's left (sessions already booked stay).
 */
import {
  type AccountBookingCredit,
  type AdminBooking,
  type AdminBookingCredit,
  type AdminBookingPackage,
  type AdminBookingType,
  type BookingAvailability,
  type BookingBusy,
  type BookingCalendar,
  type BookingCreated,
  type BookingCreditState,
  type BookingHost,
  type BookingPackageCheckout,
  type BookingPackageStatus,
  type BookingPageCredit,
  type BookingStatus,
  type BookingTypeStatus,
  bookingAvailabilityInputSchema,
  bookingCalendarAddress,
  bookingCalendarInputSchema,
  bookingCancelInputSchema,
  bookingClashes,
  bookingCreateInputSchema,
  bookingCreditAdjustInputSchema,
  bookingCreditsLeftWords,
  bookingDayWords,
  bookingLimits,
  bookingMeetingWords,
  bookingMoveInputSchema,
  bookingPackageInputSchema,
  bookingPackageWords,
  bookingSlots,
  bookingSlug,
  bookingTimeOffInputSchema,
  bookingTypeInputSchema,
  bookingWhenWords,
  bookTypePath,
  calendarFile,
  calendarLinks,
  defaultBookingWeekly,
  type EmailBlock,
  formatPrice,
  type PublicBooking,
  type PublicBookingPackage,
  readBookingWeekly,
  type SiteBooking,
  storeCheckoutBranding,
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
  isNotNull,
  isNull,
  lte,
  ne,
  or,
  type SQL,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { SendEmail } from "../auth/email.js";
import type {
  BillingHookContext,
  BillingTransaction,
} from "../billing/hooks.js";
import type { StoreCheckoutGateway } from "../billing/stripe.js";
import type { Profiles } from "../members/profiles.js";
import { revokeGrants } from "../store/bundles.js";
import { readStoreSettings } from "../store/service.js";
import {
  confirmedRefunds,
  recordOrderEvent,
  recordRefundRequest,
  refundPending,
} from "../store/timeline.js";
import {
  CalendarError,
  type CalendarParser,
  type CalendarReader,
  calendarLimits,
  parseInWorker,
} from "./calendar.js";
import { bookingHref, bookingIdOf, bookingToken } from "./links.js";

const {
  bookingSettings: settingsTable,
  bookingCalendar: calendarTable,
  bookingTimeOff: timeOff,
  bookingTypes: types,
  bookingPackages: packagesTable,
  bookingCredits: credits,
  bookings,
  user: users,
  storeProducts: products,
  storeVariants: variants,
  storeOrders: orders,
  storeOrderItems: orderItems,
} = schema;

type TypeRow = typeof types.$inferSelect;
type PackageRow = typeof packagesTable.$inferSelect;
type CreditRow = typeof credits.$inferSelect;
type BookingRow = typeof bookings.$inferSelect;
type OrderRow = typeof orders.$inferSelect;
type Runner = Pick<Database, "select">;
type Executor = Database | BillingTransaction;

export type BookingsLogger = {
  warn: (details: Record<string, unknown>, message: string) => void;
};

export type BookingsDeps = {
  /** The site's address, for links in emails. */
  origin: string;
  /** Signs bookings' links (BETTER_AUTH_SECRET). */
  secret: string;
  /** The site's name as saved, on Stripe's form and calendar files. */
  siteName?: () => Promise<string>;
  sendEmail?: SendEmail;
  emailReady?: boolean;
  /** The store's Stripe calls; unset (or null) while Stripe isn't set up. */
  gateway?: () => StoreCheckoutGateway | null | undefined;
  publishableKey?: string;
  logger?: BookingsLogger;
  now?: () => Date;
  /**
   * Reads the host's calendar address (calendar.ts, through the address
   * guard); tests pass a stub. Unset, no calendar can be added.
   */
  readCalendar?: CalendarReader;
  /**
   * Reads a calendar file's busy times: in a worker thread ended after 5
   * seconds (calendar.ts), unless a test passes its own.
   */
  parseCalendar?: CalendarParser;
  /**
   * Member profiles (PRD 101), for the host's name, photo and link on a
   * type's page (PRD 156, part D). Unset, the host is their account's name.
   */
  profiles?: Pick<Profiles, "cards">;
};

/**
 * Bookings' side of the store's order writer: Stripe's webhook calls it
 * inside its transaction once a booking's order is paid (orders.ts, `pay`).
 */
export type BookingOrders = {
  issue(
    tx: BillingTransaction,
    order: OrderRow,
    context: BillingHookContext,
  ): Promise<void>;
};

/** Why a booking was cancelled, as stored. */
type CancelReason = "booker" | "host" | "refunded" | "taken";
const cancelWords: Record<CancelReason, string> = {
  booker: "You cancelled this booking.",
  host: "The host cancelled this booking.",
  refunded: "This booking was cancelled when its payment was refunded.",
  taken:
    "That time was taken while you were paying, so this booking didn't go through and your payment is coming back.",
};
type MailKind = "confirmed" | "moved" | "cancelled";
/**
 * Why a booking's line was taken back and refunded, on its order's
 * timeline. A read-only account reads that timeline, so the booker's name
 * and reason stay off it: the reason is on the booking.
 */
const refundWhy: Record<Exclude<CancelReason, "refunded">, string> = {
  booker: "the booking was cancelled from its page",
  host: "the booking was cancelled by the host",
  taken: "the time was taken before the payment went through",
};
const sentence = (words: string) =>
  `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
/**
 * A cancelled paid booking's refund: `asking` until its first ask has an
 * outcome (its cancellation's emails wait for that), `retrying` while
 * Stripe never answered, then `refunded`, or `manual` for the host.
 */
type RefundState = "asking" | "retrying" | "refunded" | "manual";
const refundInFlight = (state: string | null) =>
  state === "asking" || state === "retrying";
/**
 * Stripe never answered (a dropped connection or a timeout, after the
 * SDK's own retries), or turned the ask away as one too many (a 429, which
 * Stripe doesn't save against the key): the only failures worth asking
 * again with the same key, which recovers a refund whose answer was lost
 * without paying twice. Any other answer is replayed to the key for a day.
 */
const askAgain = (error: unknown) => {
  const type = (error as { type?: unknown } | null)?.type;
  return type === "StripeConnectionError" || type === "StripeRateLimitError";
};

const fail = (status: 400 | 403 | 404 | 409 | 410 | 503, message: string) =>
  new HTTPException(status, { message });
const settingsId = "default";
const defaultZone = "Europe/London";
const holdFor = bookingLimits.holdMinutes * 60_000;
const sessionFor = 31 * 60_000;
const hour = 60 * 60_000;
/** A refund Stripe didn't answer is asked for again this often, for a day
 * (the life of Stripe's idempotency key). */
const refundRetry = 10 * 60_000;
const refundRetryFor = 23 * hour;
/** Longer than an ask of Stripe can take (a 10-second timeout, three
 * tries): one asked more recently may still be out, on another server. */
const refundAskTakes = 2 * 60_000;
const goneMessage = "That booking type isn't open for bookings";
const takenMessage =
  "That time has just gone. Choose another from the times shown.";
const notBooking = "This link isn't a booking";

/** A form a bot filled in: its hidden field, or sent faster than a person. */
const looksAutomated = (input: { nickname?: string; elapsedMs?: number }) =>
  !!input.nickname || (input.elapsedMs ?? 10_000) < 1_500;

/**
 * A held booking whose order no longer keeps it: closed unpaid, or still
 * open past its 15 minutes. A paid (or settling) order's never is.
 */
const orderLapsed = sql`exists (select 1 from ${orders} where ${orders.id} = ${bookings.orderId} and (${orders.status} in ('expired', 'failed', 'cancelled') or (${orders.status} = 'pending' and (${orders.reservedUntil} is null or ${orders.reservedUntil} <= now()))))`;
/** A booking that takes its slot: confirmed, or held by an open checkout. */
const live = sql`(${bookings.status} = 'confirmed' or (${bookings.status} = 'held' and not ${orderLapsed}))`;

/** Postgres's unique-violation code on the live-start index. */
function isTakenStart(error: unknown) {
  const found = error as {
    code?: string;
    constraint?: string;
    cause?: { code?: string; constraint?: string };
  };
  const pg = found?.cause ?? found;
  return pg?.code === "23505" && pg.constraint === "bookings_live_start_idx";
}

export function createBookings(db: Database, deps: BookingsDeps) {
  const origin = deps.origin.replace(/\/+$/, "");
  const now = deps.now ?? (() => new Date());
  const { secret, logger } = deps;
  const gateway = () => deps.gateway?.() ?? null;
  const checkoutOn = () => !!gateway() && !!deps.publishableKey;
  const siteName = async () => (await deps.siteName?.()) || "Bookings";

  /* Settings ---------------------------------------------------------------- */

  async function readSettings(runner: Runner = db) {
    const [row] = await runner
      .select()
      .from(settingsTable)
      .where(eq(settingsTable.id, settingsId));
    return {
      timeZone: row?.timeZone ?? defaultZone,
      weekly: row ? readBookingWeekly(row.weekly) : defaultBookingWeekly,
      notifyEmail: row?.notifyEmail ?? "",
    };
  }

  /**
   * The settings row, locked for the transaction: every booking, move and
   * payment takes it first, so their checks of what's free never overlap.
   */
  async function lockSettings(tx: Executor) {
    await tx
      .insert(settingsTable)
      .values({ id: settingsId, weekly: defaultBookingWeekly })
      .onConflictDoNothing();
    const [row] = await tx
      .select()
      .from(settingsTable)
      .where(eq(settingsTable.id, settingsId))
      .for("update");
    return {
      timeZone: row?.timeZone ?? defaultZone,
      weekly: row ? readBookingWeekly(row.weekly) : defaultBookingWeekly,
      notifyEmail: row?.notifyEmail ?? "",
    };
  }

  /** Held bookings whose checkout lapsed or closed: their slots go back. */
  async function expireLapsed(tx: Executor, except?: string) {
    const at = now();
    return tx
      .update(bookings)
      .set({ status: "expired", updatedAt: at })
      .where(
        and(
          eq(bookings.status, "held"),
          orderLapsed,
          except ? ne(bookings.id, except) : undefined,
        ),
      )
      .returning({ id: bookings.id });
  }

  async function timeOffRows(runner: Runner = db) {
    return runner
      .select()
      .from(timeOff)
      .orderBy(asc(timeOff.startsOn), asc(timeOff.createdAt));
  }

  /** Live bookings still to come (less one being moved or paid). */
  async function busyOf(runner: Runner, except?: string) {
    const rows = await runner
      .select({
        startsAt: bookings.startsAt,
        endsAt: bookings.endsAt,
        bufferMinutes: bookings.bufferMinutes,
      })
      .from(bookings)
      .where(
        and(
          live,
          gt(bookings.endsAt, new Date(now().getTime() - 24 * hour)),
          except ? ne(bookings.id, except) : undefined,
        ),
      );
    return rows satisfies BookingBusy[];
  }

  async function slotsFor(
    runner: Runner,
    session: {
      minutes: number;
      bufferMinutes: number;
      noticeMinutes: number;
      horizonDays: number;
    },
    settings: Awaited<ReturnType<typeof readSettings>>,
    except?: string,
  ) {
    const [off, busy, calendar] = await Promise.all([
      timeOffRows(runner),
      busyOf(runner, except),
      calendarBusy(
        runner,
        now().getTime() + (session.horizonDays + 1) * 24 * hour,
      ),
    ]);
    return bookingSlots({
      type: session,
      timeZone: settings.timeZone,
      weekly: settings.weekly,
      timeOff: off,
      busy: [...busy, ...calendar],
      now: now(),
    });
  }

  /* The host's calendar (part B) -------------------------------------------- */

  async function calendarRow(runner: Runner = db) {
    const [row] = await runner
      .select()
      .from(calendarTable)
      .where(eq(calendarTable.id, settingsId));
    return row ?? null;
  }

  /**
   * The busy times kept from the host's calendar, still to come and
   * starting before `until` (ms): a type's horizon. Each keeps a session's
   * own buffer clear of it, as a booking does. Only booking and moving
   * check them: a slot held while it's paid for isn't taken back because
   * the calendar filled it meanwhile.
   */
  async function calendarBusy(
    runner: Runner,
    until: number,
  ): Promise<BookingBusy[]> {
    const row = await calendarRow(runner);
    if (!row) return [];
    const after = now().getTime() - 24 * hour;
    const kept: BookingBusy[] = [];
    for (const block of row.busy) {
      const startsAt = Date.parse(block.startsAt);
      const endsAt = Date.parse(block.endsAt);
      if (endsAt > after && startsAt < until)
        kept.push({
          startsAt: new Date(startsAt),
          endsAt: new Date(endsAt),
          bufferMinutes: 0,
        });
    }
    return kept;
  }

  /** The calendar as the host sees it: never its address, only its host. */
  function calendarState(
    row: Awaited<ReturnType<typeof calendarRow>>,
  ): BookingCalendar {
    const at = now().getTime();
    const ahead = (row?.busy ?? []).filter(
      (block) => Date.parse(block.endsAt) > at,
    );
    return {
      connected: !!row,
      address: row ? bookingCalendarAddress(row.url) : null,
      syncedAt: row?.syncedAt?.toISOString() ?? null,
      triedAt: row?.triedAt?.toISOString() ?? null,
      error: row?.error ?? null,
      busy: ahead.length,
      skipped: row?.skipped ?? 0,
      next: ahead.slice(0, 5),
      everyMinutes: calendarLimits.everyMinutes,
    };
  }

  const parseCalendar = deps.parseCalendar ?? parseInWorker();

  /**
   * Reads a calendar's busy times in the host's zone, and how many of its
   * events couldn't be read; CalendarError if it can't be read at all.
   */
  async function readBusy(url: string) {
    if (!deps.readCalendar)
      throw new CalendarError("Calendars can't be read on this server.");
    const text = await deps.readCalendar(url);
    const settings = await readSettings();
    const at = now().getTime();
    return parseCalendar(text, {
      zone: settings.timeZone,
      from: at - 24 * hour,
      to: at + calendarLimits.aheadDays * 24 * hour,
    });
  }

  /** Why a read failed, for the log: never the address. */
  const readFailure = (error: unknown) =>
    error instanceof CalendarError
      ? error.detail
      : error instanceof Error
        ? error.name
        : "Error";

  async function calendar() {
    return calendarState(await calendarRow());
  }

  /**
   * Saves the host's calendar address once it reads: an address that
   * can't be read is refused with why, and what was saved before stays.
   */
  async function saveCalendar(raw: unknown, actorId: string) {
    const parsed = bookingCalendarInputSchema.safeParse(raw);
    if (!parsed.success)
      throw fail(400, parsed.error.issues[0]?.message ?? "Check the address");
    const url = parsed.data.url;
    let read: Awaited<ReturnType<typeof readBusy>>;
    try {
      read = await readBusy(url);
    } catch (error) {
      logger?.warn(
        { reason: readFailure(error) },
        "A booking calendar's address wasn't saved: it didn't read",
      );
      if (error instanceof CalendarError) throw fail(400, error.message);
      throw fail(400, "We couldn't read that calendar. Check the address.");
    }
    const at = now();
    const values = {
      url,
      busy: read.busy,
      skipped: read.skipped,
      syncedAt: at,
      triedAt: at,
      error: null,
      updatedBy: actorId,
      updatedAt: at,
    };
    await db
      .insert(calendarTable)
      .values({ id: settingsId, ...values, createdAt: at })
      .onConflictDoUpdate({ target: calendarTable.id, set: values });
    return calendar();
  }

  async function removeCalendar() {
    await db.delete(calendarTable).where(eq(calendarTable.id, settingsId));
    return calendar();
  }

  /**
   * Reads the calendar again: when `due` (the ticker), only once it was
   * last tried 15 minutes ago, claimed so two servers don't both read it.
   * A read that fails keeps the busy times it had, and says why.
   */
  async function syncCalendar({ due }: { due: boolean }) {
    const at = now();
    const [row] = await db
      .update(calendarTable)
      .set({ triedAt: at })
      .where(
        and(
          eq(calendarTable.id, settingsId),
          due
            ? or(
                isNull(calendarTable.triedAt),
                lte(
                  calendarTable.triedAt,
                  new Date(
                    at.getTime() -
                      calendarLimits.everyMinutes * 60_000 +
                      30_000,
                  ),
                ),
              )
            : undefined,
        ),
      )
      .returning();
    if (!row) return false;
    // Saved only if the address wasn't replaced or removed meanwhile.
    const same = and(
      eq(calendarTable.id, settingsId),
      eq(calendarTable.url, row.url),
    );
    try {
      const read = await readBusy(row.url);
      await db
        .update(calendarTable)
        .set({
          busy: read.busy,
          skipped: read.skipped,
          syncedAt: now(),
          error: null,
        })
        .where(same);
    } catch (error) {
      logger?.warn(
        { reason: readFailure(error) },
        "The booking calendar didn't read; its last busy times stay",
      );
      await db
        .update(calendarTable)
        .set({
          error:
            error instanceof CalendarError
              ? error.message
              : "We couldn't read your calendar. We'll try again.",
        })
        .where(same);
    }
    return true;
  }

  async function syncCalendarNow() {
    if (!(await syncCalendar({ due: false })))
      throw fail(404, "No calendar is connected");
    return calendar();
  }

  /* Types ------------------------------------------------------------------- */

  const publicType = (row: TypeRow) => ({
    slug: row.slug,
    title: row.title,
    description: row.description,
    minutes: row.minutes,
    price: row.price,
  });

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

  /* Packages of sessions (part B2) ------------------------------------------ */

  /** Sessions a credit has left to book: bought and added, less used and
   * cancelled by a refund. */
  const leftOf = (
    row: Pick<CreditRow, "sessions" | "added" | "used" | "voided">,
  ) => Math.max(0, row.sessions + row.added - row.used - row.voided);
  const leftSql = sql<number>`(${credits.sessions} + ${credits.added} - ${credits.used} - ${credits.voided})`;
  const atSqlOf = (at: Date) => sql`${at.toISOString()}::timestamptz`;
  /** A credit a session can be booked from now: paid, some left, not run
   * out. */
  const spendable = (at: Date) =>
    and(
      eq(credits.status, "active"),
      sql`${leftSql} > 0`,
      or(isNull(credits.expiresAt), gt(credits.expiresAt, at)),
    );

  function creditState(row: CreditRow, at = now()): BookingCreditState {
    if (row.status === "refunded") return "refunded";
    if (row.status !== "active") return "paying";
    if (row.expiresAt && row.expiresAt <= at) return "expired";
    if (leftOf(row) === 0) return "used";
    return "active";
  }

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

  const accountHref = `/account?tab=orders`;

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
    if (!stripe || !deps.publishableKey) {
      await db.delete(orders).where(eq(orders.id, placed.orderId));
      throw fail(503, "Packages can't be bought here yet. Try again later.");
    }
    let session: { id: string; clientSecret: string };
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
      throw fail(503, "Stripe didn't answer. Try again in a moment.");
    }
    await db
      .update(orders)
      .set({ stripeSessionId: session.id, updatedAt: new Date() })
      .where(eq(orders.id, placed.orderId));
    return {
      clientSecret: session.clientSecret,
      publishableKey: deps.publishableKey,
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

  /**
   * Stripe's webhook paid a package's order: its credits are on, their
   * time to run out counted from the payment, and the buyer is emailed.
   * Refunded in full before this came, they're cancelled instead.
   */
  async function issueCredits(
    tx: BillingTransaction,
    order: OrderRow,
    context: BillingHookContext,
  ) {
    const waiting = await tx
      .select()
      .from(credits)
      .where(
        and(
          eq(credits.orderId, order.id),
          inArray(credits.status, ["pending", "lapsed"]),
        ),
      )
      .for("update");
    if (!waiting.length) return;
    const at = now();
    const paidAt = order.paidAt ?? at;
    const issued: string[] = [];
    for (const row of waiting) {
      if (order.status === "refunded") {
        await tx
          .update(credits)
          .set({
            status: "refunded",
            paidAt,
            voided: leftOf(row),
            updatedAt: at,
          })
          .where(eq(credits.id, row.id));
        continue;
      }
      await tx
        .update(credits)
        .set({
          status: "active",
          paidAt,
          expiresAt: row.expiryDays
            ? new Date(paidAt.getTime() + row.expiryDays * 24 * hour)
            : null,
          mailPending: "bought",
          updatedAt: at,
        })
        .where(eq(credits.id, row.id));
      issued.push(row.id);
    }
    if (issued.length)
      context.afterCommit(
        () => void mailCredits(issued).catch(() => undefined),
      );
  }

  /* Availability ------------------------------------------------------------ */

  async function availability(): Promise<BookingAvailability> {
    const [settings, off] = await Promise.all([readSettings(), timeOffRows()]);
    return {
      ...settings,
      timeOff: off.map((row) => ({
        id: row.id,
        startsOn: row.startsOn,
        endsOn: row.endsOn,
        note: row.note,
      })),
    };
  }

  async function saveAvailability(raw: unknown, actorId: string) {
    const input = bookingAvailabilityInputSchema.parse(raw);
    await db.transaction(async (tx) => {
      const before = await lockSettings(tx);
      // A new time zone moves all-day and zoneless calendar events: read
      // the calendar again on the next tick.
      if (before.timeZone !== input.timeZone)
        await tx
          .update(calendarTable)
          .set({ triedAt: null })
          .where(eq(calendarTable.id, settingsId));
      await tx
        .update(settingsTable)
        .set({
          timeZone: input.timeZone,
          weekly: input.weekly,
          notifyEmail: input.notifyEmail || null,
          updatedBy: actorId,
          updatedAt: now(),
        })
        .where(eq(settingsTable.id, settingsId));
    });
    return availability();
  }

  async function addTimeOff(raw: unknown) {
    const input = bookingTimeOffInputSchema.parse(raw);
    const [{ total } = { total: 0 }] = await db
      .select({ total: count() })
      .from(timeOff);
    if (Number(total) >= bookingLimits.timeOff)
      throw fail(409, "Remove some past time off first");
    await db.insert(timeOff).values({
      id: crypto.randomUUID(),
      startsOn: input.startsOn,
      endsOn: input.endsOn,
      note: input.note,
    });
    return availability();
  }

  async function removeTimeOff(id: string) {
    const gone = await db
      .delete(timeOff)
      .where(eq(timeOff.id, id))
      .returning({ id: timeOff.id });
    if (!gone.length) throw fail(404, "That time off doesn't exist");
    return availability();
  }

  /* The booking page -------------------------------------------------------- */

  async function list() {
    const [rows, store] = await Promise.all([
      db
        .select()
        .from(types)
        .where(eq(types.status, "active"))
        .orderBy(asc(types.position), asc(types.createdAt)),
      readStoreSettings(db),
    ]);
    return {
      types: rows
        .filter((row) => row.price === 0 || checkoutOn())
        .map(publicType),
      packages: await onSale(),
      currency: store.currency,
    };
  }

  async function page(slug: string, viewer: { id: string } | null = null) {
    const row = await activeType(db, slug);
    if (!row) throw fail(404, goneMessage);
    const [settings, store, mine] = await Promise.all([
      readSettings(),
      readStoreSettings(db),
      viewer && row.price > 0 ? creditsFor(db, viewer.id, row.id) : [],
    ]);
    // A booker with a package's sessions left books with no checkout.
    const payable = row.price === 0 || checkoutOn() || mine.length > 0;
    return {
      type: publicType(row),
      currency: store.currency,
      hostTimeZone: settings.timeZone,
      slots: payable ? await slotsFor(db, row, settings) : [],
      payable,
      credits: mine,
    };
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

  /**
   * Books a slot of a type. Free: confirmed and emailed now. Paid: held
   * for 15 minutes in a store order paid through Stripe's embedded
   * checkout; Stripe's webhook confirms it. From a package (part B2): one
   * of its sessions is spent and it's confirmed now, with no checkout.
   */
  async function book(
    slug: string,
    raw: unknown,
    viewer: { id: string } | null = null,
  ): Promise<BookingCreated> {
    const input = bookingCreateInputSchema.parse(raw);
    if (looksAutomated(input))
      throw fail(400, "That didn't go through. Try again.");
    if (input.creditId && !viewer)
      throw fail(403, "Sign in to book from your package");
    const store = await readStoreSettings(db);
    const startsAt = new Date(input.startsAt);
    const placed = await db
      .transaction(async (tx) => {
        const settings = await lockSettings(tx);
        const row = await activeType(tx, slug);
        if (!row) throw fail(404, goneMessage);
        if (!input.creditId && row.price > 0 && !checkoutOn())
          throw fail(
            503,
            "Paid sessions can't be booked here yet. Try again later.",
          );
        await expireLapsed(tx);
        const open = await slotsFor(tx, row, settings);
        if (!open.includes(startsAt.toISOString()))
          throw fail(409, takenMessage);
        const at = now();
        const id = crypto.randomUUID();
        const endsAt = new Date(startsAt.getTime() + row.minutes * 60_000);
        let orderId: string | null = null;
        let orderItemId: string | null = null;
        let creditId: string | null = null;
        let number = 0;
        const reservedUntil = new Date(at.getTime() + holdFor);
        if (input.creditId && viewer && row.price > 0) {
          // One of the booker's sessions of this type, spent only while one
          // is left: the update's condition is checked again under its row
          // lock, so two bookings never spend the last one.
          const [spent] = await tx
            .update(credits)
            .set({ used: sql`${credits.used} + 1`, updatedAt: at })
            .where(
              and(
                eq(credits.id, input.creditId),
                eq(credits.userId, viewer.id),
                eq(credits.typeId, row.id),
                spendable(at),
              ),
            )
            .returning({ id: credits.id });
          if (!spent)
            throw fail(409, "That package has no sessions left to book");
          creditId = spent.id;
        } else if (row.price > 0) {
          if (!row.productId) await syncProduct(tx, row, null);
          const [fresh] = await tx
            .select({ productId: types.productId })
            .from(types)
            .where(eq(types.id, row.id));
          orderId = crypto.randomUUID();
          orderItemId = crypto.randomUUID();
          const [order] = await tx
            .insert(orders)
            .values({
              id: orderId,
              cartId: null,
              userId: viewer?.id ?? null,
              currency: store.currency,
              subtotal: row.price,
              discount: 0,
              total: row.price,
              promotionCodes: [],
              email: input.email,
              name: input.name,
              reservedUntil,
            })
            .returning({ number: orders.number });
          number = order?.number ?? 0;
          await tx.insert(orderItems).values({
            id: orderItemId,
            orderId,
            position: 0,
            productId: fresh?.productId ?? null,
            variantId: row.id,
            title: row.title,
            variantTitle: bookingWhenWords(
              { startsAt, endsAt },
              settings.timeZone,
            ),
            image: null,
            kind: "booking",
            unitPrice: row.price,
            quantity: 1,
          });
        }
        await tx.insert(bookings).values({
          id,
          typeId: row.id,
          title: row.title,
          minutes: row.minutes,
          bufferMinutes: row.bufferMinutes,
          meetingUrl: row.meetingUrl,
          startsAt,
          endsAt,
          status: orderId ? "held" : "confirmed",
          name: input.name,
          email: input.email.toLowerCase(),
          timeZone: input.timeZone,
          note: input.note,
          // A package's session was paid for with the package.
          price: creditId ? 0 : row.price,
          orderId,
          orderItemId,
          creditId,
          userId: viewer?.id ?? null,
          mailPending: orderId ? null : "confirmed",
          createdAt: at,
          updatedAt: at,
        });
        return { id, row, orderId, number, reservedUntil, startsAt, endsAt };
      })
      .catch((error: unknown) => {
        if (isTakenStart(error)) throw fail(409, takenMessage);
        throw error;
      });
    const href = bookingHref(secret, placed.id);
    if (!placed.orderId) {
      await mailDue([placed.id]).catch(() => undefined);
      return { kind: "booked", href };
    }
    const stripe = gateway();
    if (!stripe || !deps.publishableKey) {
      await db.delete(orders).where(eq(orders.id, placed.orderId));
      throw fail(
        503,
        "Paid sessions can't be booked here yet. Try again later.",
      );
    }
    let session: { id: string; clientSecret: string };
    try {
      session = await stripe.createSession({
        orderId: placed.orderId,
        orderNumber: placed.number,
        currency: store.currency,
        lines: [
          {
            name: placed.row.title,
            description: bookingWhenWords(placed, input.timeZone),
            image: null,
            unitAmount: placed.row.price,
            quantity: 1,
          },
        ],
        email: input.email,
        returnUrl: `${origin}${href}`,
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
      // Nothing to pay: the slot goes back with its order.
      await db.delete(orders).where(eq(orders.id, placed.orderId));
      logger?.warn(
        { errorName: error instanceof Error ? error.name : "Error" },
        "Opening a booking's checkout failed",
      );
      throw fail(503, "Stripe didn't answer. Try again in a moment.");
    }
    await db
      .update(orders)
      .set({ stripeSessionId: session.id, updatedAt: new Date() })
      .where(eq(orders.id, placed.orderId));
    return {
      kind: "pay",
      href,
      clientSecret: session.clientSecret,
      publishableKey: deps.publishableKey,
      reservedUntil: placed.reservedUntil.toISOString(),
      total: placed.row.price,
      currency: store.currency,
    };
  }

  /* A booking by its link --------------------------------------------------- */

  async function byToken(runner: Runner, token: string, lock = false) {
    const id = bookingIdOf(secret, token);
    if (!id) throw fail(404, notBooking);
    const query = runner.select().from(bookings).where(eq(bookings.id, id));
    const [row] = lock ? await query.for("update") : await query;
    if (!row) throw fail(404, notBooking);
    return row;
  }

  async function typeOf(runner: Runner, row: BookingRow) {
    if (!row.typeId) return null;
    const [found] = await runner
      .select()
      .from(types)
      .where(eq(types.id, row.typeId));
    return found ?? null;
  }

  /** Until when the booker can cancel or move it here; null: not now. */
  function changeUntil(row: BookingRow, type: TypeRow | null) {
    if (row.status !== "confirmed") return null;
    const cutoff = (type?.cutoffHours ?? 24) * hour;
    const until = new Date(row.startsAt.getTime() - cutoff);
    return until > now() ? until : null;
  }

  const icsPath = (token: string) =>
    `/api/bookings/${encodeURIComponent(token)}/ics`;

  async function view(token: string): Promise<PublicBooking> {
    const row = await byToken(db, token);
    const [type, settings, store, credit, order] = await Promise.all([
      typeOf(db, row),
      readSettings(),
      readStoreSettings(db),
      row.creditId ? creditOf(db, row.creditId) : null,
      row.orderId
        ? db
            .select({
              reservedUntil: orders.reservedUntil,
              currency: orders.currency,
            })
            .from(orders)
            .where(eq(orders.id, row.orderId))
            .then((rows) => rows[0] ?? null)
        : null,
    ]);
    const confirmed = row.status === "confirmed";
    const until = changeUntil(row, type);
    // The ticker holds a paid checkout a day for its webhook, past the
    // hold it was booked with: it's being confirmed, not waiting on a clock.
    const confirming =
      row.status === "held" &&
      !!order?.reservedUntil &&
      order.reservedUntil.getTime() > row.createdAt.getTime() + holdFor;
    return {
      title: row.title,
      minutes: row.minutes,
      startsAt: row.startsAt.toISOString(),
      endsAt: row.endsAt.toISOString(),
      status: row.status as BookingStatus,
      cancelReason:
        row.status === "cancelled"
          ? (cancelWords[row.cancelReason as CancelReason] ?? null)
          : row.status === "expired"
            ? "The time to pay ran out, so this slot went back. Choose a time again to book."
            : null,
      name: row.name,
      email: row.email,
      timeZone: row.timeZone,
      hostTimeZone: settings.timeZone,
      price: row.price,
      currency: order?.currency ?? store.currency,
      meetingUrl: confirmed ? row.meetingUrl || null : null,
      calendar: confirmed ? icsPath(token) : null,
      changeUntil: until?.toISOString() ?? null,
      reservedUntil:
        row.status === "held" && !confirming
          ? (order?.reservedUntil?.toISOString() ?? null)
          : null,
      confirming,
      typeHref: type?.status === "active" ? bookTypePath(type.slug) : null,
      credit: credit
        ? {
            title: credit.title,
            back: row.creditBack,
            returns:
              row.status === "confirmed" &&
              credit.status === "active" &&
              credit.used > 0 &&
              !(credit.expiresAt && credit.expiresAt <= now()),
          }
        : null,
    };
  }

  async function creditOf(runner: Runner, id: string) {
    const [row] = await runner.select().from(credits).where(eq(credits.id, id));
    return row ?? null;
  }

  /** The times a booking can move to: its type's open slots, less its own. */
  async function moveSlots(token: string) {
    const row = await byToken(db, token);
    const [type, settings] = await Promise.all([
      typeOf(db, row),
      readSettings(),
    ]);
    if (!type || !changeUntil(row, type))
      return { slots: [], hostTimeZone: settings.timeZone };
    return {
      slots: await slotsFor(
        db,
        {
          minutes: row.minutes,
          bufferMinutes: row.bufferMinutes,
          noticeMinutes: type.noticeMinutes,
          horizonDays: type.horizonDays,
        },
        settings,
        row.id,
      ).then((slots) =>
        slots.filter((slot) => slot !== row.startsAt.toISOString()),
      ),
      hostTimeZone: settings.timeZone,
    };
  }

  async function move(token: string, raw: unknown) {
    const input = bookingMoveInputSchema.parse(raw);
    const startsAt = new Date(input.startsAt);
    await db
      .transaction(async (tx) => {
        const settings = await lockSettings(tx);
        const row = await byToken(tx, token, true);
        const type = await typeOf(tx, row);
        if (!type || !changeUntil(row, type))
          throw fail(
            409,
            row.status === "confirmed"
              ? "It's too close to the start to move it here. Reply to your booking's email instead."
              : "This booking can't be moved",
          );
        await expireLapsed(tx);
        const open = await slotsFor(
          tx,
          {
            minutes: row.minutes,
            bufferMinutes: row.bufferMinutes,
            noticeMinutes: type.noticeMinutes,
            horizonDays: type.horizonDays,
          },
          settings,
          row.id,
        );
        if (!open.includes(startsAt.toISOString()))
          throw fail(409, takenMessage);
        const at = now();
        const endsAt = new Date(startsAt.getTime() + row.minutes * 60_000);
        await tx
          .update(bookings)
          .set({
            startsAt,
            endsAt,
            version: row.version + 1,
            movedAt: at,
            mailPending: "moved",
            // The new time gets its own reminders.
            reminded: null,
            updatedAt: at,
          })
          .where(eq(bookings.id, row.id));
        // The order's line says the new time.
        if (row.orderItemId)
          await tx
            .update(orderItems)
            .set({
              variantTitle: bookingWhenWords(
                { startsAt, endsAt },
                settings.timeZone,
              ),
            })
            .where(eq(orderItems.id, row.orderItemId));
      })
      .catch((error: unknown) => {
        if (isTakenStart(error)) throw fail(409, takenMessage);
        throw error;
      });
    const id = bookingIdOf(secret, token) ?? "";
    await mailDue([id]).catch(() => undefined);
    return view(token);
  }

  /**
   * Cancels a confirmed booking: the booker's before its cut-off, or the
   * host's any time. Paid, its order's line is taken back and its price
   * refunded through Stripe once the change is saved. Booked from a
   * package, its session goes back to the package, unless the package's
   * order was refunded since.
   */
  async function cancelRow(
    id: string,
    reason: "booker" | "host",
    note: string,
    actorId: string | null,
  ) {
    const done = await db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(bookings)
        .where(eq(bookings.id, id))
        .for("update");
      if (!row) throw fail(404, notBooking);
      if (row.status !== "confirmed")
        throw fail(409, "Only a confirmed booking can be cancelled");
      if (reason === "booker" && !changeUntil(row, await typeOf(tx, row)))
        throw fail(
          409,
          "It's too close to the start to cancel it here. Reply to your booking's email instead.",
        );
      const at = now();
      const refundKey = row.orderId ? `booking-cancel-${row.id}` : null;
      const [back] = row.creditId
        ? await tx
            .update(credits)
            .set({ used: sql`${credits.used} - 1`, updatedAt: at })
            .where(
              and(
                eq(credits.id, row.creditId),
                eq(credits.status, "active"),
                gt(credits.used, 0),
                // A package that has run out gets nothing back: it
                // couldn't be booked from.
                or(isNull(credits.expiresAt), gt(credits.expiresAt, at)),
              ),
            )
            .returning({ id: credits.id })
        : [];
      await tx
        .update(bookings)
        .set({
          status: "cancelled",
          cancelledAt: at,
          cancelReason: reason,
          creditBack: !!back,
          // The booker's reason is kept as their note's postscript only on
          // the booking, never on the order's timeline.
          note: note
            ? [row.note, `Cancelled: ${note}`].filter(Boolean).join("\n\n")
            : row.note,
          // Its emails wait for the refund's first ask (`asking`).
          mailPending: "cancelled",
          refundState: refundKey ? "asking" : null,
          refundKey,
          refundTriedAt: refundKey ? at : null,
          updatedAt: at,
        })
        .where(eq(bookings.id, row.id));
      if (row.orderId && row.orderItemId)
        await revokeGrants(tx, {
          orderId: row.orderId,
          ids: [row.orderItemId],
          why: sentence(refundWhy[reason]),
          actorId,
          at,
        });
      return { row, refundKey };
    });
    // Should this fail, the ticker asks again in 10 minutes.
    if (done.refundKey) await settleRefund(done.row.id).catch(() => undefined);
    await mailDue([done.row.id]).catch(() => undefined);
  }

  async function cancel(token: string, raw: unknown) {
    const input = bookingCancelInputSchema.parse(raw);
    const id = bookingIdOf(secret, token);
    if (!id) throw fail(404, notBooking);
    await cancelRow(id, "booker", input.reason, null);
    return view(token);
  }

  async function ics(token: string) {
    const row = await byToken(db, token);
    if (row.status !== "confirmed" && row.status !== "cancelled")
      throw fail(404, "This booking isn't confirmed");
    const name = await siteName();
    const page = `${origin}${bookingHref(secret, row.id)}`;
    return {
      file: calendarFile(
        [
          {
            id: `booking-${row.id}`,
            title: `${row.title} with ${name}`,
            description: [
              row.meetingUrl ? `Join: ${row.meetingUrl}` : "",
              `Move or cancel it: ${page}`,
            ]
              .filter(Boolean)
              .join("\n\n"),
            startsAt: row.startsAt,
            endsAt: row.endsAt,
            location: row.meetingUrl,
            url: page,
            cancelled: row.status === "cancelled",
            updatedAt: row.cancelledAt ?? row.movedAt ?? row.createdAt,
          },
        ],
        { name, host: new URL(origin).host, now: now() },
      ),
      name: row.title,
    };
  }

  /* Refunds ----------------------------------------------------------------- */

  /** What's left to refund of an order: what was paid, tax Stripe added
   * included, less refunds made or asked for. */
  async function owedOn(order: OrderRow) {
    const pending = await refundPending(db, order);
    return { pending, owed: order.total - order.amountRefunded - pending };
  }

  /**
   * Asks Stripe to refund what's left of a booking's order (a booking is
   * its order's only line), noted on its timeline. `refunded` with what
   * Stripe took, or, when nothing was left (an ask whose answer was lost
   * went through, and its webhook came), what the order has had refunded;
   * `retry` when Stripe didn't answer, after the SDK's own retries, or
   * turned it away as one too many, so the same key can be asked again
   * without refunding twice; `manual` when Stripe answered no, or
   * isn't set up, and the timeline says to refund it by hand. Stripe
   * replays an answer, error or not, to the same key for a day, so asking
   * again after one is pointless.
   */
  async function refund(
    orderId: string,
    words: { key: string; why: string },
  ): Promise<
    | { status: "refunded"; amount: number }
    | { status: "retry" }
    | { status: "manual" }
  > {
    const [order] = await db
      .select()
      .from(orders)
      .where(eq(orders.id, orderId));
    if (!order) return { status: "refunded", amount: 0 };
    const { pending, owed } = await owedOn(order);
    if (owed <= 0)
      return {
        status: "refunded",
        amount: confirmedRefunds(order) + pending,
      };
    const money = formatPrice(owed, order.currency);
    const byHand = async (message: string) => {
      await recordOrderEvent(db, {
        orderId,
        kind: "note",
        message: `${message}: refund it here`,
        at: new Date(),
      }).catch(() => undefined);
      return { status: "manual" as const };
    };
    const stripe = gateway();
    if (!stripe || !order.stripePaymentIntentId)
      return byHand(`This order is owed ${money} (${words.why})`);
    try {
      const made = await stripe.refund({
        paymentIntentId: order.stripePaymentIntentId,
        amount: owed,
        orderId,
        reason: "requested_by_customer",
        idempotencyKey: words.key,
      });
      await recordRefundRequest(db, {
        orderId,
        refundId: made.id,
        amount: made.amount,
        refundedAfter: confirmedRefunds(order) + pending + made.amount,
        message: `Asked Stripe to refund ${formatPrice(made.amount, order.currency)}: ${words.why}`,
      }).catch(() => undefined);
      return { status: "refunded", amount: made.amount };
    } catch (error) {
      const errorName = error instanceof Error ? error.name : "Error";
      if (askAgain(error)) {
        logger?.warn(
          { orderId, errorName },
          "Stripe didn't take a booking's refund this time; it's asked again with the same key",
        );
        return { status: "retry" };
      }
      logger?.warn(
        { orderId, errorName },
        "Stripe refused a booking's refund; refund it from Admin → Store → Orders",
      );
      return byHand(`Stripe refused to refund ${money} (${words.why})`);
    }
  }

  /**
   * Asks for a cancelled booking's refund with the key it was given when
   * it was cancelled, and records the outcome: the key goes once Stripe
   * has answered (or nothing was left to refund). A refund that needs
   * doing by hand after its cancellation's emails went (Stripe answered no
   * on a later ask) gets the host its own email.
   */
  async function settleRefund(id: string) {
    const [row] = await db.select().from(bookings).where(eq(bookings.id, id));
    if (!row?.orderId || !row.refundKey || !refundInFlight(row.refundState))
      return;
    const reason = (row.cancelReason ?? "host") as CancelReason;
    const outcome = await refund(row.orderId, {
      key: row.refundKey,
      why: refundWhy[reason === "refunded" ? "host" : reason],
    });
    const mine = and(
      eq(bookings.id, row.id),
      eq(bookings.refundKey, row.refundKey),
    );
    if (outcome.status === "retry") {
      await db.update(bookings).set({ refundState: "retrying" }).where(mine);
      return;
    }
    const [done] = await db
      .update(bookings)
      .set(
        outcome.status === "refunded"
          ? {
              refundState: "refunded",
              refundKey: null,
              refunded: outcome.amount,
            }
          : { refundState: "manual", refundKey: null },
      )
      .where(mine)
      .returning();
    // Its cancellation's emails went while it was asked again: the host
    // hears now. Emails still to go say it themselves.
    if (outcome.status === "manual" && done && !done.mailPending)
      await refundByHandMail(done);
  }

  /**
   * Refunds Stripe never answered, asked for again with the same key every
   * 10 minutes, and a first ask that never finished (the server stopped).
   * Past 23 hours, inside the life of Stripe's idempotency key, they're
   * left to the host.
   */
  async function retryRefunds() {
    const at = now();
    const tooOld = new Date(at.getTime() - refundRetryFor);
    // An ask still out (on this server or another) is left to finish: it
    // may yet be taken, and the host would be told to refund it for nothing.
    const notOut = lte(
      bookings.refundTriedAt,
      new Date(at.getTime() - refundAskTakes),
    );
    const stale = await db
      .select({ id: bookings.id, state: bookings.refundState })
      .from(bookings)
      .where(
        and(
          inArray(bookings.refundState, ["asking", "retrying"]),
          lte(bookings.cancelledAt, tooOld),
          notOut,
        ),
      )
      .limit(20);
    for (const item of stale) {
      const [row] = await db
        .update(bookings)
        .set({ refundState: "manual", refundKey: null })
        .where(
          and(
            eq(bookings.id, item.id),
            eq(bookings.refundState, item.state ?? ""),
            notOut,
          ),
        )
        .returning();
      if (!row?.orderId) continue;
      await recordOrderEvent(db, {
        orderId: row.orderId,
        kind: "note",
        message:
          "Stripe couldn't take this booking's refund for a day: refund it here",
        at: new Date(),
      }).catch(() => undefined);
      if (!row.mailPending) await refundByHandMail(row);
    }
    const lastAsked = new Date(at.getTime() - refundRetry);
    const due = await db
      .select({ id: bookings.id })
      .from(bookings)
      .where(
        and(
          inArray(bookings.refundState, ["asking", "retrying"]),
          lte(bookings.refundTriedAt, lastAsked),
          gt(bookings.cancelledAt, tooOld),
        ),
      )
      .limit(20);
    let settled = 0;
    for (const item of due) {
      // Claimed first, so two servers never ask at once.
      const [claimed] = await db
        .update(bookings)
        .set({ refundTriedAt: at })
        .where(
          and(
            eq(bookings.id, item.id),
            inArray(bookings.refundState, ["asking", "retrying"]),
            lte(bookings.refundTriedAt, lastAsked),
            gt(bookings.cancelledAt, tooOld),
          ),
        )
        .returning({ id: bookings.id });
      if (!claimed) continue;
      await settleRefund(claimed.id);
      settled += 1;
    }
    return settled;
  }

  /* The webhook ------------------------------------------------------------- */

  const orderSide: BookingOrders = {
    async issue(tx, order, context) {
      await issueCredits(tx, order, context);
      const own = await tx
        .select()
        .from(bookings)
        .where(eq(bookings.orderId, order.id));
      if (!own.length) return;
      const at = now();
      if (order.status === "refunded") {
        await tx
          .update(bookings)
          .set({
            status: "cancelled",
            cancelledAt: at,
            cancelReason: "refunded",
            updatedAt: at,
          })
          .where(
            and(
              eq(bookings.orderId, order.id),
              inArray(bookings.status, ["held", "confirmed"]),
            ),
          );
        return;
      }
      const waiting = own.filter(
        (row) => row.status === "held" || row.status === "expired",
      );
      if (!waiting.length) return;
      await lockSettings(tx);
      for (const row of waiting) {
        // Its slot, unless someone took it while this was paid for.
        await expireLapsed(tx, row.id);
        const busy = await busyOf(tx, row.id);
        const free = !bookingClashes(busy, {
          start: row.startsAt.getTime(),
          end: row.endsAt.getTime(),
          bufferMinutes: row.bufferMinutes,
        });
        if (free) {
          await tx
            .update(bookings)
            .set({
              status: "confirmed",
              mailPending: "confirmed",
              updatedAt: at,
            })
            .where(eq(bookings.id, row.id));
          context.afterCommit(
            () => void mailDue([row.id]).catch(() => undefined),
          );
          continue;
        }
        await tx
          .update(bookings)
          .set({
            status: "cancelled",
            cancelledAt: at,
            cancelReason: "taken",
            mailPending: "cancelled",
            refundState: "asking",
            refundKey: `booking-taken-${row.id}`,
            refundTriedAt: at,
            updatedAt: at,
          })
          .where(eq(bookings.id, row.id));
        if (row.orderItemId)
          await revokeGrants(tx, {
            orderId: order.id,
            ids: [row.orderItemId],
            why: sentence(refundWhy.taken),
            at,
          });
        context.afterCommit(() => {
          void settleRefund(row.id)
            .then(() => mailDue([row.id]))
            .catch(() => undefined);
        });
      }
    },
  };

  /* Emails ------------------------------------------------------------------ */

  const firstName = (name: string) => name.split(" ")[0] || "there";

  function blocksOf(row: BookingRow, zone: string, token: string) {
    const page = `${origin}${bookingHref(secret, row.id)}`;
    const calendar = calendarLinks({
      id: row.id,
      title: row.title,
      description: row.meetingUrl ? `Join: ${row.meetingUrl}` : "",
      startsAt: row.startsAt,
      endsAt: row.endsAt,
      location: row.meetingUrl,
      url: page,
    });
    const blocks: EmailBlock[] = [
      {
        type: "table",
        rows: [
          ["When", bookingWhenWords(row, zone)],
          [
            "Where",
            row.meetingUrl || "The host will send the details before it starts",
          ],
        ],
        strong: 0,
      },
    ];
    if (row.meetingUrl)
      blocks.push({
        type: "link",
        href: row.meetingUrl,
        label: "Join the call",
      });
    blocks.push(
      {
        type: "link",
        href: `${origin}${icsPath(token)}`,
        label: "Add to your calendar",
      },
      { type: "link", href: calendar.google, label: "Add to Google Calendar" },
    );
    return blocks;
  }

  async function mailOne(row: BookingRow, kind: MailKind) {
    if (!deps.sendEmail) return;
    const token = bookingToken(secret, row.id);
    const page = `${origin}${bookingHref(secret, row.id)}`;
    const zone = row.timeZone;
    const when = bookingWhenWords(row, zone);
    const key = `booking-${row.id}-${kind}-${row.version}`;
    const money = kind === "cancelled" ? await refundOf(row) : null;
    const credit = row.creditId ? await creditOf(db, row.creditId) : null;
    // Booked from a package (part B2): what's left of it.
    const fromPackage = !credit
      ? ""
      : kind === "cancelled"
        ? row.creditBack
          ? `The session is back in your ${credit.title}: ${bookingCreditsLeftWords(leftOf(credit))}.`
          : ""
        : kind === "confirmed"
          ? `It's from your ${credit.title}: ${bookingCreditsLeftWords(leftOf(credit))}.`
          : "";
    if (kind === "cancelled") {
      const reason = (row.cancelReason ?? "host") as CancelReason;
      const [type] = row.typeId
        ? await db.select().from(types).where(eq(types.id, row.typeId))
        : [];
      const again =
        type?.status === "active"
          ? `${origin}${bookTypePath(type.slug)}`
          : page;
      const body = [
        reason === "taken"
          ? `The time you chose for ${row.title} (${when}) was taken while you were paying, so it isn't booked.`
          : `Your ${row.title} on ${when} is cancelled${reason === "host" ? " by the host" : ""}.`,
        // Only what Stripe took is called refunded.
        money?.refunded
          ? `We've refunded ${money.refunded} to your card: it shows on your statement in 5 to 10 days.`
          : money?.owed
            ? `Your ${money.owed} refund is on its way.`
            : "",
        fromPackage,
        type?.status === "active"
          ? "You can book another time whenever suits you."
          : "",
      ]
        .filter(Boolean)
        .join("\n\n");
      await deps.sendEmail(
        {
          kind: "booking",
          email: row.email,
          name: firstName(row.name),
          subject:
            reason === "taken"
              ? `That time was taken: your payment is coming back`
              : `Cancelled: ${row.title}`,
          body,
          title:
            type?.status === "active"
              ? "Book another time"
              : "See your booking",
          url: again,
        },
        { idempotencyKey: key },
      );
    } else {
      const moved = kind === "moved";
      await deps.sendEmail(
        {
          kind: "booking",
          email: row.email,
          name: firstName(row.name),
          subject: moved
            ? `New time: ${row.title}`
            : `You're booked: ${row.title}`,
          body: moved
            ? `Your ${row.title} has moved to ${when}. The calendar file below replaces the old one.`
            : [
                `Your ${row.title} is booked for ${when}.${row.meetingUrl ? " Join with the link below at the time." : ""} If your plans change, move or cancel it from your booking's page.`,
                fromPackage,
              ]
                .filter(Boolean)
                .join("\n\n"),
          blocks: blocksOf(row, zone, token),
          title: "See your booking",
          url: page,
        },
        { idempotencyKey: key },
      );
    }
    await notifyHost(row, kind, key, money, credit);
  }

  /**
   * A cancelled paid booking's money, in words: what Stripe took to
   * refund, or what's still owed while Stripe is being asked again or the
   * host is to refund it.
   */
  async function refundOf(row: BookingRow) {
    const state = row.refundState as RefundState | null;
    if (!row.orderId || !state) return null;
    const [order] = await db
      .select()
      .from(orders)
      .where(eq(orders.id, row.orderId));
    if (!order) return null;
    const owed = state === "refunded" ? 0 : (await owedOn(order)).owed;
    return {
      state,
      number: order.number,
      orderId: order.id,
      refunded:
        state === "refunded" && row.refunded > 0
          ? formatPrice(row.refunded, order.currency)
          : "",
      owed: owed > 0 ? formatPrice(owed, order.currency) : "",
    };
  }

  const orderUrl = (orderId: string) =>
    `${origin}/admin/store/orders/${encodeURIComponent(orderId)}`;

  /** The host's email when a refund Stripe was being asked again for
   * needs doing by hand after all. */
  async function refundByHandMail(row: BookingRow) {
    if (!deps.sendEmail || !deps.emailReady) return;
    const money = await refundOf(row);
    const settings = await readSettings();
    if (!money?.owed || !settings.notifyEmail) return;
    const when = bookingWhenWords(row, settings.timeZone);
    await deps
      .sendEmail(
        {
          kind: "booking",
          email: settings.notifyEmail,
          name: "there",
          subject: `Refund needed: ${row.title} with ${row.name}`,
          body: [
            `The refund of ${row.name}'s ${money.owed} for ${row.title} on ${when} didn't go through: refund order #${money.number} from Admin → Store → Orders.`,
            `Their email: ${row.email}`,
          ].join("\n\n"),
          title: "Open the order",
          url: orderUrl(money.orderId),
        },
        { idempotencyKey: `booking-${row.id}-refund-by-hand` },
      )
      .catch((error: unknown) =>
        logger?.warn(
          {
            bookingId: row.id,
            errorName: error instanceof Error ? error.name : "Error",
          },
          "A booking's refund email to the host failed; its order's timeline says to refund it",
        ),
      );
  }

  /**
   * The host's note of a booking, a new time or a cancellation. A time
   * taken while it was paid for isn't the host's news, unless its refund
   * didn't go through.
   */
  async function notifyHost(
    row: BookingRow,
    kind: MailKind,
    key: string,
    money: Awaited<ReturnType<typeof refundOf>>,
    credit: CreditRow | null = null,
  ) {
    const taken = kind === "cancelled" && row.cancelReason === "taken";
    if (taken && !money?.owed) return;
    // `owed` is only ever set once the first ask had its answer.
    const settings = await readSettings();
    if (!settings.notifyEmail || !deps.sendEmail) return;
    const when = bookingWhenWords(row, settings.timeZone);
    const lead =
      kind === "confirmed"
        ? `${row.name} booked ${row.title} for ${when}.`
        : kind === "moved"
          ? `${row.name} moved ${row.title} to ${when}.`
          : taken
            ? `${row.name} paid for ${row.title} on ${when}, but the time was taken while they were paying, so it isn't booked.`
            : `${row.title} with ${row.name} on ${when} is cancelled.`;
    const owed = !money?.owed
      ? ""
      : money.state === "retrying"
        ? `Stripe couldn't take the refund of their ${money.owed} yet. It's asked again every 10 minutes, and you'll get an email if it needs refunding by hand.`
        : `The refund of their ${money.owed} didn't go through: refund order #${money.number} from Admin → Store → Orders.`;
    await deps.sendEmail(
      {
        kind: "booking",
        email: settings.notifyEmail,
        name: "there",
        subject:
          kind === "confirmed"
            ? `New booking: ${row.title} with ${row.name}`
            : kind === "moved"
              ? `Moved: ${row.title} with ${row.name}`
              : taken
                ? `Refund needed: ${row.title} with ${row.name}`
                : `Cancelled: ${row.title} with ${row.name}`,
        body: [
          lead,
          owed,
          credit
            ? kind === "cancelled"
              ? row.creditBack
                ? `The session went back to their ${credit.title}.`
                : ""
              : `Booked from their ${credit.title}.`
            : "",
          `Their email: ${row.email}`,
          row.note ? `Their note: ${row.note}` : "",
        ]
          .filter(Boolean)
          .join("\n\n"),
        title: owed ? "Open the order" : "Open bookings",
        url:
          owed && money ? orderUrl(money.orderId) : `${origin}/admin/bookings`,
      },
      { idempotencyKey: `${key}-host` },
    );
  }

  /**
   * Sends bookings' emails still to send (or only these). Each is claimed
   * first, so two servers never send one; a failure puts it back for the
   * next tick.
   */
  async function mailDue(ids?: string[]) {
    if (!deps.sendEmail || !deps.emailReady) return { sent: 0, failed: 0 };
    // A session that's over gets no more emails, bar a paid booking's
    // cancellation, which tells its booker about their money.
    await db
      .update(bookings)
      .set({ mailPending: null })
      .where(
        and(
          isNotNull(bookings.mailPending),
          lte(bookings.endsAt, now()),
          or(
            ne(bookings.mailPending, "cancelled"),
            isNull(bookings.orderId),
            eq(bookings.cancelReason, "refunded"),
          ),
        ),
      );
    const due = await db
      .select({ id: bookings.id, kind: bookings.mailPending })
      .from(bookings)
      .where(
        and(
          isNotNull(bookings.mailPending),
          // A cancellation's emails wait for its refund's first ask, so
          // they say what really happened to the money.
          or(isNull(bookings.refundState), ne(bookings.refundState, "asking")),
          ids ? inArray(bookings.id, ids) : undefined,
        ),
      )
      .orderBy(asc(bookings.updatedAt))
      .limit(50);
    let sent = 0;
    let failed = 0;
    for (const item of due) {
      const kind = item.kind as MailKind;
      const [row] = await db
        .update(bookings)
        .set({ mailPending: null })
        .where(and(eq(bookings.id, item.id), eq(bookings.mailPending, kind)))
        .returning();
      if (!row) continue;
      try {
        await mailOne(row, kind);
        await db
          .update(bookings)
          .set({ mailedAt: now() })
          .where(eq(bookings.id, row.id));
        sent += 1;
      } catch (error) {
        failed += 1;
        logger?.warn(
          {
            bookingId: row.id,
            errorName: error instanceof Error ? error.name : "Error",
          },
          "A booking's email failed; it's tried again on the next tick",
        );
        await db
          .update(bookings)
          .set({ mailPending: kind })
          .where(
            and(eq(bookings.id, row.id), sql`${bookings.mailPending} is null`),
          );
      }
    }
    return { sent, failed };
  }

  /**
   * A bought package's email: its sessions, until when, and where to book
   * one. The host hears of it too.
   */
  async function mailCredit(row: CreditRow) {
    if (!deps.sendEmail) return;
    const [[type], [order], settings] = await Promise.all([
      row.typeId
        ? db.select().from(types).where(eq(types.id, row.typeId))
        : Promise.resolve([] as TypeRow[]),
      db
        .select({ email: orders.email, name: orders.name })
        .from(orders)
        .where(eq(orders.id, row.orderId)),
      readSettings(),
    ]);
    if (!order?.email) return;
    const left = leftOf(row);
    const until = row.expiresAt
      ? bookingDayWords(row.expiresAt, settings.timeZone, true)
      : null;
    const sessions = `${left} ${type ? `${type.title} ` : ""}session${left === 1 ? "" : "s"}`;
    await deps.sendEmail(
      {
        kind: "booking",
        email: order.email,
        name: firstName(order.name ?? ""),
        subject: `Your ${row.title}: ${bookingCreditsLeftWords(left)}`,
        body: [
          `Thanks for buying ${row.title}. You have ${sessions} to book${until ? ` by ${until}` : ""}.`,
          "Choose a time on the booking page while you're signed in, and it's taken from your package: there's nothing more to pay. Your account shows how many you have left.",
        ].join("\n\n"),
        blocks: [
          {
            type: "table",
            rows: [
              ["Sessions", `${left} of ${row.sessions + row.added} left`],
              ["Book by", until ?? "They don't run out"],
            ],
            strong: 0,
          },
          {
            type: "link",
            href: `${origin}${accountHref}`,
            label: "See your packages",
          },
        ],
        title: "Book a session",
        url:
          type?.status === "active"
            ? `${origin}${bookTypePath(type.slug)}`
            : `${origin}${accountHref}`,
      },
      { idempotencyKey: `booking-credit-${row.id}-bought` },
    );
    if (!settings.notifyEmail) return;
    await deps.sendEmail(
      {
        kind: "booking",
        email: settings.notifyEmail,
        name: "there",
        subject: `Package bought: ${row.title} by ${order.name || order.email}`,
        body: [
          `${order.name || order.email} bought ${row.title}: ${sessions} to book${until ? ` by ${until}` : ""}.`,
          `Their email: ${order.email}`,
        ].join("\n\n"),
        title: "Open bookings",
        url: `${origin}/admin/bookings?tab=packages`,
      },
      { idempotencyKey: `booking-credit-${row.id}-bought-host` },
    );
  }

  /** Bought packages' emails still to send (or only these), claimed first
   * as bookings' are. */
  async function mailCredits(ids?: string[]) {
    if (!deps.sendEmail || !deps.emailReady) return { sent: 0, failed: 0 };
    const due = await db
      .select({ id: credits.id })
      .from(credits)
      .where(
        and(
          eq(credits.mailPending, "bought"),
          ids ? inArray(credits.id, ids) : undefined,
        ),
      )
      .orderBy(asc(credits.updatedAt))
      .limit(50);
    let sent = 0;
    let failed = 0;
    for (const item of due) {
      const [row] = await db
        .update(credits)
        .set({ mailPending: null })
        .where(and(eq(credits.id, item.id), eq(credits.mailPending, "bought")))
        .returning();
      if (!row) continue;
      try {
        await mailCredit(row);
        await db
          .update(credits)
          .set({ mailedAt: now() })
          .where(eq(credits.id, row.id));
        sent += 1;
      } catch (error) {
        failed += 1;
        logger?.warn(
          {
            creditId: row.id,
            errorName: error instanceof Error ? error.name : "Error",
          },
          "A package's email failed; it's tried again on the next tick",
        );
        await db
          .update(credits)
          .set({ mailPending: "bought" })
          .where(and(eq(credits.id, row.id), isNull(credits.mailPending)));
      }
    }
    return { sent, failed };
  }

  /* Reminders (part B) ------------------------------------------------------ */

  /** How soon a session starts: "in 45 minutes", "in 1 hour", "in 2 days". */
  const startsIn = (ms: number) => {
    const minutes = Math.max(1, Math.round(ms / 60_000));
    if (minutes < 55) return `in ${minutes} minute${minutes === 1 ? "" : "s"}`;
    const hours = Math.round(minutes / 60);
    if (hours < 48) return `in ${hours} hour${hours === 1 ? "" : "s"}`;
    return `in ${Math.round(hours / 24)} days`;
  };

  /**
   * A reminder of a booking, to its booker and, when its type says, the
   * host. The words say how soon it really starts, so one sent late
   * (the server was down) doesn't say a day when it's an hour.
   */
  async function mailReminder(
    row: BookingRow,
    minutes: number,
    alsoHost: boolean,
  ) {
    if (!deps.sendEmail) return;
    const token = bookingToken(secret, row.id);
    const page = `${origin}${bookingHref(secret, row.id)}`;
    const soon = startsIn(row.startsAt.getTime() - now().getTime());
    const key = `booking-${row.id}-reminder-${row.version}-${minutes}`;
    const changeable = !!changeUntil(row, await typeOf(db, row));
    await deps.sendEmail(
      {
        kind: "bookingReminder",
        email: row.email,
        name: firstName(row.name),
        subject: `Reminder: ${row.title} ${soon}`,
        body: [
          `Your ${row.title} starts ${soon}, on ${bookingWhenWords(row, row.timeZone)}.`,
          row.meetingUrl ? "Join with the link below at the time." : "",
          changeable
            ? "If you can't make it, move or cancel it from your booking's page."
            : "",
        ]
          .filter(Boolean)
          .join(" "),
        blocks: blocksOf(row, row.timeZone, token),
        title: "See your booking",
        url: page,
      },
      { idempotencyKey: key },
    );
    if (!alsoHost) return;
    const settings = await readSettings();
    if (!settings.notifyEmail) return;
    await deps.sendEmail(
      {
        kind: "bookingReminder",
        email: settings.notifyEmail,
        name: "there",
        subject: `Reminder: ${row.title} with ${row.name} ${soon}`,
        body: [
          `${row.title} with ${row.name} starts ${soon}, on ${bookingWhenWords(row, settings.timeZone)}.`,
          `Their email: ${row.email}`,
          row.note ? `Their note: ${row.note}` : "",
        ]
          .filter(Boolean)
          .join("\n\n"),
        blocks: row.meetingUrl
          ? [{ type: "link", href: row.meetingUrl, label: "Join the call" }]
          : undefined,
        title: "Open bookings",
        url: `${origin}/admin/bookings`,
      },
      { idempotencyKey: `${key}-host` },
    );
  }

  /**
   * Sends the reminders that are due: for each confirmed booking still to
   * come, the nearest of its type's reminders whose time has come and that
   * wasn't dealt with for this time. It's claimed first (`reminded`), so
   * two servers never send one, and put back if sending fails. One whose
   * time came before the booking was made or moved isn't sent: its
   * confirmation just went. Cancelled bookings get none, and a move
   * clears `reminded`, so the new time gets its own.
   */
  async function remindDue() {
    if (!deps.sendEmail || !deps.emailReady) return 0;
    const at = now();
    const atSql = sql`${at.toISOString()}::timestamptz`;
    const due = await db
      .select({
        booking: bookings,
        reminders: types.reminders,
        remindHost: types.remindHost,
      })
      .from(bookings)
      .innerJoin(types, eq(types.id, bookings.typeId))
      .where(
        and(
          eq(bookings.status, "confirmed"),
          gt(bookings.startsAt, at),
          lte(
            bookings.startsAt,
            new Date(at.getTime() + bookingLimits.reminderMax * 60_000),
          ),
          sql`exists (select 1 from jsonb_array_elements_text(${types.reminders}) as r(minutes) where ${bookings.startsAt} - make_interval(mins => r.minutes::int) <= ${atSql} and (${bookings.reminded} is null or r.minutes::int < ${bookings.reminded}))`,
        ),
      )
      .orderBy(asc(bookings.startsAt))
      .limit(50);
    let sent = 0;
    for (const { booking: row, reminders, remindHost } of due) {
      const start = row.startsAt.getTime();
      const offsets = reminders.filter(
        (minutes) =>
          Number.isInteger(minutes) &&
          start - minutes * 60_000 <= at.getTime() &&
          (row.reminded === null || minutes < row.reminded),
      );
      if (!offsets.length) continue;
      const minutes = Math.min(...offsets);
      const [claimed] = await db
        .update(bookings)
        .set({ reminded: minutes })
        .where(
          and(
            eq(bookings.id, row.id),
            eq(bookings.status, "confirmed"),
            eq(bookings.version, row.version),
            row.reminded === null
              ? isNull(bookings.reminded)
              : eq(bookings.reminded, row.reminded),
          ),
        )
        .returning();
      if (!claimed) continue;
      const since = (row.movedAt ?? row.createdAt).getTime();
      if (start - minutes * 60_000 < since) continue;
      try {
        await mailReminder(claimed, minutes, remindHost);
        sent += 1;
      } catch (error) {
        logger?.warn(
          {
            bookingId: row.id,
            errorName: error instanceof Error ? error.name : "Error",
          },
          "A booking's reminder failed; it's tried again on the next tick",
        );
        await db
          .update(bookings)
          .set({ reminded: row.reminded })
          .where(
            and(
              eq(bookings.id, row.id),
              eq(bookings.version, row.version),
              eq(bookings.reminded, minutes),
            ),
          );
      }
    }
    return sent;
  }

  /* The ticker -------------------------------------------------------------- */

  /**
   * Every minute on the server: open checkouts past their 15 minutes are
   * ended at Stripe (the webhook closes their orders), held bookings
   * whose checkout lapsed or closed give their slots back (and packages
   * whose checkout closed unpaid lapse), refunds Stripe refused are asked
   * for again, and emails that failed are tried again.
   * Then the reminders that are due go, and the host's calendar is read
   * again once 15 minutes have passed since it last was.
   */
  async function tick() {
    const stripe = gateway();
    if (stripe) {
      const lapsed = await db
        .selectDistinct({ id: orders.id, session: orders.stripeSessionId })
        .from(orders)
        .innerJoin(bookings, eq(bookings.orderId, orders.id))
        .where(
          and(
            eq(orders.status, "pending"),
            lte(orders.reservedUntil, sql`now()`),
            isNotNull(orders.stripeSessionId),
            eq(bookings.status, "held"),
          ),
        )
        .limit(50);
      for (const order of lapsed) {
        if (!order.session) continue;
        try {
          if ((await stripe.expireSession(order.session)) === "complete") {
            // Paid just in time: its slot stays held until the webhook
            // confirms it (Stripe retries that for days).
            await db
              .update(orders)
              .set({
                reservedUntil: new Date(now().getTime() + 24 * hour),
                updatedAt: new Date(),
              })
              .where(
                and(eq(orders.id, order.id), eq(orders.status, "pending")),
              );
            continue;
          }
          await db
            .update(orders)
            .set({ reservedUntil: null, updatedAt: new Date() })
            .where(and(eq(orders.id, order.id), eq(orders.status, "pending")));
        } catch {
          logger?.warn(
            { orderId: order.id },
            "Ending a lapsed booking checkout failed",
          );
        }
      }
    }
    const refunds = await retryRefunds();
    const expired = await expireLapsed(db);
    // A package whose checkout closed unpaid (part B2): its credit lapses.
    await db
      .update(credits)
      .set({ status: "lapsed", updatedAt: now() })
      .where(
        and(
          eq(credits.status, "pending"),
          sql`exists (select 1 from ${orders} where ${orders.id} = ${credits.orderId} and ${orders.status} in ('expired', 'failed', 'cancelled'))`,
        ),
      );
    const bookingMail = await mailDue();
    const creditMail = await mailCredits();
    const mail = {
      sent: bookingMail.sent + creditMail.sent,
      failed: bookingMail.failed + creditMail.failed,
    };
    const reminded = await remindDue();
    const calendarRead = await syncCalendar({ due: true }).catch(
      (error: unknown) => {
        logger?.warn(
          { reason: readFailure(error) },
          "Reading the booking calendar failed",
        );
        return false;
      },
    );
    return {
      expired: expired.length,
      refunds,
      ...mail,
      reminded,
      calendarRead,
    };
  }

  /* Admin ------------------------------------------------------------------- */

  async function adminList(when: "upcoming" | "past") {
    const at = now();
    const where: SQL | undefined =
      when === "upcoming"
        ? and(live, gt(bookings.endsAt, at))
        : and(
            ne(bookings.status, "expired"),
            or(lte(bookings.endsAt, at), eq(bookings.status, "cancelled")),
          );
    const [rows, settings, store] = await Promise.all([
      db
        .select({
          booking: bookings,
          number: orders.number,
          packageTitle: credits.title,
        })
        .from(bookings)
        .leftJoin(orders, eq(orders.id, bookings.orderId))
        .leftJoin(credits, eq(credits.id, bookings.creditId))
        .where(where)
        .orderBy(
          when === "upcoming"
            ? asc(bookings.startsAt)
            : desc(bookings.startsAt),
        )
        .limit(200),
      readSettings(),
      readStoreSettings(db),
    ]);
    return {
      bookings: rows.map(({ booking: row, number, packageTitle }) =>
        adminRow(row, number, packageTitle),
      ),
      currency: store.currency,
      hostTimeZone: settings.timeZone,
    };
  }

  const adminRow = (
    row: BookingRow,
    number: number | null,
    packageTitle: string | null = null,
  ): AdminBooking & { userId: string | null } => ({
    id: row.id,
    title: row.title,
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
    status: row.status as BookingStatus,
    cancelReason: row.cancelReason,
    name: row.name,
    email: row.email,
    timeZone: row.timeZone,
    note: row.note,
    price: row.price,
    orderId: row.orderId,
    orderNumber: number ?? null,
    creditId: row.creditId,
    packageTitle: row.creditId ? packageTitle : null,
    creditBack: row.creditBack,
    createdAt: row.createdAt.toISOString(),
    userId: row.userId,
  });

  /** One booking as Admin → Bookings lists it (an agent's read). */
  async function adminGet(id: string) {
    const [found] = await db
      .select({
        booking: bookings,
        number: orders.number,
        packageTitle: credits.title,
      })
      .from(bookings)
      .leftJoin(orders, eq(orders.id, bookings.orderId))
      .leftJoin(credits, eq(credits.id, bookings.creditId))
      .where(and(eq(bookings.id, id), ne(bookings.status, "expired")));
    if (!found) throw fail(404, "That booking doesn't exist");
    const [settings, store] = await Promise.all([
      readSettings(),
      readStoreSettings(db),
    ]);
    return {
      booking: adminRow(found.booking, found.number, found.packageTitle),
      currency: store.currency,
      hostTimeZone: settings.timeZone,
    };
  }

  async function hostCancel(id: string, actorId: string) {
    await cancelRow(id, "host", "", actorId);
    return { ok: true as const };
  }

  return {
    list,
    page,
    siteType,
    isOpen,
    pagePreview,
    book,
    view,
    moveSlots,
    move,
    cancel,
    ics,
    tick,
    mailDue,
    mailCredits,
    orderSide,
    buyPackage,
    accountCredits,
    admin: {
      packages: listPackages,
      onePackage: (id: string) => onePackage(id),
      createPackage,
      savePackage,
      deletePackage,
      packageBuyers,
      adjustCredit,
      types: listTypes,
      createType,
      saveType,
      deleteType,
      availability,
      saveAvailability,
      addTimeOff,
      removeTimeOff,
      list: adminList,
      get: adminGet,
      cancel: hostCancel,
      calendar,
      saveCalendar,
      removeCalendar,
      syncCalendar: syncCalendarNow,
    },
  };
}

export type Bookings = ReturnType<typeof createBookings>;
